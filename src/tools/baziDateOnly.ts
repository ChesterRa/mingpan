/**
 * 只有出生日期、沒有時辰時的條件盤
 *
 * 一天之內，年柱、月柱、日柱可能不只一組：本倉 23:00 起換日柱；
 * 當天若有「節」（立春、驚蟄…，不含中氣），節前節後月柱不同，立春前後年柱也不同。
 * 這裡把當天按這些分界切成幾段，每段各排一次，只列真的成立的整組三柱，
 * 不把兩種年月和兩種日柱拆開讓人自由組合。時柱與任何依賴時辰的項目都不排。
 */

import { Solar } from 'lunar-javascript';
import type { BaziService } from '../services/bazi/BaziService';
import { normalizeJieQiName } from '../services/daliuren/data/constants';
import { CHINA_DST_PERIODS } from '../utils/timeNormalization';

export interface DateOnlySegment {
  /** 本段起點，北京標準時當日的秒數 */
  fromSeconds: number;
  /** 起點恰為某個節時，該節的名稱 */
  term?: string;
  /** 本段不足一分鐘、不含任何整分時刻（帶時辰的分鐘級查詢到不了） */
  subMinute?: boolean;
  year: string;
  month: string;
  day: string;
}

const DAY_CHANGE_SECONDS = 23 * 3600;

/** 當天落在北京標準時這一日內的「節」及其秒數（一天最多一個） */
function jieOnDate(year: number, month: number, day: number): { name: string; seconds: number } | undefined {
  // 注意入口：這裡的年月日是公曆，須由 Solar 轉成 Lunar 再查節氣
  const noon = Solar.fromYmdHms(year, month, day, 12, 0, 0).getLunar();
  for (const jie of [noon.getPrevJie(), noon.getNextJie()]) {
    if (!jie) continue;
    const solar = jie.getSolar();
    if (solar && solar.getYear() === year && solar.getMonth() === month && solar.getDay() === day) {
      return {
        name: normalizeJieQiName(jie.getName()),
        seconds: solar.getHour() * 3600 + solar.getMinute() * 60 + solar.getSecond(),
      };
    }
  }
  return undefined;
}

/**
 * 列出這一天（北京標準時 00:00–23:59:59）內各段成立的年柱、月柱、日柱。
 * 每段用段內第一個整分鐘交給同一個排盤核心，所得與帶時辰查詢逐字相同。
 */
export async function baziDateOnlySegments(
  service: BaziService,
  year: number,
  month: number,
  day: number
): Promise<DateOnlySegment[]> {
  const jie = jieOnDate(year, month, day);
  const cuts = new Map<number, string | undefined>([[0, undefined], [DAY_CHANGE_SECONDS, undefined]]);
  if (jie) cuts.set(jie.seconds, jie.name);
  const starts = [...cuts.keys()].sort((a, b) => a - b);

  const segments: DateOnlySegment[] = [];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i];
    const until = starts[i + 1] ?? 24 * 3600;
    // 核心按整分鐘取時刻：起點帶秒時，段內第一個整分鐘是下一分鐘
    const probe = Math.ceil(from / 60) * 60;
    let next: DateOnlySegment;
    if (probe < until) {
      const result = await service.calculate({
        year, month, day,
        hour: Math.floor(probe / 3600),
        minute: Math.floor((probe % 3600) / 60),
        options: { chartOnly: true, includeEnhanced: false, includeTraditional: false },
      });
      const pillar = (p: { stem: string; branch: string }): string => `${p.stem}${p.branch}`;
      next = {
        fromSeconds: from,
        term: cuts.get(from),
        year: pillar(result.chart.year),
        month: pillar(result.chart.month),
        day: pillar(result.chart.day),
      };
    } else {
      // 節落在整分鐘之間、到下一個分界不足一分鐘（如 1964-09-07 白露 22:59:26 至 23:00）：
      // 這一段真的存在，但分鐘級輸入到不了，改用同一曆法庫按秒取年月日三柱
      const lunar = Solar.fromYmdHms(
        year, month, day,
        Math.floor(from / 3600), Math.floor((from % 3600) / 60), from % 60
      ).getLunar();
      next = {
        fromSeconds: from,
        term: cuts.get(from),
        subMinute: true,
        year: lunar.getYearInGanZhiExact(),
        month: lunar.getMonthInGanZhiExact(),
        day: lunar.getDayInGanZhiExact(),
      };
    }
    const prev = segments[segments.length - 1];
    if (prev && prev.year === next.year && prev.month === next.month && prev.day === next.day) continue;
    segments.push(next);
  }
  return segments;
}

const two = (n: number): string => String(n).padStart(2, '0');

function clockLabel(seconds: number): string {
  const base = `${two(Math.floor(seconds / 3600))}:${two(Math.floor((seconds % 3600) / 60))}`;
  return seconds % 60 === 0 ? base : `${base}:${two(seconds % 60)}`;
}

/** 條件盤的文字輸出 */
export function renderBaziDateOnlyText(params: {
  year: number;
  month: number;
  day: number;
  gender?: 'male' | 'female';
  lunarInput?: string;
  segments: DateOnlySegment[];
}): string {
  const { year, month, day, gender, lunarInput, segments } = params;
  const lines: string[] = [];
  lines.push('=== 命主資料 ===');
  if (gender) lines.push(`性別：${gender === 'male' ? '男' : '女'}`);
  lines.push(`公曆：${year}-${two(month)}-${two(day)}（時辰未提供）`);
  if (lunarInput) lines.push(`農曆輸入：${lunarInput}`);
  lines.push('');
  lines.push('=== 條件盤（時辰未提供） ===');
  lines.push('未提供出生時辰。以下按北京標準時列出這一天之內各時段成立的年柱、月柱、日柱。各行是可能的情況，不表示第一行最可能；每行的三柱須一起讀，不可跨行組合。');
  for (const segment of segments) {
    const start = segment.term
      ? `${clockLabel(segment.fromSeconds)}（${segment.term}）起`
      : `${clockLabel(segment.fromSeconds)} 起`;
    const short = segment.subMinute ? '（本段不足一分鐘，不含整分時刻）' : '';
    lines.push(`- ${start}：年柱 ${segment.year}　月柱 ${segment.month}　日柱 ${segment.day}${short}`);
  }
  lines.push('');
  lines.push('本次只列年柱、月柱、日柱，不列時柱、十神、藏干、十二長生、命宮、胎元、旬空。');
  lines.push('各時段以所列時刻為起點，至下一行的時刻之前；最後一行至當日 23:59:59。本工具 23:00 起換日柱。');

  const dst = CHINA_DST_PERIODS[year];
  if (dst) {
    const key = month * 100 + day;
    const start = dst.start[0] * 100 + dst.start[1];
    const end = dst.end[0] * 100 + dst.end[1];
    const lead = '以上按標準時列出；若所給日期是當時鐘錶上的日期，';
    // 鐘錶日期對應的標準時：開始日是 00:00–22:59:59，期間內是前一日 23:00 至本日 22:59:59，
    // 結束日是前一日 23:00 至本日 23:59:59（02:00 回撥後鐘面即標準時）
    const lateRows = '本日 23:00 起的各行屬於鐘面次日 00:00 之後，不在這個鐘錶日期內';
    // 前一日 23:00 之後本身也可能交節（如 1987-07-07 23:38:39 小暑），只傳 hour: 23 會漏掉後一段
    const earlyClock = '鐘面 00:00–00:59 出生者按標準時屬前一日 23:00 之後，請另查前一個公曆日的條件盤（仍不填時辰），讀取 23:00 起的所有時段';
    if (key === start) {
      // 開始日 02:00 才撥快，00:00–01:59 仍是標準時，不涉及前一日
      lines.push(`注意：此日期是 ${year} 年北京夏令時開始日。${lead}當日鐘錶 02:00 直接撥至 03:00，03:00 起的鐘面比標準時快一小時：${lateRows}。`);
    } else if (key > start && key < end) {
      lines.push(`注意：此日期在 ${year} 年北京夏令時期間。${lead}鐘面比標準時快一小時：${lateRows}；${earlyClock}。`);
    } else if (key === end) {
      lines.push(`注意：此日期是 ${year} 年北京夏令時結束日。${lead}${earlyClock}；當日鐘錶 01:00–01:59 出現兩次。`);
    }
  }
  return lines.join('\n');
}
