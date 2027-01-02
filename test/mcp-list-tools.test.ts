/**
 * 列表工具输出契约测试（MCP 协议层）
 *
 * 背景：bazi_dayun/liunian/liuyue/liuri 与 ziwei_daxian/xiaoxian/liunian/liuyue/liuri
 * 为 v0.1.0 继承代码，此前只有计算器级测试、从无输出级验证。
 * 本组测试兑现「每个工具必须有输出契约测试」的纪律（AGENTS.md）。
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { ZiweiService } from '../src/services/ziwei/ZiweiService';
import { astro } from 'iztro';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { createMingpanServer } from '../src/server';

const BIRTH = { year: 1992, month: 4, day: 12, hour: 7, gender: 'male' as const };

describe('列表工具输出契约（MCP 层）', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMingpanServer();
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: 'list-contract-test', version: '0' });
    await client.connect(ct);
  });

  afterAll(async () => {
    await client.close();
  });

  async function call(name: string, args: Record<string, unknown>): Promise<string> {
    const res = await client.callTool({ name, arguments: args });
    expect(res.isError, `${name} 不应报错`).toBeFalsy();
    const text = (res.content as { type: string; text: string }[])[0].text;
    expect(text.length, `${name} 输出不应为空`).toBeGreaterThan(200);
    return text;
  }

  // ============= 八字列表 =============

  it('bazi_dayun：大运表（含起运信息与逐运干支）', async () => {
    const t = await call('bazi_dayun', BIRTH);
    expect(t).toContain('大運');
    expect(t).toContain('起運');
    expect(t).toMatch(/大運干支|序號/);
    expect(t).toMatch(/9-18歲|乙巳/); // 9 岁起运、首运乙巳（金样本已知）
  });

  it('bazi_liunian：流年表（含干支年与虚岁）', async () => {
    const t = await call('bazi_liunian', { ...BIRTH, startYear: 2024, endYear: 2026 });
    expect(t).toContain('2024');
    expect(t).toContain('甲辰'); // 2024 年干支
    expect(t).toContain('丙午'); // 2026 年干支
    expect(t).toContain('歲');
  });

  it('bazi_liuyue：流月表（12 个节气月，寅月起）', async () => {
    const t = await call('bazi_liuyue', { ...BIRTH, ganzhiYear: 2025 });
    expect(t).toContain('立春');
    expect(t).toContain('戊寅'); // 乙巳年正月戊寅（五虎遁：乙庚之岁戊为头）
    expect(t).toContain('己丑'); // 腊月己丑（跨公历年）
    // 12 个月完整性
    const monthCount = (t.match(/月/g) || []).length;
    expect(monthCount).toBeGreaterThanOrEqual(12);
  });

  it('bazi_liuri：流日表（含干支日与上下文）', async () => {
    const t = await call('bazi_liuri', { ...BIRTH, ganzhiYear: 2025, ganzhiMonth: 1 });
    expect(t).toContain('2025');
    expect(t).toMatch(/日/);
  });

  // ============= 紫微列表 =============

  it('tools/list：只有八字工具聲明出生地經度', async () => {
    const { tools } = await client.listTools();
    const longitudeTools = tools
      .filter(tool => Object.hasOwn(tool.inputSchema.properties ?? {}, 'longitude'))
      .map(tool => tool.name)
      .sort();
    expect(longitudeTools).toEqual(['bazi_basic', 'bazi_dayun', 'bazi_liunian', 'bazi_liuri', 'bazi_liuyue']);
  });

  it.each([
    ['ziwei_basic', {}],
    ['ziwei_daxian', {}],
    ['ziwei_xiaoxian', { startAge: 2, endAge: 3 }],
    ['ziwei_liunian', { startYear: 2025, endYear: 2026 }],
    ['ziwei_liuyue', { lunarYear: 2025 }],
    ['ziwei_liuri', { lunarYear: 2025, lunarMonth: 1 }],
  ] as const)('%s：舊客戶端附帶經度時輸出相同', async (name, options) => {
    const args = { ...BIRTH, ...options };
    expect(await call(name, { ...args, longitude: 105 })).toBe(await call(name, args));
  });

  it.each([
    [{ year: 2001, month: 3, day: 15, hour: 10, minute: 20 }, '太陰(旺)'],
    [{ year: 2023, month: 3, day: 22, hour: 0 }, '七殺(旺)'],
    [{ year: 2020, month: 9, day: 6, hour: 13 }, '太陽(平)'],
  ] as const)('ziwei_basic：在酉宮套用修正後的亮度 %j %s', async (birth, star) => {
    const text = await call('ziwei_basic', { ...birth, gender: 'male' });
    const youPalace = text.split('\n').find(line => /^.酉 本命/u.test(line));
    expect(youPalace).toContain(star);
  });

  it('不再要求姓名，舊客戶端送來的姓名不影響結果', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) expect(tool.inputSchema.properties, tool.name).not.toHaveProperty('name');
    for (const name of ['bazi_basic', 'ziwei_basic']) {
      expect(await call(name, { ...BIRTH, name: 'SampleLabel' })).toBe(await call(name, BIRTH));
    }
  });

  it.each([[2026, '丙午'], [2027, '丁未']] as const)('ziwei_basic：%i 年與單年列表逐欄相同', async (targetYear, ganzhi) => {
    const natal = await call('ziwei_basic', BIRTH);
    const combined = await call('ziwei_basic', { ...BIRTH, targetYear });
    const list = await call('ziwei_liunian', { ...BIRTH, startYear: targetYear, endYear: targetYear });
    expect(natal).not.toContain('流年資訊');
    expect(combined.startsWith(natal)).toBe(true);
    expect(combined).toContain(`${targetYear}年 | ${ganzhi}年`);
    const annual = (s: string) => s.split('=== 流年資訊 ===')[1].split('\n')
      .filter(line => !line.startsWith('本命四化') && line);
    expect(annual(combined)).toEqual(annual(list));
    expect(combined.match(/本命四化/g)).toHaveLength(1);
    expect(combined.match(/命主資料/g)).toHaveLength(1);
  });

  it.each([[true, true], [false, true], [true, false], [false, false]])(
    'ziwei_basic：大限 %s、四化 %s 分別控制本命與流年', async (includeDecades, includeMutagen) => {
      const text = await call('ziwei_basic', { ...BIRTH, targetYear: 2027, includeDecades, includeMutagen });
      const [chart, table] = text.split('=== 流年資訊 ===');
      expect(chart).toContain('十二宮位');
      expect(chart.includes('（3-12歲）')).toBe(includeDecades);
      expect(chart.includes('本命四化')).toBe(includeMutagen);
      expect(table.includes('所屬大限')).toBe(includeDecades);
      expect(table.includes('流年四化')).toBe(includeMutagen);
      expect(table.includes('大限四化')).toBe(includeDecades && includeMutagen);
      const row = table.split('\n').find(line => line.startsWith('2027年'))!;
      expect(row.includes('祿太陰')).toBe(includeMutagen);
      expect(row.includes('33-42歲')).toBe(includeDecades);
      for (const line of table.split('\n').filter(line => line.includes('|'))) {
        expect(line.split('|')).toHaveLength(5 + Number(includeDecades) + Number(includeMutagen));
      }
    });

  it('ziwei_basic：簡版仍列指定的流年', async () => {
    const text = await call('ziwei_basic', { ...BIRTH, detail: 'simple', targetYear: 2027 });
    expect(text).not.toContain('十二宮位');
    expect(text).toContain('2027年 | 丁未年');
  });

  it.each([1899, 2101, 2027.5, 1991])('ziwei_basic：拒絕無效或早於出生的年份 %s', async targetYear => {
    const res = await client.callTool({ name: 'ziwei_basic', arguments: { ...BIRTH, targetYear } });
    expect(res.isError).toBe(true);
  });

  describe('紫微虛歲從命盤農曆年起算', () => {
    const jan = { year: 1990, month: 1, day: 20, hour: 3, minute: 10, gender: 'male' };
    const raw = astro.bySolar('1990-01-20', 2, '男', false, 'zh-TW');

    it('北京時間正月初一零點更新當年與大限，指定流年不隨時鐘變動', async () => {
      const service = new ZiweiService();
      const clock = vi.spyOn(Date, 'now');
      try {
        const minor = () => call('ziwei_xiaoxian', { ...jan, startAge: 5, endAge: 6 });
        const month = () => call('ziwei_liuyue', { ...jan, lunarYear: 1994 });
        clock.mockReturnValue(Date.parse('1994-02-09T15:59:59Z'));
        expect(service.calculate({ ...jan, gender: 'male' }).yearlyInfo).toMatchObject({ year: 1993, age: 5 });
        expect(service.calculateHoroscope('1994-02-09').yearly.earthlyBranch).toBe('酉');
        expect(await minor()).toContain('當前大限：童限（1-5歲）');
        const before = await month();
        clock.mockReturnValue(Date.parse('1994-02-09T16:00:00Z'));
        expect(service.calculate({ ...jan, gender: 'male' }).yearlyInfo).toMatchObject({ year: 1994, age: 6 });
        expect(await minor()).toContain('當前大限：命宮限（6-15歲）');
        expect(await month()).toBe(before);
      } finally {
        clock.mockRestore();
      }
    });

    it('公曆生日不變，流年、大限、小限跨同一個交界', async () => {
      const list = await call('ziwei_liunian', { ...jan, startYear: 1989, endYear: 1994 });
      expect(list).toContain('公曆：1990-01-20 03:10:00');
      expect(list).toContain('1989年 | 己巳年 | 1歲');
      expect(list).toMatch(/1993年 .+5歲.+童限（1-5歲）/);
      expect(list).toMatch(/1994年 .+6歲.+命宮（6-15歲）/);
      expect(list).not.toContain('童限限');
      const natal = await call('ziwei_basic', { ...jan, targetYear: 1989 });
      expect(natal).toContain('1989年 | 己巳年 | 1歲');
      expect(await call('ziwei_daxian', jan)).toMatch(/6-15歲 +\| 1994-2003/);
      const minor = await call('ziwei_xiaoxian', { ...jan, startAge: 5, endAge: 6 });
      expect(minor).toMatch(/5歲 +\| 1993年/);
      expect(minor).toMatch(/6歲 +\| 1994年/);
    });

    it.each(['ziwei_liuyue', 'ziwei_liuri'])('%s：查詢年決定年齡、大限與四化', async name => {
      for (const lunarYear of [1993, 1994]) {
        const date = raw.horoscope(`${lunarYear}-06-01`);
        const result = await call(name, { ...jan, lunarYear, ...(name === 'ziwei_liuri' ? { lunarMonth: 1 } : {}) });
        for (const label of ['當前小限', '當前流年']) {
          const line = result.split('\n').find(line => line.startsWith(label));
          expect(line).toContain(`（${date.age.nominalAge}歲）`);
        }
        expect(result).toContain(lunarYear === 1993 ? '當前大限：童限（1-5歲）' : '當前大限：命宮限（6-15歲）');
        expect(result).not.toContain('童限限');
        if (lunarYear === 1994) {
          expect(result).toContain('流年四化：化祿-廉貞 化權-破軍 化科-武曲 化忌-太陽');
          expect(result).toContain('大限四化：化祿-天機 化權-天梁 化科-紫微 化忌-太陰');
        }
      }
    });

    it.each([
      [{ year: 1989, month: 12, day: 24, isLunar: true }, 6],
      [{ day: 26, hour: 22 }, 6],
      [{ day: 26, hour: 23 }, 5],
      [{ day: 27, hour: 0 }, 5],
      [{ day: 26, hour: 14, timezone: 'America/Los_Angeles' }, 5],
    ] as const)('按換算後的命盤定年 %j', async (input, age) => {
      const result = await call('ziwei_basic', { ...jan, ...input, targetYear: 1994 });
      expect(result).toContain(`1994年 | 甲戌年 | ${age}歲`);
      expect(result.includes('生日欄仍列除夕')).toBe(input.day === 26 && 'hour' in input && input.hour === 23);
    });

    it.each([
      ['ziwei_basic', { targetYear: 1988 }],
      ['ziwei_liunian', { startYear: 1988, endYear: 1990 }],
      ['ziwei_liunian', { startYear: 1990, endYear: 1989 }],
      ['ziwei_liuyue', { lunarYear: 1988 }],
      ['ziwei_liuri', { lunarYear: 1988, lunarMonth: 1 }],
    ] as const)('%s 不輸出出生前或反向範圍 %j', async (name, query) => {
      const result = await client.callTool({ name, arguments: { ...jan, ...query } });
      expect(result.isError).toBe(true);
    });
  });

  it('ziwei_daxian：大限表（木三局 3 岁起，命宫始）', async () => {
    const t = await call('ziwei_daxian', BIRTH);
    expect(t).toContain('3-12'); // 木三局首限 3-12 岁（金样本已知）
    expect(t).toContain('12');
  });

  it('ziwei_xiaoxian：小限表（年龄区间）', async () => {
    const t = await call('ziwei_xiaoxian', { ...BIRTH, startAge: 30, endAge: 35 });
    expect(t).toContain('30');
    expect(t).toContain('35');
    expect(t).toMatch(/宮|宫/);
  });

  it('ziwei_liunian：流年表（含流年宫位）', async () => {
    const t = await call('ziwei_liunian', { ...BIRTH, startYear: 2024, endYear: 2026 });
    expect(t).toContain('甲辰');
    expect(t).toMatch(/流年|宮/);
  });

  it('ziwei_liuyue：流月表（农历月）', async () => {
    const t = await call('ziwei_liuyue', { ...BIRTH, lunarYear: 2025 });
    expect(t).toContain('正月');
    expect(t).toContain('臘月') || expect(t).toContain('腊月');
  });

  it('ziwei_liuri：流日表（农历日与干支日）', async () => {
    const t = await call('ziwei_liuri', { ...BIRTH, lunarYear: 2025, lunarMonth: 1 });
    expect(t).toContain('初一');
    expect(t).toContain('2025');
  });

  // ============= 跨工具确定性 =============

  it('流月工具确定性：同一输入两次调用输出一致', async () => {
    const a = await call('bazi_liuyue', { ...BIRTH, ganzhiYear: 2025 });
    const b = await call('bazi_liuyue', { ...BIRTH, ganzhiYear: 2025 });
    expect(a).toBe(b);
  });
});
