import { AnalyticsService } from './analytics.service';
import type { PrismaService } from '../prisma/prisma.service';

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function makePrisma(events: Array<{ type: string; valueVnd: bigint; createdAt: Date }>) {
  return {
    order: {
      groupBy: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _sum: { commissionVnd: 0n } }),
    },
    payment: { groupBy: jest.fn().mockResolvedValue([]) },
    testDrive: { groupBy: jest.fn().mockResolvedValue([]) },
    refund: { groupBy: jest.fn().mockResolvedValue([]) },
    marketingCampaign: { groupBy: jest.fn().mockResolvedValue([]) },
    couponRedemption: {
      aggregate: jest.fn().mockResolvedValue({ _count: { _all: 3 }, _sum: { discountVnd: 1_000n } }),
    },
    newsletterSubscriber: { groupBy: jest.fn().mockResolvedValue([{ status: 'SUBSCRIBED', _count: { _all: 4 } }]) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
    payout: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 0n } }) },
    marketingEvent: { findMany: jest.fn().mockResolvedValue(events) },
  };
}

describe('AnalyticsService.dashboard marketing window', () => {
  it('excludes out-of-window SPEND and CONVERTED from the 30-day overview', async () => {
    const prisma = makePrisma([
      { type: 'SPEND', valueVnd: 100n, createdAt: daysAgo(1) },
      { type: 'SPEND', valueVnd: 999n, createdAt: daysAgo(40) },
      { type: 'CONVERTED', valueVnd: 250n, createdAt: daysAgo(1) },
      { type: 'CONVERTED', valueVnd: 1n, createdAt: daysAgo(40) },
    ]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.dashboard();

    expect(dashboard.marketing.couponRedemptions30d).toBe(3);
    expect(dashboard.marketing.couponDiscountVnd30d).toBe('1000');
    expect(dashboard.marketing.newsletterSubscribers).toBe(4);
    expect(dashboard.marketing.spendVnd30d).toBe('100');
    expect(dashboard.marketing.attributedValueVnd30d).toBe('250');
    expect(dashboard.marketing.roas30d).toBe(2.5);
  });

  it('returns null ROAS when in-window spend is 0', async () => {
    const prisma = makePrisma([
      { type: 'SPEND', valueVnd: 999n, createdAt: daysAgo(40) },
      { type: 'CONVERTED', valueVnd: 250n, createdAt: daysAgo(1) },
    ]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.dashboard();

    expect(dashboard.marketing.spendVnd30d).toBe('0');
    expect(dashboard.marketing.attributedValueVnd30d).toBe('250');
    expect(dashboard.marketing.roas30d).toBeNull();
  });

  it('bounds the marketing event scan inside its aggregation window', async () => {
    const prisma = makePrisma([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.dashboard();

    expect(prisma.marketingEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100_000,
      orderBy: { createdAt: 'asc' },
    }));
    const where = (prisma.marketingEvent.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.type).toEqual({ in: ['SPEND', 'CONVERTED'] });
    expect(where.createdAt.gte).toBeInstanceOf(Date);
  });
});

describe('AnalyticsService.series', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function seriesPrisma(overrides: Record<string, unknown> = {}) {
    return {
      order: {
        findMany: jest.fn().mockResolvedValue([
          { createdAt: daysAgo(0), status: 'DEPOSIT_PAID', amountVnd: 1_000n, dealerId: 'd1', quote: { snapshot: { configuration: { modelName: 'VF8', modelSlug: 'vf8' } } } },
          { createdAt: daysAgo(1), status: 'CANCELLED', amountVnd: 500n, dealerId: 'd1', quote: { snapshot: { configuration: { modelName: 'VF8', modelSlug: 'vf8' } } } },
          { createdAt: daysAgo(2), status: 'PENDING_DEPOSIT', amountVnd: 2_000n, dealerId: 'd2', quote: { snapshot: { configuration: { modelName: 'VF5', modelSlug: 'vf5' } } } },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          { amountVnd: 100n, createdAt: daysAgo(0) },
          { amountVnd: 50n, createdAt: daysAgo(1) },
        ]),
      },
      testDrive: {
        findMany: jest.fn().mockResolvedValue([
          { createdAt: daysAgo(0), status: 'CONFIRMED', userId: 'u1' },
          { createdAt: daysAgo(1), status: 'CANCELLED', userId: 'u2' },
          { createdAt: daysAgo(2), status: 'COMPLETED', userId: 'u1' },
        ]),
      },
      newsletterSubscriber: { findMany: jest.fn().mockResolvedValue([{ createdAt: daysAgo(0) }]) },
      marketingEvent: {
        findMany: jest.fn().mockResolvedValue([
          { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 10 }, createdAt: daysAgo(0) },
          { type: 'CONVERTED', valueVnd: 100n, metadata: null, createdAt: daysAgo(0) },
          { type: 'SPEND', valueVnd: 5n, metadata: null, createdAt: daysAgo(1) },
        ]),
      },
      ...overrides,
    };
  }

  it('returns a zero-filled per-day series with money as strings and batched funnel counts', async () => {
    const prisma = seriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    expect(result.days).toBe(3);
    expect(result.series).toHaveLength(3);
    // Buckets are ascending UTC days; index 2 is today.
    const today = result.series[2];
    expect(today.orders).toBe(1);
    expect(today.depositsVnd).toBe('100');
    expect(today.testDrives).toBe(1);
    expect(today.newsletterSubscribes).toBe(1);
    expect(today.marketingEvents.SENT).toBe(10); // metadata.batchCount multiplied
    expect(today.marketingEvents.CONVERTED).toBe(1);
    expect(today.marketingEvents.SPEND).toBe(0);

    const yesterday = result.series[1];
    expect(yesterday.orders).toBe(1);
    expect(yesterday.depositsVnd).toBe('50');
    expect(yesterday.testDrives).toBe(0); // CANCELLED is not a booking
    expect(yesterday.marketingEvents.SPEND).toBe(1);

    const first = result.series[0];
    expect(first.orders).toBe(1);
    expect(first.depositsVnd).toBe('0'); // zero-filled, still a string
    expect(first.newsletterSubscribes).toBe(0);
  });

  it('segments top vehicles from the quote snapshot, excluding cancelled orders from revenue', async () => {
    const prisma = seriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    // Equal order counts tie-break on revenue, so VF5 leads both rankings here.
    expect(result.topVehicles.byOrders).toEqual([
      { modelName: 'VF5', modelSlug: 'vf5', orders: 1, revenueVnd: '2000' },
      { modelName: 'VF8', modelSlug: 'vf8', orders: 1, revenueVnd: '1000' },
    ]);
    expect(result.topVehicles.byRevenue[0]).toMatchObject({ modelName: 'VF5', revenueVnd: '2000' });
    // The CANCELLED 500 VND order never reaches the dealer leaderboard either.
    expect(result.dealerLeaderboard).toEqual([
      { dealerId: 'd2', orders: 1, revenueVnd: '2000' },
      { dealerId: 'd1', orders: 1, revenueVnd: '1000' },
    ]);
  });

  it('builds the test-drive funnel with the booked->order conversion', async () => {
    const prisma = seriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    expect(result.testDriveFunnel).toEqual({
      requested: 0,
      booked: 1,
      completed: 1,
      cancelled: 1,
      bookedToOrder: 1,
      conversionRate: 100,
    });
    // The conversion probe only runs against users with a booked test drive in the window.
    expect(prisma.order.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: { in: ['u1'] } }) }),
    );
  });

  it('reports a zero conversion rate when nothing was booked and skips the order probe', async () => {
    const prisma = seriesPrisma({
      testDrive: { findMany: jest.fn().mockResolvedValue([{ createdAt: daysAgo(0), status: 'CANCELLED', userId: 'u2' }]) },
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(2);

    expect(result.testDriveFunnel.booked).toBe(0);
    expect(result.testDriveFunnel.conversionRate).toBe(0);
    expect(prisma.order.count).not.toHaveBeenCalled();
  });

  it('keeps the window bounded by createdAt ranges on every query', async () => {
    const prisma = seriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.series(90);

    for (const model of [prisma.order, prisma.payment, prisma.testDrive, prisma.newsletterSubscriber, prisma.marketingEvent]) {
      expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100_000 }));
    }
    const gte = (prisma.order.findMany as jest.Mock).mock.calls[0][0].where.createdAt.gte as Date;
    const lte = (prisma.order.findMany as jest.Mock).mock.calls[0][0].where.createdAt.lte as Date;
    expect(lte.getTime() - gte.getTime()).toBeLessThanOrEqual(90 * MS_PER_DAY);
  });
});
