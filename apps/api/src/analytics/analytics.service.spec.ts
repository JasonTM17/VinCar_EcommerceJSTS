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
});
