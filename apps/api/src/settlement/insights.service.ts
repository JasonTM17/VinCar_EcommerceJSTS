import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;
const MAX_WINDOW_DAYS = 365;
const TOP_ROWS = 10;

export interface WindowQuery {
  from?: string;
  to?: string;
}

interface VehicleTrimAggregateRow {
  modelName: string;
  trimName: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
}

interface BatteryModeAggregateRow {
  mode: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
}

interface CouponAggregateRow {
  couponId: string;
  code: string;
  name: string;
  redemptions: number;
  discountVnd: bigint;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
}

export interface FinanceOrderStatusRow {
  status: string;
  orders: number;
  amountVnd: string;
}

export interface FinancePaymentProviderRow {
  provider: string;
  payments: number;
  amountVnd: string;
  succeededVnd: string;
  refundedVnd: string;
}

export interface FinancePaymentStatusRow {
  provider: string;
  status: string;
  payments: number;
  amountVnd: string;
}

export interface FinanceStatusMoneyRow {
  status: string;
  count: number;
  amountVnd: string;
}

export interface FinanceLedgerRow {
  type: string;
  direction: string;
  count: number;
  amountVnd: string;
}

export interface FinanceCouponRow {
  couponId: string;
  code: string;
  name: string;
  redemptions: number;
  discountVnd: string;
  gmvVnd: string;
  netRevenueVnd: string;
}

export interface FinanceCampaignRow {
  campaignCode: string;
  campaignName: string;
  channel: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
}

export interface FinanceReferralRow {
  status: string;
  count: number;
  rewardVnd: string;
}

export interface FinanceVehicleModelRow {
  modelName: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
}

export interface FinanceVehicleTrimRow extends FinanceVehicleModelRow {
  trimName: string;
}

export interface FinanceBatteryModeRow {
  mode: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
}

export interface FinanceInsights {
  from: string;
  to: string;
  ordersByStatus: FinanceOrderStatusRow[];
  paymentProviders: FinancePaymentProviderRow[];
  paymentStatuses: FinancePaymentStatusRow[];
  refundsByStatus: FinanceStatusMoneyRow[];
  refundQueue: {
    requestedCount: number;
    requestedVnd: string;
    oldestRequestedAt: string | null;
  };
  payoutsByStatus: FinanceStatusMoneyRow[];
  payoutQueue: {
    pendingCount: number;
    pendingVnd: string;
    oldestPendingAt: string | null;
    approvedCount: number;
    approvedVnd: string;
    oldestApprovedAt: string | null;
  };
  ledgerEntries: FinanceLedgerRow[];
  ledgerNetVnd: string;
  coupons: FinanceCouponRow[];
  campaigns: FinanceCampaignRow[];
  referrals: FinanceReferralRow[];
  vehicleModels: FinanceVehicleModelRow[];
  vehicleTrims: FinanceVehicleTrimRow[];
  batteryModes: FinanceBatteryModeRow[];
  tradeIn: {
    creditedOrders: number;
    creditVnd: string;
    requestsByStatus: FinanceStatusMoneyRow[];
  };
}

/** Money leaves the API only as a decimal string; a JSON number would lose precision. */
function toStr(value: bigint): string {
  return value.toString();
}

function isoOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function compareMoneyDescThenKey<T>(amount: (row: T) => bigint, key: (row: T) => string) {
  return (left: T, right: T) => {
    const diff = amount(right) - amount(left);
    if (diff !== 0n) return diff > 0n ? 1 : -1;
    return key(left).localeCompare(key(right));
  };
}

/** RFC-4180-style cell escaping; every value is a scalar and formulas are neutralized. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(',');
}

/**
 * Flat long-format CSV for the detailed report. Excel/BI tools can pivot by
 * section+group+key; no row ever contains customer personal data.
 */
export function financeInsightsCsv(insights: FinanceInsights): string {
  const header = 'section,group,key,status,count,amount_vnd,gmv_vnd,net_revenue_vnd,commission_vnd,extra';
  const lines = [header];

  for (const row of insights.ordersByStatus) {
    lines.push(csvLine(['order_status', 'order', row.status, row.status, row.orders, row.amountVnd]));
  }
  for (const row of insights.paymentStatuses) {
    lines.push(csvLine(['payment_provider_status', row.provider, row.provider, row.status, row.payments, row.amountVnd]));
  }
  for (const row of insights.refundsByStatus) {
    lines.push(csvLine(['refund_status', 'refund', row.status, row.status, row.count, row.amountVnd]));
  }
  for (const row of insights.payoutsByStatus) {
    lines.push(csvLine(['payout_status', 'payout', row.status, row.status, row.count, row.amountVnd]));
  }
  for (const row of insights.ledgerEntries) {
    lines.push(csvLine(['ledger_type_direction', row.type, row.direction, row.direction, row.count, row.amountVnd]));
  }
  for (const row of insights.coupons) {
    lines.push(csvLine(['coupon', row.code, row.name, '', row.redemptions, row.discountVnd, row.gmvVnd, row.netRevenueVnd, '', row.couponId]));
  }
  for (const row of insights.campaigns) {
    lines.push(csvLine(['campaign', row.campaignCode, row.campaignName, '', row.orders, '', row.gmvVnd, row.netRevenueVnd, row.commissionVnd, row.channel]));
  }
  for (const row of insights.referrals) {
    lines.push(csvLine(['referral_status', 'referral', row.status, row.status, row.count, row.rewardVnd]));
  }
  for (const row of insights.vehicleModels) {
    lines.push(csvLine(['vehicle_model', 'model', row.modelName, '', row.orders, '', row.gmvVnd, row.netRevenueVnd, row.commissionVnd]));
  }
  for (const row of insights.vehicleTrims) {
    lines.push(csvLine(['vehicle_trim', row.modelName, row.trimName, '', row.orders, '', row.gmvVnd, row.netRevenueVnd, row.commissionVnd]));
  }
  for (const row of insights.batteryModes) {
    lines.push(csvLine(['battery_mode', 'battery', row.mode, '', row.orders, '', row.gmvVnd, row.netRevenueVnd]));
  }
  for (const row of insights.tradeIn.requestsByStatus) {
    lines.push(csvLine(['trade_in_request_status', 'trade_in', row.status, row.status, row.count, row.amountVnd]));
  }
  lines.push(csvLine(['trade_in_credit', 'trade_in', 'applied_credit', '', insights.tradeIn.creditedOrders, insights.tradeIn.creditVnd]));

  return lines.join('\n');
}

@Injectable()
export class FinanceInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cross-dimension finance detail over [from, to). Every measure is produced
   * by aggregate/GROUP BY queries; the endpoint never scans customer rows into
   * memory. Cancelled orders remain visible in status breakdowns but are kept
   * out of product/incentive revenue measures.
   */
  async insights(query: WindowQuery): Promise<FinanceInsights> {
    const { from, to } = this.resolveWindow(query);
    const createdAt = { gte: from, lt: to };

    const [
      orderStatusGroups,
      paymentGroups,
      refundStatusGroups,
      refundOutstanding,
      payoutStatusGroups,
      payoutPendingOutstanding,
      payoutApprovedOutstanding,
      ledgerGroups,
      campaignGroups,
      referralGroups,
      tradeInStatusGroups,
      tradeInCreditAggregate,
      vehicleRows,
      batteryRows,
      couponRows,
    ] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      this.prisma.payment.groupBy({
        by: ['provider', 'status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      this.prisma.refund.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      this.prisma.refund.aggregate({
        where: { status: 'REQUESTED' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.prisma.payout.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      this.prisma.payout.aggregate({
        where: { status: 'PENDING' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.prisma.payout.aggregate({
        where: { status: 'APPROVED' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['type', 'direction'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      this.prisma.order.groupBy({
        by: ['campaignCode'],
        where: { createdAt, campaignCode: { not: null }, status: { not: 'CANCELLED' } },
        _count: { _all: true },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        orderBy: { _sum: { amountVnd: 'desc' } },
        take: TOP_ROWS,
      }),
      this.prisma.referral.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { rewardVnd: true },
      }),
      this.prisma.tradeInRequest.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
        _sum: { offerVnd: true },
      }),
      this.prisma.order.aggregate({
        where: { createdAt, status: { not: 'CANCELLED' }, tradeInCreditVnd: { gt: 0n } },
        _count: { _all: true },
        _sum: { tradeInCreditVnd: true },
      }),
      this.vehicleRows(from, to),
      this.batteryRows(from, to),
      this.couponRows(from, to),
    ]);

    const paymentStatuses = paymentGroups
      .map((row) => ({
        provider: row.provider,
        status: row.status,
        payments: row._count._all,
        amountVnd: row._sum.amountVnd ?? 0n,
      }))
      .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => `${row.provider}:${row.status}`));

    const providers = new Map<
      string,
      { provider: string; payments: number; amountVnd: bigint; succeededVnd: bigint; refundedVnd: bigint }
    >();
    for (const row of paymentStatuses) {
      const provider = providers.get(row.provider) ?? {
        provider: row.provider,
        payments: 0,
        amountVnd: 0n,
        succeededVnd: 0n,
        refundedVnd: 0n,
      };
      provider.payments += row.payments;
      provider.amountVnd += row.amountVnd;
      if (row.status === 'SUCCEEDED') provider.succeededVnd += row.amountVnd;
      if (row.status === 'REFUNDED') provider.refundedVnd += row.amountVnd;
      providers.set(row.provider, provider);
    }

    const campaignCodes = campaignGroups
      .map((row) => row.campaignCode)
      .filter((code): code is string => typeof code === 'string' && code.length > 0);
    const campaignRows = campaignCodes.length
      ? await this.prisma.marketingCampaign.findMany({
          where: { code: { in: campaignCodes } },
          select: { code: true, name: true, channel: true },
        })
      : [];
    const campaignMeta = new Map(campaignRows.map((row) => [row.code, row]));

    const modelTotals = new Map<
      string,
      { modelName: string; orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint }
    >();
    for (const row of vehicleRows) {
      const model = modelTotals.get(row.modelName) ?? {
        modelName: row.modelName,
        orders: 0,
        gmvVnd: 0n,
        netRevenueVnd: 0n,
        commissionVnd: 0n,
      };
      model.orders += row.orders;
      model.gmvVnd += row.gmvVnd;
      model.netRevenueVnd += row.netRevenueVnd;
      model.commissionVnd += row.commissionVnd;
      modelTotals.set(row.modelName, model);
    }

    const ledgerSum = (direction: string) =>
      ledgerGroups
        .filter((row) => row.direction === direction)
        .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      ordersByStatus: orderStatusGroups
        .map((row) => ({ status: row.status, orders: row._count._all, amountVnd: row._sum.amountVnd ?? 0n }))
        .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => row.status))
        .map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      paymentProviders: [...providers.values()]
        .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => row.provider))
        .map((row) => ({
          provider: row.provider,
          payments: row.payments,
          amountVnd: toStr(row.amountVnd),
          succeededVnd: toStr(row.succeededVnd),
          refundedVnd: toStr(row.refundedVnd),
        })),
      paymentStatuses: paymentStatuses.map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      refundsByStatus: refundStatusGroups
        .map((row) => ({ status: row.status, count: row._count._all, amountVnd: row._sum.amountVnd ?? 0n }))
        .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => row.status))
        .map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      refundQueue: {
        requestedCount: refundOutstanding._count._all,
        requestedVnd: toStr(refundOutstanding._sum.amountVnd ?? 0n),
        oldestRequestedAt: isoOrNull(refundOutstanding._min.createdAt),
      },
      payoutsByStatus: payoutStatusGroups
        .map((row) => ({ status: row.status, count: row._count._all, amountVnd: row._sum.amountVnd ?? 0n }))
        .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => row.status))
        .map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      payoutQueue: {
        pendingCount: payoutPendingOutstanding._count._all,
        pendingVnd: toStr(payoutPendingOutstanding._sum.amountVnd ?? 0n),
        oldestPendingAt: isoOrNull(payoutPendingOutstanding._min.createdAt),
        approvedCount: payoutApprovedOutstanding._count._all,
        approvedVnd: toStr(payoutApprovedOutstanding._sum.amountVnd ?? 0n),
        oldestApprovedAt: isoOrNull(payoutApprovedOutstanding._min.createdAt),
      },
      ledgerEntries: ledgerGroups
        .map((row) => ({
          type: row.type,
          direction: row.direction,
          count: row._count._all,
          amountVnd: row._sum.amountVnd ?? 0n,
        }))
        .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => `${row.type}:${row.direction}`))
        .map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      ledgerNetVnd: toStr(ledgerSum('CREDIT') - ledgerSum('DEBIT')),
      coupons: couponRows.map((row) => ({
        couponId: row.couponId,
        code: row.code,
        name: row.name,
        redemptions: row.redemptions,
        discountVnd: toStr(row.discountVnd),
        gmvVnd: toStr(row.gmvVnd),
        netRevenueVnd: toStr(row.netRevenueVnd),
      })),
      campaigns: campaignGroups.map((row) => {
        const code = row.campaignCode ?? '';
        const gmvVnd = row._sum.amountVnd ?? 0n;
        return {
          campaignCode: code,
          campaignName: campaignMeta.get(code)?.name ?? '',
          channel: campaignMeta.get(code)?.channel ?? '',
          orders: row._count._all,
          gmvVnd: toStr(gmvVnd),
          netRevenueVnd: toStr(gmvVnd - (row._sum.discountVnd ?? 0n)),
          commissionVnd: toStr(row._sum.commissionVnd ?? 0n),
        };
      }),
      referrals: referralGroups
        .map((row) => ({ status: row.status, count: row._count._all, rewardVnd: row._sum.rewardVnd ?? 0n }))
        .sort(compareMoneyDescThenKey((row) => row.rewardVnd, (row) => row.status))
        .map((row) => ({ ...row, rewardVnd: toStr(row.rewardVnd) })),
      vehicleModels: [...modelTotals.values()]
        .sort(compareMoneyDescThenKey((row) => row.gmvVnd, (row) => row.modelName))
        .slice(0, TOP_ROWS)
        .map((row) => ({
          modelName: row.modelName,
          orders: row.orders,
          gmvVnd: toStr(row.gmvVnd),
          netRevenueVnd: toStr(row.netRevenueVnd),
          commissionVnd: toStr(row.commissionVnd),
        })),
      vehicleTrims: vehicleRows
        .slice()
        .sort(compareMoneyDescThenKey((row) => row.gmvVnd, (row) => `${row.modelName}:${row.trimName}`))
        .slice(0, TOP_ROWS)
        .map((row) => ({
          modelName: row.modelName,
          trimName: row.trimName,
          orders: row.orders,
          gmvVnd: toStr(row.gmvVnd),
          netRevenueVnd: toStr(row.netRevenueVnd),
          commissionVnd: toStr(row.commissionVnd),
        })),
      batteryModes: batteryRows
        .slice()
        .sort(compareMoneyDescThenKey((row) => row.gmvVnd, (row) => row.mode))
        .map((row) => ({
          mode: row.mode,
          orders: row.orders,
          gmvVnd: toStr(row.gmvVnd),
          netRevenueVnd: toStr(row.netRevenueVnd),
        })),
      tradeIn: {
        creditedOrders: tradeInCreditAggregate._count._all,
        creditVnd: toStr(tradeInCreditAggregate._sum.tradeInCreditVnd ?? 0n),
        requestsByStatus: tradeInStatusGroups
          .map((row) => ({ status: row.status, count: row._count._all, amountVnd: row._sum.offerVnd ?? 0n }))
          .sort(compareMoneyDescThenKey((row) => row.amountVnd, (row) => row.status))
          .map((row) => ({ ...row, amountVnd: toStr(row.amountVnd) })),
      },
    };
  }

  /**
   * Trim-level revenue grouped in Postgres from the immutable quote snapshot.
   * Snapshot labels are the truth the buyer saw at quote time; grouping there
   * also keeps rows correct when the catalog is later renamed.
   */
  private vehicleRows(from: Date, to: Date): Promise<VehicleTrimAggregateRow[]> {
    return this.prisma.$queryRaw<VehicleTrimAggregateRow[]>`
      SELECT
        COALESCE(NULLIF(btrim(q."snapshot" -> 'configuration' ->> 'modelName'), ''), 'Không xác định') AS "modelName",
        COALESCE(NULLIF(btrim(q."snapshot" -> 'configuration' ->> 'trimName'), ''), 'Không xác định') AS "trimName",
        COUNT(*)::int AS orders,
        SUM(o."amountVnd")::bigint AS "gmvVnd",
        SUM(o."amountVnd" - o."discountVnd")::bigint AS "netRevenueVnd",
        SUM(o."commissionVnd")::bigint AS "commissionVnd"
      FROM "Order" AS o
      INNER JOIN "Quote" AS q ON q."id" = o."quoteId"
      WHERE o."createdAt" >= ${from}
        AND o."createdAt" < ${to}
        AND o."status" <> 'CANCELLED'
      GROUP BY 1, 2
      ORDER BY "gmvVnd" DESC, "modelName" ASC, "trimName" ASC
    `;
  }

  /** Battery purchase/rental split from the server-validated quote config. */
  private batteryRows(from: Date, to: Date): Promise<BatteryModeAggregateRow[]> {
    return this.prisma.$queryRaw<BatteryModeAggregateRow[]>`
      SELECT
        CASE WHEN q."config" ->> 'batteryMode' = 'RENTAL' THEN 'RENTAL' ELSE 'PURCHASE' END AS mode,
        COUNT(*)::int AS orders,
        SUM(o."amountVnd")::bigint AS "gmvVnd",
        SUM(o."amountVnd" - o."discountVnd")::bigint AS "netRevenueVnd"
      FROM "Order" AS o
      INNER JOIN "Quote" AS q ON q."id" = o."quoteId"
      WHERE o."createdAt" >= ${from}
        AND o."createdAt" < ${to}
        AND o."status" <> 'CANCELLED'
      GROUP BY 1
      ORDER BY "gmvVnd" DESC, mode ASC
    `;
  }

  /** Coupon economics over non-cancelled orders, capped in SQL by discount impact. */
  private couponRows(from: Date, to: Date): Promise<CouponAggregateRow[]> {
    return this.prisma.$queryRaw<CouponAggregateRow[]>`
      SELECT
        c."id" AS "couponId",
        c."code" AS code,
        c."name" AS name,
        COUNT(*)::int AS redemptions,
        SUM(r."discountVnd")::bigint AS "discountVnd",
        SUM(o."amountVnd")::bigint AS "gmvVnd",
        SUM(o."amountVnd" - o."discountVnd")::bigint AS "netRevenueVnd"
      FROM "CouponRedemption" AS r
      INNER JOIN "Coupon" AS c ON c."id" = r."couponId"
      INNER JOIN "Order" AS o ON o."id" = r."orderId"
      WHERE r."createdAt" >= ${from}
        AND r."createdAt" < ${to}
        AND o."status" <> 'CANCELLED'
      GROUP BY c."id", c."code", c."name"
      ORDER BY "discountVnd" DESC, c."code" ASC
      LIMIT ${TOP_ROWS}
    `;
  }

  /** Same window rules as the aggregate stats endpoint: default 30 days, at most 365. */
  private resolveWindow(query: WindowQuery): { from: Date; to: Date } {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * MS_PER_DAY);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('from/to must be valid ISO dates');
    }
    if (from > to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * MS_PER_DAY) {
      throw new BadRequestException(`window must be at most ${MAX_WINDOW_DAYS} days`);
    }
    return { from, to };
  }
}
