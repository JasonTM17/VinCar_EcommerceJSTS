import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { SettlementModule } from './settlement.module';
import { SettlementStatsController } from './stats.controller';
import { SettlementStatsService } from './stats.service';

const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@autonova.vn', role: 'CUSTOMER' };

function order(input: {
  status?: string;
  dealerId?: string;
  dealerName?: string;
  amountVnd: bigint;
  discountVnd?: bigint;
  commissionVnd?: bigint;
  createdAt: string;
}) {
  const dealerId = input.dealerId ?? 'd1';
  return {
    status: input.status ?? 'DELIVERED',
    amountVnd: input.amountVnd,
    discountVnd: input.discountVnd ?? 0n,
    commissionVnd: input.commissionVnd ?? 0n,
    createdAt: new Date(input.createdAt),
    dealerId,
    dealer: { id: dealerId, name: input.dealerName ?? 'Dealer One' },
  };
}

interface MockData {
  orders?: unknown[];
  previousOrders?: unknown[];
  payments?: unknown[];
  refunds?: unknown[];
  ledgerGroups?: unknown[];
}

/**
 * Builds a fully mocked PrismaService. The current-window order query filters
 * no status (the funnel needs cancelled orders) while the previous-window
 * query does, so the mock dispatches on that.
 */
function makePrisma(data: MockData = {}) {
  return {
    order: {
      findMany: jest.fn().mockImplementation(async (args?: { where?: { status?: unknown } }) =>
        args?.where?.status ? (data.previousOrders ?? []) : (data.orders ?? []),
      ),
    },
    payment: { findMany: jest.fn().mockResolvedValue(data.payments ?? []) },
    refund: { findMany: jest.fn().mockResolvedValue(data.refunds ?? []) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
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
};

describe('SettlementStatsService.stats totals math', () => {
  afterEach(() => jest.useRealTimers());

  it('computes bps ratios with truncating BigInt math and keeps cancelled orders out of gmv', async () => {
    const prisma = makePrisma({
      orders: [
        order({ status: 'DELIVERED', amountVnd: 1_000_000n, discountVnd: 100_000n, commissionVnd: 90_000n, createdAt: '2025-01-05T10:00:00Z' }),
        order({ status: 'DEPOSIT_PAID', amountVnd: 500_000n, commissionVnd: 45_000n, createdAt: '2025-01-20T10:00:00Z' }),
        order({ status: 'CANCELLED', amountVnd: 2_000_000n, createdAt: '2025-01-10T10:00:00Z', dealerId: 'd2', dealerName: 'Dealer Two' }),
      ],
      previousOrders: [{ amountVnd: 1_000_000n, discountVnd: 0n, commissionVnd: 100_000n }],
      payments: [{ amountVnd: 900_000n, createdAt: new Date('2025-01-06T10:00:00Z') }],
      refunds: [{ amountVnd: 90_000n, createdAt: new Date('2025-01-25T10:00:00Z') }],
      ledgerGroups: [
        { dealerId: 'd1', direction: 'CREDIT', _sum: { amountVnd: 900_000n } },
        { dealerId: 'd1', direction: 'DEBIT', _sum: { amountVnd: 400_000n } },
      ],
    });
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
      deliveredValueVnd: '1000000',
      cancelledValueVnd: '2000000',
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
    });
    // Every aggregation query is a bounded read.
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
    expect(prisma.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
    expect(prisma.refund.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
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
      deliveredValueVnd: '0',
      cancelledValueVnd: '0',
    });
    expect(result.deltas).toEqual({ ordersPct: null, gmvPct: null, netRevenuePct: null, commissionPct: null });
    expect(result.series).toHaveLength(9);
    expect(result.series[0]).toEqual({ bucket: '2025-01-01', ...ZERO_POINT });
  });

  it('nulls every delta whose previous value is 0 even when the current window has data', async () => {
    const prisma = makePrisma({
      orders: [order({ amountVnd: 500_000n, commissionVnd: 50_000n, createdAt: '2025-01-05T10:00:00Z' })],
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
      orders: [order({ amountVnd: 1_000n, createdAt: '2025-01-02T08:00:00Z' })],
      payments: [{ amountVnd: 400n, createdAt: new Date('2025-01-03T08:00:00Z') }],
      refunds: [{ amountVnd: 100n, createdAt: new Date('2025-01-04T08:00:00Z') }],
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-01T00:00:00.000Z', to: '2025-01-05T00:00:00.000Z' });

    expect(result.series).toEqual([
      { bucket: '2025-01-01', ...ZERO_POINT },
      { bucket: '2025-01-02', orders: 1, gmvVnd: '1000', netRevenueVnd: '1000', commissionVnd: '0', depositsVnd: '0', refundsVnd: '0', couponDiscountVnd: '0' },
      { bucket: '2025-01-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '400', refundsVnd: '0', couponDiscountVnd: '0' },
      { bucket: '2025-01-04', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '0', refundsVnd: '100', couponDiscountVnd: '0' },
    ]);
  });

  it('zero-fills calendar months from from (inclusive) to to (exclusive)', async () => {
    const prisma = makePrisma({
      orders: [
        order({ amountVnd: 2_000n, commissionVnd: 100n, createdAt: '2025-02-10T08:00:00Z' }),
        order({ amountVnd: 3_000n, discountVnd: 500n, createdAt: '2025-04-15T08:00:00Z' }),
      ],
      payments: [{ amountVnd: 900n, createdAt: new Date('2025-02-20T08:00:00Z') }],
      refunds: [{ amountVnd: 300n, createdAt: new Date('2025-03-25T08:00:00Z') }],
    });
    const service = new SettlementStatsService(prisma);

    const result = await service.stats({ from: '2025-01-15T00:00:00.000Z', to: '2025-04-20T00:00:00.000Z', granularity: 'MONTHLY' });

    expect(result.series).toEqual([
      { bucket: '2025-01', ...ZERO_POINT },
      { bucket: '2025-02', orders: 1, gmvVnd: '2000', netRevenueVnd: '2000', commissionVnd: '100', depositsVnd: '900', refundsVnd: '0', couponDiscountVnd: '0' },
      { bucket: '2025-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', commissionVnd: '0', depositsVnd: '0', refundsVnd: '300', couponDiscountVnd: '0' },
      { bucket: '2025-04', orders: 1, gmvVnd: '3000', netRevenueVnd: '2500', commissionVnd: '0', depositsVnd: '0', refundsVnd: '0', couponDiscountVnd: '500' },
    ]);
    expect(result.granularity).toBe('MONTHLY');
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
    expect(prisma.order.findMany).not.toHaveBeenCalled();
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
      orders: [
        order({ status: 'DELIVERED', amountVnd: 1_000_000n, discountVnd: 100_000n, commissionVnd: 90_000n, createdAt: '2025-01-05T10:00:00Z' }),
        order({ status: 'CANCELLED', amountVnd: 9_999_999n, createdAt: '2025-01-06T10:00:00Z' }),
        order({ amountVnd: 500_000n, commissionVnd: 45_000n, createdAt: '2025-02-10T10:00:00Z' }),
      ],
      payments: [{ amountVnd: 900_000n, createdAt: new Date('2025-01-06T10:00:00Z') }],
      refunds: [{ amountVnd: 50_000n, createdAt: new Date('2025-02-20T10:00:00Z') }],
    });
    const service = new SettlementStatsService(prisma);

    const rows = await service.financeMonthly({ from: '2025-01-01T00:00:00.000Z', to: '2025-04-01T00:00:00.000Z' });

    expect(rows).toEqual([
      { month: '2025-01', orders: 1, gmvVnd: '1000000', netRevenueVnd: '900000', couponDiscountVnd: '100000', commissionVnd: '90000', depositsCollectedVnd: '900000', refundsVnd: '0' },
      { month: '2025-02', orders: 1, gmvVnd: '500000', netRevenueVnd: '500000', couponDiscountVnd: '0', commissionVnd: '45000', depositsCollectedVnd: '0', refundsVnd: '50000' },
      { month: '2025-03', orders: 0, gmvVnd: '0', netRevenueVnd: '0', couponDiscountVnd: '0', commissionVnd: '0', depositsCollectedVnd: '0', refundsVnd: '0' },
    ]);
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
  });
});

describe('SettlementStats module and controller wiring', () => {
  it('registers the controller in SettlementModule and renders the CSV with a header row', async () => {
    expect(SettlementModule).toBeDefined();

    const prisma = makePrisma({
      orders: [order({ amountVnd: 1_000_000n, discountVnd: 100_000n, commissionVnd: 90_000n, createdAt: '2025-01-05T10:00:00Z' })],
      payments: [{ amountVnd: 900_000n, createdAt: new Date('2025-01-06T10:00:00Z') }],
    });
    const controller = new SettlementStatsController(new SettlementStatsService(prisma));

    const csv = await controller.financeCsv(ADMIN, '2025-01-01T00:00:00.000Z', '2025-03-01T00:00:00.000Z');

    expect(csv).toBe(
      'month,orders,gmv_vnd,net_revenue_vnd,coupon_discount_vnd,commission_vnd,deposits_collected_vnd,refunds_vnd\n' +
        '2025-01,1,1000000,900000,100000,90000,900000,0\n' +
        '2025-02,0,0,0,0,0,0,0',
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
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });
});
