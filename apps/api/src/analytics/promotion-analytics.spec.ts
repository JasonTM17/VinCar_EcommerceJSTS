import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { PromotionAnalyticsController } from './promotion-analytics.controller';
import {
  buildPromotionPerformanceCsv,
  parseSnapshotPromotions,
  PromotionAnalyticsService,
  resolvePromotionAnalyticsWindow,
  type PromotionAnalyticsWindow,
  type PromotionPerformanceReport,
} from './promotion-analytics.service';

const WINDOW: PromotionAnalyticsWindow = {
  from: new Date('2026-01-01T00:00:00.000Z'),
  to: new Date('2026-02-01T00:00:00.000Z'),
  fromIso: '2026-01-01T00:00:00.000Z',
  toIso: '2026-02-01T00:00:00.000Z',
};

interface Dataset {
  totalQuotes?: number;
  totalQuoteValueVnd?: bigint | null;
  quotes: Array<{ id: string; status: string; totalVnd: bigint; snapshot: unknown }>;
  orders: Array<{ id: string; quoteId: string; status: string; amountVnd: bigint }>;
  promotions: Array<{ code: string; name: string; status: string }>;
  coupons: Array<{ id: string; code: string; name: string; status: string }>;
  couponAggregates: Array<{
    couponId: string;
    redemptions: number;
    cancelledRedemptions: number;
    discountVnd: bigint;
    orderGmvVnd: bigint;
  }>;
  ordersError?: Error;
}

function makePrisma(data: Dataset) {
  const quoteCount = jest.fn().mockResolvedValue(data.totalQuotes ?? data.quotes.length);
  const quoteAggregate = jest.fn().mockResolvedValue({
    _sum: { totalVnd: data.totalQuoteValueVnd ?? data.quotes.reduce((sum, quote) => sum + quote.totalVnd, 0n) },
  });
  const quoteFindMany = jest.fn().mockResolvedValue(data.quotes);
  const orderFindMany = jest
    .fn()
    .mockImplementation(async () => {
      if (data.ordersError) throw data.ordersError;
      return data.orders;
    });
  const promotionFindMany = jest.fn().mockResolvedValue(data.promotions);
  const couponFindMany = jest.fn().mockResolvedValue(data.coupons);
  const queryRaw = jest.fn().mockResolvedValue(data.couponAggregates);
  const prisma = {
    quote: { count: quoteCount, aggregate: quoteAggregate, findMany: quoteFindMany },
    order: { findMany: orderFindMany },
    promotion: { findMany: promotionFindMany },
    coupon: { findMany: couponFindMany },
    $queryRaw: queryRaw,
  } as unknown as PrismaService;
  return { prisma, quoteCount, quoteAggregate, quoteFindMany, orderFindMany, promotionFindMany, couponFindMany, queryRaw };
}

function baseDataset(): Dataset {
  return {
    quotes: [
      {
        id: 'q1',
        status: 'ACTIVE',
        totalVnd: 1_000_000_001n,
        snapshot: { promotions: [{ code: 'SAVE10', name: 'Giảm 10', discountVnd: '1000000' }] },
      },
      {
        id: 'q2',
        status: 'ACTIVE',
        totalVnd: 1_000_000_000n,
        snapshot: { promotions: [{ code: 'SAVE10', discountVnd: '500000' }] },
      },
      {
        id: 'q3',
        status: 'EXPIRED',
        totalVnd: 500_000_000n,
        snapshot: {
          promotions: [
            { code: 'SAVE10', discountVnd: 'bogus' },
            { code: 'SNAPONLY', name: 'Chỉ trong snapshot', discountVnd: '250000' },
            { code: 123, discountVnd: '999' },
            null,
            'x',
            { code: '   ', discountVnd: '1' },
          ],
        },
      },
      { id: 'q4', status: 'ACTIVE', totalVnd: 500_000_000n, snapshot: {} },
    ],
    orders: [
      { id: 'o1', quoteId: 'q1', status: 'DEPOSIT_PAID', amountVnd: 900_000_001n },
      { id: 'o2', quoteId: 'q2', status: 'CANCELLED', amountVnd: 1_000n },
      { id: 'o4', quoteId: 'q4', status: 'PENDING_DEPOSIT', amountVnd: 500_000_000n },
      { id: 'o5', quoteId: 'q4', status: 'CANCELLED', amountVnd: 999n },
    ],
    promotions: [
      { code: 'SAVE10', name: 'Giảm 10', status: 'ACTIVE' },
      { code: 'UNUSED', name: 'Chưa dùng', status: 'ACTIVE' },
      { code: 'DISABLEDPROMO', name: 'Đã tắt', status: 'DISABLED' },
    ],
    coupons: [
      { id: 'c1', code: 'C10', name: 'Mã 10%', status: 'ACTIVE' },
      { id: 'c2', code: 'ZERO', name: 'Chưa dùng', status: 'ACTIVE' },
      { id: 'c3', code: 'OFF', name: 'Đã tắt', status: 'DISABLED' },
    ],
    couponAggregates: [
      { couponId: 'c1', redemptions: 2, cancelledRedemptions: 1, discountVnd: 300_000n, orderGmvVnd: 700_000_000n },
    ],
  };
}

describe('resolvePromotionAnalyticsWindow', () => {
  const now = new Date('2026-03-15T12:00:00.000Z');

  it('defaults to the last 30 days ending at now', () => {
    const window = resolvePromotionAnalyticsWindow({}, now);
    expect(window.fromIso).toBe('2026-02-13T12:00:00.000Z');
    expect(window.toIso).toBe('2026-03-15T12:00:00.000Z');
  });

  it('treats date-only bounds as UTC days with an inclusive end date', () => {
    const window = resolvePromotionAnalyticsWindow({ from: '2026-01-01', to: '2026-01-31' }, now);
    expect(window.fromIso).toBe('2026-01-01T00:00:00.000Z');
    expect(window.toIso).toBe('2026-02-01T00:00:00.000Z');
  });

  it('accepts ISO-8601 datetimes with timezone as half-open bounds', () => {
    const window = resolvePromotionAnalyticsWindow(
      { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00+07:00' },
      now,
    );
    // 2026-02-01T00:00+07:00 = 2026-01-31T17:00Z (still a valid 31-day window)
    expect(window.fromIso).toBe('2026-01-01T00:00:00.000Z');
    expect(window.toIso).toBe('2026-01-31T17:00:00.000Z');
  });

  it('defaults from to 30 days before an explicit to', () => {
    const window = resolvePromotionAnalyticsWindow({ to: '2026-02-01T00:00:00.000Z' }, now);
    expect(window.fromIso).toBe('2026-01-02T00:00:00.000Z');
    expect(window.toIso).toBe('2026-02-01T00:00:00.000Z');
  });

  it('allows exactly 366 days and rejects longer windows', () => {
    expect(() =>
      resolvePromotionAnalyticsWindow({ from: '2026-01-01T00:00:00.000Z', to: '2027-01-02T00:00:00.000Z' }, now),
    ).not.toThrow();
    expect(() =>
      resolvePromotionAnalyticsWindow({ from: '2026-01-01T00:00:00.000Z', to: '2027-01-03T00:00:00.000Z' }, now),
    ).toThrow(BadRequestException);
  });

  it.each([
    [{ from: 'not-a-date', to: '2026-02-01' }],
    [{ from: '2026-02-30', to: '2026-03-01' }],
    [{ from: '2026-13-01', to: '2026-14-01' }],
    [{ from: '2026-01-01T00:00:00', to: '2026-02-01T00:00:00Z' }],
    [{ from: '2026-02-01', to: '2026-01-01' }],
    [{ from: '2026-01-01T00:00:00Z', to: '2026-01-01T00:00:00Z' }],
    [{ from: '', to: '2026-02-01' }],
    [{ from: '2026-01-01', to: '' }],
  ])('rejects invalid/inverted window %j with 400', (query) => {
    expect(() => resolvePromotionAnalyticsWindow(query, now)).toThrow(BadRequestException);
  });
});

describe('parseSnapshotPromotions', () => {
  it('tolerates malformed snapshots and defaults junk discounts to 0', () => {
    expect(parseSnapshotPromotions(null)).toEqual([]);
    expect(parseSnapshotPromotions([])).toEqual([]);
    expect(parseSnapshotPromotions({ promotions: 'nope' })).toEqual([]);
    expect(parseSnapshotPromotions({ promotions: [null, 3, { code: '' }, { code: 42 }] })).toEqual([]);
    expect(parseSnapshotPromotions({ promotions: [{ code: ' X ' }, { code: 'Y', discountVnd: -5 }] })).toEqual([
      { code: 'X', name: null, discountVnd: 0n },
      { code: 'Y', name: null, discountVnd: 0n },
    ]);
  });

  it('merges duplicate codes on one quote and parses safe number/bigint discounts', () => {
    const parsed = parseSnapshotPromotions({
      promotions: [
        { code: 'DUP', name: 'A', discountVnd: '100' },
        { code: 'DUP', discountVnd: 50 },
        { code: 'BIG', discountVnd: 7n },
        { code: 'BAD', discountVnd: '1.5' },
      ],
    });
    expect(parsed).toEqual([
      { code: 'DUP', name: 'A', discountVnd: 150n },
      { code: 'BIG', name: null, discountVnd: 7n },
      { code: 'BAD', name: null, discountVnd: 0n },
    ]);
  });
});

describe('PromotionAnalyticsService', () => {
  it('aggregates exact BigInt sums, quote funnel, promotions, coupons and alerts', async () => {
    const mocks = makePrisma(baseDataset());
    const service = new PromotionAnalyticsService(mocks.prisma);

    const report = await service.performance(WINDOW);

    expect(mocks.quoteCount).toHaveBeenCalledWith({ where: { createdAt: { gte: WINDOW.from, lt: WINDOW.to } } });
    expect(mocks.quoteAggregate).toHaveBeenCalledWith({
      where: { createdAt: { gte: WINDOW.from, lt: WINDOW.to } },
      _sum: { totalVnd: true },
    });
    expect(mocks.quoteFindMany).toHaveBeenCalledWith({
      where: { createdAt: { gte: WINDOW.from, lt: WINDOW.to } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10_000,
      select: { id: true, status: true, totalVnd: true, snapshot: true },
    });
    expect(mocks.orderFindMany).toHaveBeenCalledWith({
      where: { quoteId: { in: ['q1', 'q2', 'q3', 'q4'] } },
      select: { id: true, quoteId: true, status: true, amountVnd: true },
    });

    expect(report.window).toEqual({
      fromIso: '2026-01-01T00:00:00.000Z',
      toIso: '2026-02-01T00:00:00.000Z',
      semantics: 'half-open [from, to) UTC',
      maxDays: 366,
    });
    expect(report.truncated).toBe(false);
    expect(report.analyzedQuotes).toBe(4);

    expect(report.quoteFunnel).toEqual({
      totalQuotes: 4,
      analyzedQuotes: 4,
      totalQuoteValueVnd: '3000000001',
      avgQuoteValueVnd: '750000000',
      statusCounts: { ACTIVE: 3, EXPIRED: 1, CONVERTED: 0 },
      convertedQuotes: 2,
      conversionRateBps: 5000,
      ordersFromQuotes: 2,
      orderedGmvVnd: '1400000001',
      quotesWithPromotion: 3,
      quotesWithoutPromotion: 1,
      totalPromotionDiscountVnd: '1750000',
    });

    expect(report.promotions.map((p) => p.code)).toEqual(['SAVE10', 'SNAPONLY', 'DISABLEDPROMO', 'UNUSED']);
    expect(report.promotions[0]).toEqual({
      code: 'SAVE10',
      name: 'Giảm 10',
      status: 'ACTIVE',
      quoteCount: 3,
      convertedQuoteCount: 1,
      orderCount: 1,
      conversionRateBps: 3333,
      discountVnd: '1500000',
      gmvVnd: '900000001',
      avgDiscountPerQuoteVnd: '500000',
      quoteValueVnd: '2500000001',
      discountShareBps: 5,
    });
    expect(report.promotions[1]).toEqual({
      code: 'SNAPONLY',
      name: 'Chỉ trong snapshot',
      status: 'UNKNOWN',
      quoteCount: 1,
      convertedQuoteCount: 0,
      orderCount: 0,
      conversionRateBps: 0,
      discountVnd: '250000',
      gmvVnd: '0',
      avgDiscountPerQuoteVnd: '250000',
      quoteValueVnd: '500000000',
      discountShareBps: 5,
    });
    expect(report.promotions[2]).toMatchObject({ code: 'DISABLEDPROMO', status: 'DISABLED', quoteCount: 0, discountVnd: '0' });
    expect(report.promotions[3]).toMatchObject({ code: 'UNUSED', status: 'ACTIVE', quoteCount: 0, conversionRateBps: 0 });

    expect(report.coupons.map((c) => c.code)).toEqual(['C10', 'OFF', 'ZERO']);
    expect(report.coupons[0]).toEqual({
      couponId: 'c1',
      code: 'C10',
      name: 'Mã 10%',
      status: 'ACTIVE',
      redemptions: 2,
      cancelledRedemptions: 1,
      nonCancelledRedemptions: 1,
      discountVnd: '300000',
      orderGmvVnd: '700000000',
      avgDiscountPerRedemptionVnd: '150000',
    });
    expect(report.coupons[2]).toMatchObject({ code: 'ZERO', redemptions: 0, discountVnd: '0', orderGmvVnd: '0' });

    expect(report.alerts).toEqual([
      {
        code: 'PROMOTION_NO_CONVERSION',
        severity: 'warning',
        subject: 'SNAPONLY',
        promotionCode: 'SNAPONLY',
        quoteCount: 1,
      },
      {
        code: 'COUPON_ZERO_REDEMPTIONS',
        severity: 'info',
        subject: 'ZERO',
        couponCode: 'ZERO',
      },
    ]);
    expect(report.definitions.quoteFunnel).toContain('10,000');
  });

  it('flags high promotion discount share against quote value', async () => {
    const dataset: Dataset = {
      quotes: [
        {
          id: 'q1',
          status: 'ACTIVE',
          totalVnd: 1_000_000n,
          snapshot: { promotions: [{ code: 'BIG', name: 'Giảm lớn', discountVnd: '150000' }] },
        },
      ],
      orders: [{ id: 'o1', quoteId: 'q1', status: 'DEPOSIT_PAID', amountVnd: 850_000n }],
      promotions: [{ code: 'BIG', name: 'Giảm lớn', status: 'ACTIVE' }],
      coupons: [],
      couponAggregates: [],
    };
    const service = new PromotionAnalyticsService(makePrisma(dataset).prisma);
    const report = await service.performance(WINDOW);
    expect(report.promotions[0].discountShareBps).toBe(1500);
    expect(report.alerts).toEqual([
      {
        code: 'PROMOTION_HIGH_DISCOUNT_SHARE',
        severity: 'warning',
        subject: 'BIG',
        promotionCode: 'BIG',
        valueBps: 1500,
      },
    ]);
  });

  it('marks truncated when the window has more than the bounded quote slice and uses analyzed denominator', async () => {
    const dataset: Dataset = {
      totalQuotes: 12_000,
      totalQuoteValueVnd: 12_000_000n,
      quotes: [{ id: 'q1', status: 'ACTIVE', totalVnd: 1_000n, snapshot: {} }],
      orders: [],
      promotions: [],
      coupons: [],
      couponAggregates: [],
    };
    const mocks = makePrisma(dataset);
    const service = new PromotionAnalyticsService(mocks.prisma);

    const report = await service.performance(WINDOW);

    expect(report.truncated).toBe(true);
    expect(report.analyzedQuotes).toBe(1);
    expect(report.quoteFunnel.totalQuotes).toBe(12_000);
    expect(report.quoteFunnel.totalQuoteValueVnd).toBe('12000000');
    expect(report.quoteFunnel.avgQuoteValueVnd).toBe('1000');
    expect(report.quoteFunnel.quotesWithPromotion).toBe(0);
    expect(report.quoteFunnel.quotesWithoutPromotion).toBe(1);
    expect(report.quoteFunnel.conversionRateBps).toBe(0);
    expect(report.promotions).toEqual([]);
  });

  it('handles an empty window without querying orders by quote ids', async () => {
    const mocks = makePrisma({
      quotes: [],
      orders: [],
      promotions: [{ code: 'IDLE', name: 'Idle', status: 'ACTIVE' }],
      coupons: [{ id: 'c1', code: 'ZERO', name: 'Zero', status: 'ACTIVE' }],
      couponAggregates: [],
      totalQuoteValueVnd: null,
    });
    const service = new PromotionAnalyticsService(mocks.prisma);

    const report = await service.performance(WINDOW);

    expect(mocks.orderFindMany).not.toHaveBeenCalled();
    expect(report.truncated).toBe(false);
    expect(report.quoteFunnel.totalQuotes).toBe(0);
    expect(report.quoteFunnel.totalQuoteValueVnd).toBe('0');
    expect(report.quoteFunnel.avgQuoteValueVnd).toBe('0');
    expect(report.quoteFunnel.conversionRateBps).toBe(0);
    expect(report.promotions).toHaveLength(1);
    expect(report.promotions[0]).toMatchObject({ code: 'IDLE', quoteCount: 0, conversionRateBps: 0 });
    expect(report.coupons[0]).toMatchObject({ code: 'ZERO', redemptions: 0 });
    expect(report.alerts).toEqual([
      { code: 'COUPON_ZERO_REDEMPTIONS', severity: 'info', subject: 'ZERO', couponCode: 'ZERO' },
    ]);
  });

  it('rounds conversion rates down to integer basis points', async () => {
    const dataset: Dataset = {
      quotes: [
        { id: 'q1', status: 'ACTIVE', totalVnd: 100n, snapshot: {} },
        { id: 'q2', status: 'ACTIVE', totalVnd: 100n, snapshot: {} },
        { id: 'q3', status: 'ACTIVE', totalVnd: 100n, snapshot: {} },
      ],
      orders: [{ id: 'o1', quoteId: 'q1', status: 'DEPOSIT_PAID', amountVnd: 100n }],
      promotions: [],
      coupons: [],
      couponAggregates: [],
    };
    const service = new PromotionAnalyticsService(makePrisma(dataset).prisma);
    const report = await service.performance(WINDOW);
    expect(report.quoteFunnel.conversionRateBps).toBe(3333);
  });
});

describe('PromotionAnalyticsController', () => {
  const performance = jest.fn();
  const service = { performance } as unknown as PromotionAnalyticsService;
  const controller = new PromotionAnalyticsController(service);

  beforeEach(() => {
    performance.mockReset();
  });

  it('is protected by AuthGuard (401 unauthenticated)', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, PromotionAnalyticsController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on both routes and reads nothing', async (role) => {
    expect(() => controller.performance({ role })).toThrow(ForbiddenException);
    await expect(controller.performanceCsv({ role })).rejects.toBeInstanceOf(ForbiddenException);
    expect(performance).not.toHaveBeenCalled();
  });

  it('serves the report to ADMIN with the resolved window', async () => {
    performance.mockResolvedValue({ ok: true });
    const result = await controller.performance({ role: 'ADMIN' }, '2026-01-01', '2026-01-31');
    expect(result).toEqual({ ok: true });
    expect(performance).toHaveBeenCalledWith(
      expect.objectContaining({
        fromIso: '2026-01-01T00:00:00.000Z',
        toIso: '2026-02-01T00:00:00.000Z',
      }),
    );
  });

  it('defaults to the last 30 days ending now for ADMIN', async () => {
    const before = Date.now();
    performance.mockResolvedValue({ ok: true });
    await controller.performance({ role: 'ADMIN' });
    const after = Date.now();
    const args = performance.mock.calls[0][0] as PromotionAnalyticsWindow;
    expect(args.to.getTime()).toBeGreaterThanOrEqual(before);
    expect(args.to.getTime()).toBeLessThanOrEqual(after);
    expect(args.to.getTime() - args.from.getTime()).toBe(30 * 86_400_000);
  });

  it('exports CSV to ADMIN with the resolved window', async () => {
    const report = minimalReport();
    performance.mockResolvedValue(report);
    const csv = await controller.performanceCsv({ role: 'ADMIN' }, '2026-01-01', '2026-01-31');
    expect(
      csv.startsWith('\uFEFFsection,key,label,quotes,converted,orders,rate_bps,discount_vnd,gmv_vnd,extra\n'),
    ).toBe(true);
    expect(performance).toHaveBeenCalledWith(
      expect.objectContaining({
        fromIso: '2026-01-01T00:00:00.000Z',
        toIso: '2026-02-01T00:00:00.000Z',
      }),
    );
  });

  it.each([
    ['abc', '2026-01-02'],
    ['2026-02-01', '2026-01-01'],
    ['2025-01-01', '2026-02-01'],
  ])('rejects window from=%s to=%s with 400 before querying', async (from, to) => {
    expect(() => controller.performance({ role: 'ADMIN' }, from, to)).toThrow(BadRequestException);
    await expect(controller.performanceCsv({ role: 'ADMIN' }, from, to)).rejects.toBeInstanceOf(BadRequestException);
    expect(performance).not.toHaveBeenCalled();
  });
});

function minimalReport(): PromotionPerformanceReport {
  return {
    window: { fromIso: WINDOW.fromIso, toIso: WINDOW.toIso, semantics: 'half-open [from, to) UTC', maxDays: 366 },
    truncated: false,
    analyzedQuotes: 1,
    quoteFunnel: {
      totalQuotes: 1,
      analyzedQuotes: 1,
      totalQuoteValueVnd: '1000000',
      avgQuoteValueVnd: '1000000',
      statusCounts: { ACTIVE: 1, EXPIRED: 0, CONVERTED: 0 },
      convertedQuotes: 0,
      conversionRateBps: 0,
      ordersFromQuotes: 0,
      orderedGmvVnd: '0',
      quotesWithPromotion: 1,
      quotesWithoutPromotion: 0,
      totalPromotionDiscountVnd: '100',
    },
    promotions: [
      {
        code: '+CMD',
        name: '=HYPERLINK("http://evil.test","click")',
        status: 'ACTIVE',
        quoteCount: 1,
        convertedQuoteCount: 0,
        orderCount: 0,
        conversionRateBps: 0,
        discountVnd: '100',
        gmvVnd: '0',
        avgDiscountPerQuoteVnd: '100',
        quoteValueVnd: '1000000',
        discountShareBps: 1,
      },
    ],
    coupons: [
      {
        couponId: 'c1',
        code: '-COUPON',
        name: 'Bad, "quoted" name',
        status: 'ACTIVE',
        redemptions: 0,
        cancelledRedemptions: 0,
        nonCancelledRedemptions: 0,
        discountVnd: '0',
        orderGmvVnd: '0',
        avgDiscountPerRedemptionVnd: '0',
      },
    ],
    alerts: [{ code: 'COUPON_ZERO_REDEMPTIONS', severity: 'info', subject: '=EVIL', couponCode: '=EVIL' }],
    definitions: {},
  };
}

describe('buildPromotionPerformanceCsv', () => {
  it('emits sectioned rows with RFC quoting and neutralizes spreadsheet formulas', () => {
    const csv = buildPromotionPerformanceCsv(minimalReport());
    const lines = csv.split('\n');
    expect(lines[0]).toBe('section,key,label,quotes,converted,orders,rate_bps,discount_vnd,gmv_vnd,extra');

    const promotionLine = lines.find((line) => line.startsWith('promotion,'));
    expect(promotionLine).toBeDefined();
    expect(promotionLine).toContain("'+CMD");
    expect(promotionLine).toContain('"\'=HYPERLINK(""http://evil.test"",""click"")"');
    expect(promotionLine).toContain(',1,0,0,0,100,0,');

    const couponLine = lines.find((line) => line.startsWith('coupon,'));
    expect(couponLine).toBeDefined();
    expect(couponLine).toContain("'-COUPON");
    expect(couponLine).toContain('"Bad, ""quoted"" name"');

    const alertLine = lines.find((line) => line.startsWith('alert,'));
    expect(alertLine).toContain("'=EVIL");

    // No raw cell anywhere begins with a spreadsheet formula trigger.
    for (const line of lines) {
      for (const cell of splitCsvLine(line)) {
        expect(/^[=+\-@]/.test(cell)).toBe(false);
      }
    }
  });

  it('includes quote funnel, status, promotion split, coupon and alert sections', () => {
    const csv = buildPromotionPerformanceCsv(minimalReport());
    expect(csv).toContain('window,window,2026-01-01T00:00:00.000Z..2026-02-01T00:00:00.000Z');
    expect(csv).toContain('quote_funnel,total_quotes,Tổng báo giá,1,0,0,0,100,0,');
    expect(csv).toContain('quote_status,ACTIVE,ACTIVE,1,,,,,,');
    expect(csv).toContain('quote_status,EXPIRED,EXPIRED,0,,,,,,');
    expect(csv).toContain('quote_status,CONVERTED,CONVERTED,0,,,,,,');
    expect(csv).toContain('promotion_split,with_promotion,Có khuyến mãi,1,,,,,,');
    expect(csv).toContain('promotion_split,without_promotion,Không khuyến mãi,0,,,,,,');
    expect(csv).toContain('alert,COUPON_ZERO_REDEMPTIONS,\'=EVIL');
  });
});

/** Minimal CSV row splitter for assertions (handles quotes and escaped quotes). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}
