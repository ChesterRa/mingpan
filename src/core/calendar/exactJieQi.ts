/**
 * lunar-javascript 原始節氣表中的實值（北京時間，精確到秒）
 *
 * 只取表內、且公曆年相符的節氣：不估算，也不借鄰年的同名節氣。
 * jieqi_query 與八字流月、流日表共用此來源，兩邊的時刻逐秒一致。
 */

import { Lunar, Solar } from 'lunar-javascript';

export interface ExactJieQi {
  /** lunar-javascript 的節氣名（簡體，如「惊蛰」）；顯示前用 normalizeJieQiName */
  name: string;
  solar: Solar;
}

/** 同一版本的曆表結果固定，按年快取；流月表一次要取十二個月的起止 */
const yearCache = new Map<number, readonly ExactJieQi[]>();

/** 某公曆年的二十四節氣，按時間排序（回傳的陣列已凍結，不可修改） */
export function exactJieQiOfYear(year: number): readonly ExactJieQi[] {
  const cached = yearCache.get(year);
  if (cached) return cached;
  // 用冬至所在公历年组织（中国传统节气年从立春起，但 lunar 以公历年组织）
  // JieQi 表以参考日期为轴前后各跨半年；合并年中与年末两个参考点
  // 以确保冬至（12 月下旬）不遗漏
  // JieQi 表的值直接是 Solar 对象；以年中（6月）为主、年末（12月）补冬至
  // 注意不能用 spread 合并——年末表的其它节气是次年的值，会覆盖主表
  const terms: ExactJieQi[] = [];
  const seen = new Set<string>();
  for (const ref of [Lunar.fromYmdHms(year, 6, 1, 12, 0, 0), Lunar.fromYmdHms(year, 12, 15, 12, 0, 0)]) {
    for (const [name, solar] of Object.entries(ref.getJieQiTable())) {
      const s = solar as any;
      if (!seen.has(name) && s && typeof s.getYear === 'function'
          && /^[\u4e00-\u9fa5]+$/.test(name) && s.getYear() === year) {
        terms.push({ name, solar: s });
        seen.add(name);
      }
    }
  }
  // 按时间排序
  terms.sort((a, b) => {
    const sa = a.solar, sb = b.solar;
    return sa.getYear() - sb.getYear()
      || sa.getMonth() - sb.getMonth()
      || sa.getDay() - sb.getDay()
      || sa.getHour() - sb.getHour()
      || sa.getMinute() - sb.getMinute();
  });
  const frozen = Object.freeze(terms);
  yearCache.set(year, frozen);
  return frozen;
}

/**
 * 指定公曆年的某一節氣；原始表沒有就回傳 undefined，由呼叫端報錯。
 * date 以 UTC 欄位保存北京時間的鐘點（讀 UTC 欄位即為 UTC+8 的時刻）。
 */
export function exactJieQi(name: string, year: number): { name: string; date: Date } | undefined {
  const hit = exactJieQiOfYear(year).find(term => term.name === name);
  if (!hit) return undefined;
  const s = hit.solar;
  return {
    name,
    date: new Date(Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), s.getHour(), s.getMinute(), s.getSecond())),
  };
}
