/**
 * 八字基礎排盤：沒有時辰時的條件盤
 *
 * 驗收的核心是「不替人選時辰」：只列當天各時段真的成立的年月日三柱，
 * 每一段都要與帶時辰查詢的結果逐字相同，且不漏出任何時柱或預設的 12:00。
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMingpanServer } from '../src/server';

describe('bazi_basic 未提供時辰', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMingpanServer();
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: 'date-only-test', version: '0' });
    await client.connect(ct);
  });

  afterAll(async () => {
    await client.close();
  });

  const run = async (args: Record<string, unknown>) => {
    const res = await client.callTool({ name: 'bazi_basic', arguments: args });
    return { isError: !!res.isError, text: (res.content as { type: string; text: string }[])[0].text };
  };
  const segmentsOf = (text: string) =>
    [...text.matchAll(/^- (\d{2}:\d{2}(?::\d{2})?)(?:（(.+?)）)? ?起：年柱 (..)　月柱 (..)　日柱 (..)(?:（本段不足一分鐘，不含整分時刻）)?$/gm)]
      .map(m => ({ from: m[1], term: m[2], pillars: `${m[3]} ${m[4]} ${m[5]}` }));
  const timedPillars = async (date: { year: number; month: number; day: number }, hour: number, minute: number) => {
    const { text } = await run({ ...date, hour, minute });
    const m = text.match(/年柱：(..).*?月柱：(..).*?日柱：(..)/)!;
    return `${m[1]} ${m[2]} ${m[3]}`;
  };

  it('平常的一天：兩段，23:00 起換日柱', async () => {
    const res = await run({ year: 1992, month: 6, day: 15 });
    expect(res.isError).toBe(false);
    expect(res.text).toContain('公曆：1992-06-15（時辰未提供）');
    expect(segmentsOf(res.text)).toEqual([
      { from: '00:00', term: undefined, pillars: '壬申 丙午 壬戌' },
      { from: '23:00', term: undefined, pillars: '壬申 丙午 癸亥' },
    ]);
  });

  it('不漏出時柱、依賴時辰的項目或預設的 12:00', async () => {
    const { text } = await run({ year: 1992, month: 6, day: 15, gender: 'male' });
    expect(text).toContain('性別：男');
    expect(text).not.toMatch(/時柱：|12:00|命宮：|胎元：|旬空：|十神：|長生（/);
    expect(text).toContain('各行是可能的情況，不表示第一行最可能；每行的三柱須一起讀，不可跨行組合。');
    expect(text).toContain('本次只列年柱、月柱、日柱，不列時柱、十神、藏干、十二長生、命宮、胎元、旬空。');
  });

  it('立春在 23:00 之後的那一天：三段成立的整組，沒有跨行組合出來的第四組', async () => {
    // 2017-02-03 立春 23:34:04（北京時間）
    const { text } = await run({ year: 2017, month: 2, day: 3 });
    expect(segmentsOf(text)).toEqual([
      { from: '00:00', term: undefined, pillars: '丙申 辛丑 辛酉' },
      { from: '23:00', term: undefined, pillars: '丙申 辛丑 壬戌' },
      { from: '23:34:04', term: '立春', pillars: '丁酉 壬寅 壬戌' },
    ]);
    expect(text).not.toContain('年柱 丁酉　月柱 壬寅　日柱 辛酉');
  });

  it('逐分鐘對照：2017-02-03 全天 1440 分鐘，帶時辰查到的三柱都落在所列的那一段', async () => {
    const date = { year: 2017, month: 2, day: 3 };
    const segments = segmentsOf((await run(date)).text);
    const startSeconds = segments.map(s => s.from.split(':').map(Number).reduce((acc, n, i) => acc + n * [3600, 60, 1][i], 0));
    const mismatches: string[] = [];
    for (let minute = 0; minute < 1440; minute++) {
      const seconds = minute * 60;
      let index = 0;
      for (let i = 0; i < startSeconds.length; i++) if (startSeconds[i] <= seconds) index = i;
      const got = await timedPillars(date, Math.floor(minute / 60), minute % 60);
      if (got !== segments[index].pillars) mismatches.push(`${Math.floor(minute / 60)}:${minute % 60} ${got}`);
    }
    expect(mismatches).toEqual([]);
  }, 120_000);

  it('節在白天的那一天、只有中氣的那一天、跨年的那一天：各段首尾與帶時辰查詢相同', async () => {
    const cases: [{ year: number; month: number; day: number }, number][] = [
      [{ year: 2024, month: 2, day: 4 }, 3],   // 立春 16:27 前後
      [{ year: 2024, month: 3, day: 20 }, 2],  // 春分是中氣，不切月
      [{ year: 2024, month: 12, day: 31 }, 2],
      [{ year: 2025, month: 1, day: 5 }, 3],   // 小寒
      [{ year: 1900, month: 1, day: 31 }, 2],
      [{ year: 2100, month: 12, day: 31 }, 2],
    ];
    for (const [date, expectedCount] of cases) {
      const segments = segmentsOf((await run(date)).text);
      expect(segments.length, JSON.stringify(date)).toBe(expectedCount);
      for (let i = 0; i < segments.length; i++) {
        const [h, m, s = 0] = segments[i].from.split(':').map(Number);
        // 段內第一個整分鐘
        const first = h * 60 + m + (s > 0 ? 1 : 0);
        expect(await timedPillars(date, Math.floor(first / 60), first % 60), `${JSON.stringify(date)} ${segments[i].from}`).toBe(segments[i].pillars);
        // 下一段開始前的最後一個整分鐘（下一段起點帶秒時，那一分鐘的 00 秒仍屬本段）
        const next = segments[i + 1];
        const nextParts = next ? next.from.split(':').map(Number) : [24, 0, 0];
        const last = nextParts[0] * 60 + nextParts[1] - ((nextParts[2] ?? 0) > 0 ? 0 : 1);
        expect(await timedPillars(date, Math.floor(last / 60), last % 60), `${JSON.stringify(date)} before ${next?.from ?? 'end'}`).toBe(segments[i].pillars);
      }
    }
  });

  it('五個年份裡每一個「節」所在的日子：都切出節這一段，段首與節前一分鐘各與帶時辰查詢相同', async () => {
    const JIE = ['立春', '驚蟄', '清明', '立夏', '芒種', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'];
    let checked = 0;
    for (const year of [1990, 2000, 2017, 2024, 2025]) {
      const table = await client.callTool({ name: 'jieqi_query', arguments: { year } });
      const rows = [...(table.content as { text: string }[])[0].text.matchAll(/^\| (.+?) \| (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \|$/gm)];
      for (const row of rows) {
        if (!JIE.includes(row[1])) continue;
        const date = { year: Number(row[2]), month: Number(row[3]), day: Number(row[4]) };
        const stamp = `${row[5]}:${row[6]}${row[7] === '00' ? '' : `:${row[7]}`}`;
        const segments = segmentsOf((await run(date)).text);
        const cut = segments.find(s => s.term === row[1]);
        expect(cut, `${row[1]} ${row[2]}-${row[3]}-${row[4]}`).toBeDefined();
        expect(cut!.from, row[1]).toBe(stamp);
        const seconds = Number(row[5]) * 3600 + Number(row[6]) * 60 + Number(row[7]);
        const firstMinute = Math.ceil(seconds / 60);
        if (firstMinute < 1440) {
          expect(await timedPillars(date, Math.floor(firstMinute / 60), firstMinute % 60), `${row[1]} after`).toBe(cut!.pillars);
        }
        const before = segments[segments.indexOf(cut!) - 1];
        const lastMinute = Math.ceil(seconds / 60) - 1;
        if (before && lastMinute >= 0) {
          expect(await timedPillars(date, Math.floor(lastMinute / 60), lastMinute % 60), `${row[1]} before`).toBe(before.pillars);
        }
        checked++;
      }
    }
    expect(checked).toBe(60);
  }, 120_000);

  it('農曆與閏月日期先轉成公曆日再列', async () => {
    const leap = await run({ year: 2025, month: 6, day: 1, isLunar: true, isLeapMonth: true });
    expect(leap.text).toContain('公曆：2025-07-25（時辰未提供）');
    expect(leap.text).toContain('農曆輸入：2025 年閏 6 月 1 日');
    const plain = await run({ year: 2025, month: 6, day: 1, isLunar: true });
    expect(plain.text).toContain('公曆：2025-06-25（時辰未提供）');
    const zoned = await run({ year: 2025, month: 6, day: 1, isLunar: true, timezone: 'America/New_York' });
    expect(zoned.isError).toBe(false);
    expect(zoned.text).toContain('農曆日期不做時區換算，所傳的 timezone 未使用');
    // 經度會把日柱移到真太陽時上：農曆日期帶經度而沒有時辰同樣拒絕
    // （2025 閏六月初一、經度 -74、02:00 的真太陽時落在前一日，日柱甲午，不在乙未、丙申之內）
    const lunarLongitude = await run({ year: 2025, month: 6, day: 1, isLunar: true, isLeapMonth: true, longitude: -74 });
    expect(lunarLongitude.isError).toBe(true);
    const timed = await run({ year: 2025, month: 6, day: 1, isLunar: true, isLeapMonth: true, longitude: -74, hour: 2 });
    expect(timed.text).toContain('日柱：甲午');
  });

  it('需要換算才能定出時間範圍的輸入：拒絕並說明，不取中午', async () => {
    for (const extra of [{ timezone: 'America/New_York' }, { timezone: 'Asia/Shanghai' }, { longitude: 0 }, { longitude: 121.47 }]) {
      const res = await run({ year: 1992, month: 6, day: 15, ...extra });
      expect(res.isError, JSON.stringify(extra)).toBe(true);
      expect(res.text).toContain('本次無法按出生地的當地日期列出可能的三柱：此模式只支援北京標準時的日期');
    }
    const minuteOnly = await run({ year: 1992, month: 6, day: 15, minute: 30 });
    expect(minuteOnly.isError).toBe(true);
    expect(minuteOnly.text).toContain('只提供了 minute、沒有 hour');
    expect((await run({ year: 1992, month: 6, day: 15, minute: 0 })).isError).toBe(true);
    expect((await run({ year: 1992, month: 6, day: 15, utcOffset: '+08:00' })).isError).toBe(true);
  });

  it('給了時辰就走原路：hour 0 是子時，不是「沒給」', async () => {
    const midnight = await run({ year: 1992, month: 6, day: 15, hour: 0, gender: 'male' });
    expect(midnight.text).toContain('時柱：');
    expect(midnight.text).not.toContain('條件盤');
  });

  it('節落在整分鐘之間、離 23:00 不足一分鐘：那一段照樣列出並標明', async () => {
    // 1964-09-07 白露 22:59:26：22:59:26–22:59:59 月柱已換、日柱未換
    const { text } = await run({ year: 1964, month: 9, day: 7 });
    expect(segmentsOf(text)).toEqual([
      { from: '00:00', term: undefined, pillars: '甲辰 壬申 己未' },
      { from: '22:59:26', term: '白露', pillars: '甲辰 癸酉 己未' },
      { from: '23:00', term: undefined, pillars: '甲辰 癸酉 庚申' },
    ]);
    expect(text).toContain('22:59:26（白露）起：年柱 甲辰　月柱 癸酉　日柱 己未（本段不足一分鐘，不含整分時刻）');
    // 前後兩個整分鐘的帶時辰查詢分別落在第一段與第三段
    expect(await timedPillars({ year: 1964, month: 9, day: 7 }, 22, 59)).toBe('甲辰 壬申 己未');
    expect(await timedPillars({ year: 1964, month: 9, day: 7 }, 23, 0)).toBe('甲辰 癸酉 庚申');
  });

  it('1986–1991 夏令時期間的日期附一行提醒；期外沒有', async () => {
    // 鐘錶日期對應的標準時範圍：期間內是前一日 23:00 至本日 22:59:59，
    // 所以本日 23:00 起的各行不成立，鐘面 00:00–00:59 要查前一日的條件盤
    const mid = (await run({ year: 1988, month: 6, day: 15 })).text;
    expect(mid).toContain('此日期在 1988 年北京夏令時期間');
    expect(mid).toContain('本日 23:00 起的各行屬於鐘面次日 00:00 之後，不在這個鐘錶日期內');
    expect(mid).toContain('請另查前一個公曆日的條件盤（仍不填時辰），讀取 23:00 起的所有時段');
    // 開始日 00:00–01:59 仍是標準時，不提前一日；但 23:00 起的各行同樣不在這個鐘錶日期內
    const first = (await run({ year: 1988, month: 4, day: 17 })).text;
    expect(first).toContain('是 1988 年北京夏令時開始日');
    expect(first).toContain('本日 23:00 起的各行屬於鐘面次日 00:00 之後，不在這個鐘錶日期內');
    expect(first).not.toContain('前一日');
    // 結束日 02:00 回撥後鐘面即標準時，23:00 起的各行成立；另提重複的一小時
    const last = (await run({ year: 1988, month: 9, day: 11 })).text;
    expect(last).toContain('是 1988 年北京夏令時結束日');
    expect(last).toContain('請另查前一個公曆日的條件盤（仍不填時辰），讀取 23:00 起的所有時段');
    expect(last).not.toContain('不在這個鐘錶日期內');
    expect(last).toContain('01:00–01:59 出現兩次');
    expect((await run({ year: 1988, month: 4, day: 16 })).text).not.toContain('夏令時');
    expect((await run({ year: 1988, month: 9, day: 12 })).text).not.toContain('夏令時');
    expect((await run({ year: 1988, month: 1, day: 15 })).text).not.toContain('夏令時');
    expect((await run({ year: 1992, month: 6, day: 15 })).text).not.toContain('夏令時');
  });

  it('夏令時期間前一日 23:00 之後交節：提示要查前一日的整份條件盤，不是只傳 hour: 23', async () => {
    // 1987-07-07 23:38:39 小暑：鐘錶日 1987-07-08 的 00:00–00:59 對應標準時前一日 23:00–23:59:59，跨兩個月柱
    const prev = segmentsOf((await run({ year: 1987, month: 7, day: 7 })).text);
    const late = prev.filter(s => s.from >= '23:00');
    expect(late.map(s => s.from)).toEqual(['23:00', '23:38:39']);
    expect(late[1].term).toBe('小暑');
    expect(new Set(late.map(s => s.pillars.split(' ')[1])).size).toBe(2);
    // 只傳 hour: 23 得到的是兩段裡的第一段
    expect(await timedPillars({ year: 1987, month: 7, day: 7 }, 23, 0)).toBe(late[0].pillars);
    const day = (await run({ year: 1987, month: 7, day: 8 })).text;
    expect(day).toContain('此日期在 1987 年北京夏令時期間');
    expect(day).toContain('本日 23:00 起的各行屬於鐘面次日 00:00 之後，不在這個鐘錶日期內');
    expect(day).toContain('請另查前一個公曆日的條件盤（仍不填時辰），讀取 23:00 起的所有時段');
  });

  it('不存在的日期照舊報錯', async () => {
    expect((await run({ year: 2026, month: 2, day: 29 })).isError).toBe(true);
  });
});
