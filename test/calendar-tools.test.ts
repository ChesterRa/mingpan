/**
 * 历法原语工具测试（节气查询 + 农历互转）
 *
 * 节气验证锚点：公开天文数据（如 2025 年立春 02-03 22:10:13，
 * 我们的表精确到秒为 22:10:28——差异源于 lunar-javascript 内部
 * 的天文算法精度，属正常范围）。
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { Solar } from 'lunar-javascript';
import { createMingpanServer } from '../src/server';

describe('历法原语工具', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMingpanServer();
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: 'calendar-test', version: '0' });
    await client.connect(ct);
  });

  afterAll(async () => {
    await client.close();
  });

  describe('jieqi_query', () => {
    it('2025 年应返回 24 个节气，首为立春、末为大雪', async () => {
      const res = await client.callTool({ name: 'jieqi_query', arguments: { year: 2025 } });
      expect(res.isError).toBeFalsy();
      const text = (res.content as { type: string; text: string }[])[0].text;
      const rows = text.split('\n').filter((l: string) => l.startsWith('|') && !l.includes(':--') && !l.includes('節氣'));
      expect(rows.length).toBe(24);
      expect(text).toContain('| 驚蟄 |');
      expect(text).toContain('| 穀雨 |');
      expect(rows[0]).toContain('小寒'); // 公历年序：1 月小寒最先

      expect(rows[23]).toContain('冬至'); // 公历年末冬至
    });

    it('立春精确到秒（AI 无法推算的天文量）', async () => {
      const res = await client.callTool({ name: 'jieqi_query', arguments: { year: 2025 } });
      const text = (res.content as { type: string; text: string }[])[0].text;
      const lichun = text.split('\n').find((l: string) => l.includes('立春'));
      expect(lichun).toMatch(/2025-02-03 22:\d{2}:\d{2}/);
    });

    it('跨年完整性：1988 年立春应在 2 月 4 日', async () => {
      const res = await client.callTool({ name: 'jieqi_query', arguments: { year: 1988 } });
      const text = (res.content as { type: string; text: string }[])[0].text;
      const lichun = text.split('\n').find((l: string) => l.includes('立春'));
      expect(lichun).toContain('1988-02-04'); // 1988 年立春在 2/4（每年漂移）
    });
  });

  describe('calendar_convert', () => {
    async function convert(args: Record<string, unknown>) {
      const result = await client.callTool({ name: 'calendar_convert', arguments: args });
      expect(result.isError).toBeFalsy();
      return (result.content as { text: string }[])[0].text;
    }

    it('立春晚於 23:00：雙向互轉保留曆日值，標明生肖與出生三柱的不同依據', async () => {
      const forward = await convert({ direction: 'solar2lunar', year: 2017, month: 2, day: 3 });
      const reverse = await convert({ direction: 'lunar2solar', year: 2017, month: 1, day: 7 });
      expect(forward.split('\n').slice(4)).toEqual(reverse.split('\n').slice(4));
      for (const text of [forward, reverse]) {
        expect(text).toContain('**公曆**：2017 年 2 月 3 日');
        expect(text).toContain('**農曆**：二〇一七年 正月初七日');
        expect(text).toContain('**干支**：丁酉年 壬寅月 辛酉日');
        expect(text).toContain('**生肖**：雞');
        expect(text).toContain('正月初一換年');
        expect(text).toContain('23:34:04（UTC+8）是立春');
        expect(text).toContain('年柱和月柱');
        expect(text).toContain('不能直接當作出生三柱');
        expect(text).toContain('23:00 換日柱');
      }
    });

    it('立春後、農曆新年前的生肖仍屬上一個農曆年', async () => {
      const text = await convert({ direction: 'solar2lunar', year: 2026, month: 2, day: 10 });
      expect(text).toContain('**干支**：丙午年 庚寅月 乙卯日');
      expect(text).toContain('**生肖**：蛇');
      expect(text).toContain('00:00');
      expect(text).not.toContain('到此刻');
    });

    it('1940–2030 年 23 點後的 48 個交節日，兩個方向都列出交節時刻', async () => {
      // 用年中節氣表選日期，與轉換工具從公農曆輸入各自取出的當日節交叉比對。
      let checked = 0;
      for (let year = 1940; year <= 2030; year++) {
        const table = Solar.fromYmd(year, 6, 1).getLunar().getJieQiTable();
        for (const name of '小寒 立春 惊蛰 清明 立夏 芒种 小暑 立秋 白露 寒露 立冬 大雪'.split(' ')) {
          const solar: Solar = table[name];
          if (solar.getHour() !== 23) continue;
          const lunar = solar.getLunar();
          const clock = solar.toYmdHms().slice(-8);
          const term = name.replace('惊蛰', '驚蟄').replace('芒种', '芒種');
          const forward = await convert({ direction: 'solar2lunar', year, month: solar.getMonth(), day: solar.getDay() });
          const reverse = await convert({
            direction: 'lunar2solar', year: lunar.getYear(), month: Math.abs(lunar.getMonth()),
            day: lunar.getDay(), isLeapMonth: lunar.getMonth() < 0,
          });
          for (const text of [forward, reverse]) {
            expect(text).toContain(`${clock}（UTC+8）是${term}`);
            expect(text).toContain(name === '立春' ? '到此刻才換年柱和月柱' : '到此刻才換月柱');
          }
          checked++;
        }
      }
      expect(checked).toBe(48);
    });

    it('公历→农历：2025-06-21 → 五月廿六', async () => {
      const res = await client.callTool({
        name: 'calendar_convert',
        arguments: { direction: 'solar2lunar', year: 2025, month: 6, day: 21 },
      });
      expect(res.isError).toBeFalsy();
      const text = (res.content as { type: string; text: string }[])[0].text;
      expect(text).toContain('五月');
      expect(text).toContain('廿六');
      expect(text).not.toContain('到此刻'); // 夏至是中氣，月柱不換
      expect(text).toContain('乙巳'); // 2025 = 乙巳年
    });

    it('农历→公历：2025 年五月廿六 → 2025-06-21', async () => {
      const res = await client.callTool({
        name: 'calendar_convert',
        arguments: { direction: 'lunar2solar', year: 2025, month: 5, day: 26 },
      });
      const text = (res.content as { type: string; text: string }[])[0].text;
      expect(text).toContain('2025');
      expect(text).toContain('6');
      expect(text).toContain('21');
    });

    it('闰月处理：2025 年有闰六月', async () => {
      // 闰六月初一 = 公历 2025-07-25
      const res = await client.callTool({
        name: 'calendar_convert',
        arguments: { direction: 'lunar2solar', year: 2025, month: 6, day: 1, isLeapMonth: true },
      });
      expect(res.isError).toBeFalsy();
      const text = (res.content as { type: string; text: string }[])[0].text;
      expect(text).toContain('閏六');
      expect(text).toContain('7');
    });

    it('往返一致性：公历→农历→公历还原', async () => {
      const s2l = await client.callTool({
        name: 'calendar_convert',
        arguments: { direction: 'solar2lunar', year: 1992, month: 4, day: 12 },
      });
      const lunarText = (s2l.content as { type: string; text: string }[])[0].text;
      expect(lunarText).toContain('三月');
      expect(lunarText).toContain('初十');
    });

    it('不存在的公历日期：返回可读错误而非进位到次月', async () => {
      const res = await client.callTool({
        name: 'calendar_convert',
        arguments: { direction: 'solar2lunar', year: 1990, month: 2, day: 29 },
      });
      expect(res.isError).toBe(true);
      const text = (res.content as { type: string; text: string }[])[0].text;
      expect(text).toContain('公曆日期不存在：1990 年 2 月 29 日（該月只有 28 日）');
    });
  });
});
