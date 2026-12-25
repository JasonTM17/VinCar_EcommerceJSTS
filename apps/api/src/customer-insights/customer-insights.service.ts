import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;

export const CUSTOMER_INSIGHTS_DEFAULT_DAYS = 180;
export const CUSTOMER_INSIGHTS_MIN_DAYS = 30;
export const CUSTOMER_INSIGHTS_MAX_DAYS = 730;
export const CUSTOMER_INSIGHTS_DEFAULT_MONTHS = 6;
export const CUSTOMER_INSIGHTS_MIN_MONTHS = 1;
export const CUSTOMER_INSIGHTS_MAX_MONTHS = 12;

export const CUSTOMER_LIST_DEFAULT_PAGE = 1;
export const CUSTOMER_LIST_MAX_PAGE = 1_000_000;
export const CUSTOMER_LIST_DEFAULT_LIMIT = 25;
export const CUSTOMER_LIST_MIN_LIMIT = 1;
export const CUSTOMER_LIST_MAX_LIMIT = 100;

/** Bounded customer universe (ordered by createdAt asc, id asc) shared by every report. */
export const CUSTOMER_UNIVERSE_LIMIT = 5000;
/** Bounded newest non-CANCELLED orders used for cohort retention. */
export const COHORT_ORDER_LIMIT = 20_000;
export const TOP_CUSTOMERS_LIMIT = 10;

export const HIGH_AT_RISK_RATE_BPS = 2500;
export const HIGH_AT_RISK_CRITICAL_BPS = 4000;
export const LOW_REPEAT_RATE_BPS = 2000;
export const LOW_REPEAT_MIN_CUSTOMERS = 5;
export const COHORT_DROP_BPS = 2000;
export const CUSTOMER_LIST_CHURN_DAYS = 180;

export const SEGMENT_KEYS = [
  'CHAMPIONS',
  'LOYAL',
  'NEW',
  'AT_RISK',
  'HIBERNATING',
  'PROMISING',
  'NO_ORDERS',
] as const;
export type CustomerSegment = (typeof SEGMENT_KEYS)[number];

export const SORT_KEYS = ['monetary', 'recency', 'orders', 'name'] as const;
export type CustomerSort = (typeof SORT_KEYS)[number];

export const SEGMENT_LABELS_VI: Record<CustomerSegment, string> = {
  CHAMPIONS: 'Khách hàng vàng',
  LOYAL: 'Trung thành',
  NEW: 'Mới mua',
  AT_RISK: 'Có nguy cơ rời bỏ',
  HIBERNATING: 'Tạm ngưng',
  PROMISING: 'Tiềm năng',
  NO_ORDERS: 'Chưa mua hàng',
};

export const CUSTOMER_INSIGHTS_DEFINITIONS: Record<string, string> = {
  window:
    'Reference time `now` is the validated `at` query param (ISO-8601 with timezone) or the server clock. `from` = now - days in UTC. Active customers and windowRevenueVnd use non-CANCELLED orders with createdAt in [from, now]. days is an integer 30..730 (default 180); months is an integer 1..12 (default 6).',
  universe:
    'Customer universe = users with role CUSTOMER ordered by (createdAt asc, id asc), bounded to the first 5000 rows; `truncated` is true when more exist. Every aggregate is computed only over this universe. Orders with status CANCELLED are excluded everywhere.',
  rfm:
    "All-time RFM uses each customer's non-CANCELLED orders with createdAt <= now. Recency = max(0, floor((now - lastOrderAt) / 1 day)); no orders -> R=0. Frequency = all-time non-CANCELLED order count. Monetary = all-time non-CANCELLED sum of Order.amountVnd (exact BigInt).",
  recencyScore: 'R score: days <= 30 -> 5; <= 60 -> 4; <= 120 -> 3; <= 240 -> 2; > 240 -> 1; no orders -> 0.',
  frequencyScore: 'F score: 1 order -> 1; 2 -> 2; 3-4 -> 3; 5-7 -> 4; >= 8 -> 5; no orders -> 0.',
  monetaryScore:
    'M score: among purchasers with positive all-time Monetary, sort ascending by exact BigInt value; each distinct value takes the quintile of its mid-rank (average of its first and last 0-based rank positions): score = clamp(floor(midRank * 5 / n) + 1, 1, 5), so ties always get the same score. A single positive spender scores 5; purchasers with non-positive spend score 1; no orders -> 0.',
  segments:
    'Deterministic precedence: NO_ORDERS (F=0); CHAMPIONS (R>=4 and F>=4); LOYAL (R>=3 and F>=3); NEW (R>=4 and F<=1); AT_RISK (R<=2 and F>=3); HIBERNATING (R<=2 and F<=2); PROMISING (any remaining customer with orders). segmentCounts is zero-filled for all 7 segments. winBackCustomers = AT_RISK + HIBERNATING.',
  cohort:
    "Cohort = UTC YYYY-MM of the customer's first non-CANCELLED order across all time. Cohorts shown are the `months` UTC calendar months ending in now's UTC month (oldest -> newest). Retention is computed from non-CANCELLED orders in [first day of oldest cohort month 00:00Z, now], bounded to the newest 20,000 orders (`cohortTruncated` when the cap is hit); a customer is retained at monthOffset k when they have any non-CANCELLED order in that calendar month. rateBps = round(retained * 10000 / size); size 0 -> 0.",
  revenue:
    'totalRevenueVnd = sum of all-time Monetary over the customer universe; windowRevenueVnd = sum of non-CANCELLED Order.amountVnd in [from, now]. avgLifetimeValueVnd = floor(totalRevenueVnd / customersWithOrders) (0 when no purchasers); avgOrdersPerCustomer = all-time non-CANCELLED orders / customersWithOrders rounded to 2 decimals. All VND values are BigInt serialized as decimal strings; no floating-point money.',
  rates:
    'Rates are integer basis points 0..10000 rounded half up (Math.round): 10000 bps = 100%; denominator 0 -> 0. repeatRateBps = repeatCustomers / totalCustomers; churnedCount = customers with >=1 order whose last non-CANCELLED order is before from; atRiskCount = AT_RISK segment count.',
  privacy:
    'Only masked email (first 1-2 local characters + *** + domain) is returned. Raw email and phone never appear in any JSON response or CSV export.',
  topCustomers:
    'Top 10 purchasers ordered by totalSpendVnd desc, orderCount desc, name asc, customerId asc.',
  alerts:
    'Deterministic advisory alerts: HIGH_AT_RISK_RATE when (AT_RISK or HIBERNATING or churned customers) / totalCustomers >= 25% (CRITICAL >= 40%); LOW_REPEAT_RATE when totalCustomers >= 5 and repeatRateBps < 20%; COHORT_DROP when the latest non-empty cohort that has reached monthOffset 1 retained < 20% in that month.',
  customersList:
    'Customer list uses the same bounded universe (5000) and all-time RFM. segment filter, sort (monetary|recency|orders|name) and pagination are applied in memory after computing rows. testDriveCount/serviceCount/reviewCount count all rows for the user regardless of status. riskFlags: NO_ORDERS, AT_RISK, HIBERNATING, or CHURNED when daysSinceLastOrder > 180.',
};

export interface CustomerInsightsParams {
  days: number;
  months: number;
  from: Date;
  now: Date;
  monthStart: Date;
  monthLabels: string[];
}

export interface CustomerListQuery {
  segment?: CustomerSegment;
  page: number;
  limit: number;
  sort: CustomerSort;
}

export type CustomerAlertCode = 'HIGH_AT_RISK_RATE' | 'LOW_REPEAT_RATE' | 'COHORT_DROP';
export type CustomerAlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface CustomerInsightsAlert {
  code: CustomerAlertCode;
  severity: CustomerAlertSeverity;
  count: number;
  valueBps?: number;
  message: string;
}

export interface RfmScores {
  r: number;
  f: number;
  m: number;
}

export interface SegmentSummaryRow {
  segment: CustomerSegment;
  count: number;
  customerShareBps: number;
  revenueVnd: string;
  revenueShareBps: number;
}

export interface CohortRetentionCell {
  monthOffset: number;
  month: string;
  retained: number;
  rateBps: number;
}

export interface CohortRow {
  cohort: string;
  size: number;
  retention: CohortRetentionCell[];
}

export interface TopCustomerRow {
  customerId: string;
  name: string;
  maskedEmail: string;
  orderCount: number;
  totalSpendVnd: string;
  lastOrderAt: string | null;
  daysSinceLastOrder: number | null;
  segment: CustomerSegment;
  rfm: RfmScores;
}

export interface CustomerInsightsReport {
  generatedAt: string;
  window: {
    days: number;
    months: number;
    fromIso: string;
    toIso: string;
    semantics: string;
  };
  summary: {
    totalCustomers: number;
    customersWithOrders: number;
    newCustomersInWindow: number;
    activeCustomers: number;
    repeatCustomers: number;
    repeatRateBps: number;
    totalRevenueVnd: string;
    windowRevenueVnd: string;
    avgLifetimeValueVnd: string;
    avgOrdersPerCustomer: number;
    atRiskCount: number;
    churnedCount: number;
    winBackCustomers: number;
  };
  segmentCounts: Record<CustomerSegment, number>;
  segments: SegmentSummaryRow[];
  monthLabels: string[];
  cohorts: CohortRow[];
  topCustomers: TopCustomerRow[];
  alerts: CustomerInsightsAlert[];
  truncated: boolean;
  cohortTruncated: boolean;
  definitions: Record<string, string>;
}

export interface CustomerListItem {
  customerId: string;
  name: string;
  maskedEmail: string;
  memberSince: string;
  orderCount: number;
  totalSpendVnd: string;
  avgOrderValueVnd: string;
  lastOrderAt: string | null;
  daysSinceLastOrder: number | null;
  rfm: RfmScores;
  segment: CustomerSegment;
  testDriveCount: number;
  serviceCount: number;
  reviewCount: number;
  riskFlags: string[];
}

export interface CustomerListResponse {
  data: CustomerListItem[];
  meta: {
    page: number;
    limit: number;
    total: number;
    pages: number;
    hasNext: boolean;
    truncated: boolean;
  };
  segments: CustomerSegment[];
}

interface RawCustomer {
  id: string;
  name: string;
  email: string;
  createdAt: Date | string;
}

interface OrderGroupRow {
  userId: string;
  _count?: { _all?: number | bigint | string | null } | null;
  _sum?: { amountVnd?: bigint | number | string | null } | null;
  _min?: { createdAt?: Date | string | null } | null;
  _max?: { createdAt?: Date | string | null } | null;
}

interface CountGroupRow {
  userId: string;
  _count?: { _all?: number | bigint | string | null } | null;
}

interface CohortOrderRow {
  userId: string;
  createdAt: Date | string;
}

interface BaseCustomerRow {
  customerId: string;
  name: string;
  maskedEmail: string;
  memberSince: Date;
  orderCount: number;
  totalSpend: bigint;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  daysSinceLastOrder: number | null;
  r: number;
  f: number;
  m: number;
  rfm: RfmScores;
  segment: CustomerSegment;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return 0n;
}

function toCount(value: unknown): number {
  if (typeof value === 'bigint') return value > 0n ? Number(value) : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 0;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

function compareText(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left < right) return -1;
  if (left > right) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareBigIntDesc(a: string, b: string): number {
  const left = toBigInt(a);
  const right = toBigInt(b);
  if (left === right) return 0;
  return left > right ? -1 : 1;
}

function bps(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || part <= 0 || whole <= 0) return 0;
  return Math.max(0, Math.min(10_000, Math.round((part * 10_000) / whole)));
}

function bigintBps(part: bigint, whole: bigint): number {
  if (part <= 0n || whole <= 0n) return 0;
  const rounded = (part * 10_000n + whole / 2n) / whole;
  const value = Number(rounded);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(10_000, value));
}

function avgOrdersPerCustomer(totalOrders: number, customersWithOrders: number): number {
  if (customersWithOrders <= 0) return 0;
  return Math.round((totalOrders * 100) / customersWithOrders) / 100;
}

/** Safe email masking: never returns the raw local part. */
export function maskEmail(email: string | null | undefined): string {
  if (typeof email !== 'string') return '***';
  const trimmed = email.trim();
  if (!trimmed) return '***';
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

/** R score 1..5 from days since last order; callers pass 0 for no orders. */
export function rfmRecencyScore(daysSinceLastOrder: number): number {
  if (!Number.isFinite(daysSinceLastOrder) || daysSinceLastOrder < 0) return 0;
  if (daysSinceLastOrder <= 30) return 5;
  if (daysSinceLastOrder <= 60) return 4;
  if (daysSinceLastOrder <= 120) return 3;
  if (daysSinceLastOrder <= 240) return 2;
  return 1;
}

/** F score 1..5 from all-time non-CANCELLED order count. */
export function rfmFrequencyScore(orderCount: number): number {
  if (!Number.isFinite(orderCount) || orderCount <= 0) return 0;
  if (orderCount === 1) return 1;
  if (orderCount === 2) return 2;
  if (orderCount <= 4) return 3;
  if (orderCount <= 7) return 4;
  return 5;
}

/** Deterministic segment precedence for an RFM (r, f) pair. */
export function rfmSegment(r: number, f: number): CustomerSegment {
  if (f <= 0) return 'NO_ORDERS';
  if (r >= 4 && f >= 4) return 'CHAMPIONS';
  if (r >= 3 && f >= 3) return 'LOYAL';
  if (r >= 4 && f <= 1) return 'NEW';
  if (r <= 2 && f >= 3) return 'AT_RISK';
  if (r <= 2 && f <= 2) return 'HIBERNATING';
  return 'PROMISING';
}

/**
 * Quintile M scores for positive spenders. Exact BigInt comparisons; ties share
 * the quintile of their mid-rank; a cohort of one positive spender scores 5.
 */
export function assignMonetaryQuintiles(
  spenders: Array<{ customerId: string; totalSpend: bigint }>,
): Map<string, number> {
  const scores = new Map<string, number>();
  const positive = spenders
    .filter((spender) => spender.totalSpend > 0n)
    .sort((a, b) => {
      if (a.totalSpend !== b.totalSpend) return a.totalSpend < b.totalSpend ? -1 : 1;
      if (a.customerId < b.customerId) return -1;
      if (a.customerId > b.customerId) return 1;
      return 0;
    });
  const n = positive.length;
  if (n === 0) return scores;
  if (n === 1) {
    scores.set(positive[0].customerId, 5);
    return scores;
  }
  let start = 0;
  while (start < n) {
    let end = start;
    while (end + 1 < n && positive[end + 1].totalSpend === positive[start].totalSpend) end += 1;
    const bucket = Math.floor(((start + end) * 5) / (2 * n));
    const score = Math.max(1, Math.min(5, bucket + 1));
    for (let index = start; index <= end; index += 1) scores.set(positive[index].customerId, score);
    start = end + 1;
  }
  return scores;
}

export function utcMonthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function buildUtcMonthLabels(now: Date, months: number): { monthLabels: string[]; monthStart: Date } {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1, 0, 0, 0, 0));
  const monthLabels: string[] = [];
  for (let index = 0; index < months; index += 1) {
    const cursor = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + index, 1, 0, 0, 0, 0));
    monthLabels.push(utcMonthKey(cursor));
  }
  return { monthLabels, monthStart };
}

function parseIntegerInRange(
  raw: string | number | undefined,
  field: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const message = `${field} must be an integer between ${min} and ${max}`;
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' && typeof raw !== 'number') throw new BadRequestException(message);
  const trimmed = String(raw).trim();
  if (trimmed === '') return fallback;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(message);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new BadRequestException(message);
  return parsed;
}

const ISO_DATETIME_WITH_TZ_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Validates an ISO-8601 datetime with explicit timezone (or returns the fallback). */
export function parseInsightsAt(raw: string | undefined, fallback: Date = new Date()): Date {
  if (raw === undefined) {
    if (!Number.isFinite(fallback.getTime())) throw new BadRequestException('Reference time is invalid');
    return fallback;
  }
  if (typeof raw !== 'string') throw new BadRequestException('at must be an ISO-8601 datetime with timezone');
  const trimmed = raw.trim();
  const match = ISO_DATETIME_WITH_TZ_RE.exec(trimmed);
  if (!match) throw new BadRequestException('at must be an ISO-8601 datetime with timezone');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new BadRequestException('at must be an ISO-8601 datetime with timezone');
  }
  const tz = match[7];
  if (tz !== 'Z') {
    const offsetHour = Number(tz.slice(1, 3));
    const offsetMinute = Number(tz.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new BadRequestException('at must be an ISO-8601 datetime with timezone');
    }
  }
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) {
    throw new BadRequestException('at must be an ISO-8601 datetime with timezone');
  }
  return parsed;
}

/** Strict shared parser for the dashboard, customer list and CSV export query params. */
export function parseInsightsQuery(
  query: { days?: string; months?: string; at?: string } = {},
  fallbackNow: Date = new Date(),
): CustomerInsightsParams {
  const days = parseIntegerInRange(
    query.days,
    'days',
    CUSTOMER_INSIGHTS_MIN_DAYS,
    CUSTOMER_INSIGHTS_MAX_DAYS,
    CUSTOMER_INSIGHTS_DEFAULT_DAYS,
  );
  const months = parseIntegerInRange(
    query.months,
    'months',
    CUSTOMER_INSIGHTS_MIN_MONTHS,
    CUSTOMER_INSIGHTS_MAX_MONTHS,
    CUSTOMER_INSIGHTS_DEFAULT_MONTHS,
  );
  const now = parseInsightsAt(query.at, fallbackNow);
  const from = new Date(now.getTime() - days * MS_PER_DAY);
  const { monthLabels, monthStart } = buildUtcMonthLabels(now, months);
  return { days, months, from, now, monthStart, monthLabels };
}

export function parseCustomerListQuery(
  query: { segment?: string; page?: string; limit?: string; sort?: string } = {},
): CustomerListQuery {
  let segment: CustomerSegment | undefined;
  if (query.segment !== undefined) {
    const trimmed = String(query.segment).trim();
    if (trimmed !== '') {
      if (!(SEGMENT_KEYS as readonly string[]).includes(trimmed)) {
        throw new BadRequestException(`segment must be one of ${SEGMENT_KEYS.join(', ')}`);
      }
      segment = trimmed as CustomerSegment;
    }
  }
  const page = parseIntegerInRange(
    query.page,
    'page',
    CUSTOMER_LIST_DEFAULT_PAGE,
    CUSTOMER_LIST_MAX_PAGE,
    CUSTOMER_LIST_DEFAULT_PAGE,
  );
  const limit = parseIntegerInRange(
    query.limit,
    'limit',
    CUSTOMER_LIST_MIN_LIMIT,
    CUSTOMER_LIST_MAX_LIMIT,
    CUSTOMER_LIST_DEFAULT_LIMIT,
  );
  let sort: CustomerSort = 'monetary';
  if (query.sort !== undefined) {
    const trimmed = String(query.sort).trim();
    if (trimmed !== '') {
      if (!(SORT_KEYS as readonly string[]).includes(trimmed)) {
        throw new BadRequestException(`sort must be one of ${SORT_KEYS.join(', ')}`);
      }
      sort = trimmed as CustomerSort;
    }
  }
  return { segment, page, limit, sort };
}

function buildBaseRows(customers: RawCustomer[], orderGroups: OrderGroupRow[], now: Date): BaseCustomerRow[] {
  const ordersByUser = new Map<string, OrderGroupRow>();
  for (const group of orderGroups) {
    if (group && typeof group.userId === 'string') ordersByUser.set(group.userId, group);
  }

  const draft = customers.map((customer) => {
    const customerId = typeof customer.id === 'string' ? customer.id : '';
    const rawName = typeof customer.name === 'string' ? customer.name.trim() : '';
    const name = rawName || 'Khách hàng';
    const maskedEmail = maskEmail(typeof customer.email === 'string' ? customer.email : undefined);
    const memberSince = toDate(customer.createdAt) ?? new Date(0);
    const group = ordersByUser.get(customerId);
    const orderCount = toCount(group?._count?._all);
    const totalSpend = orderCount > 0 ? toBigInt(group?._sum?.amountVnd) : 0n;
    const firstOrderAt = orderCount > 0 ? toDate(group?._min?.createdAt) : null;
    const lastOrderAt = orderCount > 0 ? toDate(group?._max?.createdAt) : null;
    const daysSinceLastOrder = lastOrderAt
      ? Math.max(0, Math.floor((now.getTime() - lastOrderAt.getTime()) / MS_PER_DAY))
      : null;
    const r = orderCount > 0 && daysSinceLastOrder !== null ? rfmRecencyScore(daysSinceLastOrder) : 0;
    const f = orderCount > 0 ? rfmFrequencyScore(orderCount) : 0;
    return {
      customerId,
      name,
      maskedEmail,
      memberSince,
      orderCount,
      totalSpend,
      firstOrderAt,
      lastOrderAt,
      daysSinceLastOrder,
      r,
      f,
    };
  });

  const spenders = draft
    .filter((row) => row.orderCount > 0 && row.totalSpend > 0n)
    .map((row) => ({ customerId: row.customerId, totalSpend: row.totalSpend }));
  const quintiles = assignMonetaryQuintiles(spenders);

  return draft.map((row) => {
    let m = 0;
    if (row.orderCount > 0) m = row.totalSpend > 0n ? (quintiles.get(row.customerId) ?? 1) : 1;
    const rfm: RfmScores = { r: row.r, f: row.f, m };
    return {
      ...row,
      m,
      rfm,
      segment: rfmSegment(row.r, row.f),
    };
  });
}

async function loadCustomerUniverse(
  prisma: PrismaService,
): Promise<{ customers: RawCustomer[]; ids: string[]; truncated: boolean }> {
  const rawCustomers = (await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
    select: { id: true, name: true, email: true, createdAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: CUSTOMER_UNIVERSE_LIMIT + 1,
  })) as unknown as RawCustomer[];
  const list = Array.isArray(rawCustomers) ? rawCustomers : [];
  const truncated = list.length > CUSTOMER_UNIVERSE_LIMIT;
  const customers = truncated ? list.slice(0, CUSTOMER_UNIVERSE_LIMIT) : list;
  const ids = customers
    .map((customer) => (typeof customer?.id === 'string' ? customer.id : ''))
    .filter((id): id is string => id.length > 0);
  return { customers, ids, truncated };
}

function compareTopCustomers(a: BaseCustomerRow, b: BaseCustomerRow): number {
  if (a.totalSpend !== b.totalSpend) return a.totalSpend > b.totalSpend ? -1 : 1;
  if (a.orderCount !== b.orderCount) return b.orderCount - a.orderCount;
  const byName = compareText(a.name, b.name);
  if (byName !== 0) return byName;
  return compareText(a.customerId, b.customerId);
}

function buildRiskFlags(row: BaseCustomerRow): string[] {
  const flags: string[] = [];
  if (row.orderCount === 0) {
    flags.push('NO_ORDERS');
    return flags;
  }
  if (row.segment === 'AT_RISK') flags.push('AT_RISK');
  if (row.segment === 'HIBERNATING') flags.push('HIBERNATING');
  if (row.daysSinceLastOrder !== null && row.daysSinceLastOrder > CUSTOMER_LIST_CHURN_DAYS) flags.push('CHURNED');
  return flags;
}

function compareMerchandise(a: CustomerListItem, b: CustomerListItem): number {
  return (
    compareBigIntDesc(a.totalSpendVnd, b.totalSpendVnd) ||
    b.orderCount - a.orderCount ||
    compareText(a.name, b.name) ||
    compareText(a.customerId, b.customerId)
  );
}

function sortComparator(sort: CustomerSort): (a: CustomerListItem, b: CustomerListItem) => number {
  switch (sort) {
    case 'recency':
      return (a, b) => {
        const left = a.daysSinceLastOrder;
        const right = b.daysSinceLastOrder;
        if (left === null || right === null) {
          if (left === null && right === null) return compareMerchandise(a, b);
          return left === null ? 1 : -1;
        }
        if (left !== right) return left - right;
        return compareMerchandise(a, b);
      };
    case 'orders':
      return (a, b) =>
        b.orderCount - a.orderCount ||
        compareBigIntDesc(a.totalSpendVnd, b.totalSpendVnd) ||
        compareText(a.name, b.name) ||
        compareText(a.customerId, b.customerId);
    case 'name':
      return (a, b) => compareText(a.name, b.name) || compareText(a.customerId, b.customerId);
    case 'monetary':
    default:
      return compareMerchandise;
  }
}

@Injectable()
export class CustomerInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async insights(params: CustomerInsightsParams): Promise<CustomerInsightsReport> {
    const { days, months, from, now, monthStart, monthLabels } = params;
    if (!Number.isFinite(now.getTime())) throw new BadRequestException('Reference time is invalid');

    const { customers, ids, truncated: customersTruncated } = await loadCustomerUniverse(this.prisma);

    let orderGroups: OrderGroupRow[] = [];
    let windowGroups: OrderGroupRow[] = [];
    let cohortOrders: CohortOrderRow[] = [];
    let cohortTruncated = false;

    if (ids.length > 0) {
      const userIdIn = { in: ids };
      const [allTimeGroups, windowOrderGroups, cohortOrderRows] = await Promise.all([
        this.prisma.order.groupBy({
          by: ['userId'],
          where: { userId: userIdIn, status: { not: 'CANCELLED' }, createdAt: { lte: now } },
          _count: { _all: true },
          _sum: { amountVnd: true },
          _min: { createdAt: true },
          _max: { createdAt: true },
        }),
        this.prisma.order.groupBy({
          by: ['userId'],
          where: { userId: userIdIn, status: { not: 'CANCELLED' }, createdAt: { gte: from, lte: now } },
          _count: { _all: true },
          _sum: { amountVnd: true },
        }),
        this.prisma.order.findMany({
          where: { userId: userIdIn, status: { not: 'CANCELLED' }, createdAt: { gte: monthStart, lte: now } },
          select: { userId: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: COHORT_ORDER_LIMIT + 1,
        }),
      ]);
      orderGroups = (allTimeGroups ?? []) as unknown as OrderGroupRow[];
      windowGroups = (windowOrderGroups ?? []) as unknown as OrderGroupRow[];
      const cohortRowsRaw = (cohortOrderRows ?? []) as unknown as CohortOrderRow[];
      cohortTruncated = cohortRowsRaw.length > COHORT_ORDER_LIMIT;
      cohortOrders = cohortTruncated ? cohortRowsRaw.slice(0, COHORT_ORDER_LIMIT) : cohortRowsRaw;
    }

    const rows = buildBaseRows(customers, orderGroups, now);
    const totalCustomers = rows.length;

    const segmentCounts: Record<CustomerSegment, number> = {
      CHAMPIONS: 0,
      LOYAL: 0,
      NEW: 0,
      AT_RISK: 0,
      HIBERNATING: 0,
      PROMISING: 0,
      NO_ORDERS: 0,
    };
    const segmentRevenue = new Map<CustomerSegment, bigint>(SEGMENT_KEYS.map((key) => [key, 0n]));

    let totalRevenue = 0n;
    let totalOrders = 0;
    let customersWithOrders = 0;
    let repeatCustomers = 0;
    let newCustomersInWindow = 0;
    let churnedCount = 0;
    let riskUnionCount = 0;

    for (const row of rows) {
      segmentCounts[row.segment] += 1;
      segmentRevenue.set(row.segment, (segmentRevenue.get(row.segment) ?? 0n) + row.totalSpend);
      totalRevenue += row.totalSpend;
      totalOrders += row.orderCount;
      if (row.memberSince.getTime() >= from.getTime()) newCustomersInWindow += 1;
      if (row.orderCount > 0) {
        customersWithOrders += 1;
        if (row.orderCount >= 2) repeatCustomers += 1;
        const churned = row.lastOrderAt !== null && row.lastOrderAt.getTime() < from.getTime();
        if (churned) churnedCount += 1;
        if (row.segment === 'AT_RISK' || row.segment === 'HIBERNATING' || churned) riskUnionCount += 1;
      }
    }

    let windowRevenue = 0n;
    let activeCustomers = 0;
    for (const group of windowGroups) {
      if (!group) continue;
      const count = toCount(group._count?._all);
      if (count <= 0) continue;
      activeCustomers += 1;
      windowRevenue += toBigInt(group._sum?.amountVnd);
    }

    const repeatRateBps = bps(repeatCustomers, totalCustomers);
    const avgLifetimeValueVnd = customersWithOrders > 0 ? (totalRevenue / BigInt(customersWithOrders)).toString() : '0';
    const avgOrders = avgOrdersPerCustomer(totalOrders, customersWithOrders);
    const atRiskCount = segmentCounts.AT_RISK;
    const winBackCustomers = segmentCounts.AT_RISK + segmentCounts.HIBERNATING;

    const segments: SegmentSummaryRow[] = SEGMENT_KEYS.map((segment) => {
      const count = segmentCounts[segment];
      const revenue = segmentRevenue.get(segment) ?? 0n;
      return {
        segment,
        count,
        customerShareBps: bps(count, totalCustomers),
        revenueVnd: revenue.toString(),
        revenueShareBps: bigintBps(revenue, totalRevenue),
      };
    });

    const ordersByUserMonth = new Map<string, Set<string>>();
    for (const order of cohortOrders) {
      const userId = typeof order?.userId === 'string' ? order.userId : '';
      if (!userId) continue;
      const createdAt = toDate(order.createdAt);
      if (!createdAt) continue;
      const monthKey = utcMonthKey(createdAt);
      let months = ordersByUserMonth.get(userId);
      if (!months) {
        months = new Set<string>();
        ordersByUserMonth.set(userId, months);
      }
      months.add(monthKey);
    }

    const monthIndex = new Map(monthLabels.map((label, index) => [label, index]));
    const cohortMembers: BaseCustomerRow[][] = monthLabels.map(() => []);
    for (const row of rows) {
      if (!row.firstOrderAt) continue;
      const index = monthIndex.get(utcMonthKey(row.firstOrderAt));
      if (index === undefined) continue;
      cohortMembers[index].push(row);
    }

    const cohorts: CohortRow[] = monthLabels.map((month, index) => {
      const members = cohortMembers[index];
      const size = members.length;
      const retention: CohortRetentionCell[] = [];
      for (let offset = 0; offset <= months - 1 - index; offset += 1) {
        const targetMonth = monthLabels[index + offset];
        let retained = 0;
        if (size > 0) {
          for (const member of members) {
            if (ordersByUserMonth.get(member.customerId)?.has(targetMonth)) retained += 1;
          }
        }
        retention.push({
          monthOffset: offset,
          month: targetMonth,
          retained,
          rateBps: size > 0 ? Math.max(0, Math.min(10_000, Math.round((retained * 10_000) / size))) : 0,
        });
      }
      return { cohort: month, size, retention };
    });

    const alerts: CustomerInsightsAlert[] = [];
    if (totalCustomers > 0) {
      const riskBps = bps(riskUnionCount, totalCustomers);
      if (riskBps >= HIGH_AT_RISK_RATE_BPS) {
        alerts.push({
          code: 'HIGH_AT_RISK_RATE',
          severity: riskBps >= HIGH_AT_RISK_CRITICAL_BPS ? 'CRITICAL' : 'WARNING',
          count: riskUnionCount,
          valueBps: riskBps,
          message: `${riskUnionCount}/${totalCustomers} khách hàng (${(riskBps / 100).toFixed(1)}%) có nguy cơ rời bỏ hoặc đã quá ${days} ngày chưa mua lại.`,
        });
      }
    }
    if (totalCustomers >= LOW_REPEAT_MIN_CUSTOMERS && repeatRateBps < LOW_REPEAT_RATE_BPS) {
      alerts.push({
        code: 'LOW_REPEAT_RATE',
        severity: 'WARNING',
        count: totalCustomers - repeatCustomers,
        valueBps: repeatRateBps,
        message: `Tỷ lệ khách quay lại chỉ ${(repeatRateBps / 100).toFixed(1)}% (${repeatCustomers}/${totalCustomers}), dưới ngưỡng ${LOW_REPEAT_RATE_BPS / 100}%.`,
      });
    }
    if (months >= 2) {
      for (let index = months - 2; index >= 0; index -= 1) {
        const cohort = cohorts[index];
        if (cohort.size <= 0) continue;
        const monthOne = cohort.retention.find((cell) => cell.monthOffset === 1);
        if (monthOne && monthOne.rateBps < COHORT_DROP_BPS) {
          alerts.push({
            code: 'COHORT_DROP',
            severity: 'WARNING',
            count: cohort.size - monthOne.retained,
            valueBps: monthOne.rateBps,
            message: `Nhóm khách mua lần đầu tháng ${cohort.cohort} chỉ có ${(monthOne.rateBps / 100).toFixed(1)}% quay lại ở tháng kế tiếp (${monthOne.retained}/${cohort.size}).`,
          });
        }
        break;
      }
    }

    const topCustomers: TopCustomerRow[] = rows
      .filter((row) => row.orderCount > 0)
      .sort(compareTopCustomers)
      .slice(0, TOP_CUSTOMERS_LIMIT)
      .map((row) => ({
        customerId: row.customerId,
        name: row.name,
        maskedEmail: row.maskedEmail,
        orderCount: row.orderCount,
        totalSpendVnd: row.totalSpend.toString(),
        lastOrderAt: row.lastOrderAt ? row.lastOrderAt.toISOString() : null,
        daysSinceLastOrder: row.daysSinceLastOrder,
        segment: row.segment,
        rfm: { ...row.rfm },
      }));

    return {
      generatedAt: now.toISOString(),
      window: {
        days,
        months,
        fromIso: from.toISOString(),
        toIso: now.toISOString(),
        semantics: 'UTC [from, now] for activity window; calendar UTC months for cohorts',
      },
      summary: {
        totalCustomers,
        customersWithOrders,
        newCustomersInWindow,
        activeCustomers,
        repeatCustomers,
        repeatRateBps,
        totalRevenueVnd: totalRevenue.toString(),
        windowRevenueVnd: windowRevenue.toString(),
        avgLifetimeValueVnd,
        avgOrdersPerCustomer: avgOrders,
        atRiskCount,
        churnedCount,
        winBackCustomers,
      },
      segmentCounts,
      segments,
      monthLabels: [...monthLabels],
      cohorts,
      topCustomers,
      alerts,
      truncated: customersTruncated || cohortTruncated,
      cohortTruncated,
      definitions: { ...CUSTOMER_INSIGHTS_DEFINITIONS },
    };
  }

  async listCustomers(query: CustomerListQuery, now: Date = new Date()): Promise<CustomerListResponse> {
    if (!Number.isFinite(now.getTime())) throw new BadRequestException('Reference time is invalid');

    const { customers, ids, truncated } = await loadCustomerUniverse(this.prisma);

    let orderGroups: OrderGroupRow[] = [];
    let testDriveGroups: CountGroupRow[] = [];
    let serviceGroups: CountGroupRow[] = [];
    let reviewGroups: CountGroupRow[] = [];

    if (ids.length > 0) {
      const userIdIn = { in: ids };
      const [orderResult, testDriveResult, serviceResult, reviewResult] = await Promise.all([
        this.prisma.order.groupBy({
          by: ['userId'],
          where: { userId: userIdIn, status: { not: 'CANCELLED' }, createdAt: { lte: now } },
          _count: { _all: true },
          _sum: { amountVnd: true },
          _min: { createdAt: true },
          _max: { createdAt: true },
        }),
        this.prisma.testDrive.groupBy({
          by: ['userId'],
          where: { userId: userIdIn },
          _count: { _all: true },
        }),
        this.prisma.serviceAppointment.groupBy({
          by: ['userId'],
          where: { userId: userIdIn },
          _count: { _all: true },
        }),
        this.prisma.vehicleReview.groupBy({
          by: ['userId'],
          where: { userId: userIdIn },
          _count: { _all: true },
        }),
      ]);
      orderGroups = (orderResult ?? []) as unknown as OrderGroupRow[];
      testDriveGroups = (testDriveResult ?? []) as unknown as CountGroupRow[];
      serviceGroups = (serviceResult ?? []) as unknown as CountGroupRow[];
      reviewGroups = (reviewResult ?? []) as unknown as CountGroupRow[];
    }

    const rows = buildBaseRows(customers, orderGroups, now);

    const toCountMap = (groups: CountGroupRow[]): Map<string, number> => {
      const map = new Map<string, number>();
      for (const group of groups) {
        if (group && typeof group.userId === 'string') map.set(group.userId, toCount(group._count?._all));
      }
      return map;
    };
    const testDriveByUser = toCountMap(testDriveGroups);
    const serviceByUser = toCountMap(serviceGroups);
    const reviewByUser = toCountMap(reviewGroups);

    const items: CustomerListItem[] = rows.map((row) => ({
      customerId: row.customerId,
      name: row.name,
      maskedEmail: row.maskedEmail,
      memberSince: row.memberSince.toISOString(),
      orderCount: row.orderCount,
      totalSpendVnd: row.totalSpend.toString(),
      avgOrderValueVnd: row.orderCount > 0 ? (row.totalSpend / BigInt(row.orderCount)).toString() : '0',
      lastOrderAt: row.lastOrderAt ? row.lastOrderAt.toISOString() : null,
      daysSinceLastOrder: row.daysSinceLastOrder,
      rfm: { ...row.rfm },
      segment: row.segment,
      testDriveCount: testDriveByUser.get(row.customerId) ?? 0,
      serviceCount: serviceByUser.get(row.customerId) ?? 0,
      reviewCount: reviewByUser.get(row.customerId) ?? 0,
      riskFlags: buildRiskFlags(row),
    }));

    const filtered = query.segment ? items.filter((item) => item.segment === query.segment) : items;
    filtered.sort(sortComparator(query.sort));

    const total = filtered.length;
    const pages = total === 0 ? 0 : Math.ceil(total / query.limit);
    const start = (query.page - 1) * query.limit;
    const data = start >= total ? [] : filtered.slice(start, start + query.limit);

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        pages,
        hasNext: query.page < pages,
        truncated,
      },
      segments: [...SEGMENT_KEYS],
    };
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

export const CUSTOMER_INSIGHTS_CSV_HEADER =
  'section,key,label,count,amount_vnd,rate_bps,month_offset,cohort_size,retained,extra';

/**
 * Sectioned CSV export of the aggregate customer-insights report. Pure function:
 * no customer rows, names or emails ever appear in the output.
 */
export function buildCustomerInsightsCsv(report: CustomerInsightsReport): string {
  const lines: string[] = [CUSTOMER_INSIGHTS_CSV_HEADER];
  const summary = report.summary;

  lines.push(
    csvLine([
      'window',
      'window',
      `${report.window.fromIso}..${report.window.toIso}`,
      '',
      '',
      '',
      '',
      '',
      '',
      `days=${report.window.days};months=${report.window.months};generated_at=${report.generatedAt};truncated=${report.truncated};cohort_truncated=${report.cohortTruncated}`,
    ]),
  );

  lines.push(csvLine(['summary', 'total_customers', 'Tổng khách hàng', summary.totalCustomers, '', '', '', '', '', '']));
  lines.push(
    csvLine(['summary', 'customers_with_orders', 'Khách đã mua hàng', summary.customersWithOrders, '', '', '', '', '', '']),
  );
  lines.push(
    csvLine([
      'summary',
      'new_customers_in_window',
      'Khách mới trong kỳ',
      summary.newCustomersInWindow,
      '',
      '',
      '',
      '',
      '',
      '',
    ]),
  );
  lines.push(
    csvLine([
      'summary',
      'active_customers',
      'Khách hoạt động trong kỳ',
      summary.activeCustomers,
      '',
      '',
      '',
      '',
      '',
      '',
    ]),
  );
  lines.push(
    csvLine([
      'summary',
      'repeat_customers',
      'Khách quay lại',
      summary.repeatCustomers,
      '',
      summary.repeatRateBps,
      '',
      '',
      '',
      `repeat_rate_bps=${summary.repeatRateBps}`,
    ]),
  );
  lines.push(
    csvLine(['summary', 'total_revenue', 'Tổng doanh thu', '', summary.totalRevenueVnd, '', '', '', '', '']),
  );
  lines.push(
    csvLine(['summary', 'window_revenue', 'Doanh thu trong kỳ', '', summary.windowRevenueVnd, '', '', '', '', '']),
  );
  lines.push(
    csvLine(['summary', 'avg_lifetime_value', 'LTV trung bình', '', summary.avgLifetimeValueVnd, '', '', '', '', '']),
  );
  lines.push(
    csvLine([
      'summary',
      'avg_orders_per_customer',
      'Đơn trung bình mỗi khách',
      '',
      '',
      '',
      '',
      '',
      '',
      `avg_orders_per_customer=${summary.avgOrdersPerCustomer}`,
    ]),
  );
  lines.push(
    csvLine(['summary', 'at_risk_customers', 'Khách có nguy cơ rời bỏ', summary.atRiskCount, '', '', '', '', '', '']),
  );
  lines.push(
    csvLine(['summary', 'churned_customers', 'Khách đã rời bỏ', summary.churnedCount, '', '', '', '', '', '']),
  );
  lines.push(
    csvLine(['summary', 'win_back_customers', 'Khách cần win-back', summary.winBackCustomers, '', '', '', '', '', '']),
  );

  for (const segment of report.segments) {
    lines.push(
      csvLine([
        'segment',
        segment.segment,
        SEGMENT_LABELS_VI[segment.segment] ?? segment.segment,
        segment.count,
        segment.revenueVnd,
        segment.customerShareBps,
        '',
        '',
        '',
        `revenue_share_bps=${segment.revenueShareBps}`,
      ]),
    );
  }

  for (const cohort of report.cohorts) {
    for (const cell of cohort.retention) {
      lines.push(
        csvLine([
          'cohort',
          cohort.cohort,
          cell.month,
          cell.retained,
          '',
          cell.rateBps,
          cell.monthOffset,
          cohort.size,
          cell.retained,
          `cohort_size=${cohort.size}`,
        ]),
      );
    }
  }

  for (const alert of report.alerts) {
    lines.push(
      csvLine([
        'alert',
        alert.code,
        alert.severity,
        alert.count,
        '',
        alert.valueBps ?? '',
        '',
        '',
        '',
        alert.message,
      ]),
    );
  }

  return lines.join('\n');
}
