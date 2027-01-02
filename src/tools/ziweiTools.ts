/**
 * 紫微斗数 MCP 工具
 *
 * 工具列表：
 * - ziwei_basic      基礎排盤（十二宮、主星、四化）
 * - ziwei_daxian     大限列表
 * - ziwei_xiaoxian   小限列表
 * - ziwei_liunian    流年列表
 * - ziwei_liuyue     流月列表（農曆月）
 * - ziwei_liuri      流日列表（農曆日）
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { Lunar } from 'lunar-javascript';
import { ZiweiService } from '../services/ziwei/ZiweiService';
import { YearlyCalculator } from '../services/ziwei/calculators/YearlyCalculator';
import { MutagenCore } from '../core/ziwei/MutagenCore';
import { renderZiweiText } from '../output/fortuneTextRenderer';
import {
  renderZiweiDaXianList,
  renderZiweiXiaoXianList,
  renderZiweiLiuNianList,
  renderZiweiYearSection,
  renderZiweiLiuYueList,
  renderZiweiLiuRiList,
  ZiweiListOptions,
  ZiweiDailyInfo,
} from '../output/listTextRenderer';
import {
  READ_ONLY_TOOL,
  birthProfileFields,
  normalizeBirthInfo,
  type NormalizableBirthInfo,
  textResult,
  chartTimeBasisNote,
  beijingDstNote,
} from './schemas';
import type { ZiweiResult } from '../services/ziwei/types';

const detailField = z.enum(['simple', 'standard', 'detailed']).optional().default('standard').describe('simple 只列本命摘要；standard 和 detailed 都列十二宮及本命四化。指定 targetYear 時另列流年');
const countField = z.number().int().min(1).max(12).optional().default(10).describe('Number of decade periods to display (default 10)');

/** 提取命宮主星（宮位名稱兼容繁簡） */
function findMingGong(result: Awaited<ReturnType<ZiweiService['calculate']>>) {
  return result.palaces?.find(p =>
    p.name === '命宮' || p.name === '命宫' || p.name === 'Life'
  );
}

function extractStars(palace: ReturnType<typeof findMingGong>): string[] {
  return palace?.majorStars?.map(s => (typeof s === 'string' ? s : s.name)) || [];
}

/** 除夕晚子時的生日欄仍是除夕，命盤卻已進入下一年。 */
function newYearNote(chart: ZiweiResult, hour: number): string {
  const { year, month, day, isLeapMonth } = chart.lunarDate;
  return hour === 23 && month === 1 && day === 1 && !isLeapMonth
    ? `> 注：本工具按北京時間 23:00 換日。生日欄仍列除夕，紫微命盤按次日正月初一排，虛歲從農曆 ${year} 年起算。\n\n`
    : '';
}

/** 流月和流日使用同一個查詢年的大限、小限、流年及四化。 */
function yearContext(service: ZiweiService, chart: ZiweiResult) {
  const yearly = chart.yearlyInfo;
  if (!yearly) throw new Error('無法取得查詢年的紫微流年');
  const minor = service.getMinorLimitInfo(chart.lunarDate.year, yearly.year);
  const mutagenInfo = { ...chart.mutagenInfo };
  if (minor?.heavenlyStem) {
    mutagenInfo.minorLimit = MutagenCore.getMutagen(minor.heavenlyStem) || undefined;
  }
  return {
    currentDecade: chart.currentDecade,
    currentYearly: {
      ...yearly,
      palaceName: chart.palaces[yearly.palaceIndex]?.name || '未知',
    },
    currentMinorLimit: minor ? {
      ...minor,
      palaceName: chart.palaces[minor.palaceIndex]?.name || '未知',
    } : undefined,
    mutagenInfo,
  };
}

export function registerZiweiTools(server: McpServer): void {
  // ZiweiService owns a mutable adapter/currentGender pair. It must live no
  // longer than the server instance so concurrent Worker requests never share it.
  const ziweiService = new ZiweiService();

  function chartFor(args: NormalizableBirthInfo & { gender: 'male' | 'female'; minute: number }, queryYear?: number) {
    const { normalized, sourceTimezone, beijingDst } = normalizeBirthInfo(args);
    const { year, month, day, hour, gender } = normalized;
    const result = ziweiService.calculate({ year, month, day, hour, gender }, queryYear);
    const note = chartTimeBasisNote('ziwei', args, normalized, sourceTimezone)
      + beijingDstNote(beijingDst) + newYearNote(result, hour);
    return { normalized, result, note };
  }

  server.registerTool('ziwei_basic', {
    title: '紫微基礎排盤',
    annotations: READ_ONLY_TOOL,
    description: `計算紫微斗數命盤（基礎排盤）。

輸入出生時間，返回完整的紫微命盤信息：
- 十二宮位排布及干支
- 各宮主星及亮度（廟/旺/得/利/平/不/陷）
- 各宮輔星配置
- 命宮與身宮位置
- 五行局、命主、身主
- 本命四化（化祿/權/科/忌）

指定 targetYear 時另列該農曆年的流年資料，與 ziwei_liunian 同一口徑。多年比較由 ziwei_liunian 提供。

時間基準：不帶 timezone 時，公曆鐘面視作北京標準時（UTC+8）；帶 timezone 時，
輸入先換算為北京時間，再按北京時間的農曆日期與時辰排盤，不使用出生地經度。
不同的時間基準可能改變命宮與星曜；發生時區換算時，輸出首行會寫明。
中國大陸 1986–1991 年夏令時期間記錄的鐘錶時間請以公曆日期傳
timezone: "Asia/Shanghai"（農曆輸入不做時區換算；未做換算時輸出會附提示）。

輸出為結構化文本，便於 AI 分析解讀。`,
    inputSchema: {
      ...birthProfileFields,
      detail: detailField,
      targetYear: z.number().int().min(1900).max(2100).optional().describe('另列指定年份的流年（1900–2100，不早於命盤的農曆出生年）'),
      includeDecades: z.boolean().optional().default(true).describe('列出十二宮的大限歲段、流年所屬大限及其四化；false 時隱藏這些資料'),
      includeMutagen: z.boolean().optional().default(true).describe('是否列出四化；false 時隱藏本命、大限與流年四化'),
    },
  }, async (args) => textResult('ziwei_basic', async () => {
    const { normalized, result, note } = chartFor(args, args.targetYear);

    const visibility = {
      includeDecades: args.includeDecades,
      includeMutagen: args.includeMutagen,
    };

    const birthDate = new Date(Date.UTC(normalized.year, normalized.month - 1, normalized.day, normalized.hour, normalized.minute));
    const natal = note + renderZiweiText(
      {
        ziwei: result,
        gender: normalized.gender,
        birthDate,
        mutagen: result.mutagenInfo,
      },
      { detail: args.detail, ...visibility }
    );
    if (args.targetYear === undefined) return natal;

    const year = args.targetYear;
    const yearly = result.yearlyInfo;
    if (!yearly) throw new Error('無法取得查詢年的紫微流年');
    return natal + '\n' + renderZiweiYearSection([yearly], {
      startYear: year,
      endYear: year,
      palaces: result.palaces,
      decades: result.decades,
      ...visibility,
    });
  }));

  server.registerTool('ziwei_daxian', {
    title: '紫微大限列表',
    annotations: READ_ONLY_TOOL,
    description: `紫微大限列表。

返回命主一生的大限週期（十年一限）：
- 起止虛歲
- 對應農曆年份
- 大限宮位名稱
- 宮內主星配置
- 大限四化

用於了解人生各階段的運勢大框架。`,
    inputSchema: {
      ...birthProfileFields,
      count: countField,
    },
  }, async (args) => textResult('ziwei_daxian', async () => {
    const { normalized, result, note } = chartFor(args);

    if (!result.decades || result.decades.length === 0) {
      throw new Error('Failed to calculate ZiWei decades');
    }

    const yangStems = ['甲', '丙', '戊', '庚', '壬'];
    const yearStem = result.basicInfo?.fourPillars?.year?.stem || '';
    const isYang = yangStems.includes(yearStem);
    const isMale = normalized.gender === 'male';
    const direction = ((isYang && isMale) || (!isYang && !isMale)) ? '顺行' : '逆行';

    const mingGongPalace = findMingGong(result);
    const mingGongStars = extractStars(mingGongPalace);
    const shenGongPalace = result.palaces?.find(p => p.isBodyPalace);
    const shenGongStars = extractStars(shenGongPalace);

    const options: ZiweiListOptions & { lunarBirthYear: number; direction: '顺行' | '逆行' } = {
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      mingGong: mingGongPalace?.name || '命宮',
      mingGongStars,
      shenGong: shenGongPalace?.name,
      shenGongStars,
      palaces: result.palaces,
      mutagenInfo: result.mutagenInfo,
      lunarBirthYear: result.lunarDate.year,
      direction,
    };

    return note + renderZiweiDaXianList(result.decades.slice(0, args.count), options);
  }));

  server.registerTool('ziwei_xiaoxian', {
    title: '紫微小限列表',
    annotations: READ_ONLY_TOOL,
    description: `紫微小限列表。

小限是紫微斗數中的年度運限單位，每年一宮：
- 虛歲（1歲起）
- 對應農曆年份
- 小限宮位（根據出生年支起宮，男順女逆）
- 宮內主星
- 所屬大限
- 小限四化

小限與流年並列但計算方式不同：
- 小限：以出生年支定起宮，逐年移宮
- 流年：以該年地支定宮位

層級順序：大限 > 小限 > 流年 > 流月 > 流日`,
    inputSchema: {
      ...birthProfileFields,
      startAge: z.number().int().min(1).max(120).describe('Start age (nominal age) for the range'),
      endAge: z.number().int().min(1).max(120).describe('End age (nominal age) for the range'),
    },
  }, async (args) => textResult('ziwei_xiaoxian', async () => {
    const { normalized, result, note } = chartFor(args);

    if (args.startAge > args.endAge) throw new Error('startAge 不能大於 endAge');
    const minorLimitList = ziweiService.getMinorLimitRange(
      result.lunarDate.year, args.startAge, args.endAge
    );

    const mingGongPalace = findMingGong(result);
    const mingGongStars = extractStars(mingGongPalace);

    const options = {
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      mingGong: mingGongPalace?.name || '命宮',
      mingGongStars,
      palaces: result.palaces,
      mutagenInfo: result.mutagenInfo,
      startAge: args.startAge,
      endAge: args.endAge,
      currentDecade: result.currentDecade,
      decades: result.decades,
    };

    return note + renderZiweiXiaoXianList(minorLimitList, options);
  }));

  server.registerTool('ziwei_liunian', {
    title: '紫微流年列表',
    annotations: READ_ONLY_TOOL,
    description: `紫微流年列表。

命盤的農曆出生年為虛歲一歲，每逢正月初一加一歲。返回指定年份範圍內的流年信息：
- 農曆年份
- 干支年
- 虛歲
- 流年宮位
- 宮內主星
- 所屬大限
- 流年四化

用於分析多年運勢趨勢。`,
    inputSchema: {
      ...birthProfileFields,
      startYear: z.number().int().min(1900).max(2100).describe('起始農曆年，不早於命盤的農曆出生年'),
      endYear: z.number().int().min(1900).max(2100).describe('結束農曆年，不早於起始年'),
    },
  }, async (args) => textResult('ziwei_liunian', async () => {
    const { normalized, result, note } = chartFor(args);

    if (!result.palaces) {
      throw new Error('Failed to calculate ZiWei chart');
    }

    if (args.startYear > args.endYear) throw new Error('startYear 不能晚於 endYear');
    if (args.startYear < result.lunarDate.year) throw new Error('查詢年份不能早於命盤的農曆出生年');
    const yearlyList = [];
    for (let year = args.startYear; year <= args.endYear; year++) {
      yearlyList.push(YearlyCalculator.calculate(year, result.lunarDate.year, result.palaces));
    }

    const mingGongPalace = findMingGong(result);
    const mingGongStars = extractStars(mingGongPalace);

    const options = {
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      mingGong: mingGongPalace?.name || '命宮',
      mingGongStars,
      palaces: result.palaces,
      mutagenInfo: result.mutagenInfo,
      startYear: args.startYear,
      endYear: args.endYear,
      decades: result.decades,
    };

    return note + renderZiweiLiuNianList(yearlyList, options);
  }));

  server.registerTool('ziwei_liuyue', {
    title: '紫微流月列表',
    annotations: READ_ONLY_TOOL,
    description: `紫微流月列表。

重要：紫微流月使用【農曆月】，非節氣月！
- 以農曆初一為邊界
- 正月從春節開始
- 閏月單獨顯示（如"閏六月"）

返回指定年份的流月運勢（含上下文）：
- 當前大限、小限、流年資訊
- 農曆月份及公曆日期範圍
- 流月宮位及宮內主星
- 完整四化系統（本命/大限/小限/流年/流月）

用於規劃年度活動時機。`,
    inputSchema: {
      ...birthProfileFields,
      lunarYear: z.number().int().min(1900).max(2100).describe('查詢農曆年，不早於命盤的農曆出生年'),
    },
  }, async (args) => textResult('ziwei_liuyue', async () => {
    const { normalized, result, note } = chartFor(args, args.lunarYear);

    const monthlyList = ziweiService.getYearlyMonths(args.lunarYear);

    const mingGongPalace = findMingGong(result);
    const mingGongStars = extractStars(mingGongPalace);

    const lunar = Lunar.fromYmd(args.lunarYear, 1, 1);
    const leapMonth = lunar.getYear() === args.lunarYear
      ? (Lunar.fromYmd(args.lunarYear, 6, 1) as any).getLeapMonth?.()
      : undefined;

    const options = {
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      mingGong: mingGongPalace?.name || '命宮',
      mingGongStars,
      palaces: result.palaces,
      ...yearContext(ziweiService, result),
      lunarYear: args.lunarYear,
      leapMonth: typeof leapMonth === 'number' ? leapMonth : undefined,
    };

    return note + renderZiweiLiuYueList(monthlyList, options);
  }));

  server.registerTool('ziwei_liuri', {
    title: '紫微流日列表',
    annotations: READ_ONLY_TOOL,
    description: `紫微流日列表。

返回指定農曆月內的每日運勢（含上下文）：
- 當前大限、流年、流月資訊
- 農曆日期與公曆日期對照
- 干支日及流日宮位
- 完整四化系統（本命/大限/小限/流年/流月/流日）

閏月使用負數表示（如 -6 表示閏六月）。

用於精細的日期選擇。`,
    inputSchema: {
      ...birthProfileFields,
      lunarYear: z.number().int().min(1900).max(2100).describe('查詢農曆年，不早於命盤的農曆出生年'),
      lunarMonth: z.number().int().min(-12).max(12).describe('Lunar month (1-12, use negative for leap month, e.g. -6 for leap 6th month)'),
    },
  }, async (args) => textResult('ziwei_liuri', async () => {
    const { normalized, result, note } = chartFor(args, args.lunarYear);

    const isLeapMonth = args.lunarMonth < 0;
    const actualMonth = Math.abs(args.lunarMonth);

    const monthParam = isLeapMonth ? -actualMonth : actualMonth;
    const lunarFirstDay = Lunar.fromYmd(args.lunarYear, monthParam, 1);

    let lastDayNum = 29;
    try {
      Lunar.fromYmd(args.lunarYear, monthParam, 30);
      lastDayNum = 30;
    } catch {
      // Month only has 29 days
    }
    const lunarLastDay = Lunar.fromYmd(args.lunarYear, monthParam, lastDayNum);

    const firstSolar = lunarFirstDay.getSolar();
    const lastSolar = lunarLastDay.getSolar();
    const startDate = new Date(Date.UTC(firstSolar.getYear(), firstSolar.getMonth() - 1, firstSolar.getDay()));
    const endDate = new Date(Date.UTC(lastSolar.getYear(), lastSolar.getMonth() - 1, lastSolar.getDay()));

    const dailyList: ZiweiDailyInfo[] = [];
    for (let day = 1; day <= lastDayNum; day++) {
      try {
        const lunarDay = Lunar.fromYmd(args.lunarYear, monthParam, day);
        const solarDay = lunarDay.getSolar();
        const solarDate = new Date(Date.UTC(solarDay.getYear(), solarDay.getMonth() - 1, solarDay.getDay()));

        const dailyInfo = ziweiService.getDailyInfo(
          solarDay.getYear(), solarDay.getMonth(), solarDay.getDay()
        );

        dailyList.push({
          lunarMonth: actualMonth,
          lunarDay: day,
          isLeapMonth,
          gregorianDate: solarDate,
          ganzhi: dailyInfo ? `${dailyInfo.heavenlyStem}${dailyInfo.earthlyBranch}` : '',
          palaceIndex: dailyInfo?.palaceIndex || 0,
        });
      } catch {
        // Skip invalid dates
      }
    }

    const mingGongPalace = findMingGong(result);
    const mingGongStars = extractStars(mingGongPalace);

    const monthlyInfo = ziweiService.getMonthlyInfo(
      args.lunarYear, actualMonth - 1, actualMonth, isLeapMonth
    );
    const monthlyPalace = monthlyInfo ? result.palaces?.[monthlyInfo.palaceIndex]?.name : undefined;

    let currentMonthly: { month: number; palaceName: string; heavenlyStem?: string; earthlyBranch?: string } | undefined;
    if (monthlyInfo) {
      currentMonthly = {
        month: actualMonth,
        palaceName: result.palaces?.[monthlyInfo.palaceIndex]?.name || '未知',
        heavenlyStem: monthlyInfo.heavenlyStem,
        earthlyBranch: monthlyInfo.earthlyBranch,
      };
    }

    const context = yearContext(ziweiService, result);
    if (monthlyInfo?.heavenlyStem) {
      context.mutagenInfo.monthly = MutagenCore.getMutagen(monthlyInfo.heavenlyStem) || undefined;
    }

    const options = {
      birthYear: normalized.year,
      birthMonth: normalized.month,
      birthDay: normalized.day,
      birthHour: normalized.hour,
      birthMinute: normalized.minute,
      gender: normalized.gender,
      mingGong: mingGongPalace?.name || '命宮',
      mingGongStars,
      palaces: result.palaces,
      ...context,
      lunarYear: args.lunarYear,
      lunarMonth: actualMonth,
      isLeapMonth,
      gregorianStartDate: startDate,
      gregorianEndDate: endDate,
      monthlyPalace,
      currentMonthly,
    };

    return note + renderZiweiLiuRiList(dailyList, options);
  }));
}
