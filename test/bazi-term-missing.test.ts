/**
 * 原始節氣表缺項時，八字流月、流日表報錯，不拿估算值冒充精確時刻
 *
 * 模擬原始表少了 2027 年驚蟄：用到它的月份（丁未年寅月的終點、卯月的起點）報錯，
 * 用不到它的月份照常排出。舊做法會補上估算值，且隨宿主時區不同、仍標 UTC+8。
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMingpanServer } from '../src/server';

vi.mock('../src/core/calendar/exactJieQi', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/core/calendar/exactJieQi')>();
  return {
    ...actual,
    exactJieQi: (name: string, year: number) => (name === '惊蛰' && year === 2027 ? undefined : actual.exactJieQi(name, year)),
  };
});

const BIRTH = { year: 1992, month: 4, day: 12, hour: 7, gender: 'male' as const };

describe('原始節氣表缺項', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMingpanServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'term-missing-test', version: '0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: { ...BIRTH, ...args } });
    return { isError: Boolean(result.isError), text: (result.content as Array<{ type: string; text: string }>)[0].text };
  };

  it('流月表整年報錯，指出缺哪一年的哪個節', async () => {
    const { isError, text } = await call('bazi_liuyue', { ganzhiYear: 2027 });
    expect(isError).toBe(true);
    expect(text).toContain('缺少 2027 年驚蟄的節氣資料，無法排出第 1 個節氣月');
  });

  it('流日表：用到驚蟄的寅月、卯月報錯，辰月照常', async () => {
    for (const month of [1, 2]) {
      const { isError, text } = await call('bazi_liuri', { ganzhiYear: 2027, ganzhiMonth: month });
      expect(isError).toBe(true);
      expect(text).toContain(`缺少 2027 年驚蟄的節氣資料，無法排出第 ${month} 個節氣月`);
    }
    const chen = await call('bazi_liuri', { ganzhiYear: 2027, ganzhiMonth: 3 });
    expect(chen.isError).toBe(false);
    expect(chen.text).toMatch(/2027-04-05 \| \S\S日（\d{2}:\d{2}:\d{2} 清明起屬本月）/);
  });

  it('用不到 2027 年驚蟄的年份照常排出', async () => {
    const { isError, text } = await call('bazi_liuyue', { ganzhiYear: 2026 });
    expect(isError).toBe(false);
    expect(text).toContain('2027-01-05 22:09:58 ~ 2027-02-04 09:46:18');
  });
});
