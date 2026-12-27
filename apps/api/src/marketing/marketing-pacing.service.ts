import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { eventBatchCount } from './windowed-marketing';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const BPS_SCALE = 10_000n;

/** Bounded reads so the pacing console never becomes an unbounded scan. */
export const PACING_CAMPAIGN_CAP = 500;
export const PACING_BATCH_ROW_CAP = 5_000;
export const PACING_DAILY_EVENT_CAP = 10_000;
export const PACING_DAILY_DAYS = 14;

const OVER_PACING_GAP_BPS = 1_500;
const UNDER_PACING_GAP_BPS = -1_500;
const NO_SPEND_TIME_BPS = 2_000;
const UNDER_PACING_TIME_BPS = 1_500;
const SUGGESTION_MAX = 10;
const SOURCE_CAP_BPS = 2_000;

/**
 * Funnel rows that can carry `metadata.batchCount`. CONVERTED is deliberately
 * excluded: `MarketingService.buildCampaignStats` counts each CONVERTED row as
 * one conversion and sums `valueVnd` (recordCampaignEvents only batches
 * SENT/OPENED/CLICKED/SUBSCRIBED), so money and conversions are never scaled.
 */
const FUNNEL_BATCHED_TYPES = new Set(['SENT', 'OPENED', 'CLICKED', 'SUBSCRIBED']);
const FUNNEL_BATCH_FETCH_TYPES = ['SENT', 'OPENED', 'CLICKED', 'SUBSCRIBED', 'CONVERTED'] as const;

export const PACING_STATUSES = [
  'OVER_BUDGET',
  'OVER_PACING',
  'UNDER_PACING',
  'ON_TRACK',
  'NO_SPEND',
  'SCHEDULED',
  'ENDED',
] as const;

export type PacingStatus = (typeof PACING_STATUSES)[number];
export type PacingLifecycle = 'SCHEDULED' | 'RUNNING' | 'ENDED';
export type PacingAlertCode = 'OVER_BUDGET' | 'OVER_PACING' | 'NO_SPEND' | 'UNDER_PACING' | 'LOW_ROAS';
export type PacingAlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface MarketingPacingFunnel {
  sent: number;
  opened: number;
  clicked: number;
  subscribed: number;
  converted: number;
}

export interface MarketingPacingCampaign {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  startsAt: string;
  endsAt: string;
  budgetVnd: string;
  spendVnd: string;
  remainingBudgetVnd: string;
  attributedValueVnd: string;
  roas: number | null;
  funnel: MarketingPacingFunnel;
  ctr: number;
  cvr: number;
  lifecycle: PacingLifecycle;
  totalDays: number;
  timeProgressBps: number;
  daysRemaining: number;
  spendProgressBps: number;
  expectedSpendVnd: string;
  pacingDeltaVnd: string;
  pacingGapBps: number;
  projectedSpendVnd: string;
  projectedOverrunVnd: string;
  projectedRoas: number | null;
  projectedRemainingVnd: string;
  pacingStatus: PacingStatus;
  /** false khi budgetVnd = 0: chiến dịch chưa đặt ngân sách, không có trần để vượt. */
  budgeted: boolean;
}

export interface MarketingPacingAlert {
  code: PacingAlertCode;
  severity: PacingAlertSeverity;
  campaignId: string;
  campaignCode: string;
  campaignName: string;
  message: string;
  budgetVnd: string;
  spendVnd: string;
  expectedSpendVnd: string;
  attributedValueVnd: string;
  pacingGapBps: number;
  spendProgressBps: number;
  timeProgressBps: number;
  roas: number | null;
}

export interface MarketingPacingSuggestion {
  fromCampaignId: string;
  fromCode: string;
  fromName: string;
  toCampaignId: string;
  toCode: string;
  toName: string;
  amountVnd: string;
  sourceGapBps: number;
  targetRoas: number;
  reason: string;
}

export interface MarketingPacingDailyPoint {
  date: string;
  spendVnd: string;
  attributedValueVnd: string;
  conversions: number;
}

export interface MarketingPacingSummary {
  totalCampaigns: number;
  totalBudgetVnd: string;
  totalSpendVnd: string;
  totalRemainingBudgetVnd: string;
  totalAttributedValueVnd: string;
  blendedRoas: number | null;
  totalProjectedSpendVnd: string;
  totalProjectedOverrunVnd: string;
  pacingCounts: Record<PacingStatus, number>;
  activeRunningCount: number;
  alertCount: number;
}

export interface MarketingPacingReport {
  asOf: string;
  truncated: boolean;
  truncation: {
    campaigns: boolean;
    batches: boolean;
    dailySeries: boolean;
  };
  definitions: Record<string, string>;
  summary: MarketingPacingSummary;
  campaigns: MarketingPacingCampaign[];
  alerts: MarketingPacingAlert[];
  suggestions: MarketingPacingSuggestion[];
  dailySeries: MarketingPacingDailyPoint[];
}

export interface PacingCampaignInput {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  budgetVnd: bigint;
  startsAt: Date;
  endsAt: Date;
}

export interface PacingGroupInput {
  campaignId: string;
  type: string;
  count: number;
  valueVnd: bigint;
}

export interface PacingBatchRowInput {
  campaignId: string;
  type: string;
  metadata: unknown;
}

export interface PacingDailyEventInput {
  type: string;
  valueVnd: bigint;
  createdAt: Date;
}

export interface PacingComputationInput {
  asOf: Date;
  campaigns: PacingCampaignInput[];
  groups: PacingGroupInput[];
  batchRows: PacingBatchRowInput[];
  dailyEvents: PacingDailyEventInput[];
  campaignsTruncated?: boolean;
  batchesTruncated?: boolean;
  dailySeriesTruncated?: boolean;
}

/** Short audit map returned with the report so the console explains every formula. */
export const MARKETING_PACING_DEFINITIONS: Record<string, string> = {
  asOf: 'Mốc đánh giá asOf (ISO-8601 có múi giờ). Chỉ sự kiện MarketingEvent có createdAt <= asOf mới được tính; mặc định là thời điểm hiện tại.',
  pacing:
    'Tiến độ thời gian (bps) = round(kẹp(asOf - startsAt, 0, tổng thời lượng) * 10000 / tổng thời lượng); tổng thời lượng 0 thì 10000 khi đã hết hạn, ngược lại 0. Tiến độ chi (bps) = floor(spend * 10000 / budget); budget 0 thì 10000 nếu có chi, ngược lại 0. Chi dự kiến = floor(budget * elapsedMs / tổngMs). Chênh chi = spend - chi dự kiến. Lệch nhịp = tiến độ chi - tiến độ thời gian (bps, có dấu).',
  status:
    'Ưu tiên xếp loại: OVER_BUDGET khi spend > budget; SCHEDULED khi asOf < startsAt; ENDED khi asOf >= endsAt; khi RUNNING: NO_SPEND nếu spend = 0 và tiến độ thời gian >= 20%, OVER_PACING nếu lệch >= +1500 bps, UNDER_PACING nếu lệch <= -1500 bps và tiến độ thời gian >= 15%, còn lại ON_TRACK. activeRunningCount đếm chiến dịch có lifecycle RUNNING.',
  projection:
    'Chi dự báo cuối kỳ: ENDED => spend; elapsedMs <= 0 => 0; còn lại floor(spend * tổngMs / elapsedMs). Vượt ngân sách dự báo = max(0, chi dự báo - budget). ROAS dự báo = giá trị chuyển đổi / chi dự báo (2 chữ số, null nếu chi dự báo = 0). Ngân sách còn lại dự báo = max(0, budget - spend).',
  roas:
    'ROAS = floor(giá trị chuyển đổi * 100 / spend) / 100 (null nếu spend = 0), đúng quy tắc thống kê chiến dịch. SENT/OPENED/CLICKED/SUBSCRIBED nhân metadata.batchCount nếu là số nguyên dương (giá trị hỏng tính 1). CONVERTED đếm 1 dòng và cộng valueVnd; SPEND cộng valueVnd; tiền không bao giờ nhân theo batchCount.',
  alerts:
    'Cảnh báo: OVER_BUDGET (CRITICAL) khi spend > budget; OVER_PACING (WARNING) khi xếp loại OVER_PACING; NO_SPEND (WARNING) khi RUNNING, spend = 0 và tiến độ thời gian >= 20%; UNDER_PACING (WARNING) khi RUNNING, lệch <= -1500 bps và tiến độ >= 15%; LOW_ROAS (WARNING) khi RUNNING/ENDED, spend > 0 và giá trị chuyển đổi < spend. Thứ tự: mức độ (CRITICAL, WARNING, INFO), mã chiến dịch, mã cảnh báo.',
  suggestions:
    'Đề xuất điều chuyển giữa các chiến dịch status RUNNING và đang trong thời gian chạy. Nguồn: UNDER_PACING/NO_SPEND còn ngân sách; slack = min(ngân sách còn lại, floor(20% ngân sách)). Đích: ON_TRACK/OVER_PACING còn dư địa (budget - spend > 0) và có ROAS. Số tiền = min(slack nguồn, dư địa đích); dư địa đích trừ dần theo từng đề xuất; tối đa 10; nguồn theo slack giảm dần rồi mã tăng dần, đích theo ROAS giảm dần rồi mã tăng dần.',
  dailySeries:
    '14 ngày UTC gần nhất tính đến ngày của asOf (cũ -> mới), lấp đầy 0. spend/giá trị chuyển đổi lấy từ SPEND/CONVERTED; conversions = số dòng CONVERTED; tối đa 10.000 sự kiện (giữ mới nhất), truncated nếu vượt.',
  bounds:
    'Giới hạn: 500 chiến dịch (mới nhất theo startsAt/createdAt/id giảm dần), 5.000 dòng sự kiện có metadata batch (id tăng dần) và 10.000 sự kiện chuỗi ngày (mới nhất trước). Cờ truncated/truncation cho biết phần nào bị giới hạn.',
};

const AS_OF_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Strict asOf parser shared by JSON and CSV endpoints. Accepts only a full
 * ISO-8601 datetime with a timezone suffix (Z or ±HH:MM); date-only strings,
 * missing timezones and rolled-over calendar dates are rejected with 400.
 */
export function resolveAsOf(raw?: string, now: Date = new Date()): Date {
  if (raw === undefined) {
    if (!Number.isFinite(now.getTime())) throw new BadRequestException('Reference time is invalid');
    return new Date(now.getTime());
  }
  if (typeof raw !== 'string') {
    throw new BadRequestException('at must be an ISO-8601 datetime with timezone (e.g. 2026-01-15T12:00:00Z)');
  }
  const trimmed = raw.trim();
  if (!trimmed) throw new BadRequestException('at must not be empty');
  const match = AS_OF_RE.exec(trimmed);
  if (!match) {
    throw new BadRequestException('at must be an ISO-8601 datetime with timezone (e.g. 2026-01-15T12:00:00Z)');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new BadRequestException('at is not a valid calendar datetime');
  }
  const zone = match[8];
  if (zone !== 'Z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new BadRequestException('at has an invalid timezone offset');
    }
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) throw new BadRequestException('at is not a valid ISO-8601 datetime');
  return new Date(ms);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function maxBig(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** Matches MarketingService.finishCampaignStats: floor at two decimals, null when spend is zero. */
function roasOf(attributedValueVnd: bigint, spendVnd: bigint): number | null {
  return spendVnd === 0n ? null : Number((attributedValueVnd * 100n) / spendVnd) / 100;
}

function formatVndVi(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped} ₫`;
}

function formatPercentBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

interface InternalCampaign {
  result: MarketingPacingCampaign;
  budget: bigint;
  spend: bigint;
  attributed: bigint;
  remaining: bigint;
  gapBps: number;
  roas: number | null;
  lifecycle: PacingLifecycle;
  pacingStatus: PacingStatus;
  status: string;
  code: string;
  id: string;
  name: string;
  expectedSpendVnd: bigint;
}

interface DailyBucket {
  date: string;
  spendVnd: bigint;
  attributedValueVnd: bigint;
  conversions: number;
}

/**
 * Pure pacing/projection math over pre-aggregated data. Kept free of Prisma so
 * every formula, alert and suggestion is deterministic and unit-testable.
 */
export function computeMarketingPacing(input: PacingComputationInput): MarketingPacingReport {
  const asOfMs = input.asOf.getTime();
  if (!Number.isFinite(asOfMs)) throw new BadRequestException('asOf is invalid');

  const grouped = new Map<string, Map<string, { count: number; valueVnd: bigint }>>();
  for (const group of input.groups) {
    let byType = grouped.get(group.campaignId);
    if (!byType) {
      byType = new Map();
      grouped.set(group.campaignId, byType);
    }
    const entry = byType.get(group.type) ?? { count: 0, valueVnd: 0n };
    entry.count += group.count;
    entry.valueVnd += group.valueVnd;
    byType.set(group.type, entry);
  }

  // Only batch-size funnel rows add extra events beyond their single row count.
  const batchExtras = new Map<string, Map<string, number>>();
  for (const row of input.batchRows) {
    if (!FUNNEL_BATCHED_TYPES.has(row.type)) continue;
    const count = eventBatchCount(row.metadata);
    if (count <= 1) continue;
    let byType = batchExtras.get(row.campaignId);
    if (!byType) {
      byType = new Map();
      batchExtras.set(row.campaignId, byType);
    }
    byType.set(row.type, (byType.get(row.type) ?? 0) + (count - 1));
  }

  const pacingCounts: Record<PacingStatus, number> = {
    OVER_BUDGET: 0,
    OVER_PACING: 0,
    UNDER_PACING: 0,
    ON_TRACK: 0,
    NO_SPEND: 0,
    SCHEDULED: 0,
    ENDED: 0,
  };

  let totalBudgetVnd = 0n;
  let totalSpendVnd = 0n;
  let totalRemainingBudgetVnd = 0n;
  let totalAttributedValueVnd = 0n;
  let totalProjectedSpendVnd = 0n;
  let totalProjectedOverrunVnd = 0n;
  let activeRunningCount = 0;

  const internal: InternalCampaign[] = [];
  const results: MarketingPacingCampaign[] = [];
  const alerts: MarketingPacingAlert[] = [];

  for (const campaign of input.campaigns) {
    const byType = grouped.get(campaign.id);
    const extras = batchExtras.get(campaign.id);
    const countOf = (type: string) => (byType?.get(type)?.count ?? 0) + (extras?.get(type) ?? 0);
    const valueOf = (type: string) => byType?.get(type)?.valueVnd ?? 0n;

    const sent = countOf('SENT');
    const opened = countOf('OPENED');
    const clicked = countOf('CLICKED');
    const subscribed = countOf('SUBSCRIBED');
    // CONVERTED is one row = one conversion; never multiplied by batchCount.
    const converted = byType?.get('CONVERTED')?.count ?? 0;
    const spend = valueOf('SPEND');
    const attributed = valueOf('CONVERTED');
    const budget = campaign.budgetVnd;
    // budgetVnd = 0 nghĩa là "chưa đặt ngân sách", không phải trần 0 đồng: nếu
    // coi là trần thì mọi khoản chi đầu tiên sẽ biến chiến dịch thành CRITICAL.
    const hasBudget = budget > 0n;

    const startsAtMs = campaign.startsAt.getTime();
    const endsAtMs = campaign.endsAt.getTime();
    const totalDurationMs = Math.max(0, endsAtMs - startsAtMs);
    const elapsedMs = Math.min(Math.max(asOfMs - startsAtMs, 0), totalDurationMs);
    const lifecycle: PacingLifecycle =
      asOfMs < startsAtMs ? 'SCHEDULED' : asOfMs >= endsAtMs ? 'ENDED' : 'RUNNING';

    const totalDays = Math.max(1, Math.ceil(totalDurationMs / MS_PER_DAY));
    const daysRemaining = Math.max(0, Math.ceil((endsAtMs - asOfMs) / MS_PER_DAY));
    const timeProgressBps =
      totalDurationMs > 0
        ? Math.round((elapsedMs * Number(BPS_SCALE)) / totalDurationMs)
        : asOfMs >= endsAtMs
          ? Number(BPS_SCALE)
          : 0;

    const spendProgressBps = hasBudget
      ? Number((spend * BPS_SCALE) / budget)
      : 0;

    const expectedSpendVnd =
      hasBudget && totalDurationMs > 0 ? (budget * BigInt(elapsedMs)) / BigInt(totalDurationMs) : 0n;
    const pacingDeltaVnd = spend - expectedSpendVnd;
    // Không có ngân sách thì không có nhịp để lệch: mọi so sánh "% ngân sách"
    // đều là bịa, nên giữ 0 thay vì 100% khi đã phát sinh chi.
    const pacingGapBps = hasBudget ? spendProgressBps - timeProgressBps : 0;

    let projectedSpendVnd: bigint;
    if (lifecycle === 'ENDED') projectedSpendVnd = spend;
    else if (elapsedMs <= 0 || totalDurationMs <= 0) projectedSpendVnd = 0n;
    else projectedSpendVnd = (spend * BigInt(totalDurationMs)) / BigInt(elapsedMs);

    const projectedOverrunVnd = hasBudget && projectedSpendVnd > budget ? projectedSpendVnd - budget : 0n;
    const projectedRoas = projectedSpendVnd > 0n ? roasOf(attributed, projectedSpendVnd) : null;
    const remainingBudgetVnd = budget > spend ? budget - spend : 0n;
    const projectedRemainingVnd = remainingBudgetVnd;
    const roas = roasOf(attributed, spend);

    let pacingStatus: PacingStatus;
    if (hasBudget && spend > budget) pacingStatus = 'OVER_BUDGET';
    else if (lifecycle === 'SCHEDULED') pacingStatus = 'SCHEDULED';
    else if (lifecycle === 'ENDED') pacingStatus = 'ENDED';
    else if (spend === 0n && timeProgressBps >= NO_SPEND_TIME_BPS) pacingStatus = 'NO_SPEND';
    else if (!hasBudget) pacingStatus = 'ON_TRACK';
    else if (pacingGapBps >= OVER_PACING_GAP_BPS) pacingStatus = 'OVER_PACING';
    else if (pacingGapBps <= UNDER_PACING_GAP_BPS && timeProgressBps >= UNDER_PACING_TIME_BPS) {
      pacingStatus = 'UNDER_PACING';
    } else pacingStatus = 'ON_TRACK';

    const ctr = sent === 0 ? 0 : Math.round((clicked / sent) * 10_000) / 100;
    const cvr = sent === 0 ? 0 : Math.round((converted / sent) * 10_000) / 100;

    const result: MarketingPacingCampaign = {
      id: campaign.id,
      code: campaign.code,
      name: campaign.name,
      channel: campaign.channel,
      objective: campaign.objective,
      status: campaign.status,
      startsAt: campaign.startsAt.toISOString(),
      endsAt: campaign.endsAt.toISOString(),
      budgetVnd: budget.toString(),
      spendVnd: spend.toString(),
      remainingBudgetVnd: remainingBudgetVnd.toString(),
      attributedValueVnd: attributed.toString(),
      roas,
      funnel: { sent, opened, clicked, subscribed, converted },
      ctr,
      cvr,
      lifecycle,
      totalDays,
      timeProgressBps,
      daysRemaining,
      spendProgressBps,
      expectedSpendVnd: expectedSpendVnd.toString(),
      pacingDeltaVnd: pacingDeltaVnd.toString(),
      pacingGapBps,
      projectedSpendVnd: projectedSpendVnd.toString(),
      projectedOverrunVnd: projectedOverrunVnd.toString(),
      projectedRoas,
      projectedRemainingVnd: projectedRemainingVnd.toString(),
      pacingStatus,
      budgeted: hasBudget,
    };

    results.push(result);
    internal.push({
      result,
      budget,
      spend,
      attributed,
      remaining: remainingBudgetVnd,
      gapBps: pacingGapBps,
      roas,
      lifecycle,
      pacingStatus,
      status: campaign.status,
      code: campaign.code,
      id: campaign.id,
      name: campaign.name,
      expectedSpendVnd,
    });

    pacingCounts[pacingStatus] += 1;
    if (lifecycle === 'RUNNING') activeRunningCount += 1;
    totalBudgetVnd += budget;
    totalSpendVnd += spend;
    totalRemainingBudgetVnd += remainingBudgetVnd;
    totalAttributedValueVnd += attributed;
    totalProjectedSpendVnd += projectedSpendVnd;
    totalProjectedOverrunVnd += projectedOverrunVnd;

    const alertBase = {
      campaignId: campaign.id,
      campaignCode: campaign.code,
      campaignName: campaign.name,
      budgetVnd: budget.toString(),
      spendVnd: spend.toString(),
      expectedSpendVnd: expectedSpendVnd.toString(),
      attributedValueVnd: attributed.toString(),
      pacingGapBps,
      spendProgressBps,
      timeProgressBps,
      roas,
    };

    if (hasBudget && spend > budget) {
      alerts.push({
        ...alertBase,
        code: 'OVER_BUDGET',
        severity: 'CRITICAL',
        message: `Chiến dịch ${campaign.code} đã chi ${formatVndVi(spend)} vượt ngân sách ${formatVndVi(budget)} (vượt ${formatVndVi(spend - budget)}).`,
      });
    } else if (pacingStatus === 'OVER_PACING') {
      alerts.push({
        ...alertBase,
        code: 'OVER_PACING',
        severity: 'WARNING',
        message: `Chiến dịch ${campaign.code} chi nhanh hơn tiến độ: ${formatPercentBps(spendProgressBps)} ngân sách so với ${formatPercentBps(timeProgressBps)} thời gian (lệch +${pacingGapBps} bps).`,
      });
    } else if (pacingStatus === 'NO_SPEND') {
      alerts.push({
        ...alertBase,
        code: 'NO_SPEND',
        severity: 'WARNING',
        message: `Chiến dịch ${campaign.code} đã qua ${formatPercentBps(timeProgressBps)} thời gian nhưng chưa ghi nhận chi tiêu.`,
      });
    } else if (pacingStatus === 'UNDER_PACING') {
      alerts.push({
        ...alertBase,
        code: 'UNDER_PACING',
        severity: 'WARNING',
        message: `Chiến dịch ${campaign.code} chi chậm hơn tiến độ: ${formatPercentBps(spendProgressBps)} ngân sách so với ${formatPercentBps(timeProgressBps)} thời gian (lệch ${pacingGapBps} bps).`,
      });
    }

    if ((lifecycle === 'RUNNING' || lifecycle === 'ENDED') && spend > 0n && attributed < spend) {
      alerts.push({
        ...alertBase,
        code: 'LOW_ROAS',
        severity: 'WARNING',
        message: `Chiến dịch ${campaign.code} có ROAS ${(roas ?? 0).toFixed(2)} < 1: giá trị chuyển đổi ${formatVndVi(attributed)} thấp hơn chi tiêu ${formatVndVi(spend)}.`,
      });
    }
  }

  const severityRank: Record<PacingAlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  alerts.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      compareStrings(a.campaignCode, b.campaignCode) ||
      compareStrings(a.code, b.code) ||
      compareStrings(a.campaignId, b.campaignId),
  );

  // ---- Reallocation suggestions (advisory, deterministic, capped at 10) ----
  const sourcePool = internal
    .filter(
      (campaign) =>
        campaign.lifecycle === 'RUNNING' &&
        campaign.status === 'RUNNING' &&
        (campaign.pacingStatus === 'UNDER_PACING' || campaign.pacingStatus === 'NO_SPEND') &&
        campaign.remaining > 0n,
    )
    .map((campaign) => ({
      campaign,
      slack: minBig(campaign.remaining, (campaign.budget * BigInt(SOURCE_CAP_BPS)) / BPS_SCALE),
    }))
    .filter((entry) => entry.slack > 0n)
    .sort((a, b) => {
      if (a.slack !== b.slack) return a.slack > b.slack ? -1 : 1;
      return compareStrings(a.campaign.code, b.campaign.code) || compareStrings(a.campaign.id, b.campaign.id);
    });

  const targetPool = internal
    .filter(
      (campaign) =>
        campaign.lifecycle === 'RUNNING' &&
        campaign.status === 'RUNNING' &&
        (campaign.pacingStatus === 'ON_TRACK' || campaign.pacingStatus === 'OVER_PACING') &&
        campaign.remaining > 0n &&
        campaign.roas !== null,
    )
    .map((campaign) => ({
      campaign,
      headroom: campaign.remaining,
      roas: campaign.roas as number,
    }))
    .sort((a, b) => {
      if (a.roas !== b.roas) return b.roas - a.roas;
      return compareStrings(a.campaign.code, b.campaign.code) || compareStrings(a.campaign.id, b.campaign.id);
    });

  const suggestions: MarketingPacingSuggestion[] = [];
  for (const source of sourcePool) {
    if (suggestions.length >= SUGGESTION_MAX) break;
    const target = targetPool.find((candidate) => candidate.campaign.id !== source.campaign.id && candidate.headroom > 0n);
    if (!target) continue;
    const amount = minBig(source.slack, target.headroom);
    if (amount <= 0n) continue;
    target.headroom -= amount;
    suggestions.push({
      fromCampaignId: source.campaign.id,
      fromCode: source.campaign.code,
      fromName: source.campaign.name,
      toCampaignId: target.campaign.id,
      toCode: target.campaign.code,
      toName: target.campaign.name,
      amountVnd: amount.toString(),
      sourceGapBps: source.campaign.gapBps,
      targetRoas: target.roas,
      reason: `Điều chuyển ${formatVndVi(amount)} từ ${source.campaign.code} (lệch nhịp ${source.campaign.gapBps} bps) sang ${target.campaign.code} (ROAS ${target.roas.toFixed(2)}).`,
    });
  }

  // ---- 14 UTC days ending at asOf's UTC date, zero-filled oldest -> newest ----
  const asOfDayStartMs = Date.UTC(input.asOf.getUTCFullYear(), input.asOf.getUTCMonth(), input.asOf.getUTCDate());
  const seriesStartMs = asOfDayStartMs - (PACING_DAILY_DAYS - 1) * MS_PER_DAY;
  const buckets: DailyBucket[] = [];
  const bucketByDate = new Map<string, DailyBucket>();
  for (let index = 0; index < PACING_DAILY_DAYS; index += 1) {
    const date = new Date(seriesStartMs + index * MS_PER_DAY).toISOString().slice(0, 10);
    const bucket: DailyBucket = { date, spendVnd: 0n, attributedValueVnd: 0n, conversions: 0 };
    buckets.push(bucket);
    bucketByDate.set(date, bucket);
  }
  for (const event of input.dailyEvents) {
    const createdMs = event.createdAt.getTime();
    if (createdMs < seriesStartMs || createdMs > asOfMs) continue;
    const bucket = bucketByDate.get(event.createdAt.toISOString().slice(0, 10));
    if (!bucket) continue;
    if (event.type === 'SPEND') bucket.spendVnd += event.valueVnd;
    else if (event.type === 'CONVERTED') {
      bucket.conversions += 1;
      bucket.attributedValueVnd += event.valueVnd;
    }
  }
  const dailySeries: MarketingPacingDailyPoint[] = buckets.map((bucket) => ({
    date: bucket.date,
    spendVnd: bucket.spendVnd.toString(),
    attributedValueVnd: bucket.attributedValueVnd.toString(),
    conversions: bucket.conversions,
  }));

  const truncation = {
    campaigns: Boolean(input.campaignsTruncated),
    batches: Boolean(input.batchesTruncated),
    dailySeries: Boolean(input.dailySeriesTruncated),
  };

  return {
    asOf: input.asOf.toISOString(),
    truncated: truncation.campaigns || truncation.batches || truncation.dailySeries,
    truncation,
    definitions: { ...MARKETING_PACING_DEFINITIONS },
    summary: {
      totalCampaigns: input.campaigns.length,
      totalBudgetVnd: totalBudgetVnd.toString(),
      totalSpendVnd: totalSpendVnd.toString(),
      totalRemainingBudgetVnd: totalRemainingBudgetVnd.toString(),
      totalAttributedValueVnd: totalAttributedValueVnd.toString(),
      blendedRoas: roasOf(totalAttributedValueVnd, totalSpendVnd),
      totalProjectedSpendVnd: totalProjectedSpendVnd.toString(),
      totalProjectedOverrunVnd: totalProjectedOverrunVnd.toString(),
      pacingCounts,
      activeRunningCount,
      alertCount: alerts.length,
    },
    campaigns: results,
    alerts,
    suggestions,
    dailySeries,
  };
}

type RawGroupRow = {
  campaignId: string;
  type: string;
  _count?: { _all?: number } | null;
  _sum?: { valueVnd?: bigint | null } | null;
};

type RawBatchRow = {
  campaignId: string;
  type: string;
  metadata: unknown;
};

@Injectable()
export class MarketingPacingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Builds the pacing report as of `asOf` with bounded queries and no N+1:
   * one campaign read, one grouped event aggregation, one bounded batch-row
   * fetch and one bounded 14-day daily-series read.
   */
  async pacing(asOf: Date = new Date()): Promise<MarketingPacingReport> {
    if (!(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) {
      throw new BadRequestException('asOf must be a valid datetime');
    }

    const campaignRows = await this.prisma.marketingCampaign.findMany({
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: PACING_CAMPAIGN_CAP + 1,
      select: {
        id: true,
        code: true,
        name: true,
        channel: true,
        objective: true,
        status: true,
        budgetVnd: true,
        startsAt: true,
        endsAt: true,
      },
    });
    const campaignsTruncated = campaignRows.length > PACING_CAMPAIGN_CAP;
    const campaigns = campaignRows.slice(0, PACING_CAMPAIGN_CAP);
    const ids = campaigns.map((campaign) => campaign.id);

    const asOfDayStartMs = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
    const seriesStart = new Date(asOfDayStartMs - (PACING_DAILY_DAYS - 1) * MS_PER_DAY);

    const groupPromise: Promise<RawGroupRow[]> =
      ids.length === 0
        ? Promise.resolve([])
        : (this.prisma.marketingEvent.groupBy({
            by: ['campaignId', 'type'],
            where: { campaignId: { in: ids }, createdAt: { lte: asOf } },
            _count: { _all: true },
            _sum: { valueVnd: true },
          }) as unknown as Promise<RawGroupRow[]>);

    const batchPromise: Promise<RawBatchRow[]> =
      ids.length === 0
        ? Promise.resolve([])
        : this.prisma.$queryRaw<RawBatchRow[]>`
            SELECT "campaignId", "type", "metadata"
            FROM "MarketingEvent"
            WHERE "campaignId" IN (${Prisma.join(ids)})
              AND "createdAt" <= ${asOf}
              AND "metadata" IS NOT NULL
              AND "type" IN (${Prisma.join([...FUNNEL_BATCH_FETCH_TYPES])})
            ORDER BY "id" ASC
            LIMIT ${PACING_BATCH_ROW_CAP + 1}
          `;

    const dailyPromise = this.prisma.marketingEvent.findMany({
      where: { createdAt: { gte: seriesStart, lte: asOf } },
      select: { type: true, valueVnd: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PACING_DAILY_EVENT_CAP + 1,
    });

    const [groupRows, batchRowsRaw, dailyRowsRaw] = await Promise.all([
      groupPromise,
      batchPromise,
      dailyPromise,
    ]);

    const batchesTruncated = batchRowsRaw.length > PACING_BATCH_ROW_CAP;
    const dailySeriesTruncated = dailyRowsRaw.length > PACING_DAILY_EVENT_CAP;

    return computeMarketingPacing({
      asOf,
      campaigns: campaigns.map((campaign) => ({
        id: campaign.id,
        code: campaign.code,
        name: campaign.name,
        channel: campaign.channel,
        objective: campaign.objective,
        status: campaign.status,
        budgetVnd: campaign.budgetVnd,
        startsAt: campaign.startsAt,
        endsAt: campaign.endsAt,
      })),
      groups: groupRows.map((group) => ({
        campaignId: group.campaignId,
        type: group.type,
        count: group._count?._all ?? 0,
        valueVnd: group._sum?.valueVnd ?? 0n,
      })),
      batchRows: batchRowsRaw.slice(0, PACING_BATCH_ROW_CAP).map((row) => ({
        campaignId: row.campaignId,
        type: row.type,
        metadata: row.metadata,
      })),
      dailyEvents: dailyRowsRaw.slice(0, PACING_DAILY_EVENT_CAP).map((event) => ({
        type: event.type,
        valueVnd: event.valueVnd,
        createdAt: event.createdAt,
      })),
      campaignsTruncated,
      batchesTruncated,
      dailySeriesTruncated,
    });
  }
}

/** RFC-4180-style cell escaping; every scalar is neutralized against spreadsheet formula injection. */
export function csvCell(value: string | number | bigint | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | bigint | null | undefined>): string {
  return values.map(csvCell).join(',');
}

/**
 * Sectioned CSV export of the pacing report. Pure function so escaping and
 * section layout are testable without a database.
 */
export function buildMarketingPacingCsv(report: MarketingPacingReport): string {
  const lines: string[] = [];
  const { summary } = report;

  lines.push('section:summary');
  lines.push(csvLine(['metric', 'label', 'value', 'extra']));
  lines.push(csvLine(['as_of', 'Mốc đánh giá', report.asOf, `truncated=${report.truncated}`]));
  lines.push(csvLine(['total_campaigns', 'Tổng chiến dịch', summary.totalCampaigns, '']));
  lines.push(csvLine(['total_budget_vnd', 'Tổng ngân sách', summary.totalBudgetVnd, '']));
  lines.push(csvLine(['total_spend_vnd', 'Tổng đã chi', summary.totalSpendVnd, '']));
  lines.push(csvLine(['total_remaining_budget_vnd', 'Ngân sách còn lại', summary.totalRemainingBudgetVnd, '']));
  lines.push(csvLine(['total_attributed_value_vnd', 'Giá trị chuyển đổi', summary.totalAttributedValueVnd, '']));
  lines.push(csvLine(['blended_roas', 'ROAS tổng hợp', summary.blendedRoas ?? '', '']));
  lines.push(csvLine(['total_projected_spend_vnd', 'Dự báo chi cuối kỳ', summary.totalProjectedSpendVnd, '']));
  lines.push(csvLine(['total_projected_overrun_vnd', 'Dự báo vượt ngân sách', summary.totalProjectedOverrunVnd, '']));
  lines.push(csvLine(['active_running_count', 'Chiến dịch đang chạy', summary.activeRunningCount, '']));
  lines.push(csvLine(['alert_count', 'Số cảnh báo', summary.alertCount, '']));
  for (const status of PACING_STATUSES) {
    lines.push(csvLine(['pacing_count', status, summary.pacingCounts[status], `pacing_status=${status}`]));
  }

  lines.push('section:campaigns');
  lines.push(
    csvLine([
      'campaign_id',
      'code',
      'name',
      'channel',
      'objective',
      'status',
      'lifecycle',
      'pacing_status',
      'starts_at',
      'ends_at',
      'total_days',
      'days_remaining',
      'time_progress_bps',
      'spend_progress_bps',
      'budget_vnd',
      'spend_vnd',
      'remaining_budget_vnd',
      'expected_spend_vnd',
      'pacing_delta_vnd',
      'pacing_gap_bps',
      'attributed_value_vnd',
      'roas',
      'projected_spend_vnd',
      'projected_overrun_vnd',
      'projected_roas',
      'projected_remaining_vnd',
      'funnel_sent',
      'funnel_opened',
      'funnel_clicked',
      'funnel_subscribed',
      'funnel_converted',
      'ctr',
      'cvr',
    ]),
  );
  for (const campaign of report.campaigns) {
    lines.push(
      csvLine([
        campaign.id,
        campaign.code,
        campaign.name,
        campaign.channel,
        campaign.objective,
        campaign.status,
        campaign.lifecycle,
        campaign.pacingStatus,
        campaign.startsAt,
        campaign.endsAt,
        campaign.totalDays,
        campaign.daysRemaining,
        campaign.timeProgressBps,
        campaign.spendProgressBps,
        campaign.budgetVnd,
        campaign.spendVnd,
        campaign.remainingBudgetVnd,
        campaign.expectedSpendVnd,
        campaign.pacingDeltaVnd,
        campaign.pacingGapBps,
        campaign.attributedValueVnd,
        campaign.roas ?? '',
        campaign.projectedSpendVnd,
        campaign.projectedOverrunVnd,
        campaign.projectedRoas ?? '',
        campaign.projectedRemainingVnd,
        campaign.funnel.sent,
        campaign.funnel.opened,
        campaign.funnel.clicked,
        campaign.funnel.subscribed,
        campaign.funnel.converted,
        campaign.ctr,
        campaign.cvr,
      ]),
    );
  }

  lines.push('section:alerts');
  lines.push(
    csvLine([
      'campaign_id',
      'campaign_code',
      'code',
      'severity',
      'message',
      'budget_vnd',
      'spend_vnd',
      'expected_spend_vnd',
      'pacing_gap_bps',
      'spend_progress_bps',
      'time_progress_bps',
      'attributed_value_vnd',
      'roas',
    ]),
  );
  for (const alert of report.alerts) {
    lines.push(
      csvLine([
        alert.campaignId,
        alert.campaignCode,
        alert.code,
        alert.severity,
        alert.message,
        alert.budgetVnd,
        alert.spendVnd,
        alert.expectedSpendVnd,
        alert.pacingGapBps,
        alert.spendProgressBps,
        alert.timeProgressBps,
        alert.attributedValueVnd,
        alert.roas ?? '',
      ]),
    );
  }

  lines.push('section:suggestions');
  lines.push(
    csvLine([
      'from_campaign_id',
      'from_code',
      'to_campaign_id',
      'to_code',
      'amount_vnd',
      'source_gap_bps',
      'target_roas',
      'reason',
    ]),
  );
  for (const suggestion of report.suggestions) {
    lines.push(
      csvLine([
        suggestion.fromCampaignId,
        suggestion.fromCode,
        suggestion.toCampaignId,
        suggestion.toCode,
        suggestion.amountVnd,
        suggestion.sourceGapBps,
        suggestion.targetRoas,
        suggestion.reason,
      ]),
    );
  }

  lines.push('section:daily_series');
  lines.push(csvLine(['date', 'spend_vnd', 'attributed_value_vnd', 'conversions']));
  for (const point of report.dailySeries) {
    lines.push(csvLine([point.date, point.spendVnd, point.attributedValueVnd, point.conversions]));
  }

  return lines.join('\n');
}
