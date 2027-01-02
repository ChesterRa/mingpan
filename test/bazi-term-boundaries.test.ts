/**
 * 節氣月邊界：流月表與流日表首尾相接
 *
 * 背景：0.1.17 的流月表寫到下一節氣當天（如 2027-02-04），流日表卻截到前一天，
 * 02-04 00:00 至立春 09:46:18 之間兩張表都查不到；流日表又用宿主本地時區逐日加一，
 * 夏令時宿主在少數月份會重複或漏掉一天（1950–2050 年每個夏令時區約 8–9 個月）。
 * 現行口徑：流月表寫到秒，含起點、不含終點；流日表列出與 [交節, 下一交節) 相交的每個曆日，
 * 交節日在兩月都出現，各自標出所佔時段；交節恰在 00:00:00 時那一天整日歸新月。
 * 兩張表與 jieqi_query 共用原始節氣表，缺項時報錯（見 bazi-term-missing.test.ts）。
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Solar } from 'lunar-javascript';
import { createMingpanServer } from '../src/server';
import { LiuRiCalculator } from '../src/services/bazi/calculators/LiuRiCalculator';
import { jieMonthBoundary } from '../src/services/bazi/calculators/jieMonthBoundary';

const BIRTH = { year: 1992, month: 4, day: 12, hour: 7, gender: 'male' as const };
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
const DAY_MS = 86_400_000;

/** 第 n 個節氣月（1 = 寅月）的月支 */
const branchOf = (month: number) => BRANCHES[(month + 1) % 12];
/** 節氣時刻以 UTC 欄位保存北京時間；測試用同樣的表示 */
const beijing = (wallClock: string) => new Date(`${wallClock}Z`);
const ymd = (date: Date) => date.toISOString().slice(0, 10);
const dayRange = (from: string, to: string) => {
  const days: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
};

describe('LiuRiCalculator.civilDays：與 [交節, 下一交節) 相交的每個曆日', () => {
  it('交節在日中：首尾兩天各標所佔時段，中間整日不標', () => {
    const start = { name: '立春', date: beijing('2027-02-04T09:46:18') };
    const end = { name: '惊蛰', date: beijing('2027-03-06T03:39:33') };
    const days = LiuRiCalculator.civilDays(start, end);

    expect(days.map(d => ymd(d.date))).toEqual(dayRange('2027-02-04', '2027-03-06'));
    expect(days[0].coverage).toEqual({ from: start });
    expect(days.at(-1)!.coverage).toEqual({ until: end });
    expect(days.slice(1, -1).every(d => d.coverage === undefined)).toBe(true);
  });

  it('交節恰在 00:00:00：那一天整日歸新月，舊月到前一天為止', () => {
    const boundary = { name: '立春', date: beijing('2030-02-04T00:00:00') };
    const before = LiuRiCalculator.civilDays({ name: '小寒', date: beijing('2030-01-05T10:00:00') }, boundary);
    const after = LiuRiCalculator.civilDays(boundary, { name: '惊蛰', date: beijing('2030-03-05T12:00:00') });

    expect(ymd(before.at(-1)!.date)).toBe('2030-02-03');
    expect(before.at(-1)!.coverage).toBeUndefined();
    expect(ymd(after[0].date)).toBe('2030-02-04');
    expect(after[0].coverage).toBeUndefined();
  });

  it('交節在 23:59:59：當天仍分屬兩月', () => {
    const boundary = { name: '立春', date: beijing('2030-02-04T23:59:59') };
    const before = LiuRiCalculator.civilDays({ name: '小寒', date: beijing('2030-01-05T10:00:00') }, boundary);
    const after = LiuRiCalculator.civilDays(boundary, { name: '惊蛰', date: beijing('2030-03-05T12:00:00') });

    expect(ymd(before.at(-1)!.date)).toBe('2030-02-04');
    expect(before.at(-1)!.coverage).toEqual({ until: boundary });
    expect(ymd(after[0].date)).toBe('2030-02-04');
    expect(after[0].coverage).toEqual({ from: boundary });
  });
});

describe('流日表不受宿主時區影響', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  // 0.1.17 在這些宿主時區、這些月份重複或漏掉一天
  it.each([
    ['America/New_York', 1972, 3, '1972-04-30'], // 夏令時開始：0.1.17 重複此日
    ['America/New_York', 1978, 9, '1978-10-29'], // 夏令時結束：0.1.17 漏掉此日
    ['Australia/Sydney', 1984, 1, '1984-03-03'], // 南半球夏令時結束：0.1.17 漏掉此日
  ])('%s：%i 年第 %i 個節氣月的 %s 恰好出現一次，整張表與 UTC 相同', (tz, year, month, day) => {
    const run = () => new LiuRiCalculator()
      .calculateLiuRi('甲', branchOf(month), '甲', '子', '木', [], year, month)
      .map(d => ymd(d.date));

    process.env.TZ = 'UTC';
    const utc = run();
    process.env.TZ = tz;
    // 確認時區真的切換了，避免測試在 UTC 下空轉
    expect(new Date(Date.UTC(year, 0, 15)).getTimezoneOffset()).not.toBe(0);
    const local = run();

    expect(local).toEqual(utc);
    expect(local.filter(d => d === day)).toHaveLength(1);
  });
});

describe('jieMonthBoundary：兩個節都按應屬的公曆年取', () => {
  it.each([
    [2026, 1, '立春', '2026-02-04', '惊蛰', '2026-03-05'],
    [2026, 11, '大雪', '2026-12-07', '小寒', '2027-01-05'], // 子月：終點在次年
    [2026, 12, '小寒', '2027-01-05', '立春', '2027-02-04'], // 丑月：起點、終點都在次年
  ])('%i 年第 %i 個節氣月：%s %s 起，到 %s %s 止', (year, month, startName, startDay, endName, endDay) => {
    const { start, end } = jieMonthBoundary(year, month);
    expect([start.name, ymd(start.date), end.name, ymd(end.date)]).toEqual([startName, startDay, endName, endDay]);
  });
});

describe('流月表與流日表首尾相接（MCP 輸出）', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMingpanServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'term-boundary-test', version: '0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  const text = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: { ...BIRTH, ...args } });
    return (result.content as Array<{ type: string; text: string }>)[0].text;
  };

  type MonthRow = {
    year: number; index: number; ganzhi: string;
    fromTerm: string; untilTerm: string;
    fromDate: string; fromClock: string; untilDate: string; untilClock: string;
  };

  const monthRows = async (year: number): Promise<MonthRow[]> => {
    const rowPattern = /^\s*(\d+)\s+\| (\S\S)月\s*\| (\S\S)-(\S\S)\s*\| (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ~ (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;
    const output = await text('bazi_liuyue', { ganzhiYear: year });
    expect(output).toContain('公曆起止（UTC+8，含起點、不含終點）');
    return output.split('\n').flatMap(line => {
      const m = line.match(rowPattern);
      return m ? [{
        year, index: Number(m[1]), ganzhi: m[2], fromTerm: m[3], untilTerm: m[4],
        fromDate: m[5], fromClock: m[6], untilDate: m[7], untilClock: m[8],
      }] : [];
    });
  };

  const dayRows = (output: string) => output.split('\n').filter(line => /^\d{4}-\d{2}-\d{2} \| /.test(line));

  it('2026、2027 兩年 24 個月：月表逐秒相接；日表首尾與月表同日同刻，中間整日格式不變', async () => {
    const months = [...await monthRows(2026), ...await monthRows(2027)];
    expect(months).toHaveLength(24);

    for (let i = 1; i < months.length; i++) {
      expect(`${months[i].fromDate} ${months[i].fromClock}`).toBe(`${months[i - 1].untilDate} ${months[i - 1].untilClock}`);
      expect(months[i].fromTerm).toBe(months[i - 1].untilTerm);
    }

    for (const month of months) {
      const output = await text('bazi_liuri', { ganzhiYear: month.year, ganzhiMonth: month.index });
      const rows = dayRows(output);

      expect(rows[0]).toMatch(new RegExp(`^${month.fromDate} \\| \\S\\S日（${month.fromClock} ${month.fromTerm}起屬本月）$`));
      expect(rows.at(-1)).toMatch(new RegExp(`^${month.untilDate} \\| \\S\\S日（${month.untilClock} ${month.untilTerm}前屬本月）$`));
      for (const row of rows.slice(1, -1)) {
        expect(row).toMatch(/^\d{4}-\d{2}-\d{2} \| [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]日$/);
      }

      rows.forEach((row, i) => {
        const [y, m, d] = row.slice(0, 10).split('-').map(Number);
        expect(row.slice(13, 15)).toBe(Solar.fromYmd(y, m, d).getLunar().getDayInGanZhi());
        if (i > 0) expect(Date.UTC(y, m - 1, d) - Date.parse(`${rows[i - 1].slice(0, 10)}T00:00:00Z`)).toBe(DAY_MS);
      });

      expect(output).toContain(`公曆${month.fromDate} ~ ${month.untilDate}）`);
      expect(output).toContain(`共 ${rows.length} 個曆日。標出交節時刻的日期只計部分時段。`);
    }
  });

  it('月表的 24 個起點與 jieqi_query 逐秒相同', async () => {
    const months = [...await monthRows(2026), ...await monthRows(2027)];
    expect(months).toHaveLength(24);
    const jieqi = new Map<number, string>();
    for (const month of months) {
      const year = Number(month.fromDate.slice(0, 4));
      if (!jieqi.has(year)) {
        const result = await client.callTool({ name: 'jieqi_query', arguments: { year } });
        jieqi.set(year, (result.content as Array<{ type: string; text: string }>)[0].text);
      }
      expect(jieqi.get(year)).toContain(`| ${month.fromTerm} | ${month.fromDate} ${month.fromClock} |`);
    }
  });

  it('月表寫的 23 個交節時刻都與 bazi_basic 的換月一致（到分）', async () => {
    const months = [...await monthRows(2026), ...await monthRows(2027)];
    expect(months).toHaveLength(24);
    const monthPillarAt = async (wallClockMs: number) => {
      const t = new Date(wallClockMs);
      const output = await text('bazi_basic', {
        year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(),
        hour: t.getUTCHours(), minute: t.getUTCMinutes(),
      });
      return output.match(/月柱：(\S\S)/)![1];
    };

    for (let i = 1; i < months.length; i++) {
      const { fromDate, fromClock } = months[i];
      const minuteFloor = Date.parse(`${fromDate}T${fromClock.slice(0, 5)}:00Z`);
      const lastMinuteBefore = fromClock.endsWith(':00') ? minuteFloor - 60_000 : minuteFloor;

      expect(await monthPillarAt(lastMinuteBefore)).toBe(months[i - 1].ganzhi);
      expect(await monthPillarAt(minuteFloor + 60_000)).toBe(months[i].ganzhi);
    }
  });

  it('23:00 後交節：當天在兩月都列出；表中日干支按曆日，注記指向 bazi_basic', async () => {
    // 芒種 2026-06-05 23:48:21：巳月最後一天到 23:48:21 前，午月第一天只有最後 11 分 39 秒
    const si = await text('bazi_liuri', { ganzhiYear: 2026, ganzhiMonth: 4 });
    const wu = await text('bazi_liuri', { ganzhiYear: 2026, ganzhiMonth: 5 });
    expect(dayRows(si).at(-1)).toBe('2026-06-05 | 庚戌日（23:48:21 芒種前屬本月）');
    expect(dayRows(wu)[0]).toBe('2026-06-05 | 庚戌日（23:48:21 芒種起屬本月）');

    // 同一晚 23:50 出生，bazi_basic 的日柱已是次日干支
    const basic = await text('bazi_basic', { year: 2026, month: 6, day: 5, hour: 23, minute: 50 });
    expect(basic).toMatch(/日柱：辛亥/);
    expect(wu).toContain('注：時刻為北京時間（UTC+8）。日干支按曆日，00:00 換日；出生盤從 23:00 起換日柱，見 bazi_basic。');
  });

  it('凌晨交節：舊月最後一天只剩零點後三十五分鐘，也要列出', async () => {
    // 立夏 2031-05-06 00:35:12
    const chen = await text('bazi_liuri', { ganzhiYear: 2031, ganzhiMonth: 3 });
    const si = await text('bazi_liuri', { ganzhiYear: 2031, ganzhiMonth: 4 });
    expect(dayRows(chen).at(-1)).toMatch(/^2031-05-06 \| \S\S日（00:35:12 立夏前屬本月）$/);
    expect(dayRows(si)[0]).toMatch(/^2031-05-06 \| \S\S日（00:35:12 立夏起屬本月）$/);
  });
});
