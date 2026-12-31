import { describe, expect, it } from 'vitest';
import { formatUtcOffset, resolveLocalTime } from '../src/utils/timeNormalization';

const offsets = (wall: Parameters<typeof resolveLocalTime>[0], zone: string) =>
  resolveLocalTime(wall, zone).map(c => c.offset);
const iso = (wall: Parameters<typeof resolveLocalTime>[0], zone: string) =>
  resolveLocalTime(wall, zone).map(c => new Date(c.utcMs).toISOString());

describe('當地鐘面對應的時刻：零個、一個或兩個', () => {
  it('平常時刻只有一個', () => {
    expect(offsets({ year: 1992, month: 6, day: 15, hour: 20 }, 'America/New_York')).toEqual(['-04:00']);
    expect(iso({ year: 1992, month: 6, day: 15, hour: 20 }, 'America/New_York')).toEqual(['1992-06-16T00:00:00.000Z']);
    expect(offsets({ year: 1992, month: 1, day: 15, hour: 20 }, 'America/New_York')).toEqual(['-05:00']);
    expect(offsets({ year: 2024, month: 7, day: 1, hour: 12 }, 'Asia/Shanghai')).toEqual(['+08:00']);
  });

  it('撥快跳過的鐘面不存在', () => {
    expect(resolveLocalTime({ year: 2024, month: 3, day: 10, hour: 2, minute: 30 }, 'America/New_York')).toEqual([]);
    expect(resolveLocalTime({ year: 1988, month: 4, day: 17, hour: 2, minute: 30 }, 'Asia/Shanghai')).toEqual([]);
    // 邊界：跳過的是 02:00–02:59，前後一分鐘都存在
    expect(offsets({ year: 2024, month: 3, day: 10, hour: 1, minute: 59 }, 'America/New_York')).toEqual(['-05:00']);
    expect(offsets({ year: 2024, month: 3, day: 10, hour: 3, minute: 0 }, 'America/New_York')).toEqual(['-04:00']);
  });

  it('回撥重複的鐘面有兩個，早的在前', () => {
    expect(offsets({ year: 2024, month: 11, day: 3, hour: 1, minute: 30 }, 'America/New_York')).toEqual(['-04:00', '-05:00']);
    expect(iso({ year: 2024, month: 11, day: 3, hour: 1, minute: 30 }, 'America/New_York')).toEqual([
      '2024-11-03T05:30:00.000Z',
      '2024-11-03T06:30:00.000Z',
    ]);
    expect(offsets({ year: 1988, month: 9, day: 11, hour: 1, minute: 30 }, 'Asia/Shanghai')).toEqual(['+09:00', '+08:00']);
    // 邊界：重複的是 01:00–01:59
    expect(offsets({ year: 2024, month: 11, day: 3, hour: 0, minute: 59 }, 'America/New_York')).toEqual(['-04:00']);
    expect(offsets({ year: 2024, month: 11, day: 3, hour: 2, minute: 0 }, 'America/New_York')).toEqual(['-05:00']);
  });

  it('半小時的夏令時：豪勳爵島', () => {
    expect(offsets({ year: 2024, month: 4, day: 7, hour: 1, minute: 45 }, 'Australia/Lord_Howe')).toEqual(['+11:00', '+10:30']);
    expect(resolveLocalTime({ year: 2024, month: 10, day: 6, hour: 2, minute: 15 }, 'Australia/Lord_Howe')).toEqual([]);
  });

  it('整日跳過：阿皮亞 2011-12-30 不存在', () => {
    expect(resolveLocalTime({ year: 2011, month: 12, day: 30, hour: 12 }, 'Pacific/Apia')).toEqual([]);
    expect(offsets({ year: 2011, month: 12, day: 29, hour: 12 }, 'Pacific/Apia')).toHaveLength(1);
    expect(offsets({ year: 2011, month: 12, day: 31, hour: 12 }, 'Pacific/Apia')).toHaveLength(1);
  });

  it('偏移的寫法：東正西負，非整分時帶秒', () => {
    expect(formatUtcOffset(0)).toBe('+00:00');
    expect(formatUtcOffset(8 * 3600)).toBe('+08:00');
    expect(formatUtcOffset(-(3 * 3600 + 30 * 60))).toBe('-03:30');
    expect(formatUtcOffset(8 * 3600 + 5 * 60 + 43)).toBe('+08:05:43');
  });

  it('時區名無效時報錯', () => {
    expect(() => resolveLocalTime({ year: 2024, month: 1, day: 1, hour: 0 }, 'Mars/Olympus')).toThrow('無效的時區標識');
  });
});
