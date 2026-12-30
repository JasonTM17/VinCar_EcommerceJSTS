import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { SettlementModule } from './settlement.module';
import { SettlementStatsController } from './stats.controller';
import { SettlementStatsService } from './stats.service';

const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@autonova.vn', role: 'CUSTOMER' };

interface AggregateInput {
  amountVnd?: bigint | null;
  discountVnd?: bigint | null;
  commissionVnd?: bigint | null;
  count?: number;
}

interface MockData {
  /** Totals aggregate for the current window (non-cancelled orders). */
  orderTotals?: AggregateInput;
  /** Totals aggregate for the equal-length previous window. */
  previousTotals?: AggregateInput;
  /** Per-status groups over ALL statuses in the window (funnel + cancel rate). */
  statusGroups?: unknown[];
  /** Per-dealer groups over non-cancelled orders, GMV-descending. */
  dealerGroups?: unknown[];
  /** Rows of the bounded dealer-name join. */
  dealers?: unknown[];
  paymentTotalVnd?: bigint | null;
  refundTotalVnd?: bigint | null;
  /** date_trunc-ed per-bucket rows the raw series queries return. */
  orderSeries?: unknown[];
  paymentSeries?: unknown[];
  refundSeries?: unknown[];
  ledgerGroups?: unknown[];
  /**
   * ISO string of the current window's `from`. The service reads the previous
   * window with the identical aggregate shape, so the mock tells the two apart
   * structurally: the previous window is the one whose `lt` is the current
   * window's `gte` (`from`).
   */
  currentFrom?: string;
}

function aggregateResult(input: AggregateInput) {
  return {
    _sum: {
      amountVnd: input.amountVnd ?? null,
      discountVnd: input.discountVnd ?? null,
      commissionVnd: input.commissionVnd ?? null,
    },
    _count: { _all: input.count ?? 0 },
  };
}

/**
 * Builds a fully mocked PrismaService exposing ONLY aggregate/groupBy/
 * $queryRaw on the money delegates plus the bounded dealer-name findMany —
 * exactly what Postgres would compute over the underlying rows. The
 * pre-aggregation implementation, which page-read order/payment/refund rows
 * with `take: 10_000`, cannot produce anything from this double: there is no
 * findMany on those delegates at all.
 */
function makePrisma(data: MockData = {}) {
  return {
    order: {
      aggregate: jest.fn().mockImplementation(async (args: { where: { createdAt: { lt: Date } } }) => {
        const isPrevious =
          data.currentFrom !== undefined && args.where.createdAt.lt.getTime() === new Date(data.currentFrom).getTime();
        return aggregateResult(isPrevious ? (data.previousTotals ?? {}) : (data.orderTotals ?? {}));
      }),
      groupBy: jest.fn().mockImplementation(async (args: { by: string[] }) =>
        args.by.includes('status') ? (data.statusGroups ?? []) : (data.dealerGroups ?? []),
      ),
    },
    dealer: { findMany: jest.fn().mockResolvedValue(data.dealers ?? []) },
    payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: data.paymentTotalVnd ?? null } }) },
    refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: data.refundTotalVnd ?? null } }) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('FROM "Order"')) return data.orderSeries ?? [];
      if (sql.includes('FROM "Payment"')) return data.paymentSeries ?? [];
      if (sql.includes('FROM "Refund"')) return data.refundSeries ?? [];
      return [];
    }),
  } as unknown as PrismaService;
}

const ZERO_POINT = {
  orders: 0,
  gmvVnd: '0',
  netRevenueVnd: '0',
  commissionVnd: '0',
  depositsVnd: '0',
  refundsVnd: '0',
  couponDiscountVnd: '0',
  partial: false,
};

describe('SettlementStatsService.stats totals math', () => {
  afterEach(() => jest.useRealTimers());

  it('counts only PROCESSED refunds as money refunded, in both the totals and the series SQL', async () => {
    // A REQUESTED refund has not moved money yet and a REJECTED one never
    // will; the "Hoàn tiền" KPI must reflect actual money returned.
    const prisma = makePrisma({
      orderTotals: { amountVnd: 1_000_000n, discountVnd: 0n, commissionVnd: 0n, count: 1 },
      paymentTotalVnd: 100_000n,
      refundTotalVnd: 40_000n,
    });
    const service = new SettlementStatsService(prisma);

    await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z' });

    expect(prisma.refund.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'PROCESSED' }) }),
    );
    const rawCalls = (prisma.$queryRaw as jest.Mock).mock.calls as unknown as [TemplateStringsArray, ...unknown[]][];
    const refundSql = rawCalls
      .map((call) => (call[0] as unknown as string[]).join(''))
      .find((sql) => sql.includes('FROM "Refund"'));
    expect(refundSql).toBeDefined();
    expect(refundSql).toContain('PROCESSED');
  });

  // Same scenario as the pre-aggregation suite — o1 (d1, DELIVERED, 1M amount,
  // 100k discount, 90k commission, 2025-01-05), o2 (d1, DEPOSIT_PAID, 500k, 0,
  // 45k, 2025-01-20), o3 (d2, CANCELLED, 2M, 2025-01-10) — but expressed as the
  // server-side aggregates Postgres would compute over those rows.
  function makeScenarioPrisma() {
    return makePrisma({
      currentFrom: '2025-01-01T00:00:00.000Z',
      orderTotals: { amountVnd: 1_500_000n, discountVnd: 100_000n, commissionVnd: 135_000n, count: 2 },
      previousTotals: { amountVnd: 1_000_000n, discountVnd: 0n, commissionVnd: 100_000n, count: 1 },
      statusGroups: [
        { status: 'DELIVERED', _sum: { amountVnd: 1_000_000n }, _count: { _all: 1 } },
        { status: 'DEPOSIT_PAID', _sum: { amountVnd: 500_000n }, _count: { _all: 1 } },
        { status: 'CANCELLED', _sum: { amountVnd: 2_000_000n }, _count: { _all: 1 } },
      ],
      dealerGroups: [
        {
          dealerId: 'd1',
          _sum: { amountVnd: 1_500_000n, discountVnd: 100_000n, commissionVnd: 135_000n },
          _count: { _all: 2 },
        },
      ],
      dealers: [{ id: 'd1', name: 'Dealer One' }],
      paymentTotalVnd: 900_000n,
      refundTotalVnd: 90_000n,
      orderSeries: [
        { bucket: '2025-01-05', orders: 1, gmvVnd: 1_000_000n, netRevenueVnd: 900_000n, commissionVnd: 90_000n, couponDiscountVnd: 100_000n },
        { bucket: '2025-01-20', orders: 1, gmvVnd: 500_000n, netRevenueVnd: 500_000n, commissionVnd: 45_000n, couponDiscountVnd: 0n },
      ],
      paymentSeries: [{ bucket: '2025-01-06', totalVnd: 900_000n }],
      refundSeries: [{ bucket: '2025-01-25', totalVnd: 90_000n }],
      ledgerGroups: [
        { dealerId: 'd1', direction: 'CREDIT', _sum: { amountVnd: 900_000n } },
        { dealerId: 'd1', direction: 'DEBIT', _sum: { amountVnd: 400_000n } },
      ],
    });
  }

  it('computes bps ratios with truncating BigInt math and keeps cancelled orders out of gmv', async () => {
    const prisma = makeScenarioPrisma();
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z' });

    expect(result.totals).toEqual({
      orders: 2, // the cancelled order never counts
      gmvVnd: '1500000',
      netRevenueVnd: '1400000',
      couponDiscountVnd: '100000',
      commissionVnd: '135000',
      depositsCollectedVnd: '900000',
      refundsVnd: '90000',
      avgOrderValueVnd: '750000', // 1_500_000 / 2
      takeRateBps: 900, // 135_000 * 10_000 / 1_500_000
      discountBurdenBps: 666, // 100_000 * 10_000 / 1_500_000, truncated
      refundRateBps: 1000, // 90_000 * 10_000 / 900_000
      cancelRateBps: 3333, // 1 cancelled of 3 total, truncated
    });
    expect(result.previous).toEqual({ orders: 1, gmvVnd: '1000000', netRevenueVnd: '1000000', commissionVnd: '100000' });
    expect(result.deltas).toEqual({ ordersPct: 100, gmvPct: 50, netRevenuePct: 40, commissionPct: 35 });
    expect(result.funnel).toEqual({
      pendingValueVnd: '0',
      depositPaidValueVnd: '500000',
      paidCumulativeValueVnd: '1500000',
      allocatedValueVnd: '1000000',
      deliveredValueVnd: '1000000',
      cancelledValueVnd: '2000000',
      totalCount: 3,
      pendingCount: 0,
      depositPaidCount: 1,
      paidCumulativeCount: 2,
      allocatedCount: 1,
      deliveredCount: 1,
      cancelledCount: 1,
    });
    // Only dealers with non-cancelled orders appear; the balance is CREDIT-DEBIT.
    expect(result.dealers).toEqual([
      {
        dealerId: 'd1',
        dealerName: 'Dealer One',
        orders: 2,
        gmvVnd: '1500000',
        netRevenueVnd: '1400000',
        commissionVnd: '135000',
        takeRateBps: 900,
        balanceVnd: '500000',
      },
    ]);
    expect(result.series).toHaveLength(31); // every January day, from inclusive to exclusive
    expect(result.series.find((point) => point.bucket === '2025-01-20')).toEqual({
      bucket: '2025-01-20',
      orders: 1,
      gmvVnd: '500000',
      netRevenueVnd: '500000',
      commissionVnd: '45000',
      depositsVnd: '0',
      refundsVnd: '0',
      couponDiscountVnd: '0',
      partial: false,
    });
    expect(result.series.find((point) => point.bucket === '2025-01-06')).toEqual({
      bucket: '2025-01-06',
      orders: 0,
      gmvVnd: '0',
      netRevenueVnd: '0',
      commissionVnd: '0',
      depositsVnd: '900000',
      refundsVnd: '0',
      couponDiscountVnd: '0',
      partial: false,
    });
    // The report is built server-side: aggregates over the non-CANCELLED window
    // for the totals, GROUP BYs for the funnel and the dealer rows, raw
    // date_trunc series — no row slice is ever read into memory.
    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.payment as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.refund as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { gte: new Date('2025-01-01T00:00:00.000Z'), lt: new Date('2025-02-01T00:00:00.000Z') },
          status: { not: 'CANCELLED' },
        }),
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
      }),
    );
    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: expect.objectContaining({ createdAt: expect.anything() }) }),
    );
    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['dealerId'],
        orderBy: { _sum: { amountVnd: 'desc' } },
        take: 10,
      }),
    );
    expect(prisma.$queryRaw).toHaveBeenCalled();
  });

  it('returns full totals for mocked aggregates representing more than 10 000 rows', async () => {
    // The regression the aggregation fixed: a window with 15 000 orders used to
    // report only the newest 10 000 rows of the capped slice. Now the mocked
    // server-side sums must appear in full, however large they are.
    const prisma = makePrisma({
      currentFrom: '2025-01-01T00:00:00.000Z',
      orderTotals: { amountVnd: 150_000_000_000n, discountVnd: 5_000_000_000n, commissionVnd: 1_350_000_000n, count: 15_000 },
      statusGroups: [
        { status: 'DELIVERED', _sum: { amountVnd: 100_000_000_000n }, _count: { _all: 10_000 } },
        { status: 'DEPOSIT_PAID', _sum: { amountVnd: 50_000_000_000n }, _count: { _all: 5_000 } },
        { status: 'CANCELLED', _sum: { amountVnd: 30_000_000_000n }, _count: { _all: 2_500 } },
      ],
      paymentTotalVnd: 120_000_000_000n,
      refundTotalVnd: 3_000_000_000n,
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z' });

    expect(result.totals.orders).toBe(15_000);
    expect(result.totals.gmvVnd).toBe('150000000000');
    expect(result.totals.netRevenueVnd).toBe('145000000000');
    expect(result.totals.commissionVnd).toBe('1350000000');
    expect(result.totals.depositsCollectedVnd).toBe('120000000000');
    expect(result.totals.refundsVnd).toBe('3000000000');
    // 2 500 cancelled of 17 500 total orders in the window — counts that a
    // 10 000-row slice could never have produced.
    expect(result.totals.cancelRateBps).toBe(1428); // 2_500 * 10_000 / 17_500, truncated
    expect(result.funnel.deliveredValueVnd).toBe('100000000000');
    expect(result.funnel.deliveredCount).toBe(10_000);
    expect(result.funnel.depositPaidCount).toBe(5_000);
    expect(result.funnel.paidCumulativeCount).toBe(15_000);
    expect(result.funnel.cancelledCount).toBe(2_500);
    expect(result.funnel.totalCount).toBe(17_500);
  });

  it('derives funnel counts from the same window status groups as the funnel values', async () => {
    const prisma = makePrisma({
      statusGroups: [
        { status: 'PENDING_DEPOSIT', _sum: { amountVnd: 100_000n }, _count: { _all: 2 } },
        { status: 'DEPOSIT_PAID', _sum: { amountVnd: 300_000n }, _count: { _all: 3 } },
        { status: 'ALLOCATED', _sum: { amountVnd: 400_000n }, _count: { _all: 1 } },
        { status: 'DELIVERED', _sum: { amountVnd: 500_000n }, _count: { _all: 4 } },
        { status: 'CANCELLED', _sum: { amountVnd: 900_000n }, _count: { _all: 5 } },
      ],
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-02-01T00:00:00.000Z', to: '2025-03-01T00:00:00.000Z' });

    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        where: {
          createdAt: { gte: new Date('2025-02-01T00:00:00.000Z'), lt: new Date('2025-03-01T00:00:00.000Z') },
        },
      }),
    );
    expect(result.funnel).toEqual({
      pendingValueVnd: '100000',
      depositPaidValueVnd: '300000',
      paidCumulativeValueVnd: '1200000',
      allocatedValueVnd: '900000',
      deliveredValueVnd: '500000',
      cancelledValueVnd: '900000',
      totalCount: 15,
      pendingCount: 2,
      depositPaidCount: 3,
      paidCumulativeCount: 8,
      allocatedCount: 5,
      deliveredCount: 4,
      cancelledCount: 5,
    });
  });

  it('returns zero ratios, all four funnel keys and null deltas for an empty window', async () => {
    const service = new SettlementStatsService(makePrisma());
    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-01-10T00:00:00.000Z' });

    expect(result.totals).toEqual({
      orders: 0,
      gmvVnd: '0',
      netRevenueVnd: '0',
      couponDiscountVnd: '0',
      commissionVnd: '0',
      depositsCollectedVnd: '0',
      refundsVnd: '0',
      avgOrderValueVnd: '0',
      takeRateBps: 0, // zero-gmv guard
      discountBurdenBps: 0,
      refundRateBps: 0, // zero-deposits guard
      cancelRateBps: 0, // no orders at all
    });
    expect(result.funnel).toEqual({
      pendingValueVnd: '0',
      depositPaidValueVnd: '0',
      paidCumulativeValueVnd: '0',
      allocatedValueVnd: '0',
      deliveredValueVnd: '0',
      cancelledValueVnd: '0',
      totalCount: 0,
      pendingCount: 0,
      depositPaidCount: 0,
      paidCumulativeCount: 0,
      allocatedCount: 0,
      deliveredCount: 0,
      cancelledCount: 0,
    });
    expect(result.deltas).toEqual({ ordersPct: null, gmvPct: null, netRevenuePct: null, commissionPct: null });
    expect(result.series).toHaveLength(9);
    expect(result.series[0]).toEqual({ bucket: '2025-01-01', ...ZERO_POINT });
  });

  it('nulls every delta whose previous value is 0 even when the current window has data', async () => {
    const prisma = makePrisma({
      currentFrom: '2025-01-01T00:00:00.000Z',
      orderTotals: { amountVnd: 500_000n, discountVnd: 0n, commissionVnd: 50_000n, count: 1 },
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z' });

    expect(result.previous).toEqual({ orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0' });
    expect(result.deltas).toEqual({ ordersPct: null, gmvPct: null, netRevenuePct: null, commissionPct: null });
  });

  it('defaults to the last 30 days at DAILY granularity', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T10:30:00.000Z'));
    const service = new SettlementStatsService(makePrisma());

    const result = await service.stats({});

    expect(result.from).toBe('2025-05-16T10:30:00.000Z');
    expect(result.to).toBe('2025-06-15T10:30:00.000Z');
    expect(result.granularity).toBe('DAILY');
  });
});

describe('SettlementStatsService.stats series', () => {
  it('zero-fills every DAILY bucket and buckets deposits/refunds by their own createdAt', async () => {
    const prisma = makePrisma({
      orderSeries: [
        { bucket: '2025-01-02', orders: 1, gmvVnd: 1_000n, netRevenueVnd: 1_000n, commissionVnd: 0n, couponDiscountVnd: 0n },
      ],
      paymentSeries: [{ bucket: '2025-01-03', totalVnd: 400n }],
      refundSeries: [{ bucket: '2025-01-04', totalVnd: 100n }],
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-01-05T00:00:00.000Z' });

    expect(result.series).toEqual([
      { bucket: '2025-01-01', ...ZERO_POINT },
      { bucket: '2025-01-02', orders: 1, gmvVnd: '1000', netRevenueVnd: '1000', commissionVnd: '0', depositsVnd: '0', refundsVnd: '0', couponDiscountVnd: '0', partial: false },
      { bucket: '2025-01-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '400', refundsVnd: '0', couponDiscountVnd: '0', partial: false },
      { bucket: '2025-01-04', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '0', refundsVnd: '100', couponDiscountVnd: '0', partial: false },
    ]);
  });

  it('zero-fills calendar months from from (inclusive) to to (exclusive)', async () => {
    const prisma = makePrisma({
      orderSeries: [
        { bucket: '2025-02', orders: 1, gmvVnd: 2_000n, netRevenueVnd: 2_000n, commissionVnd: 100n, couponDiscountVnd: 0n },
        { bucket: '2025-04', orders: 1, gmvVnd: 3_000n, netRevenueVnd: 2_500n, commissionVnd: 0n, couponDiscountVnd: 500n },
      ],
      paymentSeries: [{ bucket: '2025-02', totalVnd: 900n }],
      refundSeries: [{ bucket: '2025-03', totalVnd: 300n }],
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-15T00:00:00.000Z', to: '2025-04-20T00:00:00.000Z', granularity: 'MONTHLY' });

    expect(result.series).toEqual([
      { bucket: '2025-01', ...ZERO_POINT, partial: true },
      { bucket: '2025-02', orders: 1, gmvVnd: '2000', netRevenueVnd: '2000', commissionVnd: '100', depositsVnd: '900', refundsVnd: '0', couponDiscountVnd: '0', partial: false },
      { bucket: '2025-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '0', refundsVnd: '300', couponDiscountVnd: '0', partial: false },
      { bucket: '2025-04', orders: 1, gmvVnd: '3000', netRevenueVnd: '2500', commissionVnd: '0', depositsVnd: '0', refundsVnd: '0', couponDiscountVnd: '500', partial: true },
    ]);
    expect(result.granularity).toBe('MONTHLY');
  });

  it('passes the server-side bucket unit and format as bound parameters, day for DAILY and month for MONTHLY', async () => {
    const prisma = makePrisma();
    const service = new SettlementStatsService(prisma);

    await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-01-05T00:00:00.000Z' });

    const dailyCall = (prisma.$queryRaw as jest.Mock).mock.calls.find(([strings]: [TemplateStringsArray]) =>
      strings.join('').includes('FROM "Order"'),
    );
    expect(dailyCall).toBeDefined();
    // values[0] is the date_trunc unit, values[1] the to_char format — bound
    // parameters, never interpolated into the SQL text.
    expect(dailyCall.slice(1)).toEqual(expect.arrayContaining(['day', 'YYYY-MM-DD']));

    (prisma.$queryRaw as jest.Mock).mockClear();
    await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-04-01T00:00:00.000Z', granularity: 'MONTHLY' });

    const monthlyCall = (prisma.$queryRaw as jest.Mock).mock.calls.find(([strings]: [TemplateStringsArray]) =>
      strings.join('').includes('FROM "Order"'),
    );
    expect(monthlyCall.slice(1)).toEqual(expect.arrayContaining(['month', 'YYYY-MM']));
  });
});

describe('SettlementStatsService window and granularity validation', () => {
  it('rejects DAILY windows longer than 92 days and suggests MONTHLY', async () => {
    const prisma = makePrisma();
    const service = new SettlementStatsService(prisma);

    await expect(
      service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-06-01T00:00:00.000Z' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-06-01T00:00:00.000Z' }),
    ).rejects.toThrow(/MONTHLY/);
    expect(prisma.order.aggregate).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('accepts a DAILY window of exactly 92 days', async () => {
    const service = new SettlementStatsService(makePrisma());

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-04-03T00:00:00.000Z' });

    expect(result.series).toHaveLength(92);
  });

  it('rejects from after to, windows longer than 365 days and unknown granularities', async () => {
    const service = new SettlementStatsService(makePrisma());

    await expect(service.stats({ from: '2025-02-01T00:00:00.000Z', to: '2025-01-01T00:00:00.000Z' })).rejects.toThrow(
      'from must be before to',
    );
    await expect(
      service.stats({ from: '2024-01-01T00:00:00.000Z', to: '2025-06-01T00:00:00.000Z', granularity: 'MONTHLY' }),
    ).rejects.toThrow('window must be at most 365 days');
    await expect(
      service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z', granularity: 'WEEKLY' }),
    ).rejects.toThrow('granularity must be DAILY or MONTHLY');
    await expect(service.stats({ from: 'not-a-date', to: '2025-02-01T00:00:00.000Z' })).rejects.toThrow(
      'from/to must be valid ISO dates',
    );
  });
});

describe('SettlementStatsService.financeMonthly (finance.csv rows)', () => {
  it('returns one zero-filled row per calendar month with the same definitions as the MONTHLY series', async () => {
    const prisma = makePrisma({
      orderSeries: [
        { bucket: '2025-01', orders: 1, gmvVnd: 1_000_000n, netRevenueVnd: 900_000n, commissionVnd: 90_000n, couponDiscountVnd: 100_000n },
        { bucket: '2025-02', orders: 1, gmvVnd: 500_000n, netRevenueVnd: 500_000n, commissionVnd: 45_000n, couponDiscountVnd: 0n },
      ],
      paymentSeries: [{ bucket: '2025-01', totalVnd: 900_000n }],
      refundSeries: [{ bucket: '2025-02', totalVnd: 50_000n }],
    });
    const service = new SettlementStatsService(prisma);

    const rows = await service.financeMonthly({ from: '2025-01-01T00:00:00.000Z', to: '2025-04-01T00:00:00.000Z' });

    expect(rows).toEqual([
      { month: '2025-01', orders: 1, gmvVnd: '1000000', netRevenueVnd: '900000', couponDiscountVnd: '100000', commissionVnd: '90000', depositsCollectedVnd: '900000', refundsVnd: '0', partial: false },
      { month: '2025-02', orders: 1, gmvVnd: '500000', netRevenueVnd: '500000', couponDiscountVnd: '0', commissionVnd: '45000', depositsCollectedVnd: '0', refundsVnd: '50000', partial: false },
      { month: '2025-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', couponDiscountVnd: '0', commissionVnd: '0', depositsCollectedVnd: '0', refundsVnd: '0', partial: false },
    ]);
    // The CSV rows come from the date_trunc aggregation — no row slice exists.
    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.payment as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.refund as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('flags the first and last month as partial when the window cuts a calendar month', async () => {
    const service = new SettlementStatsService(makePrisma({}));
    const rows = await service.financeMonthly({ from: '2025-01-15T00:00:00.000Z', to: '2025-03-15T00:00:00.000Z' });
    expect(rows.map((row) => [row.month, row.partial])).toEqual([
      ['2025-01', true],
      ['2025-02', false],
      ['2025-03', true],
    ]);
  });

  it('carries mocked sums representing more than 10 000 rows in full, months zero-filled ascending', async () => {
    // The regression the aggregation fixed: a month with 12 000+ orders used to
    // be silently cut off at the row cap. The mocked SQL aggregates must flow
    // into the CSV rows untouched, and the months stay zero-filled ascending.
    const prisma = makePrisma({
      orderSeries: [
        { bucket: '2025-01', orders: 12_000, gmvVnd: 120_000_000_000n, netRevenueVnd: 118_000_000_000n, commissionVnd: 1_080_000_000n, couponDiscountVnd: 2_000_000_000n },
        { bucket: '2025-03', orders: 15_000, gmvVnd: 150_000_000_000n, netRevenueVnd: 150_000_000_000n, commissionVnd: 1_350_000_000n, couponDiscountVnd: 0n },
      ],
      paymentSeries: [
        { bucket: '2025-01', totalVnd: 100_000_000_000n },
        { bucket: '2025-03', totalVnd: 130_000_000_000n },
      ],
      refundSeries: [{ bucket: '2025-03', totalVnd: 4_000_000_000n }],
    });
    const service = new SettlementStatsService(prisma);

    const rows = await service.financeMonthly({ from: '2025-01-01T00:00:00.000Z', to: '2025-05-01T00:00:00.000Z' });

    expect(rows.map((row) => row.month)).toEqual(['2025-01', '2025-02', '2025-03', '2025-04']);
    expect(rows[0]).toEqual({
      month: '2025-01',
      orders: 12_000,
      gmvVnd: '120000000000',
      netRevenueVnd: '118000000000',
      couponDiscountVnd: '2000000000',
      commissionVnd: '1080000000',
      depositsCollectedVnd: '100000000000',
      refundsVnd: '0',
      partial: false,
    });
    // February had no rows at all: explicit zeros, not a missing line.
    expect(rows[1]).toEqual({
      month: '2025-02',
      orders: 0,
      gmvVnd: '0',
      netRevenueVnd: '0',
      couponDiscountVnd: '0',
      commissionVnd: '0',
      depositsCollectedVnd: '0',
      refundsVnd: '0',
      partial: false,
    });
    expect(rows[2]).toEqual({
      month: '2025-03',
      orders: 15_000,
      gmvVnd: '150000000000',
      netRevenueVnd: '150000000000',
      couponDiscountVnd: '0',
      commissionVnd: '1350000000',
      depositsCollectedVnd: '130000000000',
      refundsVnd: '4000000000',
      partial: false,
    });
  });
});

describe('SettlementStats module and controller wiring', () => {
  it('registers the controller in SettlementModule and renders the CSV with a header row', async () => {
    expect(SettlementModule).toBeDefined();

    const prisma = makePrisma({
      orderSeries: [
        { bucket: '2025-01', orders: 1, gmvVnd: 1_000_000n, netRevenueVnd: 900_000n, commissionVnd: 90_000n, couponDiscountVnd: 100_000n },
      ],
      paymentSeries: [{ bucket: '2025-01', totalVnd: 900_000n }],
    });
    const controller = new SettlementStatsController(new SettlementStatsService(prisma));

    const csv = await controller.financeCsv(ADMIN, '2025-01-01T00:00:00.000Z', '2025-03-01T00:00:00.000Z');

    expect(csv).toBe(
      '\uFEFFmonth,orders,gmv_vnd,net_revenue_vnd,coupon_discount_vnd,commission_vnd,deposits_collected_vnd,refunds_vnd,partial\n' +
        '2025-01,1,1000000,900000,100000,90000,900000,0,full\n' +
        '2025-02,0,0,0,0,0,0,0,full',
    );
  });

  it('is admin-only: non-admin callers are rejected before any query runs', async () => {
    const prisma = makePrisma();
    const controller = new SettlementStatsController(new SettlementStatsService(prisma));

    expect(() => controller.stats(CUSTOMER, '2025-01-01T00:00:00.000Z', '2025-02-01T00:00:00.000Z')).toThrow(
      ForbiddenException,
    );
    expect(() => controller.stats(CUSTOMER, '2025-01-01T00:00:00.000Z', '2025-02-01T00:00:00.000Z')).toThrow('Admin only');
    await expect(controller.financeCsv(CUSTOMER)).rejects.toThrow('Admin only');
    expect(prisma.order.aggregate).not.toHaveBeenCalled();
    expect(prisma.order.groupBy).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
