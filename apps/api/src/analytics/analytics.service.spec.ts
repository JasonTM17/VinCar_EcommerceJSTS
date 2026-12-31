import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  ANALYTICS_CACHE_MAX_ENTRIES,
  ANALYTICS_DASHBOARD_CACHE_TTL_MS,
  ANALYTICS_EXPERIMENTS_CACHE_TTL_MS,
  ANALYTICS_JOURNEY_CACHE_TTL_MS,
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
    orderDays?: Array<{ day: string; count: number }>;
    paymentDays?: Array<{ day: string; totalVnd: bigint }>;
    testDriveDays?: Array<{ day: string; count: number }>;
    subscriberDays?: Array<{ day: string; count: number }>;
    vehicles?: Array<{ modelName: string; modelSlug: string | null; orders: number; revenueVnd: bigint }>;
  };

  /**
   * Routes the five $queryRaw templates by their SQL text. Tagged-template
   * calls land here as (strings, ...values); joining the strings is enough
   * to tell the tables apart.
   */
  function rawRouter(responses: RawResponses) {
    return jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('JOIN "Quote"')) return responses.vehicles ?? [];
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
});
