/**
 * 八字節氣月的起止：流月表與流日表共用
 *
 * 第 n 個節氣月（1 = 寅月）從本月的「節」起，到下一個「節」止（含起點、不含終點）。
 * 兩個節都按應屬的公曆年取原始節氣表的實值：丑月的起點小寒在次年一月，
 * 子月與丑月的終點（小寒、立春）也在次年。缺任何一個就報錯，不估算、不借鄰年。
 */

import { exactJieQi } from '../../../core/calendar/exactJieQi';
import { normalizeJieQiName } from '../../daliuren/data/constants';
import type { JieInstant } from '../types';

/** 各節氣月的起始節（lunar-javascript 名稱），寅月起 */
const JIE_MONTH_STARTS = ['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'] as const;

export function jieMonthBoundary(ganzhiYear: number, month: number): { start: JieInstant; end: JieInstant } {
  const index = month - 1;
  const startName = JIE_MONTH_STARTS[index];
  const endName = JIE_MONTH_STARTS[(index + 1) % 12];
  const startYear = index === 11 ? ganzhiYear + 1 : ganzhiYear;
  const endYear = index >= 10 ? ganzhiYear + 1 : ganzhiYear;

  const start = exactJieQi(startName, startYear);
  const end = exactJieQi(endName, endYear);
  const missing = !start ? [startYear, startName] as const : !end ? [endYear, endName] as const : undefined;
  if (missing) {
    throw new Error(`缺少 ${missing[0]} 年${normalizeJieQiName(missing[1])}的節氣資料，無法排出第 ${month} 個節氣月`);
  }
  if (end!.date.getTime() <= start!.date.getTime()) {
    throw new Error(`第 ${month} 個節氣月的節氣資料有誤：終點不晚於起點`);
  }
  return { start: start!, end: end! };
}
