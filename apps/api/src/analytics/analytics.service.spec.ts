import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  ANALYTICS_CACHE_MAX_ENTRIES,
  ANALYTICS_DASHBOARD_CACHE_TTL_MS,
  ANALYTICS_EXPERIMENTS_CACHE_TTL_MS,
  ANALYTICS_INVALIDATION_CHANNEL,
  ANALYTICS_JOURNEY_CACHE_TTL_MS,
  ANALYTICS_REDIS_CACHE_PREFIX,
  ANALYTICS_REDIS_CACHE_VERSION,
  ANALYTICS_REDIS_EPOCH_KEY,
  ANALYTICS_SERIES_CACHE_TTL_MS,
  AnalyticsService,
} from './analytics.service';
import { DEFAULT_ALPHA, DEFAULT_MDE_RELATIVE, DEFAULT_POWER } from './experiments';
import type { PrismaService } from '../prisma/prisma.service';

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/** UTC day key exactly as the response buckets use. */
function dayKeyOf(date: Date): string {
  return date.toISOString().slice(0, 10);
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
    marketingEvent: {
      // Simulates the database groupBy the dashboard now uses: rows are
      // filtered by the where window/type and summed per type server-side.
      groupBy: jest.fn().mockImplementation(async (args: { where: { type: { in: string[] }; createdAt: { gte: Date } } }) => {
        const inWindow = events.filter(
          (event) => args.where.type.in.includes(event.type) && event.createdAt.getTime() >= args.where.createdAt.gte.getTime(),
        );
        const sums = new Map<string, bigint>();
        for (const event of inWindow) sums.set(event.type, (sums.get(event.type) ?? 0n) + event.valueVnd);
        return [...sums.entries()].map(([type, valueVnd]) => ({ type, _sum: { valueVnd } }));
      }),
    },
  };
}

describe('AnalyticsService.dashboard order funnel', () => {
  it('counts every post-deposit status (DEPOSIT_PAID + ALLOCATED + DELIVERED) as converted', async () => {
    const prisma = makePrisma([]);
    const statusGroups = [
      { status: 'PENDING_DEPOSIT', _count: { _all: 2 } },
      { status: 'DEPOSIT_PAID', _count: { _all: 1 } },
      { status: 'ALLOCATED', _count: { _all: 1 } },
      { status: 'DELIVERED', _count: { _all: 1 } },
      { status: 'CANCELLED', _count: { _all: 1 } },
    ];
    prisma.order.groupBy = jest.fn().mockImplementation(async (args: { by: string[] }) =>
      args.by.includes('dealerId') ? [] : statusGroups,
    ) as never;
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.dashboard();

    // 3 of 6 orders passed the deposit — DELIVERED/ALLOCATED must not be dropped.
    expect(dashboard.orders.total).toBe(6);
    expect(dashboard.orders.conversionRate).toBe(50);
    expect(dashboard.orders.completionRate).toBe(Number((100 / 6).toFixed(2)));
  });

  it('reports 0 conversion when there are no orders at all', async () => {
    const prisma = makePrisma([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.dashboard();

    expect(dashboard.orders.total).toBe(0);
    expect(dashboard.orders.conversionRate).toBe(0);
  });
});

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

  it('aggregates the marketing window server-side with no row scan', async () => {
    // Regression for the ROW_LIMIT slice: the dashboard money figures must
    // come from a database aggregate, so no row cap can truncate them.
    const prisma = makePrisma([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.dashboard();

    const groupBy = prisma.marketingEvent.groupBy as jest.Mock;
    expect(groupBy).toHaveBeenCalledTimes(1);
    const args = groupBy.mock.calls[0][0];
    expect(args.by).toEqual(['type']);
    expect(args._sum).toEqual({ valueVnd: true });
    expect(args.where.type).toEqual({ in: ['SPEND', 'CONVERTED'] });
    expect(args.where.createdAt.gte).toBeInstanceOf(Date);
    expect(args.take).toBeUndefined();
  });

  it('derives the dashboard money from the aggregate exactly, however large', async () => {
    // Fail-before proof: pre-fix the slice would cap at ROW_LIMIT rows; the
    // aggregate value appears in full regardless of event volume.
    const prisma = makePrisma([
      { type: 'SPEND', valueVnd: 40_000_000_000n, createdAt: daysAgo(2) },
      { type: 'SPEND', valueVnd: 7_000_000_001n, createdAt: daysAgo(1) },
      { type: 'CONVERTED', valueVnd: 123_000_000_000n, createdAt: daysAgo(1) },
    ]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.dashboard();

    expect(dashboard.marketing.spendVnd30d).toBe('47000000001');
    expect(dashboard.marketing.attributedValueVnd30d).toBe('123000000000');
  });
});

describe('AnalyticsService.series', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  type RawResponses = {
    orderDays?: Array<{ day: string; count: number; revenueVnd?: bigint | null; discountsVnd?: bigint | null }>;
    paymentDays?: Array<{ day: string; totalVnd: bigint }>;
    testDriveDays?: Array<{ day: string; count: number }>;
    subscriberDays?: Array<{ day: string; count: number }>;
    refundDays?: Array<{ day: string; count: number; totalVnd: bigint }>;
    newCustomerDays?: Array<{ day: string; count: number }>;
    previousTotals?: {
      orderCount: number;
      revenueVnd: bigint;
      depositsVnd: bigint;
      newCustomers: number;
    };
    vehicles?: Array<{ modelName: string; modelSlug: string | null; orders: number; revenueVnd: bigint }>;
  };

  /**
   * Routes the bounded $queryRaw templates by their SQL text. Tagged-template
   * calls land here as (strings, ...values); joining the strings is enough
   * to tell the tables apart. The previous-window aggregate is checked first
   * because it contains subqueries against "Order"/"Payment"/"User".
   */
  function rawRouter(responses: RawResponses) {
    return jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('AS "orderCount"')) return responses.previousTotals ? [responses.previousTotals] : [];
      if (sql.includes('JOIN "Quote"')) return responses.vehicles ?? [];
      if (sql.includes('FROM "Refund"')) return responses.refundDays ?? [];
      if (sql.includes('FROM "User"')) return responses.newCustomerDays ?? [];
      if (sql.includes('FROM "Order"')) return responses.orderDays ?? [];
      if (sql.includes('FROM "Payment"')) return responses.paymentDays ?? [];
      if (sql.includes('FROM "TestDrive"')) return responses.testDriveDays ?? [];
      if (sql.includes('FROM "NewsletterSubscriber"')) return responses.subscriberDays ?? [];
      throw new Error(`unexpected raw query: ${sql}`);
    });
  }

  /**
   * The double deliberately exposes NO findMany on order/payment/testDrive/
   * newsletterSubscriber: the pre-aggregation implementation page-read those
   * delegates through a row cap, so it cannot produce a series from this
   * double at all (`findMany is not a function`).
   */
  function seriesPrisma(
    raw: RawResponses = {},
    overrides: {
      dealerGroups?: unknown[];
      testDriveStatusGroups?: unknown[];
      bookedToOrder?: number;
      marketingEvents?: unknown[];
      marketingEventCount?: number;
    } = {},
  ) {
    return {
      $queryRaw: rawRouter(raw),
      order: {
        groupBy: jest.fn().mockResolvedValue(
          overrides.dealerGroups ?? [
            { dealerId: 'd1', _count: { _all: 1 }, _sum: { amountVnd: 1_000n } },
            { dealerId: 'd2', _count: { _all: 1 }, _sum: { amountVnd: 2_000n } },
          ],
        ),
        count: jest.fn().mockResolvedValue(overrides.bookedToOrder ?? 1),
      },
      testDrive: {
        groupBy: jest.fn().mockResolvedValue(
          overrides.testDriveStatusGroups ?? [
            { status: 'CONFIRMED', _count: { _all: 1 } },
            { status: 'CANCELLED', _count: { _all: 1 } },
            { status: 'COMPLETED', _count: { _all: 1 } },
          ],
        ),
      },
      marketingEvent: {
        findMany: jest.fn().mockResolvedValue(
          overrides.marketingEvents ?? [
            { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 10 }, createdAt: daysAgo(0) },
            { type: 'CONVERTED', valueVnd: 100n, metadata: null, createdAt: daysAgo(0) },
            { type: 'SPEND', valueVnd: 5n, metadata: null, createdAt: daysAgo(1) },
          ],
        ),
        count: jest.fn().mockResolvedValue(overrides.marketingEventCount ?? 3),
      },
    };
  }

  const defaultRaw: RawResponses = {
    orderDays: [
      { day: dayKeyOf(daysAgo(0)), count: 1 },
      { day: dayKeyOf(daysAgo(1)), count: 2 },
      { day: dayKeyOf(daysAgo(2)), count: 1 },
    ],
    paymentDays: [
      { day: dayKeyOf(daysAgo(0)), totalVnd: 100n },
      { day: dayKeyOf(daysAgo(1)), totalVnd: 50n },
    ],
    testDriveDays: [{ day: dayKeyOf(daysAgo(0)), count: 1 }],
    subscriberDays: [{ day: dayKeyOf(daysAgo(0)), count: 1 }],
    vehicles: [
      { modelName: 'VF5', modelSlug: 'vf5', orders: 1, revenueVnd: 2_000n },
      { modelName: 'VF8', modelSlug: 'vf8', orders: 1, revenueVnd: 1_000n },
    ],
  };

  it('returns a zero-filled per-day series with money as strings and batched funnel counts', async () => {
    const prisma = seriesPrisma(defaultRaw);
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
    expect(yesterday.orders).toBe(2);
    expect(yesterday.depositsVnd).toBe('50');
    expect(yesterday.testDrives).toBe(0); // only CONFIRMED/BOOKED count, and none are mocked here
    expect(yesterday.marketingEvents.SPEND).toBe(1);

    const first = result.series[0];
    expect(first.orders).toBe(1);
    expect(first.depositsVnd).toBe('0'); // zero-filled, still a string
    expect(first.newsletterSubscribes).toBe(0);
  });

  it('segments top vehicles and the dealer leaderboard from the server-side aggregates', async () => {
    const prisma = seriesPrisma(defaultRaw);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    // Equal order counts tie-break on revenue, so VF5 leads both rankings here.
    expect(result.topVehicles.byOrders).toEqual([
      { modelName: 'VF5', modelSlug: 'vf5', orders: 1, revenueVnd: '2000' },
      { modelName: 'VF8', modelSlug: 'vf8', orders: 1, revenueVnd: '1000' },
    ]);
    expect(result.topVehicles.byRevenue[0]).toMatchObject({ modelName: 'VF5', revenueVnd: '2000' });
    // Revenue desc, orders desc — d2 (2000) before d1 (1000).
    expect(result.dealerLeaderboard).toEqual([
      { dealerId: 'd2', orders: 1, revenueVnd: '2000' },
      { dealerId: 'd1', orders: 1, revenueVnd: '1000' },
    ]);
  });

  it('builds the test-drive funnel with the booked->order conversion probe', async () => {
    const prisma = seriesPrisma(defaultRaw);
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
    // The conversion probe counts windowed orders whose user has a booked test
    // drive in the window — one COUNT with an EXISTS filter, never a row read.
    expect(prisma.order.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          user: { testDrives: { some: expect.objectContaining({ status: { in: ['CONFIRMED', 'BOOKED'] } }) } },
        }),
      }),
    );
  });

  it('reports a zero conversion rate when nothing was booked and skips the order probe', async () => {
    const prisma = seriesPrisma(defaultRaw, {
      testDriveStatusGroups: [{ status: 'CANCELLED', _count: { _all: 2 } }],
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(2);

    expect(result.testDriveFunnel.booked).toBe(0);
    expect(result.testDriveFunnel.cancelled).toBe(2);
    expect(result.testDriveFunnel.conversionRate).toBe(0);
    expect(prisma.order.count).not.toHaveBeenCalled();
  });

  it('builds the series without any capped findMany on order/payment/testDrive/newsletterSubscriber', async () => {
    // Fail-before proof: the double exposes no findMany on those delegates at
    // all, so the pre-aggregation implementation cannot produce a series from
    // it — and mocked group counts above the old 100_000-row cap still land in
    // full. 150_000 orders in one day is exactly what the row slice used to
    // truncate to 100_000.
    const raw: RawResponses = {
      ...defaultRaw,
      orderDays: [{ day: dayKeyOf(daysAgo(0)), count: 150_000 }],
      paymentDays: [{ day: dayKeyOf(daysAgo(0)), totalVnd: 40_000_000_000n }],
    };
    const prisma = seriesPrisma(raw);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.testDrive as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma as never as Record<string, Record<string, unknown>>).payment).toBeUndefined();
    expect((prisma as never as Record<string, Record<string, unknown>>).newsletterSubscriber).toBeUndefined();
    const today = result.series[2];
    expect(today.orders).toBe(150_000);
    expect(today.depositsVnd).toBe('40000000000');
  });

  it('sets truncated: true when the marketing event count exceeds the row cap', async () => {
    const prisma = seriesPrisma(defaultRaw, { marketingEventCount: 100_001 });
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    expect(result.truncated).toBe(true);
  });

  it('keeps truncated: false at or below the row cap', async () => {
    for (const count of [3, 100_000]) {
      const prisma = seriesPrisma(defaultRaw, { marketingEventCount: count });
      const service = new AnalyticsService(prisma as unknown as PrismaService);

      const result = await service.series(3);

      expect(result.truncated).toBe(false);
    }
  });

  it('keeps the marketing scan bounded and windows every aggregate by createdAt', async () => {
    const prisma = seriesPrisma(defaultRaw);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.series(90);

    // The inherent row read stays capped; the count guard shares its window.
    expect(prisma.marketingEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100_000 }));
    const scanWhere = (prisma.marketingEvent.findMany as jest.Mock).mock.calls[0][0].where;
    const countWhere = (prisma.marketingEvent.count as jest.Mock).mock.calls[0][0].where;
    expect(countWhere).toEqual(scanWhere);
    // The dealer/funnel aggregates are windowed exactly like the old row slice.
    const dealerWhere = (prisma.order.groupBy as jest.Mock).mock.calls[0][0].where;
    expect(dealerWhere.status).toEqual({ not: 'CANCELLED' });
    const gte = dealerWhere.createdAt.gte as Date;
    const lte = dealerWhere.createdAt.lte as Date;
    expect(lte.getTime() - gte.getTime()).toBeLessThanOrEqual(90 * MS_PER_DAY);
    expect((prisma.testDrive.groupBy as jest.Mock).mock.calls[0][0].where.createdAt).toEqual({ gte, lte });
  });

  it('zero-fills the new per-day metrics and reports an honest empty-DB previous period', async () => {
    const prisma = seriesPrisma(
      {},
      {
        dealerGroups: [],
        testDriveStatusGroups: [],
        bookedToOrder: 0,
        marketingEvents: [],
        marketingEventCount: 0,
      },
    );
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    expect(result.series).toHaveLength(3);
    for (const day of result.series) {
      expect(day).toMatchObject({
        orders: 0,
        revenueVnd: '0',
        discountsVnd: '0',
        depositsVnd: '0',
        refundsVnd: '0',
        refundsCount: 0,
        newCustomers: 0,
        testDrives: 0,
        newsletterSubscribes: 0,
      });
    }
    expect(result.previousPeriod).toEqual({
      from: new Date(new Date(result.from).getTime() - 3 * MS_PER_DAY).toISOString(),
      to: result.from,
      orderCount: 0,
      revenueVnd: '0',
      depositsVnd: '0',
      newCustomers: 0,
    });
    expect(result.deltaPct).toEqual({
      orderCount: null,
      revenueVnd: null,
      depositsVnd: null,
      newCustomers: null,
    });
    expect(result.definitions.revenueVnd).toContain('non-cancelled');
    expect(result.definitions.deltaPct).toContain('null');
  });

  it('maps per-day revenue/discounts/refunds/new customers as exact BigInt strings and computes previous-period deltas', async () => {
    const today = dayKeyOf(daysAgo(0));
    const largeDiscount = 9_007_199_254_740_995n;
    const largeRefund = 9_007_199_254_740_993n;
    const prisma = seriesPrisma(
      {
        ...defaultRaw,
        orderDays: [{ day: today, count: 4, revenueVnd: 3_000n, discountsVnd: largeDiscount }],
        paymentDays: [{ day: today, totalVnd: 50n }],
        refundDays: [
          { day: today, count: 2, totalVnd: largeRefund },
          // Out-of-window rows must be ignored instead of creating phantom buckets.
          { day: '1999-01-01', count: 99, totalVnd: 999n },
        ],
        newCustomerDays: [{ day: today, count: 3 }],
        previousTotals: { orderCount: 2, revenueVnd: 2_000n, depositsVnd: 0n, newCustomers: 1 },
      },
      { dealerGroups: [], testDriveStatusGroups: [], bookedToOrder: 0 },
    );
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const result = await service.series(3);

    const bucket = result.series[2];
    expect(bucket).toMatchObject({
      date: today,
      orders: 4,
      revenueVnd: '3000',
      discountsVnd: largeDiscount.toString(),
      depositsVnd: '50',
      refundsVnd: largeRefund.toString(),
      refundsCount: 2,
      newCustomers: 3,
    });
    // Other days stay zero-filled without leaking the out-of-window row.
    expect(result.series[0]).toMatchObject({
      revenueVnd: '0',
      discountsVnd: '0',
      refundsVnd: '0',
      refundsCount: 0,
      newCustomers: 0,
    });
    expect(result.previousPeriod).toMatchObject({
      orderCount: 2,
      revenueVnd: '2000',
      depositsVnd: '0',
      newCustomers: 1,
    });
    // 4 vs 2 orders = +100%, 3000 vs 2000 revenue = +50%,
    // deposits previous 0 = null (honest, no fabricated percentage), 3 vs 1 customers = +200%.
    expect(result.deltaPct).toEqual({
      orderCount: 100,
      revenueVnd: 50,
      depositsVnd: null,
      newCustomers: 200,
    });
  });

  it('uses UTC day boundaries and a fixed bounded query count with no per-day N+1', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-31T03:00:00.000Z'));
      const prisma = seriesPrisma(defaultRaw);
      const service = new AnalyticsService(prisma as unknown as PrismaService);

      const result = await service.series(2);

      expect(result.from).toBe('2026-12-30T00:00:00.000Z');
      expect(result.to).toBe('2026-12-31T03:00:00.000Z');
      expect(result.series.map((day) => day.date)).toEqual(['2026-12-30', '2026-12-31']);
      expect(result.previousPeriod.from).toBe('2026-12-28T00:00:00.000Z');
      expect(result.previousPeriod.to).toBe('2026-12-30T00:00:00.000Z');

      const raw = prisma.$queryRaw as jest.Mock;
      // Eight bounded aggregates total: orders, payments, test drives,
      // subscribers, refunds, new customers, vehicles, previous window.
      expect(raw).toHaveBeenCalledTimes(8);

      const previousCall = raw.mock.calls.find(([strings]) => (strings as TemplateStringsArray).join('?').includes('AS "orderCount"'));
      expect(previousCall).toBeDefined();
      const previousValues = (previousCall as unknown[]).slice(1);
      expect(previousValues).toEqual([
        new Date('2026-12-28T00:00:00.000Z'),
        new Date('2026-12-30T00:00:00.000Z'),
        new Date('2026-12-28T00:00:00.000Z'),
        new Date('2026-12-30T00:00:00.000Z'),
        new Date('2026-12-28T00:00:00.000Z'),
        new Date('2026-12-30T00:00:00.000Z'),
        new Date('2026-12-28T00:00:00.000Z'),
        new Date('2026-12-30T00:00:00.000Z'),
      ]);

      const orderCall = raw.mock.calls.find(([strings]) =>
        (strings as TemplateStringsArray).join('?').includes('"discountsVnd"'),
      );
      expect(orderCall).toBeDefined();
      const orderValues = (orderCall as unknown[]).slice(1);
      expect(orderValues).toEqual([new Date('2026-12-30T00:00:00.000Z'), new Date('2026-12-31T03:00:00.000Z')]);

      // 90 days still issues the same constant number of aggregates, not one per day.
      const prisma90 = seriesPrisma(defaultRaw);
      const service90 = new AnalyticsService(prisma90 as unknown as PrismaService);
      const wide = await service90.series(90);
      expect(wide.series).toHaveLength(90);
      expect(prisma90.$queryRaw).toHaveBeenCalledTimes(8);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('AnalyticsService.exportOrders', () => {
  const SELECT = { id: true, status: true, amountVnd: true, depositVnd: true, dealerId: true, createdAt: true };
  const BASE_MS = Date.UTC(2025, 5, 15, 12, 0, 0);

  function exportRow(id: string, createdAtMs: number) {
    return { id, status: 'DELIVERED', amountVnd: 1_000n, depositVnd: 100n, dealerId: 'd1', createdAt: new Date(createdAtMs) };
  }

  it('paginates with a keyset until every row is exported — never a hard cap', async () => {
    // Fail-before proof: the pre-fix implementation read ONE page of at most
    // 10_000 rows, so a filtered set of 10_001 rows silently lost the last one.
    // Here the first page comes back exactly full and the export must continue
    // with a keyset where clause instead of stopping.
    const findMany = jest
      .fn()
      .mockImplementationOnce(async (args: { take: number }) =>
        Array.from({ length: args.take }, (_, i) => exportRow(`o-${i}`, BASE_MS - i * 1000)),
      )
      .mockImplementationOnce(async () => [exportRow('o-tail', BASE_MS - 60_000_000)]);
    const prisma = { order: { findMany } } as unknown as PrismaService;
    const service = new AnalyticsService(prisma);

    const rows = await service.exportOrders();

    expect(findMany).toHaveBeenCalledTimes(2);
    const pageSize = (findMany.mock.calls[0][0] as { take: number }).take;
    expect(rows).toHaveLength(pageSize + 1);
    // Page order is concatenated as returned: first row of page 1, then the tail row last.
    expect(rows[0].id).toBe('o-0');
    expect(rows[rows.length - 1].id).toBe('o-tail');
    // The second page resumes strictly after the last row of the first page,
    // tie-broken by id inside the same millisecond.
    const lastOfPage1 = BASE_MS - (pageSize - 1) * 1000;
    const secondWhere = (findMany.mock.calls[1][0] as { where: { OR: unknown[] } }).where;
    expect(secondWhere.OR).toEqual([
      { createdAt: { lt: new Date(lastOfPage1) } },
      { createdAt: new Date(lastOfPage1), id: { lt: `o-${pageSize - 1}` } },
    ]);
  });

  it('stops after one page when the page comes back short', async () => {
    const findMany = jest.fn().mockResolvedValue([exportRow('o-1', BASE_MS), exportRow('o-2', BASE_MS - 1000)]);
    const prisma = { order: { findMany } } as unknown as PrismaService;
    const service = new AnalyticsService(prisma);

    const rows = await service.exportOrders();

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(rows.map((row) => row.id)).toEqual(['o-1', 'o-2']);
  });

  it('passes the status filter into every page and keeps the csv row shape and ordering', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { order: { findMany } } as unknown as PrismaService;
    const service = new AnalyticsService(prisma);

    const rows = await service.exportOrders('DELIVERED');

    expect(rows).toEqual([]);
    expect(findMany).toHaveBeenCalledWith({
      where: { status: 'DELIVERED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: expect.any(Number),
      select: SELECT,
    });
  });
});

describe('AnalyticsService bounded response cache', () => {
  function cacheSeriesPrisma() {
    return {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        groupBy: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      testDrive: { groupBy: jest.fn().mockResolvedValue([]) },
      marketingEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
  }

  function journeyPrisma(enabled = true) {
    return {
      featureFlag: { findUnique: jest.fn().mockResolvedValue({ enabled }) },
      growthSession: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
  }

  function experimentsPrisma(rows: Array<{ groupKey: string; visitors: number; conversions: number }> = []) {
    return {
      featureFlag: { findUnique: jest.fn().mockResolvedValue({ enabled: true }) },
      $queryRaw: jest.fn().mockResolvedValue(rows),
    };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-31T03:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reuses the dashboard result, isolates callers from mutation, and expires after the TTL', async () => {
    const prisma = makePrisma([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const first = await service.dashboard();
    const second = await service.dashboard();
    expect(second).toEqual(first);
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(2);

    first.marketing.spendVnd30d = 'mutated';
    const third = await service.dashboard();
    expect(third.marketing.spendVnd30d).toBe('0');
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(ANALYTICS_DASHBOARD_CACHE_TTL_MS - 1);
    await service.dashboard();
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    await service.dashboard();
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed dashboard and retries the next request', async () => {
    const prisma = makePrisma([]);
    prisma.payment.groupBy = jest
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await expect(service.dashboard()).rejects.toThrow('db down');
    const result = await service.dashboard();
    expect(result.orders.total).toBe(0);
    expect(prisma.payment.groupBy).toHaveBeenCalledTimes(2);
  });

  it('caches each series day count separately and expires on its TTL', async () => {
    const prisma = cacheSeriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.series(7);
    await service.series(7);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(1);

    await service.series(30);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(ANALYTICS_SERIES_CACHE_TTL_MS);
    await service.series(7);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(3);
  });

  it('bounds the cache to the max entry count and evicts the oldest query', async () => {
    const prisma = cacheSeriesPrisma();
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    for (let days = 1; days <= ANALYTICS_CACHE_MAX_ENTRIES; days += 1) {
      await service.series(days);
    }
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(ANALYTICS_CACHE_MAX_ENTRIES);

    // The oldest still-present key is a hit before eviction.
    await service.series(1);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(ANALYTICS_CACHE_MAX_ENTRIES);

    // One more distinct key evicts the oldest entry.
    await service.series(ANALYTICS_CACHE_MAX_ENTRIES + 1);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(ANALYTICS_CACHE_MAX_ENTRIES + 1);

    await service.series(1);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(ANALYTICS_CACHE_MAX_ENTRIES + 2);
    const cache = (service as unknown as { cache: Map<string, unknown> }).cache;
    expect(cache.size).toBe(ANALYTICS_CACHE_MAX_ENTRIES);
  });

  it('reuses journey reports for canonical equivalent queries while still checking the feature gate', async () => {
    const db = journeyPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    const first = await service.journey(30, {});
    const equivalent = await service.journey(30, { days: '30' });
    expect(equivalent).toEqual(first);
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.featureFlag.findUnique).toHaveBeenCalledTimes(2);

    await service.journey(30, {
      source: 'fb',
      campaign: 'launch',
      device: 'mobile',
      model: 'vf5',
      end: '2026-12-30',
    });
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(2);

    await service.journey(30, {
      end: '2026-12-30',
      model: 'vf5',
      device: 'mobile',
      campaign: 'LAUNCH',
      source: 'fb',
    });
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(2);
  });

  it('expires journey cache entries and rejects invalid filters before touching the cache', async () => {
    const db = journeyPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    await service.journey(30, {});
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(ANALYTICS_JOURNEY_CACHE_TTL_MS - 1);
    await service.journey(30, {});
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    await service.journey(30, {});
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(2);

    await expect(service.journey(30, { source: 'bad source!' })).rejects.toThrow(BadRequestException);
    await expect(service.journey(30, { device: 'tablet' })).rejects.toThrow(BadRequestException);
    await expect(service.journey(30, { end: '2026-02-30' })).rejects.toThrow(BadRequestException);
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(2);
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed journey query and retries successfully', async () => {
    const db = journeyPrisma();
    db.growthSession.findMany.mockRejectedValueOnce(new Error('db down'));
    const service = new AnalyticsService(db as unknown as PrismaService);

    await expect(service.journey(30, {})).rejects.toThrow('db down');
    const result = await service.journey(30, {});
    expect(result.total.sessions).toBe(0);
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(2);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('fails closed when funnelDashboard is disabled after a journey result was cached', async () => {
    const db = journeyPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    await service.journey(30, {});
    db.featureFlag.findUnique.mockResolvedValue({ enabled: false });
    await expect(service.journey(30, {})).rejects.toThrow(NotFoundException);
    expect(db.growthSession.findMany).toHaveBeenCalledTimes(1);
  });

  it('reuses experiment results for default/equal options and separates different options', async () => {
    const db = experimentsPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    const first = await service.experiments(30);
    const equivalent = await service.experiments(30, {});
    const explicitDefaults = await service.experiments(30, {
      experiment: 'home_resume',
      mdeRelative: DEFAULT_MDE_RELATIVE,
      alpha: DEFAULT_ALPHA,
      power: DEFAULT_POWER,
    });
    expect(equivalent).toEqual(first);
    expect(explicitDefaults).toEqual(first);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.featureFlag.findUnique).toHaveBeenCalledTimes(3);

    await service.experiments(30, { baselineRate: 0.1 });
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);

    await service.experiments(30, { experiment: 'pdp_cta' });
    expect(db.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('expires experiment cache entries after the TTL and does not cache errors', async () => {
    const db = experimentsPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    await service.experiments(30);
    jest.advanceTimersByTime(ANALYTICS_EXPERIMENTS_CACHE_TTL_MS - 1);
    await service.experiments(30);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    await service.experiments(30);
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);

    db.$queryRaw.mockRejectedValueOnce(new Error('db down'));
    await expect(service.experiments(30, { baselineRate: 0.2 })).rejects.toThrow('db down');
    await service.experiments(30, { baselineRate: 0.2 });
    expect(db.$queryRaw).toHaveBeenCalledTimes(4);
  });

  it('rejects invalid experiment options before cache lookup and keeps the fail-closed gate', async () => {
    const db = experimentsPrisma();
    const service = new AnalyticsService(db as unknown as PrismaService);

    await service.experiments(30);
    db.featureFlag.findUnique.mockResolvedValue({ enabled: false });
    await expect(service.experiments(30, {})).rejects.toThrow(NotFoundException);
    await expect(service.experiments(30, { experiment: 'other' as never })).rejects.toThrow(BadRequestException);
    await expect(service.experiments(30, { end: '2026-02-30' })).rejects.toThrow(BadRequestException);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  describe('Redis shared cache coordination', () => {
    beforeEach(() => {
      jest.useRealTimers();
    });

    // Jest's module realm can differ from the test realm, so instanceof Date is
    // unreliable across transpiled modules; the tag check is realm-agnostic.
    const isDateValue = (value: unknown) => Object.prototype.toString.call(value) === '[object Date]';

    function makeRedis() {
      const store = new Map<string, string>();
      const client = {
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        setex: jest.fn(async (key: string, _seconds: number, value: string) => {
          store.set(key, value);
          return 'OK';
        }),
        incr: jest.fn(async (key: string) => {
          const current = Number.parseInt(store.get(key) ?? '0', 10) || 0;
          const next = current + 1;
          store.set(key, String(next));
          return next;
        }),
      };
      const handlers = new Map<string, Set<(message: string) => void>>();
      const unsubscribe = jest.fn();
      const redis = {
        enabled: true,
        ready: true,
        getClient: jest.fn(() => client),
        publish: jest.fn().mockResolvedValue(true),
        subscribe: jest.fn((channel: string, handler: (message: string) => void) => {
          const set = handlers.get(channel) ?? new Set();
          set.add(handler);
          handlers.set(channel, set);
          return unsubscribe;
        }),
      };
      const emit = (channel: string, message: string) => {
        for (const handler of handlers.get(channel) ?? []) handler(message);
      };
      const handlersFor = (channel: string) => [...(handlers.get(channel) ?? [])];
      return { redis, client, store, handlers, handlersFor, emit, unsubscribe };
    }

    const epochCacheKey = (epoch: string, key: string) => `${ANALYTICS_REDIS_CACHE_PREFIX}${epoch}:${key}`;

    it('serves dashboard results across replicas from Redis under a namespaced key with TTL', async () => {
      const kv = makeRedis();
      const prismaA = makePrisma([]);
      const serviceA = new AnalyticsService(prismaA as unknown as PrismaService, kv.redis as never);
      const first = await serviceA.dashboard();

      expect(kv.client.setex).toHaveBeenCalledWith(
        epochCacheKey('0', 'dashboard'),
        Math.ceil(ANALYTICS_DASHBOARD_CACHE_TTL_MS / 1000),
        expect.any(String),
      );
      const storedEnvelope = JSON.parse(kv.store.get(epochCacheKey('0', 'dashboard'))!);
      expect(storedEnvelope).toEqual({ v: ANALYTICS_REDIS_CACHE_VERSION, data: first });
      expect(prismaA.marketingEvent.groupBy).toHaveBeenCalledTimes(1);

      const prismaB = makePrisma([]);
      const serviceB = new AnalyticsService(prismaB as unknown as PrismaService, kv.redis as never);
      const shared = await serviceB.dashboard();

      expect(shared).toEqual(first);
      expect(prismaB.marketingEvent.groupBy).not.toHaveBeenCalled();
      expect(prismaB.order.groupBy).not.toHaveBeenCalled();
    });

    it('shares series results across replicas and keys by canonical day argument', async () => {
      const kv = makeRedis();
      const prismaA = cacheSeriesPrisma();
      const serviceA = new AnalyticsService(prismaA as unknown as PrismaService, kv.redis as never);
      const first = await serviceA.series(7);

      expect(kv.client.setex).toHaveBeenCalledWith(
        epochCacheKey('0', 'series:7'),
        Math.ceil(ANALYTICS_SERIES_CACHE_TTL_MS / 1000),
        expect.any(String),
      );

      const prismaB = cacheSeriesPrisma();
      const serviceB = new AnalyticsService(prismaB as unknown as PrismaService, kv.redis as never);
      const shared = await serviceB.series(7);

      expect(shared).toEqual(first);
      expect(prismaB.order.groupBy).not.toHaveBeenCalled();
      expect(prismaB.$queryRaw).not.toHaveBeenCalled();

      // A different argument is a different namespaced key, not a false hit.
      await serviceB.series(30);
      expect(prismaB.order.groupBy).toHaveBeenCalledTimes(1);
    });

    it('shares Date-bearing journey results with Date revival and still gates every Redis hit', async () => {
      const kv = makeRedis();
      const dbA = journeyPrisma(true);
      const serviceA = new AnalyticsService(dbA as unknown as PrismaService, kv.redis as never);
      const first = await serviceA.journey(30, {});
      expect(isDateValue(first.updatedAt)).toBe(true);
      expect(kv.client.setex).toHaveBeenCalledWith(
        expect.stringContaining(`${ANALYTICS_REDIS_CACHE_PREFIX}0:journey:30:`),
        Math.ceil(ANALYTICS_JOURNEY_CACHE_TTL_MS / 1000),
        expect.any(String),
      );
      // Stored payload is a versioned JSON envelope; Dates are tagged for safe revival.
      const stored = kv.store.get(
        epochCacheKey('0', `journey:30:${JSON.stringify([null, null, null, null, null])}`),
      )!;
      expect(JSON.parse(stored).v).toBe(ANALYTICS_REDIS_CACHE_VERSION);
      expect(stored).toContain('__autonovaDate');

      const dbB = journeyPrisma(true);
      const serviceB = new AnalyticsService(dbB as unknown as PrismaService, kv.redis as never);
      const second = await serviceB.journey(30, {});

      expect(dbB.growthSession.findMany).not.toHaveBeenCalled();
      expect(dbB.$queryRaw).not.toHaveBeenCalled();
      expect(dbB.featureFlag.findUnique).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
      expect(isDateValue(second.updatedAt)).toBe(true);
      expect(isDateValue(second.from)).toBe(true);
      expect(isDateValue(second.toExclusive)).toBe(true);
      expect((second.from as Date).getTime()).toBe((first.from as Date).getTime());

      // Flag off must fail closed BEFORE any Redis read/cache hit or DB growth query.
      dbB.featureFlag.findUnique.mockResolvedValue({ enabled: false });
      kv.client.get.mockClear();
      await expect(serviceB.journey(30, {})).rejects.toThrow(NotFoundException);
      expect(kv.client.get).not.toHaveBeenCalled();
      expect(dbB.growthSession.findMany).not.toHaveBeenCalled();
    });

    it('shares experiment results, revives Dates, and validates/gates before cache hits', async () => {
      const kv = makeRedis();
      const dbA = experimentsPrisma();
      const serviceA = new AnalyticsService(dbA as unknown as PrismaService, kv.redis as never);
      const first = await serviceA.experiments(30);
      expect(isDateValue(first.from)).toBe(true);
      expect(kv.client.setex).toHaveBeenCalledWith(
        expect.stringContaining(`${ANALYTICS_REDIS_CACHE_PREFIX}0:experiments:`),
        Math.ceil(ANALYTICS_EXPERIMENTS_CACHE_TTL_MS / 1000),
        expect.any(String),
      );

      const dbB = experimentsPrisma();
      const serviceB = new AnalyticsService(dbB as unknown as PrismaService, kv.redis as never);

      // Invalid options reject before any Redis or feature-gate lookup.
      await expect(serviceB.experiments(30, { experiment: 'other' as never })).rejects.toThrow(BadRequestException);
      await expect(serviceB.experiments(30, { end: '2026-02-30' })).rejects.toThrow(BadRequestException);
      expect(dbB.featureFlag.findUnique).not.toHaveBeenCalled();

      const second = await serviceB.experiments(30);
      expect(dbB.$queryRaw).not.toHaveBeenCalled();
      expect(dbB.featureFlag.findUnique).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
      expect(isDateValue(second.from)).toBe(true);
      expect(isDateValue(second.toExclusive)).toBe(true);
      expect((second.from as Date).getTime()).toBe((first.from as Date).getTime());

      dbB.featureFlag.findUnique.mockResolvedValue({ enabled: false });
      kv.client.get.mockClear();
      await expect(serviceB.experiments(30, {})).rejects.toThrow(NotFoundException);
      expect(kv.client.get).not.toHaveBeenCalled();
      expect(dbB.$queryRaw).not.toHaveBeenCalled();
    });

    it('falls back to the local map when Redis get/setex fail and ignores malformed Redis payloads', async () => {
      const kv = makeRedis();
      kv.client.get.mockRejectedValue(new Error('redis read down'));
      kv.client.setex.mockRejectedValue(new Error('redis write down'));
      const prisma = cacheSeriesPrisma();
      const service = new AnalyticsService(prisma as unknown as PrismaService, kv.redis as never);

      const first = await service.series(7);
      const second = await service.series(7);

      expect(second).toEqual(first);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(1);

      kv.client.get.mockImplementation(async (key: string) => kv.store.get(key) ?? null);
      kv.store.set(epochCacheKey('0', 'series:30'), '{not valid json');
      const recovered = await service.series(30);
      expect(recovered.days).toBe(30);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(2);
    });

    it('never caches failed loads in Redis and retries successfully', async () => {
      const kv = makeRedis();
      const db = journeyPrisma(true);
      db.growthSession.findMany.mockRejectedValueOnce(new Error('db down'));
      const service = new AnalyticsService(db as unknown as PrismaService, kv.redis as never);

      await expect(service.journey(30, {})).rejects.toThrow('db down');
      expect(kv.client.setex).not.toHaveBeenCalled();

      const result = await service.journey(30, {});
      expect(result.total.sessions).toBe(0);
      expect(kv.client.setex).toHaveBeenCalledTimes(1);
    });

    it('does not serve stale Redis-backed entries after local or remote invalidation', async () => {
      const kv = makeRedis();
      const prismaA = cacheSeriesPrisma();
      const serviceA = new AnalyticsService(prismaA as unknown as PrismaService, kv.redis as never);
      const prismaB = cacheSeriesPrisma();
      const serviceB = new AnalyticsService(prismaB as unknown as PrismaService, kv.redis as never);
      serviceA.onModuleInit();
      serviceB.onModuleInit();
      expect(kv.redis.subscribe).toHaveBeenCalledWith(ANALYTICS_INVALIDATION_CHANNEL, expect.any(Function));
      expect(kv.handlersFor(ANALYTICS_INVALIDATION_CHANNEL)).toHaveLength(2);

      await serviceA.series(7); // DB load A -> Redis epoch 0 key + local A
      expect(prismaA.order.groupBy).toHaveBeenCalledTimes(1);
      await serviceB.series(7); // Redis hit on B
      expect(prismaB.order.groupBy).not.toHaveBeenCalled();
      const staleKey = epochCacheKey('0', 'series:7');
      expect(kv.store.has(staleKey)).toBe(true);

      // Local invalidate on A advances the shared epoch. The stale Redis key is
      // deliberately left in the store; B must still not serve it.
      serviceA.invalidateCache();
      expect(kv.client.incr).toHaveBeenCalledWith(ANALYTICS_REDIS_EPOCH_KEY);
      expect(kv.store.has(staleKey)).toBe(true);
      expect(kv.redis.publish).toHaveBeenCalledWith(ANALYTICS_INVALIDATION_CHANNEL, expect.any(String));

      await serviceB.series(7);
      expect(prismaB.order.groupBy).toHaveBeenCalledTimes(1);
      expect(kv.store.has(epochCacheKey('1', 'series:7'))).toBe(true);

      // Remote invalidation broadcast clears local and advances the epoch again.
      const incrBeforeRemote = kv.client.incr.mock.calls.length;
      kv.emit(ANALYTICS_INVALIDATION_CHANNEL, JSON.stringify({ origin: 'other-replica' }));
      expect(kv.client.incr.mock.calls.length).toBeGreaterThan(incrBeforeRemote);
      await serviceB.series(7);
      expect(prismaB.order.groupBy).toHaveBeenCalledTimes(2);

      // Own echo is ignored (no shared epoch bump) and malformed messages are safe.
      const ownMessage = kv.redis.publish.mock.calls[0][1] as string;
      const handlerA = kv.handlersFor(ANALYTICS_INVALIDATION_CHANNEL)[0];
      const incrBeforeEcho = kv.client.incr.mock.calls.length;
      handlerA(ownMessage);
      expect(kv.client.incr.mock.calls.length).toBe(incrBeforeEcho);
      expect(() => handlerA('not-json')).not.toThrow();

      serviceA.onModuleDestroy();
      serviceB.onModuleDestroy();
      expect(kv.unsubscribe).toHaveBeenCalledTimes(2);
    });

    it('prevents a stale in-flight read from writing local or Redis after invalidation', async () => {
      const kv = makeRedis();
      const db = journeyPrisma(true);
      const findMany = db.growthSession.findMany as jest.Mock;
      let markStarted: (() => void) | undefined;
      let resolveRead: ((rows: unknown[]) => void) | undefined;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      findMany.mockImplementationOnce(() => {
        markStarted!();
        return new Promise((resolve) => {
          resolveRead = resolve;
        });
      });
      const service = new AnalyticsService(db as unknown as PrismaService, kv.redis as never);

      const staleRead = service.journey(30, {});
      await started;
      service.invalidateCache();
      resolveRead!([]);
      await staleRead;

      expect((service as unknown as { cache: Map<string, unknown> }).cache.size).toBe(0);
      expect(kv.client.setex).not.toHaveBeenCalled();

      const fresh = await service.journey(30, {});
      expect(fresh.total.sessions).toBe(0);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['empty object', '{}'],
      ['array', '[]'],
      ['string', '"x"'],
      ['number', '0'],
      ['null', 'null'],
      ['wrong version', JSON.stringify({ v: 2, data: { days: 7 } })],
      ['missing data', JSON.stringify({ v: 1 })],
      ['extra envelope key', JSON.stringify({ v: 1, data: { days: 7 }, extra: true })],
      ['array data', JSON.stringify({ v: 1, data: [] })],
      ['null data', JSON.stringify({ v: 1, data: null })],
      ['string data', JSON.stringify({ v: 1, data: 'garbage' })],
      ['invalid date marker', JSON.stringify({ v: 1, data: { when: { __autonovaDate: 'not-a-date' } } })],
      ['date marker with extra key', JSON.stringify({ v: 1, data: { when: { __autonovaDate: '2026-01-01T00:00:00.000Z', x: 1 } } })],
      ['malformed json', '{bad'],
    ])('treats %s Redis payload as a miss and loads fresh', async (_label, raw) => {
      const kv = makeRedis();
      const prisma = cacheSeriesPrisma();
      const service = new AnalyticsService(prisma as unknown as PrismaService, kv.redis as never);
      kv.store.set(epochCacheKey('0', 'series:7'), raw);

      const result = await service.series(7);

      expect(result.days).toBe(7);
      expect(result.series).toHaveLength(7);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(1);
      const overwritten = JSON.parse(kv.store.get(epochCacheKey('0', 'series:7'))!);
      expect(overwritten).toEqual({ v: ANALYTICS_REDIS_CACHE_VERSION, data: result });
    });

    it('keeps local-only behavior when no RedisService is injected', async () => {
      const prisma = cacheSeriesPrisma();
      const service = new AnalyticsService(prisma as unknown as PrismaService);
      service.onModuleInit();
      await service.series(7);
      await service.series(7);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(1);
      service.invalidateCache();
      await service.series(7);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(2);
      service.onModuleDestroy();
    });
  });
});
