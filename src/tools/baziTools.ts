/**
 * 八字命理 MCP 工具
 *
 * 工具列表：
 * - bazi_basic      基礎排盤（四柱、藏干、十神、五行力量）
 * - bazi_dayun      大運列表
 * - bazi_liunian    流年列表
 * - bazi_liuyue     流月列表（節氣月）
 * - bazi_liuri      流日列表
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { BaziService } from '../services/bazi/BaziService';
import { LiuNianCalculator } from '../services/bazi/calculators/LiuNianCalculator';
import { DaYunCalculator } from '../services/bazi/calculators/DaYunCalculator';
import { LuckCycleCalculator } from '../services/bazi/calculators/LuckCycleCalculator';
import { LiuYueCalculator } from '../services/bazi/calculators/LiuYueCalculator';
import { LiuRiCalculator } from '../services/bazi/calculators/LiuRiCalculator';
import { renderBaziText } from '../output/fortuneTextRenderer';
import { baziDateOnlySegments, renderBaziDateOnlyText } from './baziDateOnly';
import {
  renderBaziDaYunList,
  renderBaziLiuNianList,
  renderBaziLiuYueList,
  renderBaziLiuRiList,
  BaziListOptions,
} from '../output/listTextRenderer';
import {
  READ_ONLY_TOOL,
  baseBirthInfoFields,
  genderField,
  hourField,
  normalizeBirthInfo,
  textResult,
  chartTimeBasisNote,
  beijingDstNote,
  parseGanzhiYear,
  parseGanzhiMonth,
  getYearStemBranch,
  getMonthStemBranch,
} from './schemas';

const countField = z.number().int().min(1).max(12).optional().default(10).describe('Number of periods to display (default 10)');
const ganzhiYearField = z.union([
  z.string().describe("GanZhi year like '乙巳'"),
  z.number().int().min(1900).max(2100).describe('Gregorian year like 2025'),
]);

export interface BaziToolOptions {
  enableCaching?: boolean;
}

/**
 * 沒有時辰的八字基礎排盤：只列當日各時段成立的年月日三柱。
 * 不替人取中午或任何預設時辰；需要換算才能定出時間範圍的輸入先拒絕並說明原因。
 */
async function dateOnlyChart(
  baziService: BaziService,
  args: {
    year: number; month: number; day: number; minute?: number;
    gender?: 'male' | 'female'; isLunar?: boolean; isLeapMonth?: boolean;
    timezone?: string; longitude?: number; utcOffset?: string;
  }
): Promise<string> {
  if (args.minute !== undefined) {
    throw new Error('只提供了 minute、沒有 hour：請同時提供出生的時與分；若不知道時辰，兩者都不要傳');
  }
  if (args.utcOffset !== undefined) {
    throw new Error('utcOffset 只用來指明重複的鐘面時刻；未提供時辰時不適用');
  }
  // 經度會把日柱、時柱移到真太陽時上，沒有時辰就定不出範圍；公曆帶時區同理。
  // 農曆日期本來就不做時區換算，帶了 timezone 只註明未使用。
  if (args.longitude !== undefined || (!args.isLunar && args.timezone !== undefined)) {
    throw new Error(
      '未提供時辰時，本次無法按出生地的當地日期列出可能的三柱：此模式只支援北京標準時的日期，不接受 longitude，公曆日期也不接受 timezone。如知道出生時刻，可連同時區或經度查完整的盤'
    );
  }
  // 借用既有的日期歸一化（農曆、閏月、不存在的日期都在這裡處理）；正午只是載體，不進入結果
  const { normalized } = normalizeBirthInfo({
    year: args.year, month: args.month, day: args.day, hour: 12, minute: 0,
    isLunar: args.isLunar, isLeapMonth: args.isLeapMonth,
  });
  const segments = await baziDateOnlySegments(baziService, normalized.year, normalized.month, normalized.day);
  const lunarInput = args.isLunar
    ? `${args.year} 年${args.isLeapMonth ? '閏' : ''} ${args.month} 月 ${args.day} 日${args.timezone !== undefined ? '（農曆日期不做時區換算，所傳的 timezone 未使用）' : ''}`
    : undefined;
  return renderBaziDateOnlyText({
    year: normalized.year, month: normalized.month, day: normalized.day,
    gender: args.gender, lunarInput, segments,
  });
}

export function registerBaziTools(server: McpServer, options: BaziToolOptions = {}): void {
  // createMingpanServer is request-scoped on HTTP. Keeping this instance local
  // prevents calculations and cache entries from leaking across remote calls.
  const baziService = new BaziService({
    debug: false,
    enableCaching: options.enableCaching ?? true,
  });

  server.registerTool('bazi_basic', {
    title: '八字基礎排盤',
    annotations: READ_ONLY_TOOL,
    description: `計算八字四柱（基礎排盤）。

輸入出生時間（性別可省略，四柱不因性別而異），返回由節氣與曆法精確推算的確定性結果。
未提供 hour 時不取任何預設時辰，只列北京標準時當日各時段成立的年柱、月柱、日柱（條件盤）。
提供 hour 時返回：
- 年柱、月柱、日柱、時柱干支（含節氣月邊界、晚子時處理）及六十甲子納音
- 天干十神與藏干十神（各支藏干逐個標注，※為本氣）
- 十二長生（自坐）
- 命宮（三命通會子平起法）、胎元（月干進一支進三）
- 日柱旬空
- 公曆/農曆出生日期對照

時間基準（三種輸入得到的盤可能不同）：
- 公曆輸入不帶 timezone 也不帶 longitude：鐘面視作北京標準時（UTC+8），四柱按此排。
- 公曆輸入帶 timezone、不帶 longitude：輸入先換算為北京時間，四柱均按北京時間排。
- 帶 longitude（出生地經度）：年柱、月柱與起運依出生時刻對照節氣；日柱、時柱（含 23:00 換日）依出生地真太陽時。可與 timezone 並用；不帶 timezone 時鐘面仍先視作 UTC+8。
不同的時間基準可能改變日柱或時柱；發生時區換算時，輸出首行會寫明本次採用的基準。
中國大陸 1986–1991 年夏令時期間記錄的鐘錶時間請以公曆日期傳 timezone: "Asia/Shanghai"
（農曆輸入不做時區換算；未做換算時輸出會附提示）。

定位說明：本工具只負責確定性排盤（干支、藏干、十神）。
五行強弱、格局、用神、神煞等屬解讀層，無權威統一口徑，
請由 AI 依據四柱自行分析。

大運/流年/流月/流日請使用對應列表工具。`,
    inputSchema: {
      ...baseBirthInfoFields,
      gender: genderField.optional().describe('性別（可選）。四柱不因性別而異，省略時不輸出性別行；大運等列表工具仍需要性別'),
      hour: hourField.optional().describe('時 0-23（可選）。未提供時只列北京標準時當日各時段成立的年柱、月柱、日柱，不排時柱；此時不接受 minute、longitude、utcOffset，公曆日期也不接受 timezone（農曆日期本來就不做時區換算）'),
      minute: z.number().int().min(0).max(59).optional().describe('分 0-59，默認 0；須與 hour 同時提供'),
    },
  }, async (args) => textResult('bazi_basic', async () => {
    if (args.hour === undefined) {
      return dateOnlyChart(baziService, args);
    }
    const timed = { ...args, hour: args.hour, minute: args.minute ?? 0 };
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(timed);

    const result = await baziService.calculate({
      year: normalized.year,
      month: normalized.month,
      day: normalized.day,
      hour: normalized.hour,
      minute: normalized.minute,
      gender: normalized.gender,
      longitude: normalized.longitude,
      // 基礎排盤只需要命盤本身：不算大運、流年（要性別，缺時不拿預設值代算），
      // 也不跑強弱、格局、用神分析——這些都不在本工具的輸出裡，不該因它們出錯而排不出盤
      options: { chartOnly: true, includeEnhanced: false, includeTraditional: false },
    });

    const birthDate = new Date(Date.UTC(normalized.year, normalized.month - 1, normalized.day, normalized.hour, normalized.minute));
    const trueSolarTime = (result.birthInfo as any)?.trueSolarTime instanceof Date
      ? (result.birthInfo as any).trueSolarTime
      : undefined;
    const text = renderBaziText(
      { bazi: result, gender: normalized.gender, birthDate, trueSolarTime },
      { includePersonal: false, includeLocation: !!normalized.longitude }
    );

    return chartTimeBasisNote('bazi', timed, normalized, sourceTimezone) + beijingDstNote(beijingDst) + text;
  }));

  server.registerTool('bazi_dayun', {
    title: '八字大運列表',
    annotations: READ_ONLY_TOOL,
    description: `八字大運列表。

返回命主一生的大運週期（十年一運）：
- 大運干支
- 起止虛歲
- 對應公曆年份
- 起運方向（順行/逆行）
- 起運年齡

用於了解人生各階段的運勢大框架。`,
    inputSchema: {
      ...baseBirthInfoFields,
      count: countField,
    },
  }, async (args) => textResult('bazi_dayun', async () => {
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(args);

    const result = await baziService.calculate({
      year: normalized.year, month: normalized.month, day: normalized.day,
      hour: normalized.hour, minute: normalized.minute,
      gender: normalized.gender, longitude: normalized.longitude,
    });
    if (!result.chart || !result.birthInfo) {
      throw new Error('Failed to calculate BaZi chart');
    }

    const daYunList = DaYunCalculator.calculate(
      result.chart, result.birthInfo, normalized.gender,
      { startYear: normalized.year, endYear: normalized.year + 100 }
    );

    const direction = LuckCycleCalculator.calLuckySequence(normalized.gender, result.chart.year.stem) === 'forward' ? '顺行' : '逆行';
    const startAge = daYunList.length > 0 ? daYunList[0].startAge : 1;
    const startYear = normalized.year + startAge - 1;

    const options: BaziListOptions & { direction: '顺行' | '逆行'; startAge: number; startYear: number } = {
      name: normalized.name,
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      dayMaster: result.chart.day.stem,
      yearPillar: { stem: result.chart.year.stem, branch: result.chart.year.branch },
      monthPillar: { stem: result.chart.month.stem, branch: result.chart.month.branch },
      dayPillar: { stem: result.chart.day.stem, branch: result.chart.day.branch },
      hourPillar: { stem: result.chart.hour.stem, branch: result.chart.hour.branch },
      trueSolarTime: result.birthInfo.trueSolarTime,
      direction,
      startAge,
      startYear,
    };

    return chartTimeBasisNote('bazi', args, normalized, sourceTimezone) + beijingDstNote(beijingDst) + renderBaziDaYunList(daYunList.slice(0, args.count), options);
  }));

  server.registerTool('bazi_liunian', {
    title: '八字流年列表',
    annotations: READ_ONLY_TOOL,
    description: `八字流年列表。

返回指定年份範圍內的流年信息：
- 公曆年份
- 干支年
- 虛歲
- 所屬大運

用於分析多年運勢趨勢。`,
    inputSchema: {
      ...baseBirthInfoFields,
      startYear: z.number().int().min(1900).max(2100).describe('Start year for the range'),
      endYear: z.number().int().min(1900).max(2100).describe('End year for the range'),
    },
  }, async (args) => textResult('bazi_liunian', async () => {
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(args);

    const result = await baziService.calculate({
      year: normalized.year, month: normalized.month, day: normalized.day,
      hour: normalized.hour, minute: normalized.minute,
      gender: normalized.gender, longitude: normalized.longitude,
    });
    if (!result.chart || !result.birthInfo) {
      throw new Error('Failed to calculate BaZi chart');
    }

    const daYunList = DaYunCalculator.calculate(
      result.chart, result.birthInfo, normalized.gender,
      { startYear: normalized.year, endYear: normalized.year + 100 }
    );

    const liuNianList = LiuNianCalculator.calculate(
      result.chart, normalized.year, args.startYear, args.endYear
    );

    const options = {
      name: normalized.name,
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      dayMaster: result.chart.day.stem,
      yearPillar: { stem: result.chart.year.stem, branch: result.chart.year.branch },
      monthPillar: { stem: result.chart.month.stem, branch: result.chart.month.branch },
      dayPillar: { stem: result.chart.day.stem, branch: result.chart.day.branch },
      hourPillar: { stem: result.chart.hour.stem, branch: result.chart.hour.branch },
      trueSolarTime: result.birthInfo.trueSolarTime,
      startYear: args.startYear,
      endYear: args.endYear,
      daYunList,
    };

    return chartTimeBasisNote('bazi', args, normalized, sourceTimezone) + beijingDstNote(beijingDst) + renderBaziLiuNianList(liuNianList, options);
  }));

  server.registerTool('bazi_liuyue', {
    title: '八字流月列表',
    annotations: READ_ONLY_TOOL,
    description: `八字流月列表。

重要：八字流月使用【節氣月】，非農曆月！
- 以節氣為邊界（立春起算）
- 寅月（正月）從立春開始，約2月4日
- 丑月（臘月）跨越公曆年界

返回指定年份的12個月運勢：
- 干支月
- 節氣起止
- 公曆日期範圍

用於規劃年度活動時機。`,
    inputSchema: {
      ...baseBirthInfoFields,
      ganzhiYear: ganzhiYearField.describe("The year to query (either GanZhi string like '乙巳' or Gregorian year like 2025)"),
    },
  }, async (args) => textResult('bazi_liuyue', async () => {
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(args);
    const { year: gregorianYear, ganzhi: ganzhiYear } = parseGanzhiYear(args.ganzhiYear);

    const result = await baziService.calculate({
      year: normalized.year, month: normalized.month, day: normalized.day,
      hour: normalized.hour, minute: normalized.minute,
      gender: normalized.gender, longitude: normalized.longitude,
    });
    if (!result.chart || !result.birthInfo) {
      throw new Error('Failed to calculate BaZi chart');
    }

    const { stem: yearStem, branch: yearBranch } = getYearStemBranch(gregorianYear);

    const daYunList = DaYunCalculator.calculate(
      result.chart, result.birthInfo, normalized.gender,
      { startYear: normalized.year, endYear: normalized.year + 100 }
    );

    const targetAge = gregorianYear - normalized.year + 1;

    let currentDaYun: { stem: string; branch: string; startAge: number; endAge: number } | undefined;
    const matchedDaYun = daYunList.find(dy => targetAge >= dy.startAge && targetAge <= dy.endAge);
    if (matchedDaYun) {
      currentDaYun = {
        stem: matchedDaYun.stem,
        branch: matchedDaYun.branch,
        startAge: matchedDaYun.startAge,
        endAge: matchedDaYun.endAge,
      };
    }

    const liuNianList = LiuNianCalculator.calculate(
      result.chart, normalized.year, gregorianYear, gregorianYear
    );
    let currentLiuNian: { stem: string; branch: string; age: number } | undefined;
    if (liuNianList.length > 0) {
      const ln = liuNianList[0];
      currentLiuNian = { stem: ln.stem, branch: ln.branch, age: ln.age };
    }

    const calculator = new LiuYueCalculator();
    const liuYueList = calculator.calculateLiuYue(
      yearStem as any,
      yearBranch as any,
      (result.basic?.dayMasterElement || '木') as any,
      (result.traditional?.yongShen?.yongShen || []) as any,
      {
        year: normalized.year,
        month: normalized.month,
        day: normalized.day,
        hour: normalized.hour,
        minute: normalized.minute,
      },
      gregorianYear
    );

    const options = {
      name: normalized.name,
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      dayMaster: result.chart.day.stem,
      yearPillar: { stem: result.chart.year.stem, branch: result.chart.year.branch },
      monthPillar: { stem: result.chart.month.stem, branch: result.chart.month.branch },
      dayPillar: { stem: result.chart.day.stem, branch: result.chart.day.branch },
      hourPillar: { stem: result.chart.hour.stem, branch: result.chart.hour.branch },
      trueSolarTime: result.birthInfo.trueSolarTime,
      ganzhiYear,
      gregorianYear,
      currentDaYun,
      currentLiuNian,
    };

    return chartTimeBasisNote('bazi', args, normalized, sourceTimezone) + beijingDstNote(beijingDst) + renderBaziLiuYueList(liuYueList, options);
  }));

  server.registerTool('bazi_liuri', {
    title: '八字流日列表',
    annotations: READ_ONLY_TOOL,
    description: `八字流日列表。

返回指定月份內的每日運勢（含上下文）：
- 當前大運、流年、流月資訊
- 公曆日期
- 干支日

用於精細的日期選擇。`,
    inputSchema: {
      ...baseBirthInfoFields,
      ganzhiYear: ganzhiYearField.describe("The year of the month (GanZhi string or Gregorian year)"),
      ganzhiMonth: z.union([
        z.string().describe("GanZhi month like '丙寅' (month 1 = 寅月)"),
        z.number().int().min(1).max(12).describe('Month number (1=寅月, 2=卯月, ..., 12=丑月)'),
      ]).describe('The month to query (either GanZhi string or month number 1-12)'),
    },
  }, async (args) => textResult('bazi_liuri', async () => {
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(args);
    const { year: gregorianYear, ganzhi: ganzhiYear } = parseGanzhiYear(args.ganzhiYear);
    const monthNum = parseGanzhiMonth(args.ganzhiMonth);

    const result = await baziService.calculate({
      year: normalized.year, month: normalized.month, day: normalized.day,
      hour: normalized.hour, minute: normalized.minute,
      gender: normalized.gender, longitude: normalized.longitude,
    });
    if (!result.chart || !result.birthInfo) {
      throw new Error('Failed to calculate BaZi chart');
    }

    const { stem: yearStem, branch: yearBranch } = getYearStemBranch(gregorianYear);
    const { stem: monthStem, branch: monthBranch } = getMonthStemBranch(gregorianYear, monthNum);

    const daYunList = DaYunCalculator.calculate(
      result.chart, result.birthInfo, normalized.gender,
      { startYear: normalized.year, endYear: normalized.year + 100 }
    );

    const targetAge = gregorianYear - normalized.year + 1;

    let currentDaYun: { stem: string; branch: string; startAge: number; endAge: number } | undefined;
    const matchedDaYun = daYunList.find(dy => targetAge >= dy.startAge && targetAge <= dy.endAge);
    if (matchedDaYun) {
      currentDaYun = {
        stem: matchedDaYun.stem,
        branch: matchedDaYun.branch,
        startAge: matchedDaYun.startAge,
        endAge: matchedDaYun.endAge,
      };
    }

    const liuNianList = LiuNianCalculator.calculate(
      result.chart, normalized.year, gregorianYear, gregorianYear
    );
    let currentLiuNian: { stem: string; branch: string; age: number } | undefined;
    if (liuNianList.length > 0) {
      const ln = liuNianList[0];
      currentLiuNian = { stem: ln.stem, branch: ln.branch, age: ln.age };
    }

    const currentLiuYue = {
      stem: monthStem,
      branch: monthBranch,
      month: monthNum,
    };

    // Calculate LiuRi
    const liuRiCalc = new LiuRiCalculator();
    const liuRiList = liuRiCalc.calculateLiuRi(
      monthStem as any,
      monthBranch as any,
      yearStem as any,
      yearBranch as any,
      (result.basic?.dayMasterElement || '木') as any,
      (result.traditional?.yongShen?.yongShen || []) as any,
      gregorianYear,
      monthNum
    );

    // Get the first and last date from the calculated list
    const startDate = liuRiList.length > 0 ? liuRiList[0].date : new Date();
    const endDate = liuRiList.length > 0 ? liuRiList[liuRiList.length - 1].date : new Date();

    const options = {
      name: normalized.name,
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      dayMaster: result.chart.day.stem,
      yearPillar: { stem: result.chart.year.stem, branch: result.chart.year.branch },
      monthPillar: { stem: result.chart.month.stem, branch: result.chart.month.branch },
      dayPillar: { stem: result.chart.day.stem, branch: result.chart.day.branch },
      hourPillar: { stem: result.chart.hour.stem, branch: result.chart.hour.branch },
      trueSolarTime: result.birthInfo.trueSolarTime,
      ganzhiMonth: monthStem + monthBranch,
      ganzhiYear,
      gregorianYear,
      startDate,
      endDate,
      currentDaYun,
      currentLiuNian,
      currentLiuYue,
    };

    return chartTimeBasisNote('bazi', args, normalized, sourceTimezone) + beijingDstNote(beijingDst) + renderBaziLiuRiList(liuRiList, options);
  }));
}
