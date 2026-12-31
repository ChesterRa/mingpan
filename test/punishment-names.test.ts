/** 三刑的名稱照《三命通會·論三刑》：寅巳申無恩、丑戌未恃勢、子卯無禮。 */
import { describe, expect, it } from 'vitest';
import { RelationsAnalyzer } from '../src/services/bazi/analyzers/RelationsAnalyzer';

function names(branches: string): string[] {
  const [year, month, day, hour] = [...branches].map(branch => ({ stem: '甲', branch }));
  const { threePunishments } = RelationsAnalyzer.analyze({ year, month, day, hour } as never);
  return threePunishments.map(({ description }) => description).filter(text => !text.includes('自刑')).sort();
}

describe('三刑名稱', () => {
  it.each([
    ['子卯丑丑', ['子卯無禮之刑']],
    ['寅巳申子', ['寅巳無恩之刑', '巳申無恩之刑', '申寅無恩之刑']],
    ['丑戌未子', ['丑戌恃勢之刑', '戌未恃勢之刑', '未丑恃勢之刑']],
  ])('%s', (branches, expected) => {
    expect(names(branches)).toEqual([...expected].sort());
  });
});
