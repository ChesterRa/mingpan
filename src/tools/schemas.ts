/**
 * MCP 工具共享 Schema 與輔助函數
 *
 * 各領域工具模組（bazi/ziwei/liuyao/meihua/daliuren/qimen）復用此處的
 * 字段級 Zod schema 與出生信息歸一化邏輯。
 *
 * 設計說明：
 * - registerTool 的 inputSchema 為 ZodRawShape（字段名 → Zod schema），
 *   因此此處導出字段級 schema 而非 z.object
 * - 時間歸一化（農曆轉公曆、時區換算）統一在入口層完成，
 *   服務層只消費北京時間規範分量
 */

import { z } from 'zod';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server';
import {
  normalizeBirthDateTime,
  detectBeijingDst,
  CHINA_DST_PERIODS,
  type BeijingDstStatus,
  type NormalizedBirthDateTime,
  type WallClock,
} from '../utils/timeNormalization';

// ============================================
// 工具行為標註
// ============================================

/**
 * 全部工具共用的行為標註：只依輸入做本地計算，不寫入任何資料、
 * 不存取外部系統。destructiveHint 在唯讀工具上本無意義，
 * 明寫 false 是因為部分客戶端目錄要求三項都顯式給出。
 */
export const READ_ONLY_TOOL: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

// ============================================
// 共享字段 Schema
// ============================================

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
export const yearField = z.number().int().min(MIN_YEAR).max(MAX_YEAR).describe('公曆年 1900-2100');
export const monthField = z.number().int().min(1).max(12).describe('月 1-12');
export const dayField = z.number().int().min(1).max(31).describe('日 1-31');
export const hourField = z.number().int().min(0).max(23).describe('時 0-23');
export const minuteField = z.number().int().min(0).max(59).optional().default(0).describe('分 0-59，默認 0');
export const genderField = z.enum(['male', 'female']).describe('性別（影響大運順逆）');
export const longitudeField = z.number().min(-180).max(180).optional().describe(
  '八字出生地經度（可選）。提供時，日柱、時柱按出生地真太陽時排算，23:00 換日；年柱、月柱與起運按出生時刻對照節氣，不受經度影響。未提供時，日柱、時柱按北京時間排（帶 timezone 時為換算後的北京時間）。'
);

export const isLunarField = z.boolean().optional().default(false).describe('輸入日期是否為農曆，默認公曆');
export const isLeapMonthField = z.boolean().optional().default(false).describe(
  '農曆輸入時，所給月份是否為閏月（如閏六月傳 month: 6, isLeapMonth: true）。僅在 isLunar 為 true 時使用；該年沒有這個閏月時返回錯誤'
);

export const timezoneField = z.string().optional().describe(
  'IANA 時區名（如 America/New_York）。默認按北京標準時（UTC+8）排盤，不扣夏令時；中國大陸 1986–1991 年夏令時期間記錄的鐘錶時間請傳 Asia/Shanghai。設置後輸入時間按此時區換算為北京時間排盤。農曆輸入不做時區換算，需要換算時請改傳公曆日期'
);

export const utcOffsetField = z.string().optional().describe(
  '僅按公曆時間排盤或起課、提供了 timezone、且當地鐘面在該時區出現兩次（夏令時結束回撥的重複時段）時使用：指明是哪一次的 UTC 偏移，寫作 ±HH:MM（如 "+09:00"、"-04:00"；歷史偏移可含秒，寫作 ±HH:MM:SS），須與該時區在這個鐘面的實際偏移之一相符。平常不需要；不能用它替代 timezone'
);

/** 出生/起卦時間字段（公曆或農曆，含可選時區） */
export const birthTimeFields = {
  year: yearField,
  month: monthField,
  day: dayField,
  hour: hourField,
  minute: minuteField,
  isLunar: isLunarField,
  isLeapMonth: isLeapMonthField,
  timezone: timezoneField,
  utcOffset: utcOffsetField,
};

/** 八字與紫微共用的出生資料 */
export const birthProfileFields = {
  ...birthTimeFields,
  gender: genderField,
};

/** 八字另接受出生地經度 */
export const baseBirthInfoFields = { ...birthProfileFields, longitude: longitudeField };

// ============================================
// 出生信息歸一化
// ============================================

export interface NormalizableBirthInfo {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute?: number;
  isLunar?: boolean;
  isLeapMonth?: boolean;
  timezone?: string;
  utcOffset?: string;
}

export interface NormalizedBirthInfo<T> {
  normalized: T;
  /** 原始輸入是否為農曆 */
  isLunarInput: boolean;
  /** 發生時區換算時的來源時區 */
  sourceTimezone?: string;
  /** 未做時區換算時，北京鐘錶時間落在 1986–1991 年夏令時相關時段的判定（僅供輸出提示） */
  beijingDst?: BeijingDstNoteInput;
}

/** 夏令時提示的輸入：判定結果，加上輸入是否為農曆、農曆輸入時是否傳了（未使用的）timezone */
export type BeijingDstNoteInput = BeijingDstStatus & { isLunarInput?: boolean; timezoneIgnored?: boolean };

/**
 * 歸一化出生信息：農曆→公曆、時區→北京時間
 * 每個工具 handler 開頭調用，得到統一的北京時間分量
 */
export function normalizeBirthInfo<T extends NormalizableBirthInfo>(input: T): NormalizedBirthInfo<T> {
  const normalized = normalizeBirthDateTime({
    year: input.year,
    month: input.month,
    day: input.day,
    hour: input.hour,
    minute: input.minute,
    isLunar: input.isLunar,
    isLeapMonth: input.isLeapMonth,
    timezone: input.timezone,
    utcOffset: input.utcOffset,
  });

  return {
    normalized: {
      ...input,
      year: normalized.year,
      month: normalized.month,
      day: normalized.day,
      hour: normalized.hour,
      minute: normalized.minute,
      isLunar: false, // 歸一化後一律為公曆（北京時間）
      isLeapMonth: false,
      timezone: undefined,
      utcOffset: undefined,
    },
    isLunarInput: normalized.isLunarInput,
    sourceTimezone: normalized.sourceTimezone,
    beijingDst: beijingDstFor(normalized, input.timezone),
  };
}

/**
 * 只有實際做過時區換算才不提示。農曆輸入不做換算：即使傳了 timezone，
 * 鐘錶時間仍按北京標準時排盤，因此照常判定，並記下是否傳過 timezone 供提示寫明未使用
 * （農曆輸入不校驗 timezone，提示只用固定文案，不回顯其值）
 */
function beijingDstFor(normalized: NormalizedBirthDateTime, timezone?: string): BeijingDstNoteInput | undefined {
  if (normalized.sourceTimezone) return undefined;
  const status = detectBeijingDst(normalized);
  if (!status || !normalized.isLunarInput) return status;
  return { ...status, isLunarInput: true, timezoneIgnored: !!timezone };
}

// ============================================
// 結果輔助
// ============================================

import { Logger } from '../shared/logger';
import { nowBeijingParts } from '../utils/wallTime';
import { calculateNominalAge } from '../utils/ageCalculator';

const logger = new Logger('mingpan');

/**
 * 包裝工具回調：成功返回文本結果，異常返回 isError 結果
 * （與協議錯誤區分，便於 LLM 看到可讀的失敗原因並自行修正參數）
 */
export async function textResult(
  toolName: string,
  fn: () => Promise<string> | string
): Promise<CallToolResult> {
  try {
    const text = await fn();
    return { content: [{ type: 'text', text }] };
  } catch (error) {
    logger.error(`Tool ${toolName} failed`, error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: 'text', text: `Error: ${message}` }],
      isError: true,
    };
  }
}

/** 時區換算提示（僅當發生換算時輸出，避免 Agent 對出生時間產生困惑） */
export function timezoneNote(sourceTimezone?: string, isLunarInput?: boolean): string {
  if (!sourceTimezone) return '';
  return `> 注：輸入時間（${sourceTimezone}）已換算為北京時間後排盤。\n\n`;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const formatWallClock = (w: WallClock): string =>
  `${w.year}-${pad2(w.month)}-${pad2(w.day)} ${pad2(w.hour)}:${pad2(w.minute)}`;

/**
 * 命盤工具的時間基準提示（僅當發生時區換算時輸出）。
 * 寫明輸入鐘面、換算後的北京時間，以及本次排盤依哪個時間，
 * 讓讀到結果的人知道換一種基準可能得到不同的日柱、時柱或宮位。
 */
export function chartTimeBasisNote(
  system: 'bazi' | 'ziwei',
  input: { year: number; month: number; day: number; hour: number; minute?: number; longitude?: number },
  beijing: { year: number; month: number; day: number; hour: number; minute?: number },
  sourceTimezone?: string
): string {
  if (!sourceTimezone) return '';
  const clock = (w: { year: number; month: number; day: number; hour: number; minute?: number }): string =>
    formatWallClock({ ...w, minute: w.minute ?? 0 });
  const lead = clock(input) === clock(beijing)
    ? `> 注：輸入 ${clock(input)}（${sourceTimezone}）與北京時間鐘面相同。`
    : `> 注：輸入 ${clock(input)}（${sourceTimezone}）換算為北京時間 ${clock(beijing)}。`;
  if (system === 'ziwei') {
    return `${lead}紫微按北京時間的農曆日期與時辰排盤，不使用出生地經度；不同的時間基準可能改變命宮與星曜。\n\n`;
  }
  if (input.longitude !== undefined) {
    return `${lead}年柱、月柱與起運按出生時刻對照節氣；日柱、時柱按出生地真太陽時排盤。\n\n`;
  }
  return `${lead}本次四柱均按北京時間排盤；不同的時間基準可能改變日柱或時柱。提供出生地 longitude 時，日柱、時柱改按出生地真太陽時。\n\n`;
}
const formatMonthDay = ([month, day]: [number, number]): string => `${pad2(month)}-${pad2(day)}`;

/**
 * 夏令時提示（僅當未做時區換算且北京鐘錶時間落在 1986–1991 年夏令時相關時段時輸出）
 * 排盤仍把輸入視為標準時；提示只給出可直接照做的重排方式（傳時區，而非手改時間），
 * 並說明輸入已是標準時可忽略，避免 Agent 照做後重複扣減。
 * 農曆輸入不做時區換算，重排須改用提示中的公曆日期並設 isLunar: false
 */
export function beijingDstNote(status?: BeijingDstNoteInput): string {
  if (!status) return '';
  const { year } = status.clock;
  const clock = formatWallClock(status.clock);
  // 撥快跳過的鐘面本不存在，不建議換算，只說明未使用所傳的 timezone
  const lead = !status.timezoneIgnored
    ? '> 注：'
    : status.kind === 'skipped'
      ? '> 注：農曆輸入不做時區換算，本次未使用所傳的 timezone。'
      : '> 注：農曆輸入不做時區換算，本次未使用所傳的 timezone，如需換算請改用公曆日期（isLunar: false）。';
  const rerunWith = status.isLunarInput ? `公曆 ${clock}（isLunar: false）` : '同一公曆時間';
  switch (status.kind) {
    case 'dst': {
      const period = CHINA_DST_PERIODS[year];
      return `${lead}公曆 ${clock} 落在 ${year} 年北京夏令時期間（${formatMonthDay(period.start)} 至 ${formatMonthDay(period.end)}，UTC+9），對應北京標準時 ${formatWallClock(status.standard)}。本次將輸入視為標準時（UTC+8）排盤；若此為中國大陸當時的鐘錶時間，請以${rerunWith}加傳 timezone: "Asia/Shanghai" 重新排盤（自動扣除夏令時）；若輸入已是標準時，可忽略本提示。\n\n`;
    }
    case 'repeated':
      return `${lead}公曆 ${clock} 落在 ${year} 年北京夏令時結束日的回撥時段，當日 01:00–01:59 出現兩次。本次按第二次（回撥後的標準時）排盤；若此為中國大陸當時的鐘錶時間且為第一次（夏令時），對應北京標準時 ${formatWallClock(status.standard)}，請以${rerunWith}加傳 timezone: "Etc/GMT-9"（固定 UTC+9）重新排盤。\n\n`;
    case 'skipped':
      return `${lead}公曆 ${clock} 落在 ${year} 年北京夏令時開始日的撥快時段（02:00 直接撥至 03:00）；若此為中國大陸當時的鐘錶時間，當日鐘錶上不存在此時間。本次將輸入視為標準時（UTC+8）排盤；若輸入已是標準時，可忽略本提示，否則請核實輸入時間。\n\n`;
  }
}

// ============================================
// 干支輔助（列表工具用）
// ============================================

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
const MONTH_BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;

/** 由公曆年推年干支（以 1984 甲子年為基準） */
export function getYearStemBranch(year: number): { stem: string; branch: string } {
  const yearDiff = year - 1984;
  return {
    stem: STEMS[((yearDiff % 10) + 10) % 10],
    branch: BRANCHES[((yearDiff % 12) + 12) % 12],
  };
}

/** 干支每六十年重複。時間只用於標註候選，不參與選年。 */
export function parseGanzhiYear(input: string | number, birthYear: number): { year: number; ganzhi: string } {
  const value = typeof input === 'string' ? input.trim().replace(/年$/, '') : input;
  if (typeof value === 'number' || /^\d{4}$/.test(value)) {
    const year = Number(value);
    if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
      throw new Error('ganzhiYear 超出公曆年範圍（1900–2100）');
    }
    if (year < birthYear) throw new Error('ganzhiYear 不能早於換算後的公曆出生年');
    const { stem, branch } = getYearStemBranch(year);
    return { year, ganzhi: stem + branch };
  }

  const matches: number[] = [];
  for (let year = MIN_YEAR; year <= MAX_YEAR; year++) {
    const { stem, branch } = getYearStemBranch(year);
    if (stem + branch === value) matches.push(year);
  }
  if (!matches.length) throw new Error('ganzhiYear 須為四位公曆年或有效的干支年，如 2027 或丁未');
  const candidates = matches.filter(year => year >= birthYear);
  if (!candidates.length) throw new Error('出生年起至 2100 年間沒有這個干支年');
  if (candidates.length > 1) {
    const current = nowBeijingParts().year;
    const choices = candidates.map(year => {
      const label = year === current ? '，公曆今年' : year === current + 1 ? '，公曆明年' : '';
      return `${year}（虛歲 ${calculateNominalAge(birthYear, year)}${label}）`;
    });
    throw new Error(`${value}年對應多個年份：${choices.join('、')}。請以四位公曆年指定 ganzhiYear。今年與明年按北京時間（UTC+8）標示。`);
  }
  return { year: candidates[0], ganzhi: value };
}

/** 序數從寅月起算；干支月須同時符合查詢年的月干與月支。 */
export function parseGanzhiMonth(input: string | number, year: number) {
  const value = typeof input === 'string' ? input.trim() : input;
  const numeric = typeof value === 'number' || /^\d{1,2}$/.test(value);
  const label = numeric ? '' : value.replace(/月$/, '');
  const month = numeric ? Number(value) : MONTH_BRANCHES.findIndex(branch => branch === label[1]) + 1;
  if (!Number.isInteger(month) || month < 1 || month > 12 || (!numeric && label.length !== 2)) {
    throw new Error('ganzhiMonth 須為節氣月序數 1–12（1 為寅月）或完整的干支月');
  }
  const { stem, branch } = getMonthStemBranch(year, month);
  if (!numeric && label !== stem + branch) {
    throw new Error(`ganzhiMonth 與年份不符：${year} 年的${branch}月是${stem}${branch}月（第 ${month} 月）`);
  }
  return { month, stem, branch };
}

/** 五虎遁年起月：由公曆年與月序（1=寅月）推月干支 */
export function getMonthStemBranch(year: number, monthNum: number): { stem: string; branch: string } {
  const branch = MONTH_BRANCHES[(monthNum - 1) % 12];
  const { stem: yearStem } = getYearStemBranch(year);
  const firstMonthStemMap: Record<number, number> = {
    0: 2, 1: 4, 2: 6, 3: 8, 4: 0, 5: 2, 6: 4, 7: 6, 8: 8, 9: 0,
  };
  const monthStemIndex = (firstMonthStemMap[STEMS.indexOf(yearStem as (typeof STEMS)[number])] + monthNum - 1) % 10;
  return { stem: STEMS[monthStemIndex], branch };
}
