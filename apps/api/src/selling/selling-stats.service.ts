import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SellingService } from './selling.service';
import type { AuthUser } from './selling.service';

const BOUNDED_READ = 10_000;
const DEFAULT_MONTHS = 6;
const MAX_MONTHS = 24;
const TOP_MODELS = 5;

interface MonthBucket {
  month: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  discountVnd: bigint;
  payoutsVnd: bigint;
}

export interface SellerStatsTotals {
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountAbsorbedVnd: string;
  avgOrderValueVnd: string;
  payoutPaidVnd: string;
  balanceVnd: string;
}

export interface SellerStatsSeriesPoint {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountVnd: string;
  payoutsVnd: string;
}

export interface SellerTopModel {
  modelId: string;
  modelName: string;
  orders: number;
  gmvVnd: string;
}

export interface SellerStats {
  dealerId: string;
  months: number;
  totals: SellerStatsTotals;
  growth: { netRevenueMoMPct: number | null };
  series: SellerStatsSeriesPoint[];
  topModels: SellerTopModel[];
}

/** Money leaves the API only as a decimal string; a JSON number would lose precision. */
function toStr(value: bigint): string {
  return value.toString();
}

/**
 * (current - previous) / previous * 100 at two decimals. The scale-by-10_000
 * BigInt division keeps the math exact (zero float drift); null when the
 * previous value is 0 because there is no meaningful growth from nothing.
 */
function toPct(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null;
  return Number(((current - previous) * 10_000n) / previous) / 100;
}

/** 'YYYY-MM' bucket key for a timestamp, in UTC like every other date in the API. */
function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function emptyBucket(month: string): MonthBucket {
  return { month, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n, discountVnd: 0n, payoutsVnd: 0n };
}

@Injectable()
export class SellingStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly selling: SellingService,
  ) {}

  /**
   * Dealer-scoped stats over the last N calendar months (current month
   * included). Orders one extra month back are read so MoM growth still has a
   * baseline when months === 1; they never reach totals/series/topModels.
   */
  async stats(user: AuthUser, dealerIdQuery?: string, months?: number): Promise<SellerStats> {
    const dealerId = await this.selling.requireSeller(user, dealerIdQuery);
    const window = months ?? DEFAULT_MONTHS;
    if (!Number.isInteger(window) || window < 1 || window > MAX_MONTHS) {
      throw new BadRequestException(`months must be an integer between 1 and ${MAX_MONTHS}`);
    }

    const now = new Date();
    const currentMonthStart = monthStart(now);
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1), 1));
    const previousMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const fetchStart = windowStart < previousMonthStart ? windowStart : previousMonthStart;

    const [orders, payouts, ledgerGroups] = await Promise.all([
      // Newest rows are kept when the window overflows this bounded read.
      this.prisma.order.findMany({
        where: { dealerId, status: { not: 'CANCELLED' }, createdAt: { gte: fetchStart } },
        select: {
          amountVnd: true,
          discountVnd: true,
          commissionVnd: true,
          createdAt: true,
          quote: { select: { config: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: BOUNDED_READ,
      }),
      this.prisma.payout.findMany({
        where: { dealerId, status: 'PAID', createdAt: { gte: windowStart } },
        select: { amountVnd: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: BOUNDED_READ,
      }),
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], where: { dealerId }, _sum: { amountVnd: true } }),
    ]);

    // Every month from the growth baseline to the current one is pre-seeded so
    // gaps surface as explicit zeros instead of missing points.
    const buckets = new Map<string, MonthBucket>();
    for (
      let cursor = monthStart(fetchStart);
      cursor.getTime() <= currentMonthStart.getTime();
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    ) {
      const key = monthKey(cursor);
      buckets.set(key, emptyBucket(key));
    }
    const windowKey = monthKey(windowStart);

    const totals = { orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n, discountVnd: 0n };
    // Trim-level grouping first; the model name is resolved after one bounded
    // trim read. Orders without a resolvable trim collapse into 'other'.
    const byTrim = new Map<string, { orders: number; gmvVnd: bigint }>();

    for (const order of orders) {
      const bucket = buckets.get(monthKey(order.createdAt));
      if (bucket) {
        bucket.orders += 1;
        bucket.gmvVnd += order.amountVnd;
        bucket.netRevenueVnd += order.amountVnd - order.discountVnd;
        bucket.commissionVnd += order.commissionVnd;
        bucket.discountVnd += order.discountVnd;
      }
      if (order.createdAt < windowStart) continue; // growth baseline only (months === 1)

      totals.orders += 1;
      totals.gmvVnd += order.amountVnd;
      totals.netRevenueVnd += order.amountVnd - order.discountVnd;
      totals.commissionVnd += order.commissionVnd;
      totals.discountVnd += order.discountVnd;

      const config = order.quote.config as { trimId?: string } | null;
      const key = config?.trimId ?? 'other';
      const trimRow = byTrim.get(key) ?? { orders: 0, gmvVnd: 0n };
      trimRow.orders += 1;
      trimRow.gmvVnd += order.amountVnd;
      byTrim.set(key, trimRow);
    }

    // Payouts are bucketed by their own createdAt; only window buckets count
    // toward payoutPaidVnd, so growth-month payouts can never leak in.
    for (const payout of payouts) {
      const bucket = buckets.get(monthKey(payout.createdAt));
      if (bucket) bucket.payoutsVnd += payout.amountVnd;
    }
    let payoutPaidVnd = 0n;
    for (const bucket of buckets.values()) {
      if (bucket.month >= windowKey) payoutPaidVnd += bucket.payoutsVnd;
    }

    const trimIds = [...byTrim.keys()].filter((key) => key !== 'other');
    const trims = trimIds.length
      ? await this.prisma.vehicleTrim.findMany({
          where: { id: { in: trimIds } },
          select: { id: true, model: { select: { id: true, name: true } } },
          take: BOUNDED_READ,
        })
      : [];
    const modelByTrim = new Map<string, { id: string; name: string }>();
    for (const trim of trims) modelByTrim.set(trim.id, trim.model);

    // A trim that no longer exists groups under 'Khác' just like a trimless order.
    const byModel = new Map<string, { modelName: string; orders: number; gmvVnd: bigint }>();
    for (const [trimId, row] of byTrim) {
      const model = modelByTrim.get(trimId);
      const modelId = model?.id ?? 'other';
      const modelRow = byModel.get(modelId) ?? { modelName: model?.name ?? 'Khác', orders: 0, gmvVnd: 0n };
      modelRow.orders += row.orders;
      modelRow.gmvVnd += row.gmvVnd;
      byModel.set(modelId, modelRow);
    }
    const topModels = [...byModel.entries()]
      .sort(([, a], [, b]) => (b.gmvVnd > a.gmvVnd ? 1 : b.gmvVnd < a.gmvVnd ? -1 : 0))
      .slice(0, TOP_MODELS)
      .map(([modelId, row]) => ({ modelId, modelName: row.modelName, orders: row.orders, gmvVnd: toStr(row.gmvVnd) }));

    // The ledger is double-sided: what the platform owes is CREDIT minus DEBIT.
    const ledgerSum = (direction: string) =>
      ledgerGroups.filter((row) => row.direction === direction).reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const currentMonthNet = buckets.get(monthKey(currentMonthStart))?.netRevenueVnd ?? 0n;
    const previousMonthNet = buckets.get(monthKey(previousMonthStart))?.netRevenueVnd ?? 0n;

    return {
      dealerId,
      months: window,
      totals: {
        orders: totals.orders,
        gmvVnd: toStr(totals.gmvVnd),
        netRevenueVnd: toStr(totals.netRevenueVnd),
        commissionVnd: toStr(totals.commissionVnd),
        discountAbsorbedVnd: toStr(totals.discountVnd),
        // BigInt division truncates toward zero; the sub-dong remainder is dropped.
        avgOrderValueVnd: toStr(totals.orders === 0 ? 0n : totals.gmvVnd / BigInt(totals.orders)),
        payoutPaidVnd: toStr(payoutPaidVnd),
        balanceVnd: toStr(ledgerSum('CREDIT') - ledgerSum('DEBIT')),
      },
      growth: { netRevenueMoMPct: toPct(currentMonthNet, previousMonthNet) },
      series: [...buckets.values()]
        .filter((bucket) => bucket.month >= windowKey)
        .map((bucket) => ({
          month: bucket.month,
          orders: bucket.orders,
          gmvVnd: toStr(bucket.gmvVnd),
          netRevenueVnd: toStr(bucket.netRevenueVnd),
          commissionVnd: toStr(bucket.commissionVnd),
          discountVnd: toStr(bucket.discountVnd),
          payoutsVnd: toStr(bucket.payoutsVnd),
        })),
      topModels,
    };
  }
}
