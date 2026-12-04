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

function sellerOrder(input: { amountVnd: bigint; discountVnd?: bigint; commissionVnd?: bigint; createdAt: string; trimId?: string }) {
  return {
    amountVnd: input.amountVnd,
    discountVnd: input.discountVnd ?? 0n,
    commissionVnd: input.commissionVnd ?? 0n,
    createdAt: new Date(input.createdAt),
    quote: { config: input.trimId ? { trimId: input.trimId } : {} },
  };
}

interface MockData {
  user?: unknown;
  orders?: unknown[];
  payouts?: unknown[];
  ledgerGroups?: unknown[];
  trims?: unknown[];
}

/**
 * Builds the service over a fully mocked PrismaService and the real
 * SellingService, so requireSeller runs exactly as in production.
 */
function makeService(data: MockData = {}) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(data.user ?? { dealerId: 'd-own' }) },
    order: { findMany: jest.fn().mockResolvedValue(data.orders ?? []) },
    payout: { findMany: jest.fn().mockResolvedValue(data.payouts ?? []) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
    vehicleTrim: { findMany: jest.fn().mockResolvedValue(data.trims ?? []) },
  } as unknown as PrismaService;
  return { service: new SellingStatsService(prisma, new SellingService(prisma)), prisma };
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

    // Window = Apr..Jun; the read reaches back only far enough for MoM growth.
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd-own', status: { not: 'CANCELLED' }, createdAt: { gte: new Date('2025-04-01T00:00:00.000Z') } },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      }),
    );
    expect(prisma.payout.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd-own', status: 'PAID', createdAt: { gte: new Date('2025-04-01T00:00:00.000Z') } },
        take: 10_000,
      }),
    );
    expect(prisma.vehicleTrim.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['t-alpha', 't-gone', 't-beta'] } }, take: 10_000 }),
    );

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
    // June net 32_000 vs May net 25_000 => +28.00%.
    expect(result.growth).toEqual({ netRevenueMoMPct: 28 });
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
});

describe('SellingStatsService.stats MoM growth window', () => {
  afterEach(() => jest.useRealTimers());

  it('compares the current calendar month against the one before the window when months=1', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({
      orders: [
        sellerOrder({ amountVnd: 10_000n, commissionVnd: 500n, createdAt: '2025-06-10T08:00:00Z', trimId: 't1' }),
        // May is outside the 1-month window but is the MoM baseline.
        sellerOrder({ amountVnd: 8_000n, commissionVnd: 400n, createdAt: '2025-05-20T08:00:00Z', trimId: 't1' }),
      ],
      trims: [{ id: 't1', model: { id: 'm1', name: 'Model One' } }],
    });

    const result = await service.stats(SELLER, undefined, 1);

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2025-05-01T00:00:00.000Z') } }) }),
    );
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
    expect(result.growth).toEqual({ netRevenueMoMPct: 25 }); // (10_000 - 8_000) / 8_000
    expect(result.topModels).toEqual([{ modelId: 'm1', modelName: 'Model One', orders: 1, gmvVnd: '10000' }]);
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

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2025-01-01T00:00:00.000Z') } }) }),
    );
    expect(prisma.payout.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd-own', status: 'PAID', createdAt: { gte: new Date('2025-01-01T00:00:00.000Z') } },
        take: 10_000,
      }),
    );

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
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-own' }) }),
    );

    // ADMIN must name the dealer; a DEALER_MANAGER defaults to their bound
    // dealer and can never inspect another one.
    await expect(service.stats(ADMIN)).rejects.toThrow('dealerId required');
    await service.stats(ADMIN, 'd-picked');
    expect(prisma.order.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-picked' }) }),
    );

    await service.stats(MANAGER); // no query: pinned to the bound dealer 'd-own'
    expect(prisma.order.findMany).toHaveBeenLastCalledWith(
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

describe('SellingStats module and controller wiring', () => {
  afterEach(() => jest.useRealTimers());

  it('registers in SellingModule and forwards the dealer scope plus months to the service', async () => {
    expect(SellingModule).toBeDefined();

    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    const controller = new SellingStatsController(service);

    await controller.stats(SELLER, { months: 2 });

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dealerId: 'd-own', createdAt: { gte: new Date('2025-05-01T00:00:00.000Z') } }),
        take: 10_000,
      }),
    );
  });
});
