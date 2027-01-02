import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMingpanServer } from '../src/server';
import { parseGanzhiMonth, parseGanzhiYear } from '../src/tools/schemas';

const birth = { year: 1992, month: 4, day: 12, hour: 7, gender: 'male' };
const client = new Client({ name: 'bazi-query-period', version: '1' });

beforeAll(async () => {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await createMingpanServer().connect(st);
  await client.connect(ct);
});
afterAll(() => client.close());

async function query(name: string, params: Record<string, unknown>, error = false) {
  const result = await client.callTool({ name, arguments: { ...birth, ...params } });
  expect(Boolean(result.isError)).toBe(error);
  return (result.content[0] as { text: string }).text;
}

describe('八字列表的年份與節氣月', () => {
  it.each(['bazi_liuyue', 'bazi_liuri'])('%s：干支重複時列候選，明確選年才排表', async name => {
    const args = name === 'bazi_liuri' ? { ganzhiMonth: '壬寅' } : {};
    const message = await query(name, { ...args, ganzhiYear: '丁未' }, true);
    expect(message).toMatch(/2027（虛歲 36.*2087（虛歲 96.*ganzhiYear/);
    expect(message).not.toContain('1967');
    for (const year of [2027, 2087]) {
      const text = await query(name, { ...args, ganzhiYear: year });
      expect(text).toContain(year + '-02-');
      expect(text).toBe(await query(name, { ...args, ganzhiYear: String(year) }));
    }
  });

  it('公曆今年和明年按 UTC+8 標示，不影響候選範圍', () => {
    const clock = vi.spyOn(Date, 'now');
    try {
      clock.mockReturnValue(Date.parse('2026-12-31T15:59:59Z'));
      expect(() => parseGanzhiYear('丁未', 1900)).toThrow(/1907.*1967.*2027（虛歲 128，公曆明年）.*2087/);
      clock.mockReturnValue(Date.parse('2026-12-31T16:00:00Z'));
      expect(() => parseGanzhiYear('丁未年', 1900)).toThrow(/1907.*1967.*2027（虛歲 128，公曆今年）.*2087/);
    } finally {
      clock.mockRestore();
    }
  });

  it('唯一候選和完整月名都能用，丑月在次年一月', async () => {
    const input = { year: 2030, ganzhiYear: '丁未年', ganzhiMonth: '癸丑月' };
    const text = await query('bazi_liuri', input);
    expect(text).toContain('2088-01-');
    expect(text).toBe(await query('bazi_liuri', { year: 2030, ganzhiYear: 2087, ganzhiMonth: 12 }));
  });

  it('按換算後的出生年校驗，不拿輸入年份當下限', async () => {
    const date = { year: 2000, month: 1, day: 1, hour: 0, timezone: 'Asia/Tokyo' };
    expect(await query('bazi_liuyue', { ...date, ganzhiYear: 1999 })).toContain('1歲');
    await query('bazi_liuyue', { ...date, timezone: 'UTC', ganzhiYear: 1999 }, true);
    await query('bazi_liuri', { year: 1989, month: 12, day: 24, isLunar: true, ganzhiYear: 1989, ganzhiMonth: 1 }, true);
  });

  it('無效年月和反向範圍不退回今年或寅月', async () => {
    for (const ganzhiYear of ['甲丑', '2027x', '2101', '', 1991]) {
      await query('bazi_liuyue', { ganzhiYear }, true);
    }
    await query('bazi_liuyue', { year: 2099, ganzhiYear: '丁未' }, true);
    await query('bazi_liunian', { startYear: 1991, endYear: 1993 }, true);
    await query('bazi_liunian', { startYear: 2027, endYear: 2026 }, true);
    for (const ganzhiMonth of ['丑月', '錯', '0', 13, '壬寅x']) {
      await query('bazi_liuri', { ganzhiYear: 2027, ganzhiMonth }, true);
    }
    expect(await query('bazi_liuri', { ganzhiYear: 2027, ganzhiMonth: '甲寅' }, true)).toContain('壬寅月');
  });

  it('數字字串按本身數值解析，邊界年包含在內', () => {
    expect(parseGanzhiYear('1900', 1900)).toEqual({ year: 1900, ganzhi: '庚子' });
    expect(parseGanzhiYear('2026', 1992)).toEqual({ year: 2026, ganzhi: '丙午' });
    expect(parseGanzhiYear('2100', 1992)).toEqual({ year: 2100, ganzhi: '庚申' });
    expect(parseGanzhiMonth('02', 2027)).toEqual({ month: 2, stem: '癸', branch: '卯' });
  });
});
