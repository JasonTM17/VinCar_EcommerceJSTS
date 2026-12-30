import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;

export const PROMOTION_ANALYTICS_DEFAULT_DAYS = 30;
export const PROMOTION_ANALYTICS_MAX_DAYS = 366;
/** Per-quote breakdown (statuses, promotion attribution, conversions) is bounded to the newest quotes in the window. */
export const PROMOTION_ANALYSIS_QUOTE_LIMIT = 10_000;
/** Promotion discount / quote value at or above this share raises an advisory alert (10%). */
export const HIGH_DISCOUNT_SHARE_BPS = 1_000;

export const PROMOTION_ANALYTICS_DEFINITIONS: Record<string, string> = {
  window:
    'Half-open interval [from, to) in UTC. YYYY-MM-DD values start at 00:00:00.000Z; a date-only `to` is advanced to the next UTC midnight so the named end date is included. Defaults to the 30 days ending now. Maximum window length is 366 days.',
  quoteFunnel:
    'Quotes are filtered by Quote.createdAt in the window. totalQuotes, totalQuoteValueVnd and avgQuoteValueVnd are exact database count/sum/floor-average values. Per-quote fields (statusCounts, promotion attribution, conversions, orders and GMV) analyze the newest 10,000 quotes by (createdAt desc, id desc); `truncated` is true when the window contains more.',
  conversion:
    'A quote is converted when at least one attached order has a status other than CANCELLED. conversionRateBps = floor(convertedQuotes * 10000 / analyzedQuotes); 10000 bps = 100%. ordersFromQuotes counts non-CANCELLED orders attached to analyzed quotes; orderedGmvVnd sums their amountVnd.',
  promotionAttribution:
    'Promotions are read from Quote.snapshot.promotions entries ({ code, name, discountVnd }). Malformed entries are ignored and malformed discountVnd values count as 0. A quote counts at most once per code; duplicate codes on one quote have their discounts summed. discountVnd sums snapshot discounts; gmvVnd and orderCount use non-CANCELLED orders on those quotes. Stacked promotions share the same quote/order GMV, so promotion rows are not additive. Promotions present in the database with zero usage are included; snapshot codes missing from the database appear with status UNKNOWN.',
  couponAttribution:
    'Coupon performance aggregates CouponRedemption rows with createdAt in the window, joined to their Order and grouped by coupon. redemptions counts all redemption rows; discountVnd sums redemption discountVnd; orderGmvVnd sums amountVnd of non-CANCELLED orders only. Coupons with zero redemptions are included. cancelledRedemptions is structurally 0: an order cancellation deletes its redemption row inside the order transaction (to release usage limits), so this field must never be read as "no cancellations happened".',
  money:
    'All VND amounts are integer BigInt values serialized as decimal strings. Averages round down (integer floor division); no floating-point arithmetic is used for money.',
  rates: 'Rates are integer basis points (bps) truncated toward zero: 10000 bps = 100%.',
};

export interface PromotionAnalyticsWindow {
  from: Date;
  to: Date;
  fromIso: string;
  toIso: string;
}

export interface SnapshotPromotion {
  code: string;
  name: string | null;
  discountVnd: bigint;
}

export interface PromotionPerformanceRow {
  code: string;
  name: string;
  status: string;
  quoteCount: number;
  convertedQuoteCount: number;
  orderCount: number;
  conversionRateBps: number;
  discountVnd: string;
  gmvVnd: string;
  avgDiscountPerQuoteVnd: string;
  quoteValueVnd: string;
  discountShareBps: number;
}

export interface CouponPerformanceRow {
  couponId: string;
  code: string;
  name: string;
  status: string;
  redemptions: number;
  cancelledRedemptions: number;
  nonCancelledRedemptions: number;
  discountVnd: string;
  orderGmvVnd: string;
  avgDiscountPerRedemptionVnd: string;
}

export type PromotionAlertCode = 'PROMOTION_NO_CONVERSION' | 'PROMOTION_HIGH_DISCOUNT_SHARE' | 'COUPON_ZERO_REDEMPTIONS';

export interface PromotionAlert {
  code: PromotionAlertCode;
  severity: 'info' | 'warning' | 'critical';
  subject: string;
  promotionCode?: string;
  couponCode?: string;
  quoteCount?: number;
  valueBps?: number;
}

export interface PromotionPerformanceReport {
  window: {
    fromIso: string;
    toIso: string;
    semantics: string;
    maxDays: number;
  };
  truncated: boolean;
  analyzedQuotes: number;
  quoteFunnel: {
    totalQuotes: number;
    analyzedQuotes: number;
    totalQuoteValueVnd: string;
    avgQuoteValueVnd: string;
    statusCounts: Record<string, number>;
    convertedQuotes: number;
    conversionRateBps: number;
    ordersFromQuotes: number;
    orderedGmvVnd: string;
    quotesWithPromotion: number;
    quotesWithoutPromotion: number;
    totalPromotionDiscountVnd: string;
  };
  promotions: PromotionPerformanceRow[];
  coupons: CouponPerformanceRow[];
  alerts: PromotionAlert[];
  definitions: Record<string, string>;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

interface ParsedBound {
  date: Date;
  dateOnly: boolean;
}

function parseWindowBound(raw: string, bound: 'from' | 'to'): ParsedBound {
  const trimmed = raw.trim();
  if (!trimmed) throw new BadRequestException(`${bound} must not be empty`);
  const dateOnlyMatch = DATE_ONLY_RE.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      throw new BadRequestException(`${bound} is not a valid calendar date`);
    }
    return { date, dateOnly: true };
  }
  if (!ISO_DATETIME_RE.test(trimmed)) {
    throw new BadRequestException(`${bound} must be YYYY-MM-DD or an ISO-8601 datetime with timezone`);
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) throw new BadRequestException(`${bound} is not a valid ISO-8601 datetime`);
  return { date: new Date(ms), dateOnly: false };
}

/**
 * Strict window parser shared by the JSON report and CSV export.
 * Defaults to the 30 days ending at `now`, enforces from < to, and caps the
 * window at 366 days. Date-only `to` is treated as an inclusive UTC calendar
 * day by advancing it to the next midnight (half-open interval).
 */
export function resolvePromotionAnalyticsWindow(
  query: { from?: string; to?: string },
  now: Date = new Date(),
): PromotionAnalyticsWindow {
  if (!Number.isFinite(now.getTime())) throw new BadRequestException('Reference time is invalid');

  let to: Date;
  if (query.to === undefined) {
    to = new Date(now.getTime());
  } else {
    const parsedTo = parseWindowBound(query.to, 'to');
    to = parsedTo.dateOnly ? new Date(parsedTo.date.getTime() + MS_PER_DAY) : parsedTo.date;
  }

  let from: Date;
  if (query.from === undefined) {
    from = new Date(to.getTime() - PROMOTION_ANALYTICS_DEFAULT_DAYS * MS_PER_DAY);
  } else {
    from = parseWindowBound(query.from, 'from').date;
  }

  if (from.getTime() >= to.getTime()) {
    throw new BadRequestException('from must be before to');
  }
  if (to.getTime() - from.getTime() > PROMOTION_ANALYTICS_MAX_DAYS * MS_PER_DAY) {
    throw new BadRequestException(`window must be at most ${PROMOTION_ANALYTICS_MAX_DAYS} days`);
  }

  return {
    from,
    to,
    fromIso: from.toISOString(),
    toIso: to.toISOString(),
  };
}

function parseSnapshotDiscount(value: unknown): bigint {
  if (typeof value === 'bigint') return value >= 0n ? value : 0n;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : 0n;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return BigInt(trimmed);
  }
  return 0n;
}

/**
 * Defensive reader for Quote.snapshot.promotions. Never throws: malformed
 * snapshots, non-array promotion fields, missing codes and junk discounts
 * degrade to safe defaults. Duplicate codes on one quote are merged so the
 * quote is counted once per code.
 */
export function parseSnapshotPromotions(snapshot: unknown): SnapshotPromotion[] {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return [];
  const rawPromotions = (snapshot as Record<string, unknown>).promotions;
  if (!Array.isArray(rawPromotions)) return [];

  const result: SnapshotPromotion[] = [];
  const indexByCode = new Map<string, number>();
  for (const item of rawPromotions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.code !== 'string') continue;
    const code = record.code.trim();
    if (!code) continue;
    const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : null;
    const discountVnd = parseSnapshotDiscount(record.discountVnd);
    const existingIndex = indexByCode.get(code);
    if (existingIndex === undefined) {
      indexByCode.set(code, result.length);
      result.push({ code, name, discountVnd });
    } else {
      const existing = result[existingIndex];
      if (!existing.name && name) existing.name = name;
      existing.discountVnd += discountVnd;
    }
  }
  return result;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return 0n;
}

function toCount(value: unknown): number {
  if (typeof value === 'bigint') return value > 0n ? Number(value) : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 0;
}

function rateBps(part: number, whole: number): number {
  if (part <= 0 || whole <= 0) return 0;
  return Number((BigInt(part) * 10_000n) / BigInt(whole));
}

function bigintRateBps(part: bigint, whole: bigint): number {
  if (part <= 0n || whole <= 0n) return 0;
  return Number((part * 10_000n) / whole);
}

function avgVnd(total: bigint, count: number): string {
  if (count <= 0) return '0';
  return (total / BigInt(count)).toString();
}

function compareCode(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface CouponAggregateRow {
  couponId: string;
  redemptions: number | bigint | string;
  cancelledRedemptions: number | bigint | string;
  discountVnd: bigint | number | string;
  orderGmvVnd: bigint | number | string;
}

interface QuoteRow {
  id: string;
  status: string;
  totalVnd: bigint;
  snapshot: unknown;
}

interface OrderRow {
  id: string;
  quoteId: string;
  status: string;
  amountVnd: bigint;
}

interface PromotionDbRow {
  code: string;
  name: string;
  status: string;
}

interface CouponDbRow {
  id: string;
  code: string;
  name: string;
  status: string;
}

interface PromotionAccumulator {
  code: string;
  name: string;
  status: string;
  quoteCount: number;
  convertedQuoteCount: number;
  orderCount: number;
  discountVnd: bigint;
  gmvVnd: bigint;
  quoteValueVnd: bigint;
}

interface CouponAccumulator {
  couponId: string;
  code: string;
  name: string;
  status: string;
  redemptions: number;
  cancelledRedemptions: number;
  discountVnd: bigint;
  orderGmvVnd: bigint;
}

function emptyPromotionAccumulator(code: string, name: string, status: string): PromotionAccumulator {
  return {
    code,
    name,
    status,
    quoteCount: 0,
    convertedQuoteCount: 0,
    orderCount: 0,
    discountVnd: 0n,
    gmvVnd: 0n,
    quoteValueVnd: 0n,
  };
}

@Injectable()
export class PromotionAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async performance(window: PromotionAnalyticsWindow): Promise<PromotionPerformanceReport> {
    const createdAt = { gte: window.from, lt: window.to };

    const [totalQuotes, quoteAggregate, quoteRows, promotionRows, couponRows, couponAggregates] = await Promise.all([
      this.prisma.quote.count({ where: { createdAt } }),
      this.prisma.quote.aggregate({ where: { createdAt }, _sum: { totalVnd: true } }),
      this.prisma.quote.findMany({
        where: { createdAt },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PROMOTION_ANALYSIS_QUOTE_LIMIT,
        select: { id: true, status: true, totalVnd: true, snapshot: true },
      }),
      this.prisma.promotion.findMany({
        select: { code: true, name: true, status: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.coupon.findMany({
        where: { assignedUserId: null },
        select: { id: true, code: true, name: true, status: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.$queryRaw<CouponAggregateRow[]>`
        SELECT
          r."couponId" AS "couponId",
          COUNT(*)::int AS "redemptions",
          COUNT(*) FILTER (WHERE o."status" = 'CANCELLED')::int AS "cancelledRedemptions",
          COALESCE(SUM(r."discountVnd"), 0)::bigint AS "discountVnd",
          COALESCE(SUM(CASE WHEN o."status" <> 'CANCELLED' THEN o."amountVnd" ELSE 0 END), 0)::bigint AS "orderGmvVnd"
        FROM "CouponRedemption" r
        JOIN "Order" o ON o."id" = r."orderId"
        JOIN "Coupon" c ON c."id" = r."couponId" AND c."assignedUserId" IS NULL
        WHERE r."createdAt" >= ${window.from} AND r."createdAt" < ${window.to}
        GROUP BY r."couponId"
      `,
    ]);

    const quoteIds = quoteRows.map((quote) => quote.id);
    const orderRows: OrderRow[] =
      quoteIds.length === 0
        ? []
        : await this.prisma.order.findMany({
            where: { quoteId: { in: quoteIds } },
            select: { id: true, quoteId: true, status: true, amountVnd: true },
          });

    return this.aggregateReport({
      window,
      totalQuotes: toCount(totalQuotes),
      totalQuoteValueVnd: toBigInt(quoteAggregate?._sum?.totalVnd),
      quoteRows: quoteRows as QuoteRow[],
      orderRows: orderRows as OrderRow[],
      promotionRows: promotionRows as PromotionDbRow[],
      couponRows: couponRows as CouponDbRow[],
      couponAggregates,
    });
  }

  private aggregateReport(input: {
    window: PromotionAnalyticsWindow;
    totalQuotes: number;
    totalQuoteValueVnd: bigint;
    quoteRows: QuoteRow[];
    orderRows: OrderRow[];
    promotionRows: PromotionDbRow[];
    couponRows: CouponDbRow[];
    couponAggregates: CouponAggregateRow[];
  }): PromotionPerformanceReport {
    const {
      window,
      totalQuotes,
      totalQuoteValueVnd,
      quoteRows,
      orderRows,
      promotionRows,
      couponRows,
      couponAggregates,
    } = input;

    const ordersByQuote = new Map<string, OrderRow[]>();
    for (const order of orderRows) {
      const existing = ordersByQuote.get(order.quoteId);
      if (existing) existing.push(order);
      else ordersByQuote.set(order.quoteId, [order]);
    }

    const promotionMap = new Map<string, PromotionAccumulator>();
    for (const row of promotionRows) {
      const code = typeof row?.code === 'string' ? row.code.trim() : '';
      if (!code) continue;
      const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : code;
      const status = typeof row.status === 'string' && row.status.trim() ? row.status.trim() : 'UNKNOWN';
      promotionMap.set(code, emptyPromotionAccumulator(code, name, status));
    }

    const statusCounts: Record<string, number> = { ACTIVE: 0, EXPIRED: 0, CONVERTED: 0 };
    let convertedQuotes = 0;
    let ordersFromQuotes = 0;
    let orderedGmvVnd = 0n;
    let quotesWithPromotion = 0;
    let totalPromotionDiscountVnd = 0n;

    for (const quote of quoteRows) {
      const totalVnd = toBigInt(quote.totalVnd);
      const status = typeof quote.status === 'string' && quote.status.trim() ? quote.status.trim() : 'UNKNOWN';
      statusCounts[status] = (statusCounts[status] ?? 0) + 1;

      const attachedOrders = ordersByQuote.get(quote.id) ?? [];
      const liveOrders = attachedOrders.filter((order) => order.status !== 'CANCELLED');
      const liveGmv = liveOrders.reduce((sum, order) => sum + toBigInt(order.amountVnd), 0n);
      const converted = liveOrders.length > 0;
      if (converted) {
        convertedQuotes += 1;
        ordersFromQuotes += liveOrders.length;
        orderedGmvVnd += liveGmv;
      }

      const snapshotPromotions = parseSnapshotPromotions(quote.snapshot);
      if (snapshotPromotions.length > 0) quotesWithPromotion += 1;
      for (const snapshotPromotion of snapshotPromotions) {
        totalPromotionDiscountVnd += snapshotPromotion.discountVnd;
        let accumulator = promotionMap.get(snapshotPromotion.code);
        if (!accumulator) {
          accumulator = emptyPromotionAccumulator(
            snapshotPromotion.code,
            snapshotPromotion.name ?? snapshotPromotion.code,
            'UNKNOWN',
          );
          promotionMap.set(snapshotPromotion.code, accumulator);
        }
        accumulator.quoteCount += 1;
        accumulator.discountVnd += snapshotPromotion.discountVnd;
        accumulator.quoteValueVnd += totalVnd;
        if (converted) {
          accumulator.convertedQuoteCount += 1;
          accumulator.orderCount += liveOrders.length;
          accumulator.gmvVnd += liveGmv;
        }
      }
    }

    const analyzedQuotes = quoteRows.length;
    const promotions: PromotionPerformanceRow[] = [...promotionMap.values()]
      .map((accumulator) => ({
        code: accumulator.code,
        name: accumulator.name,
        status: accumulator.status,
        quoteCount: accumulator.quoteCount,
        convertedQuoteCount: accumulator.convertedQuoteCount,
        orderCount: accumulator.orderCount,
        conversionRateBps: rateBps(accumulator.convertedQuoteCount, accumulator.quoteCount),
        discountVnd: accumulator.discountVnd.toString(),
        gmvVnd: accumulator.gmvVnd.toString(),
        avgDiscountPerQuoteVnd: avgVnd(accumulator.discountVnd, accumulator.quoteCount),
        quoteValueVnd: accumulator.quoteValueVnd.toString(),
        discountShareBps: bigintRateBps(accumulator.discountVnd, accumulator.quoteValueVnd),
      }))
      .sort((a, b) => b.quoteCount - a.quoteCount || compareCode(a.code, b.code));

    const couponMap = new Map<string, CouponAccumulator>();
    for (const row of couponRows) {
      const couponId = typeof row?.id === 'string' ? row.id : '';
      if (!couponId) continue;
      const code = typeof row.code === 'string' && row.code.trim() ? row.code.trim() : couponId;
      const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : code;
      const status = typeof row.status === 'string' && row.status.trim() ? row.status.trim() : 'UNKNOWN';
      couponMap.set(couponId, {
        couponId,
        code,
        name,
        status,
        redemptions: 0,
        cancelledRedemptions: 0,
        discountVnd: 0n,
        orderGmvVnd: 0n,
      });
    }
    for (const row of couponAggregates ?? []) {
      const couponId = typeof row?.couponId === 'string' ? row.couponId : '';
      if (!couponId) continue;
      let accumulator = couponMap.get(couponId);
      if (!accumulator) {
        accumulator = {
          couponId,
          code: couponId,
          name: couponId,
          status: 'UNKNOWN',
          redemptions: 0,
          cancelledRedemptions: 0,
          discountVnd: 0n,
          orderGmvVnd: 0n,
        };
        couponMap.set(couponId, accumulator);
      }
      const redemptions = toCount(row.redemptions);
      const cancelled = Math.min(redemptions, toCount(row.cancelledRedemptions));
      accumulator.redemptions += redemptions;
      accumulator.cancelledRedemptions += cancelled;
      accumulator.discountVnd += toBigInt(row.discountVnd);
      accumulator.orderGmvVnd += toBigInt(row.orderGmvVnd);
    }

    const coupons: CouponPerformanceRow[] = [...couponMap.values()]
      .map((accumulator) => ({
        couponId: accumulator.couponId,
        code: accumulator.code,
        name: accumulator.name,
        status: accumulator.status,
        redemptions: accumulator.redemptions,
        cancelledRedemptions: accumulator.cancelledRedemptions,
        nonCancelledRedemptions: Math.max(0, accumulator.redemptions - accumulator.cancelledRedemptions),
        discountVnd: accumulator.discountVnd.toString(),
        orderGmvVnd: accumulator.orderGmvVnd.toString(),
        avgDiscountPerRedemptionVnd: avgVnd(accumulator.discountVnd, accumulator.redemptions),
      }))
      .sort((a, b) => b.redemptions - a.redemptions || compareCode(a.code, b.code));

    const alerts: PromotionAlert[] = [];
    for (const promotion of promotions) {
      if (promotion.quoteCount > 0 && promotion.convertedQuoteCount === 0) {
        alerts.push({
          code: 'PROMOTION_NO_CONVERSION',
          severity: 'warning',
          subject: promotion.code,
          promotionCode: promotion.code,
          quoteCount: promotion.quoteCount,
        });
      }
      if (promotion.quoteCount > 0 && promotion.discountShareBps >= HIGH_DISCOUNT_SHARE_BPS) {
        alerts.push({
          code: 'PROMOTION_HIGH_DISCOUNT_SHARE',
          severity: 'warning',
          subject: promotion.code,
          promotionCode: promotion.code,
          valueBps: promotion.discountShareBps,
        });
      }
    }
    for (const coupon of coupons) {
      if (coupon.status === 'ACTIVE' && coupon.redemptions === 0) {
        alerts.push({
          code: 'COUPON_ZERO_REDEMPTIONS',
          severity: 'info',
          subject: coupon.code,
          couponCode: coupon.code,
        });
      }
    }

    return {
      window: {
        fromIso: window.fromIso,
        toIso: window.toIso,
        semantics: 'half-open [from, to) UTC',
        maxDays: PROMOTION_ANALYTICS_MAX_DAYS,
      },
      truncated: totalQuotes > analyzedQuotes,
      analyzedQuotes,
      quoteFunnel: {
        totalQuotes,
        analyzedQuotes,
        totalQuoteValueVnd: totalQuoteValueVnd.toString(),
        avgQuoteValueVnd: avgVnd(totalQuoteValueVnd, totalQuotes),
        statusCounts,
        convertedQuotes,
        conversionRateBps: rateBps(convertedQuotes, analyzedQuotes),
        ordersFromQuotes,
        orderedGmvVnd: orderedGmvVnd.toString(),
        quotesWithPromotion,
        quotesWithoutPromotion: Math.max(0, analyzedQuotes - quotesWithPromotion),
        totalPromotionDiscountVnd: totalPromotionDiscountVnd.toString(),
      },
      promotions,
      coupons,
      alerts,
      definitions: { ...PROMOTION_ANALYTICS_DEFINITIONS },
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

/**
 * Sectioned CSV export of the promotion & quote funnel report. Pure function
 * so escaping and row layout are testable without a database.
 */
export function buildPromotionPerformanceCsv(report: PromotionPerformanceReport): string {
  const header = 'section,key,label,quotes,converted,orders,rate_bps,discount_vnd,gmv_vnd,extra';
  const lines: string[] = [header];
  const funnel = report.quoteFunnel;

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
      `semantics=${report.window.semantics};max_days=${report.window.maxDays};truncated=${report.truncated};analyzed_quotes=${report.analyzedQuotes}`,
    ]),
  );

  lines.push(
    csvLine([
      'quote_funnel',
      'total_quotes',
      'Tổng báo giá',
      funnel.totalQuotes,
      funnel.convertedQuotes,
      funnel.ordersFromQuotes,
      funnel.conversionRateBps,
      funnel.totalPromotionDiscountVnd,
      funnel.orderedGmvVnd,
      `avg_quote_value_vnd=${funnel.avgQuoteValueVnd};total_quote_value_vnd=${funnel.totalQuoteValueVnd};quotes_with_promotion=${funnel.quotesWithPromotion};quotes_without_promotion=${funnel.quotesWithoutPromotion}`,
    ]),
  );

  for (const [status, count] of Object.entries(funnel.statusCounts)) {
    lines.push(csvLine(['quote_status', status, status, count, '', '', '', '', '', '']));
  }

  lines.push(csvLine(['promotion_split', 'with_promotion', 'Có khuyến mãi', funnel.quotesWithPromotion, '', '', '', '', '', '']));
  lines.push(csvLine(['promotion_split', 'without_promotion', 'Không khuyến mãi', funnel.quotesWithoutPromotion, '', '', '', '', '', '']));

  for (const promotion of report.promotions) {
    lines.push(
      csvLine([
        'promotion',
        promotion.code,
        promotion.name,
        promotion.quoteCount,
        promotion.convertedQuoteCount,
        promotion.orderCount,
        promotion.conversionRateBps,
        promotion.discountVnd,
        promotion.gmvVnd,
        `status=${promotion.status};avg_discount_per_quote_vnd=${promotion.avgDiscountPerQuoteVnd};quote_value_vnd=${promotion.quoteValueVnd};discount_share_bps=${promotion.discountShareBps}`,
      ]),
    );
  }

  for (const coupon of report.coupons) {
    lines.push(
      csvLine([
        'coupon',
        coupon.code,
        coupon.name,
        coupon.redemptions,
        coupon.nonCancelledRedemptions,
        coupon.nonCancelledRedemptions,
        '',
        coupon.discountVnd,
        coupon.orderGmvVnd,
        `status=${coupon.status};cancelled_redemptions=${coupon.cancelledRedemptions};avg_discount_per_redemption_vnd=${coupon.avgDiscountPerRedemptionVnd}`,
      ]),
    );
  }

  for (const alert of report.alerts) {
    const extraParts = [`severity=${alert.severity}`];
    if (alert.quoteCount !== undefined) extraParts.push(`quotes=${alert.quoteCount}`);
    if (alert.valueBps !== undefined) extraParts.push(`value_bps=${alert.valueBps}`);
    lines.push(csvLine(['alert', alert.code, alert.subject, '', '', '', '', '', '', extraParts.join(';')]));
  }

  return lines.join('\n');
}
