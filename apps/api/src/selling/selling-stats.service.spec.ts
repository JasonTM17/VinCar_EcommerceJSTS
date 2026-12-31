import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { SellingModule } from './selling.module';
import { SellingService } from './selling.service';
import { SellingStatsController } from './selling-stats.controller';
import { SellingStatsService } from './selling-stats.service';

const SELLER = { sub: 'u-seller', email: 'seller@autonova.vn', role: 'SELLER' };
const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };
const MANAGER = { sub: 'u-manager', email: 'manager@autonova.vn', role: 'DEALER_MANAGER' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@autonova.vn', role: 'CUSTOMER' };

const NOW = new Date('2025-06-15T10:30:00.000Z');

function sellerOrder(input: { amountVnd: bigint; discountVnd?: bigint; commissionVnd?: bigint; createdAt: string; trimId?: string; status?: string }) {
  return {
    amountVnd: input.amountVnd,
    discountVnd: input.discountVnd ?? 0n,
    commissionVnd: input.commissionVnd ?? 0n,
    createdAt: new Date(input.createdAt),
    status: input.status ?? 'DELIVERED',
    quote: { config: input.trimId ? { trimId: input.trimId } : {} },
  };
}

type SellerOrderRow = ReturnType<typeof sellerOrder>;
type SellerPayoutRow = { amountVnd: bigint; createdAt: Date; status?: string };
type SellerTrimRow = { id: string; model: { id: string; name: string } };

interface MockData {
  user?: unknown;
  orders?: SellerOrderRow[];
  payouts?: SellerPayoutRow[];
  ledgerGroups?: unknown[];
  trims?: SellerTrimRow[];
  orderAggregate?: unknown;
  payoutAggregate?: unknown;
  monthRows?: unknown[];
  topModelRows?: unknown[];
  orderStatusRows?: unknown[];
  payoutStatusRows?: unknown[];
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Mirrors the windowed order aggregate Postgres computes over the scenario rows. */
function aggregateOrders(orders: SellerOrderRow[], gte: Date, lt?: Date) {
  const rows = orders.filter(
    (row) => row.status !== 'CANCELLED' && row.createdAt >= gte && (lt === undefined || row.createdAt < lt),
  );
  return {
    _count: { _all: rows.length },
    _sum: rows.length
      ? {
          amountVnd: rows.reduce((sum, row) => sum + row.amountVnd, 0n),
          discountVnd: rows.reduce((sum, row) => sum + row.discountVnd, 0n),
          commissionVnd: rows.reduce((sum, row) => sum + row.commissionVnd, 0n),
        }
      : { amountVnd: null, discountVnd: null, commissionVnd: null },
  };
}

/** Mirrors the windowed PAID payout aggregate Postgres computes over the scenario rows. */
function aggregatePayouts(payouts: SellerPayoutRow[], gte: Date, lt: Date) {
  const rows = payouts.filter((row) => (row.status ?? 'PAID') === 'PAID' && row.createdAt >= gte && row.createdAt < lt);
  return { _sum: { amountVnd: rows.length ? rows.reduce((sum, row) => sum + row.amountVnd, 0n) : null } };
}

/** Mirrors the windowed ORDER BY status GROUP BY (cancelled rows included). */
function aggregateOrderStatus(orders: SellerOrderRow[], gte: Date) {
  const byStatus = new Map<string, { status: string; orders: number; gmvVnd: bigint }>();
  for (const orderRow of orders) {
    if (orderRow.createdAt < gte) continue;
    const row = byStatus.get(orderRow.status) ?? { status: orderRow.status, orders: 0, gmvVnd: 0n };
    row.orders += 1;
    row.gmvVnd += orderRow.amountVnd;
    byStatus.set(orderRow.status, row);
  }
  return [...byStatus.values()].map((row) => ({
    status: row.status,
    _count: { _all: row.orders },
    _sum: { amountVnd: row.gmvVnd },
  }));
}

/** Mirrors the all-time payout status GROUP BY. */
function aggregatePayoutStatus(payouts: SellerPayoutRow[]) {
  const byStatus = new Map<string, { status: string; count: number; amount: bigint }>();
  for (const payout of payouts) {
    const status = payout.status ?? 'PAID';
    const row = byStatus.get(status) ?? { status, count: 0, amount: 0n };
    row.count += 1;
    row.amount += payout.amountVnd;
    byStatus.set(status, row);
  }
  return [...byStatus.values()].map((row) => ({
    status: row.status,
    _count: { _all: row.count },
    _sum: { amountVnd: row.amount },
  }));
}

/** Mirrors the combined order+payout date_trunc series Postgres computes. */
function aggregateMonthRows(
  orders: SellerOrderRow[],
  payouts: SellerPayoutRow[],
  orderGte: Date,
  orderLt: Date,
  payoutGte: Date,
  payoutLt: Date,
) {
  const rows = new Map<
    string,
    { month: string; orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint; discountVnd: bigint; payoutsVnd: bigint }
  >();
  const bucket = (month: string) => {
    const row = rows.get(month) ?? { month, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n, discountVnd: 0n, payoutsVnd: 0n };
    rows.set(month, row);
    return row;
  };
  for (const orderRow of orders) {
    if (orderRow.status === 'CANCELLED') continue;
    if (orderRow.createdAt < orderGte || orderRow.createdAt >= orderLt) continue;
    const row = bucket(monthKey(orderRow.createdAt));
    row.orders += 1;
    row.gmvVnd += orderRow.amountVnd;
    row.netRevenueVnd += orderRow.amountVnd - orderRow.discountVnd;
    row.commissionVnd += orderRow.commissionVnd;
    row.discountVnd += orderRow.discountVnd;
  }
  for (const payout of payouts) {
    if (payout.createdAt < payoutGte || payout.createdAt >= payoutLt) continue;
    bucket(monthKey(payout.createdAt)).payoutsVnd += payout.amountVnd;
  }
  return [...rows.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Mirrors the JSON trim extraction, trim→model join, GMV ordering and LIMIT in the top-model SQL. */
function aggregateTopModels(orders: SellerOrderRow[], trims: SellerTrimRow[], gte: Date, limit: number) {
  const byModel = new Map<string, { modelId: string; modelName: string; orders: number; gmvVnd: bigint }>();
  for (const orderRow of orders) {
    if (orderRow.status === 'CANCELLED') continue;
    if (orderRow.createdAt < gte) continue;
    const trimId = (orderRow.quote.config as { trimId?: string }).trimId;
    const model = trims.find((trim) => trim.id === trimId)?.model ?? { id: 'other', name: 'Khác' };
    const row = byModel.get(model.id) ?? { modelId: model.id, modelName: model.name, orders: 0, gmvVnd: 0n };
    row.orders += 1;
    row.gmvVnd += orderRow.amountVnd;
    byModel.set(model.id, row);
  }
  return [...byModel.values()]
    .sort((a, b) => (b.gmvVnd > a.gmvVnd ? 1 : b.gmvVnd < a.gmvVnd ? -1 : a.modelId.localeCompare(b.modelId)))
    .slice(0, limit);
}

/**
 * Builds the service over a Prisma double that deliberately has no order or
 * payout findMany: only aggregate/groupBy/$queryRaw can feed the report.
 * Aggregate results are derived from the same scenario rows so the assertions
 * below still prove every formula.
 */
function makeService(data: MockData = {}) {
  const orders = data.orders ?? [];
  const payouts = data.payouts ?? [];
  const trims = data.trims ?? [];
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(data.user ?? { dealerId: 'd-own' }) },
    order: {
      aggregate: jest.fn().mockImplementation(async (args: { where: { createdAt: { gte: Date; lt?: Date } } }) =>
        data.orderAggregate ?? aggregateOrders(orders, args.where.createdAt.gte, args.where.createdAt.lt),
      ),
      groupBy: jest.fn().mockImplementation(async (args: { where: { createdAt: { gte: Date } } }) =>
        data.orderStatusRows ?? aggregateOrderStatus(orders, args.where.createdAt.gte),
      ),
    },
    payout: {
      aggregate: jest.fn().mockImplementation(async (args: { where: { createdAt: { gte: Date; lt: Date } } }) =>
        data.payoutAggregate ?? aggregatePayouts(payouts, args.where.createdAt.gte, args.where.createdAt.lt),
      ),
      groupBy: jest.fn().mockResolvedValue(data.payoutStatusRows ?? aggregatePayoutStatus(payouts)),
    },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(' ');
      if (sql.includes('WITH order_months')) {
        return data.monthRows ?? aggregateMonthRows(orders, payouts, values[1] as Date, values[2] as Date, values[4] as Date, values[5] as Date);
      }
      if (sql.includes('VehicleTrim')) {
        return data.topModelRows ?? aggregateTopModels(orders, trims, values[1] as Date, values[2] as number);
      }
      return [];
    }),
  } as unknown as PrismaService;
  return { service: new SellingStatsService(prisma, new SellingService(prisma)), prisma };
}

function rawCalls(prisma: PrismaService): unknown[][] {
  return (prisma.$queryRaw as unknown as jest.Mock).mock.calls;
}

const ZERO_MONTH = (month: string) => ({
  month,
  orders: 0,
  gmvVnd: '0',
  netRevenueVnd: '0',
  commissionVnd: '0',
  discountVnd: '0',
  payoutsVnd: '0',
});

describe('SellingStatsService.stats aggregation', () => {
  afterEach(() => jest.useRealTimers());

  it('aggregates the dealer window with MoM growth, payouts and trim-resolved top models', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({
      orders: [
        // June (current calendar month)
        sellerOrder({ amountVnd: 30_000n, discountVnd: 2_000n, commissionVnd: 1_500n, createdAt: '2025-06-10T08:00:00Z', trimId: 't-alpha' }),
        sellerOrder({ amountVnd: 4_000n, commissionVnd: 200n, createdAt: '2025-06-12T08:00:00Z', trimId: 't-gone' }), // trim no longer exists
        // May (previous calendar month)
        sellerOrder({ amountVnd: 20_000n, commissionVnd: 1_000n, createdAt: '2025-05-20T08:00:00Z', trimId: 't-beta' }),
        sellerOrder({ amountVnd: 6_000n, discountVnd: 1_000n, commissionVnd: 300n, createdAt: '2025-05-05T08:00:00Z', trimId: 't-alpha' }),
        // April (window start)
        sellerOrder({ amountVnd: 40_000n, commissionVnd: 2_000n, createdAt: '2025-04-15T08:00:00Z' }), // no trim -> Khác
        // March: before the window, must never reach totals/series/topModels
        sellerOrder({ amountVnd: 99_999n, createdAt: '2025-03-10T08:00:00Z', trimId: 't-alpha' }),
      ],
      payouts: [
        { amountVnd: 2_000n, createdAt: new Date('2025-04-05T08:00:00Z') },
        { amountVnd: 8_000n, createdAt: new Date('2025-05-02T08:00:00Z') },
        { amountVnd: 5_000n, createdAt: new Date('2025-06-03T08:00:00Z') },
        { amountVnd: 7_000n, createdAt: new Date('2025-03-15T08:00:00Z') }, // outside the window
      ],
      ledgerGroups: [
        { direction: 'CREDIT', _sum: { amountVnd: 50_000n } },
        { direction: 'DEBIT', _sum: { amountVnd: 13_000n } },
      ],
      trims: [
        { id: 't-alpha', model: { id: 'm1', name: 'Model Alpha' } },
        { id: 't-beta', model: { id: 'm2', name: 'Model Beta' } },
      ],
    });

    const result = await service.stats(SELLER, undefined, 3);

    // Window = Apr..Jun; totals use the aggregate window, while the combined
    // raw series carries the order/payout date bounds as parameters.
    expect(prisma.order.aggregate).toHaveBeenCalledWith({
      where: { dealerId: 'd-own', status: { not: 'CANCELLED' }, createdAt: { gte: new Date('2025-04-01T00:00:00.000Z') } },
      _count: { _all: true },
      _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
    });
    expect(prisma.payout.aggregate).toHaveBeenCalledWith({
      where: {
        dealerId: 'd-own',
        status: 'PAID',
        createdAt: { gte: new Date('2025-04-01T00:00:00.000Z'), lt: new Date('2025-07-01T00:00:00.000Z') },
      },
      _sum: { amountVnd: true },
    });
    expect(rawCalls(prisma)).toHaveLength(2);
    expect(rawCalls(prisma)[0].slice(1)).toEqual([
      'd-own',
      new Date('2025-04-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
      'd-own',
      new Date('2025-04-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
    ]);
    const seriesSql = (rawCalls(prisma)[0][0] as TemplateStringsArray).join(' ');
    expect(seriesSql).toContain("date_trunc('month'");
    expect(rawCalls(prisma)[1].slice(1)).toEqual(['d-own', new Date('2025-04-01T00:00:00.000Z'), 5]);
    const topModelsSql = (rawCalls(prisma)[1][0] as TemplateStringsArray).join(' ');
    expect(topModelsSql).toContain('LIMIT');

    expect(result.dealerId).toBe('d-own');
    expect(result.months).toBe(3);
    expect(result.totals).toEqual({
      orders: 5,
      gmvVnd: '100000',
      netRevenueVnd: '97000',
      commissionVnd: '5000',
      discountAbsorbedVnd: '3000',
      avgOrderValueVnd: '20000', // 100_000 / 5
      payoutPaidVnd: '15000', // the March payout never leaks in
      balanceVnd: '37000', // CREDIT 50_000 - DEBIT 13_000
    });
    // MoM is month-to-date vs the same span of May (up to the 15th 10:30):
    // June-to-date net 32_000 vs May-to-date net 5_000 (only the 05-05 order) => +540%.
    expect(result.growth).toEqual({ netRevenueMoMPct: 540 });
    expect(result.series).toEqual([
      { month: '2025-04', orders: 1, gmvVnd: '40000', netRevenueVnd: '40000', commissionVnd: '2000', discountVnd: '0', payoutsVnd: '2000' },
      { month: '2025-05', orders: 2, gmvVnd: '26000', netRevenueVnd: '25000', commissionVnd: '1300', discountVnd: '1000', payoutsVnd: '8000' },
      { month: '2025-06', orders: 2, gmvVnd: '34000', netRevenueVnd: '32000', commissionVnd: '1700', discountVnd: '2000', payoutsVnd: '5000' },
    ]);
    // Trimless and deleted-trim orders collapse into the synthetic Khác row.
    expect(result.topModels).toEqual([
      { modelId: 'other', modelName: 'Khác', orders: 2, gmvVnd: '44000' },
      { modelId: 'm1', modelName: 'Model Alpha', orders: 2, gmvVnd: '36000' },
      { modelId: 'm2', modelName: 'Model Beta', orders: 1, gmvVnd: '20000' },
    ]);
  });

  it('returns zeroed totals, null growth and no synthetic Khác row for a dealer with no orders', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service } = makeService({
      ledgerGroups: [{ direction: 'CREDIT', _sum: { amountVnd: 5_000n } }],
    });

    const result = await service.stats(SELLER, undefined, 2);

    expect(result.totals).toEqual({
      orders: 0,
      gmvVnd: '0',
      netRevenueVnd: '0',
      commissionVnd: '0',
      discountAbsorbedVnd: '0',
      avgOrderValueVnd: '0',
      payoutPaidVnd: '0',
      balanceVnd: '5000',
    });
    expect(result.growth).toEqual({ netRevenueMoMPct: null });
    expect(result.series).toEqual([ZERO_MONTH('2025-05'), ZERO_MONTH('2025-06')]);
    expect(result.topModels).toEqual([]); // 'Khác' only appears when such orders exist
  });

  it('builds stats exclusively from aggregate/groupBy/$queryRaw with counts beyond the old row cap in full', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    // No order/payout findMany exists on this double at all, so the pre-fix
    // implementation cannot even start either take:10_000 slice. The mocked
    // aggregate represents 10_001 rows and every sum must reach the report.
    const prisma = {
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 10_001 },
          _sum: { amountVnd: 50_000_000n, discountVnd: 1_000_000n, commissionVnd: 2_000_000n },
        }),
        groupBy: jest
          .fn()
          .mockResolvedValue([{ status: 'DELIVERED', _count: { _all: 10_001 }, _sum: { amountVnd: 50_000_000n } }]),
      },
      payout: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 3_000_000n } }),
        groupBy: jest.fn().mockResolvedValue([{ status: 'PAID', _count: { _all: 1 }, _sum: { amountVnd: 3_000_000n } }]),
      },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
        if (strings.join(' ').includes('WITH order_months')) {
          return [
            {
              month: '2025-06',
              orders: 10_001,
              gmvVnd: 50_000_000n,
              netRevenueVnd: 49_000_000n,
              commissionVnd: 2_000_000n,
              discountVnd: 1_000_000n,
              payoutsVnd: 3_000_000n,
            },
          ];
        }
        return [{ modelId: 'm1', modelName: 'Model One', orders: 10_001, gmvVnd: 50_000_000n }];
      }),
    } as unknown as PrismaService;
    const service = new SellingStatsService(prisma, new SellingService(prisma));

    const result = await service.stats(ADMIN, 'd1', 1);

    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.payout as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(result.totals).toEqual({
      orders: 10_001,
      gmvVnd: '50000000',
      netRevenueVnd: '49000000',
      commissionVnd: '2000000',
      discountAbsorbedVnd: '1000000',
      avgOrderValueVnd: '4999',
      payoutPaidVnd: '3000000',
      balanceVnd: '0',
    });
    expect(result.series).toEqual([
      {
        month: '2025-06',
        orders: 10_001,
        gmvVnd: '50000000',
        netRevenueVnd: '49000000',
        commissionVnd: '2000000',
        discountVnd: '1000000',
        payoutsVnd: '3000000',
      },
    ]);
    expect(result.topModels).toEqual([{ modelId: 'm1', modelName: 'Model One', orders: 10_001, gmvVnd: '50000000' }]);
    expect(prisma.order.aggregate).toHaveBeenCalledTimes(3); // window totals + 2 month-to-date MoM probes
    expect(prisma.payout.aggregate).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });
});

describe('SellingStatsService.stats MoM growth window', () => {
  afterEach(() => jest.useRealTimers());

  it('compares the current calendar month against the one before the window when months=1', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({
      orders: [
        sellerOrder({ amountVnd: 10_000n, commissionVnd: 500n, createdAt: '2025-06-10T08:00:00Z', trimId: 't1' }),
        // May is outside the 1-month window but feeds the MoM baseline; it
        // sits before the 15th so it is inside the month-to-date comparison span.
        sellerOrder({ amountVnd: 8_000n, commissionVnd: 400n, createdAt: '2025-05-10T08:00:00Z', trimId: 't1' }),
      ],
      trims: [{ id: 't1', model: { id: 'm1', name: 'Model One' } }],
    });

    const result = await service.stats(SELLER, undefined, 1);

    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2025-06-01T00:00:00.000Z') } }) }),
    );
    expect(rawCalls(prisma)[0].slice(1)).toEqual([
      'd-own',
      new Date('2025-05-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
      'd-own',
      new Date('2025-06-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
    ]);
    expect(result.series).toHaveLength(1); // only the current month is in the series
    expect(result.series[0]).toEqual({
      month: '2025-06',
      orders: 1,
      gmvVnd: '10000',
      netRevenueVnd: '10000',
      commissionVnd: '500',
      discountVnd: '0',
      payoutsVnd: '0',
    });
    expect(result.totals.orders).toBe(1); // the May order feeds growth only
    expect(result.totals.gmvVnd).toBe('10000');
    expect(result.growth).toEqual({ netRevenueMoMPct: 25 }); // June-to-date 10_000 vs May-to-date 8_000
    expect(result.topModels).toEqual([{ modelId: 'm1', modelName: 'Model One', orders: 1, gmvVnd: '10000' }]);
  });

  it('probes the current month-to-date against the same elapsed span of the previous month', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // 2025-06-15T10:30:00.000Z
    const { service, prisma } = makeService({ orders: [] });

    await service.stats(SELLER, undefined, 1);

    // Current month to date: [2025-06-01, now); previous month same span:
    // [2025-05-01, 2025-05-15T10:30) — 14d10h30m later, capped at May's length.
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ createdAt: { gte: new Date('2025-06-01T00:00:00.000Z'), lt: new Date('2025-06-15T10:30:00.000Z') } }),
      }),
    );
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ createdAt: { gte: new Date('2025-05-01T00:00:00.000Z'), lt: new Date('2025-05-15T10:30:00.000Z') } }),
      }),
    );
  });

  it('nulls MoM growth when the previous calendar month has no net revenue', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service } = makeService({
      orders: [sellerOrder({ amountVnd: 10_000n, createdAt: '2025-06-10T08:00:00Z', trimId: 't1' })],
    });

    const result = await service.stats(SELLER, undefined, 1);

    expect(result.growth).toEqual({ netRevenueMoMPct: null });
  });
});

describe('SellingStatsService window validation and scoping', () => {
  afterEach(() => jest.useRealTimers());

  it('defaults to a 6-month window and rejects months outside 1..24', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService();

    await service.stats(SELLER);

    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2025-01-01T00:00:00.000Z') } }) }),
    );
    expect(rawCalls(prisma)[0].slice(1)).toEqual([
      'd-own',
      new Date('2025-01-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
      'd-own',
      new Date('2025-01-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
    ]);

    await expect(service.stats(SELLER, undefined, 0)).rejects.toThrow(BadRequestException);
    await expect(service.stats(SELLER, undefined, 25)).rejects.toThrow(BadRequestException);
    await expect(service.stats(SELLER, undefined, 1.5)).rejects.toThrow(BadRequestException);
  });

  it('resolves scope through SellingService.requireSeller', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService();

    // A seller's dealerId query is carried but ignored by requireSeller.
    await service.stats(SELLER, 'd-other');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u-seller' }, select: { dealerId: true } });
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-own' }) }),
    );

    // ADMIN must name the dealer; a DEALER_MANAGER defaults to their bound
    // dealer and can never inspect another one.
    await expect(service.stats(ADMIN)).rejects.toThrow('dealerId required');
    await service.stats(ADMIN, 'd-picked');
    expect(prisma.order.aggregate).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-picked' }) }),
    );

    await service.stats(MANAGER); // no query: pinned to the bound dealer 'd-own'
    expect(prisma.order.aggregate).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-own' }) }),
    );
    await expect(service.stats(MANAGER, 'd-other')).rejects.toThrow('Dealer scope mismatch');

    await expect(service.stats(CUSTOMER, 'd1')).rejects.toThrow(ForbiddenException);
  });
});

describe('SellingStatsService topModels grouping', () => {
  afterEach(() => jest.useRealTimers());

  it('caps topModels at the five best-selling models by gmv', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const orders = [1, 2, 3, 4, 5, 6].map((i) =>
      sellerOrder({ amountVnd: BigInt(i * 1_000), createdAt: '2025-06-10T08:00:00Z', trimId: `t${i}` }),
    );
    const trims = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `t${i}`, model: { id: `m${i}`, name: `Model ${i}` } }));
    const { service } = makeService({ orders, trims });

    const result = await service.stats(SELLER, undefined, 1);

    expect(result.topModels).toHaveLength(5);
    expect(result.topModels.map((model) => model.modelId)).toEqual(['m6', 'm5', 'm4', 'm3', 'm2']); // m1 drops out
  });
});

describe('SellingStatsService additive analytics', () => {
  afterEach(() => jest.useRealTimers());

  it('returns status funnel, payout backlog, ratios, model mix and MTD comparisons without changing existing fields', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({
      orders: [
        // June MTD: 2 non-cancelled (one delivered, one deposit paid) + 1 cancelled
        sellerOrder({ amountVnd: 30_000n, discountVnd: 2_000n, commissionVnd: 1_500n, createdAt: '2025-06-10T08:00:00Z', trimId: 't-alpha', status: 'DELIVERED' }),
        sellerOrder({ amountVnd: 10_000n, commissionVnd: 500n, createdAt: '2025-06-12T08:00:00Z', trimId: 't-beta', status: 'DEPOSIT_PAID' }),
        sellerOrder({ amountVnd: 99_000n, commissionVnd: 0n, createdAt: '2025-06-11T08:00:00Z', trimId: 't-alpha', status: 'CANCELLED' }),
        // May MTD baseline: 1 order
        sellerOrder({ amountVnd: 20_000n, commissionVnd: 1_000n, createdAt: '2025-05-10T08:00:00Z', trimId: 't-beta', status: 'DELIVERED' }),
      ],
      payouts: [
        { amountVnd: 5_000n, createdAt: new Date('2025-06-03T08:00:00Z'), status: 'PAID' },
        { amountVnd: 7_000n, createdAt: new Date('2025-05-01T08:00:00Z'), status: 'PENDING' },
        { amountVnd: 3_000n, createdAt: new Date('2025-05-02T08:00:00Z'), status: 'APPROVED' },
      ],
      trims: [
        { id: 't-alpha', model: { id: 'm1', name: 'Model Alpha' } },
        { id: 't-beta', model: { id: 'm2', name: 'Model Beta' } },
      ],
    });

    const result = await service.stats(SELLER, undefined, 2);

    // Existing contract stays unchanged and cancelled orders never leak into totals.
    expect(result.totals.orders).toBe(3);
    expect(result.totals.gmvVnd).toBe('60000');
    expect(result.totals.discountAbsorbedVnd).toBe('2000');
    expect(result.growth).toEqual({ netRevenueMoMPct: 90 }); // June MTD net 38k vs May MTD net 20k
    expect(result.ordersByStatus).toEqual([
      { status: 'DELIVERED', orders: 2, gmvVnd: '50000' },
      { status: 'CANCELLED', orders: 1, gmvVnd: '99000' },
      { status: 'DEPOSIT_PAID', orders: 1, gmvVnd: '10000' },
    ]);
    expect(result.orderCounts).toEqual({
      all: 4,
      nonCancelled: 3,
      cancelled: 1,
      delivered: 2,
      depositPaid: 1,
      pendingDeposit: 0,
    });
    expect(result.payouts).toEqual({
      paidInWindowVnd: '5000',
      pendingVnd: '7000',
      approvedVnd: '3000',
      outstandingVnd: '10000',
      pendingCount: 1,
      approvedCount: 1,
    });
    expect(result.ratios.commissionPct).toBe(5); // 3000 / 60000
    expect(result.ratios.discountBurdenPct).toBe(3.33); // 2000 / 60000
    // BigInt division truncates toward zero at the second decimal, like toPct.
    expect(result.ratios.netMarginPct).toBe(96.66); // 58000 / 60000
    expect(result.ratios.completionRatePct).toBe(66.66); // 2 delivered / 3 non-cancelled
    expect(result.ratios.cancelRatePct).toBe(25); // 1 cancelled / 4 all orders
    expect(result.modelMix.models).toEqual([
      { modelId: 'm1', modelName: 'Model Alpha', orders: 1, gmvVnd: '30000', sharePct: 50, avgOrderValueVnd: '30000' },
      { modelId: 'm2', modelName: 'Model Beta', orders: 2, gmvVnd: '30000', sharePct: 50, avgOrderValueVnd: '15000' },
    ]);
    expect(result.modelMix.totalGmvVnd).toBe('60000');
    expect(result.modelMix.topGmvVnd).toBe('60000');
    expect(result.modelMix.restGmvVnd).toBe('0');
    expect(result.modelMix.restOrders).toBe(0);
    expect(result.comparisons.period).toBe('MTD');
    expect(result.comparisons.netRevenueMoMPct).toBe(result.growth.netRevenueMoMPct);
    expect(result.comparisons.gmvMoMPct).toBe(100); // 40k vs 20k
    expect(result.comparisons.ordersMoMPct).toBe(100); // 2 vs 1
    expect(result.comparisons.commissionMoMPct).toBe(100); // 2k vs 1k
    expect(result.avgOrderValueSeries).toEqual([
      { month: '2025-05', avgOrderValueVnd: '20000' },
      { month: '2025-06', avgOrderValueVnd: '20000' }, // 40k / 2 non-cancelled
    ]);
    // Grouped reads only — no row-capped findMany and no N+1.
    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(prisma.order.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: { dealerId: 'd-own', createdAt: { gte: new Date('2025-05-01T00:00:00.000Z') } },
      _count: { _all: true },
      _sum: { amountVnd: true },
    });
    expect(prisma.payout.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: { dealerId: 'd-own' },
      _count: { _all: true },
      _sum: { amountVnd: true },
    });
  });

  it('returns null ratios and empty breakdowns honestly for a dealer with no orders', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service } = makeService();

    const result = await service.stats(SELLER, undefined, 2);

    expect(result.ordersByStatus).toEqual([]);
    expect(result.orderCounts).toEqual({
      all: 0,
      nonCancelled: 0,
      cancelled: 0,
      delivered: 0,
      depositPaid: 0,
      pendingDeposit: 0,
    });
    expect(result.ratios).toEqual({
      commissionPct: null,
      discountBurdenPct: null,
      netMarginPct: null,
      payoutCoveragePct: null,
      completionRatePct: null,
      cancelRatePct: null,
    });
    expect(result.payouts).toEqual({
      paidInWindowVnd: '0',
      pendingVnd: '0',
      approvedVnd: '0',
      outstandingVnd: '0',
      pendingCount: 0,
      approvedCount: 0,
    });
    expect(result.modelMix).toEqual({
      totalGmvVnd: '0',
      topGmvVnd: '0',
      restGmvVnd: '0',
      restOrders: 0,
      restSharePct: null,
      models: [],
    });
    expect(result.avgOrderValueSeries).toEqual([
      { month: '2025-05', avgOrderValueVnd: '0' },
      { month: '2025-06', avgOrderValueVnd: '0' },
    ]);
  });
});

describe('SellingStats module and controller wiring', () => {
  afterEach(() => jest.useRealTimers());

  it('registers in SellingModule and forwards the dealer scope plus months to the service', async () => {
    expect(SellingModule).toBeDefined();

    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    const controller = new SellingStatsController(service);

    await controller.stats(SELLER, { months: 2 });

    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dealerId: 'd-own', createdAt: { gte: new Date('2025-05-01T00:00:00.000Z') } }),
      }),
    );
    expect(rawCalls(prisma)[0][1]).toBe('d-own');
    expect(rawCalls(prisma)[0][2]).toEqual(new Date('2025-05-01T00:00:00.000Z'));
  });
});
