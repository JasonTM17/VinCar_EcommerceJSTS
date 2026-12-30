import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SendOfferDto } from './crm.dto';
import {
  AT_RISK_WINDOW_DAYS,
  CRM_COUPON_LIST_LIMIT,
  CRM_ERRORS,
  CrmService,
  OPPORTUNITY_SCAN_LIMIT,
  formatDateVi,
  opportunityScanTake,
  parseOpportunityQuery,
  pickSuggestedCoupon,
} from './crm.service';
import type { SuggestedCouponCandidate } from './crm.service';

const DAY_MS = 86_400_000;
const NOW = new Date('2026-12-30T10:00:00.000Z');
const ADMIN = 'admin-1';

function makeService() {
  const quoteFindMany = jest.fn().mockResolvedValue([]);
  const testDriveFindMany = jest.fn().mockResolvedValue([]);
  const orderGroupBy = jest.fn().mockResolvedValue([]);
  const vehicleModelFindMany = jest.fn().mockResolvedValue([]);
  const userFindMany = jest.fn().mockResolvedValue([]);
  const couponFindMany = jest.fn().mockResolvedValue([]);
  const couponFindFirst = jest.fn();
  const couponRedemptionGroupBy = jest.fn().mockResolvedValue([]);
  const couponRedemptionCount = jest.fn().mockResolvedValue(0);
  const userFindUnique = jest.fn();
  const couponFindUnique = jest.fn();
  const notify = jest.fn().mockResolvedValue({ id: 'notification-1' });
  const record = jest.fn().mockResolvedValue(undefined);

  const tx = {
    user: { findUnique: userFindUnique },
    coupon: { findUnique: couponFindUnique, findFirst: couponFindFirst },
    couponRedemption: { count: couponRedemptionCount },
  };
  const transaction = jest.fn((cb: (client: unknown) => unknown) => Promise.resolve(cb(tx)));
  const prisma = {
    quote: { findMany: quoteFindMany },
    testDrive: { findMany: testDriveFindMany },
    order: { groupBy: orderGroupBy },
    vehicleModel: { findMany: vehicleModelFindMany },
    user: { findMany: userFindMany, findUnique: userFindUnique },
    coupon: { findMany: couponFindMany, findUnique: couponFindUnique, findFirst: couponFindFirst },
    couponRedemption: { groupBy: couponRedemptionGroupBy },
    $transaction: transaction,
  } as unknown as PrismaService;

  const service = new CrmService(
    prisma,
    { notify } as unknown as NotificationsService,
    { record } as unknown as AuditService,
  );
  return {
    service,
    mocks: {
      quoteFindMany,
      testDriveFindMany,
      orderGroupBy,
      vehicleModelFindMany,
      userFindMany,
      couponFindMany,
      couponFindFirst,
      couponRedemptionGroupBy,
      couponRedemptionCount,
      userFindUnique,
      couponFindUnique,
      notify,
      record,
      transaction,
      tx,
    },
  };
}

function suggestedCandidate(overrides: Partial<SuggestedCouponCandidate> = {}): SuggestedCouponCandidate {
  return {
    code: 'PERC10',
    name: 'Giảm 10%',
    discountType: 'PERCENTAGE',
    discountValueVnd: '1000',
    minOrderVnd: '0',
    maxDiscountVnd: null,
    endsAt: new Date(NOW.getTime() + 5 * DAY_MS),
    ...overrides,
  };
}

function opportunityCoupon(overrides: Record<string, unknown> = {}) {
  return {
    id: 'coupon-1',
    code: 'SAVE10',
    name: 'Giảm 10%',
    discountType: 'PERCENTAGE',
    discountValue: 1000n,
    minOrderVnd: 0n,
    maxDiscountVnd: null,
    startsAt: new Date(NOW.getTime() - DAY_MS),
    endsAt: new Date(NOW.getTime() + 5 * DAY_MS),
    usageLimit: null,
    perUserLimit: 1,
    status: 'ACTIVE',
    assignedUserId: null,
    ...overrides,
  };
}

describe('parseOpportunityQuery', () => {
  it('defaults blank/missing params and accepts inclusive bounds', () => {
    expect(parseOpportunityQuery()).toEqual({ type: 'ALL', limit: 50, days: 30 });
    expect(parseOpportunityQuery({ type: '', limit: '', days: '' })).toEqual({ type: 'ALL', limit: 50, days: 30 });
    expect(parseOpportunityQuery({ type: ' QUOTE_EXPIRING ', limit: '1', days: '7' })).toEqual({
      type: 'QUOTE_EXPIRING',
      limit: 1,
      days: 7,
    });
    expect(parseOpportunityQuery({ type: 'AT_RISK_CUSTOMER', limit: '200', days: '180' })).toEqual({
      type: 'AT_RISK_CUSTOMER',
      limit: 200,
      days: 180,
    });
    for (const type of ['ALL', 'QUOTE_EXPIRING', 'TEST_DRIVE_FOLLOW_UP', 'AT_RISK_CUSTOMER']) {
      expect(parseOpportunityQuery({ type }).type).toBe(type);
    }
  });

  it.each([
    ['type', { type: 'BOGUS' }],
    ['type lowercase', { type: 'all' }],
    ['limit 0', { limit: '0' }],
    ['limit 201', { limit: '201' }],
    ['limit decimal', { limit: '1.5' }],
    ['limit negative', { limit: '-1' }],
    ['limit text', { limit: 'abc' }],
    ['days 6', { days: '6' }],
    ['days 181', { days: '181' }],
    ['days decimal', { days: '30.5' }],
    ['days sign', { days: '+30' }],
  ])('rejects invalid %s as 400', (_name, query) => {
    expect(() => parseOpportunityQuery(query)).toThrow(BadRequestException);
  });

  it('rejects non-string repeated query values', () => {
    expect(() => parseOpportunityQuery({ type: ['QUOTE_EXPIRING'] as unknown as string })).toThrow(BadRequestException);
    expect(() => parseOpportunityQuery({ limit: ['10'] as unknown as string })).toThrow(BadRequestException);
  });
});

describe('pickSuggestedCoupon', () => {
  it('returns null when there are no candidates', () => {
    for (const segment of ['CHAMPIONS', 'LOYAL', 'NEW', 'AT_RISK', 'HIBERNATING', 'PROMISING', 'NO_ORDERS'] as const) {
      expect(pickSuggestedCoupon(segment, [])).toBeNull();
    }
  });

  it.each(['CHAMPIONS', 'LOYAL'] as const)(
    '%s prefers percentage coupons with the highest value before fixed coupons',
    (segment) => {
      const fixed = suggestedCandidate({
        code: 'FIXED9',
        name: 'Giảm 9 triệu',
        discountType: 'FIXED',
        discountValueVnd: '9000000',
      });
      const percentLow = suggestedCandidate({ code: 'PERC5', discountValueVnd: '500' });
      const percentHigh = suggestedCandidate({
        code: 'PERC20',
        name: 'Giảm 20%',
        discountValueVnd: '2000',
        minOrderVnd: '100000000',
        maxDiscountVnd: '20000000',
      });
      const pick = pickSuggestedCoupon(segment, [fixed, percentLow, percentHigh]);
      expect(pick).toEqual({
        code: 'PERC20',
        name: 'Giảm 20%',
        discountType: 'PERCENTAGE',
        discountValueVnd: '2000',
        minOrderVnd: '100000000',
        maxDiscountVnd: '20000000',
        endsAt: percentHigh.endsAt.toISOString(),
        reason:
          segment === 'CHAMPIONS'
            ? 'Khách hàng vàng — ưu đãi giữ chân cao cấp'
            : 'Khách trung thành — ưu đãi giữ chân ưu tiên',
      });
    },
  );

  it.each(['CHAMPIONS', 'LOYAL'] as const)('%s falls back to the highest fixed value', (segment) => {
    const fixedLow = suggestedCandidate({ code: 'FIXED2', discountType: 'FIXED', discountValueVnd: '2000000' });
    const fixedHigh = suggestedCandidate({ code: 'FIXED5', discountType: 'FIXED', discountValueVnd: '5000000' });
    expect(pickSuggestedCoupon(segment, [fixedLow, fixedHigh])?.code).toBe('FIXED5');
  });

  it.each(['AT_RISK', 'HIBERNATING'] as const)(
    '%s prefers fixed coupons with the highest value before percentage coupons',
    (segment) => {
      const fixedLow = suggestedCandidate({ code: 'FIXED2', discountType: 'FIXED', discountValueVnd: '2000000' });
      const fixedHigh = suggestedCandidate({ code: 'FIXED5', discountType: 'FIXED', discountValueVnd: '5000000' });
      const percentHigh = suggestedCandidate({ code: 'PERC50', discountValueVnd: '5000' });
      const pick = pickSuggestedCoupon(segment, [percentHigh, fixedLow, fixedHigh]);
      expect(pick?.code).toBe('FIXED5');
      expect(pick?.discountType).toBe('FIXED');
      expect(pick?.reason).toBe('Khách có nguy cơ rời bỏ — ưu tiên ưu đãi mạnh nhất');
    },
  );

  it.each(['AT_RISK', 'HIBERNATING'] as const)('%s falls back to the strongest percentage coupon', (segment) => {
    const percentLow = suggestedCandidate({ code: 'PERC5', discountValueVnd: '500' });
    const percentHigh = suggestedCandidate({ code: 'PERC30', discountValueVnd: '3000' });
    expect(pickSuggestedCoupon(segment, [percentLow, percentHigh])?.code).toBe('PERC30');
  });

  it.each(['NEW', 'PROMISING', 'NO_ORDERS'] as const)(
    '%s prefers the lowest minimum order then soonest expiry then strongest discount then code',
    (segment) => {
      const endsLater = new Date(NOW.getTime() + 10 * DAY_MS);
      const endsSooner = new Date(NOW.getTime() + 3 * DAY_MS);
      const highMin = suggestedCandidate({ code: 'HIGHMIN', minOrderVnd: '5000000' });
      const sameMinLater = suggestedCandidate({ code: 'LATER', minOrderVnd: '0', endsAt: endsLater });
      const sameMinSoonerWeak = suggestedCandidate({
        code: 'SOONERWEAK',
        minOrderVnd: '0',
        endsAt: endsSooner,
        discountValueVnd: '500',
      });
      const sameMinSoonerStrong = suggestedCandidate({
        code: 'SOONERSTRONG',
        minOrderVnd: '0',
        endsAt: endsSooner,
        discountValueVnd: '1500',
      });
      const pick = pickSuggestedCoupon(segment, [highMin, sameMinLater, sameMinSoonerWeak, sameMinSoonerStrong]);
      expect(pick?.code).toBe('SOONERSTRONG');
      expect(pick?.reason).toBe('Khách mới/tiềm năng — mã dễ áp dụng nhất');
    },
  );

  it('breaks ties deterministically by soonest endsAt then code asc', () => {
    const earlier = new Date(NOW.getTime() + 2 * DAY_MS);
    const later = new Date(NOW.getTime() + 4 * DAY_MS);
    const retentionTie = [
      suggestedCandidate({ code: 'ZZZ', discountValueVnd: '1000', endsAt: later }),
      suggestedCandidate({ code: 'AAA', discountValueVnd: '1000', endsAt: later }),
      suggestedCandidate({ code: 'EARLY', discountValueVnd: '1000', endsAt: earlier }),
    ];
    expect(pickSuggestedCoupon('CHAMPIONS', retentionTie)?.code).toBe('EARLY');
    expect(pickSuggestedCoupon('LOYAL', [retentionTie[0], retentionTie[1]])?.code).toBe('AAA');

    const winBackTie = [
      suggestedCandidate({ code: 'ZZZ', discountType: 'FIXED', discountValueVnd: '5000000', endsAt: later }),
      suggestedCandidate({ code: 'AAA', discountType: 'FIXED', discountValueVnd: '5000000', endsAt: later }),
      suggestedCandidate({ code: 'EARLY', discountType: 'FIXED', discountValueVnd: '5000000', endsAt: earlier }),
    ];
    expect(pickSuggestedCoupon('AT_RISK', winBackTie)?.code).toBe('EARLY');
    expect(pickSuggestedCoupon('HIBERNATING', [winBackTie[0], winBackTie[1]])?.code).toBe('AAA');
  });

  it('breaks conversion ties by soonest endsAt then strongest discount then code asc', () => {
    const sameEnds = new Date(NOW.getTime() + 3 * DAY_MS);
    const sooner = new Date(NOW.getTime() + 2 * DAY_MS);
    const candidates = [
      suggestedCandidate({ code: 'ZZZ', minOrderVnd: '0', endsAt: sameEnds, discountValueVnd: '1000' }),
      suggestedCandidate({ code: 'AAA', minOrderVnd: '0', endsAt: sameEnds, discountValueVnd: '1000' }),
      suggestedCandidate({ code: 'EARLY', minOrderVnd: '0', endsAt: sooner, discountValueVnd: '500' }),
    ];
    expect(pickSuggestedCoupon('NEW', candidates)?.code).toBe('EARLY');
    expect(pickSuggestedCoupon('PROMISING', candidates.slice(0, 2))?.code).toBe('AAA');
    const stronger = suggestedCandidate({
      code: 'ZZZ',
      minOrderVnd: '0',
      endsAt: sameEnds,
      discountValueVnd: '2000',
    });
    expect(pickSuggestedCoupon('NO_ORDERS', [candidates[1], stronger])?.code).toBe('ZZZ');
  });
});

describe('CrmService opportunities', () => {
  it('QUOTE_EXPIRING masks email, exposes quote facts and bounds the query', async () => {
    const { service, mocks } = makeService();
    const expiresAt = new Date(NOW.getTime() + 3 * DAY_MS);
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt,
        snapshot: { configuration: { modelName: 'VF 8' } },
        user: { name: ' Nguyễn Văn A ', email: 'nguyena@example.com' },
      },
    ]);

    const result = await service.opportunities({ type: 'QUOTE_EXPIRING', limit: 50, days: 30 }, NOW);

    expect(mocks.quoteFindMany).toHaveBeenCalledTimes(1);
    const args = mocks.quoteFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      status: 'ACTIVE',
      expiresAt: { gt: NOW, lte: new Date(NOW.getTime() + 7 * DAY_MS) },
      orders: { none: { status: { not: 'CANCELLED' } } },
      user: { role: 'CUSTOMER' },
    });
    expect(args.orderBy).toEqual([{ expiresAt: 'asc' }, { id: 'asc' }]);
    expect(args.take).toBeLessThanOrEqual(OPPORTUNITY_SCAN_LIMIT);
    expect(args.select.user).toEqual({ select: { name: true, email: true } });
    expect(JSON.stringify(args.select)).not.toContain('passwordHash');
    expect(mocks.testDriveFindMany).not.toHaveBeenCalled();
    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(1);
    const rfmArgs = mocks.orderGroupBy.mock.calls[0][0];
    expect(rfmArgs).toMatchObject({
      by: ['userId'],
      where: {
        userId: { in: ['u1'] },
        status: { not: 'CANCELLED' },
        createdAt: { lte: NOW },
      },
      _count: { _all: true },
      _max: { createdAt: true },
      take: 1,
    });
    expect(mocks.userFindMany).not.toHaveBeenCalled();

    expect(result.summary).toEqual({
      total: 1,
      byType: { QUOTE_EXPIRING: 1, TEST_DRIVE_FOLLOW_UP: 0, AT_RISK_CUSTOMER: 0 },
    });
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: 'quote:q1',
      type: 'QUOTE_EXPIRING',
      customerId: 'u1',
      customerName: 'Nguyễn Văn A',
      maskedEmail: 'ng***@example.com',
      valueVnd: '50000000',
      modelName: 'VF 8',
      dealerName: null,
      quoteId: 'q1',
      bookingId: null,
      bookingDate: null,
      expiresAt: expiresAt.toISOString(),
      lastOrderAt: null,
      rfmSegment: 'NO_ORDERS',
      rfmLabel: 'Chưa mua hàng',
      suggestedCoupon: null,
    });
    expect(result.data[0].reason).toContain('Báo giá VF 8');
    expect(result.data[0].reason).toContain('chưa đặt cọc');
    expect(JSON.stringify(result)).not.toContain('nguyena@example.com');
  });

  it('TEST_DRIVE_FOLLOW_UP keeps only completed bookings without a later non-cancelled order', async () => {
    const { service, mocks } = makeService();
    const slotA = new Date(NOW.getTime() - 2 * DAY_MS);
    const slotB = new Date(NOW.getTime() - 3 * DAY_MS);
    const slotC = new Date(NOW.getTime() - 4 * DAY_MS);
    mocks.testDriveFindMany.mockResolvedValue([
      {
        id: 'b1',
        userId: 'u1',
        modelSlug: 'vf8',
        slot: { date: slotA, startTime: '09:00' },
        dealer: { name: 'Showroom Q1' },
        user: { name: 'Trần B', email: 'tranb@example.com' },
      },
      {
        id: 'b2',
        userId: 'u2',
        modelSlug: 'vf9',
        slot: { date: slotB, startTime: '10:30' },
        dealer: { name: 'Showroom Q7' },
        user: { name: 'Lê C', email: 'lec@example.com' },
      },
      {
        id: 'b3',
        userId: 'u3',
        modelSlug: 'vf8',
        slot: { date: slotC, startTime: '14:00' },
        dealer: { name: 'Showroom Q1' },
        user: { name: 'Phạm D', email: 'phamd@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _max: { createdAt: new Date(NOW.getTime() - 1 * DAY_MS) } },
      { userId: 'u3', _max: { createdAt: new Date(NOW.getTime() - 10 * DAY_MS) } },
    ]);
    mocks.vehicleModelFindMany.mockResolvedValue([
      { slug: 'vf8', name: 'VF 8' },
      { slug: 'vf9', name: 'VF 9' },
    ]);

    const result = await service.opportunities({ type: 'TEST_DRIVE_FOLLOW_UP', limit: 25, days: 30 }, NOW);

    expect(mocks.testDriveFindMany).toHaveBeenCalledTimes(1);
    const driveArgs = mocks.testDriveFindMany.mock.calls[0][0];
    expect(driveArgs.where).toEqual({
      status: 'COMPLETED',
      slot: { date: { gte: new Date(NOW.getTime() - 30 * DAY_MS), lte: NOW } },
      user: { role: 'CUSTOMER' },
    });
    expect(driveArgs.take).toBeLessThanOrEqual(OPPORTUNITY_SCAN_LIMIT);
    expect(driveArgs.orderBy).toEqual([{ slot: { date: 'desc' } }, { id: 'desc' }]);

    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(2);
    const orderArgs = mocks.orderGroupBy.mock.calls[0][0];
    expect(orderArgs.where).toEqual({
      userId: { in: ['u1', 'u2', 'u3'] },
      status: { not: 'CANCELLED' },
    });
    expect(orderArgs.take).toBe(3);
    expect(orderArgs._max).toEqual({ createdAt: true });
    const rfmArgs = mocks.orderGroupBy.mock.calls[1][0];
    expect(rfmArgs).toMatchObject({
      by: ['userId'],
      where: {
        userId: { in: ['u2', 'u3'] },
        status: { not: 'CANCELLED' },
        createdAt: { lte: NOW },
      },
      _count: { _all: true },
      _max: { createdAt: true },
      take: 2,
    });

    expect(mocks.vehicleModelFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.vehicleModelFindMany.mock.calls[0][0]).toMatchObject({
      where: { slug: { in: ['vf8', 'vf9'] } },
      take: 2,
    });

    // u1 ordered after the slot -> excluded; u3's order predates the slot -> included.
    expect(result.data.map((row) => row.bookingId)).toEqual(['b2', 'b3']);
    expect(result.data[0]).toMatchObject({
      id: 'test-drive:b2',
      type: 'TEST_DRIVE_FOLLOW_UP',
      customerId: 'u2',
      customerName: 'Lê C',
      maskedEmail: 'le***@example.com',
      valueVnd: null,
      modelName: 'VF 9',
      dealerName: 'Showroom Q7',
      bookingId: 'b2',
      bookingDate: slotB.toISOString(),
      quoteId: null,
      expiresAt: null,
      lastOrderAt: null,
    });
    expect(result.data[0].reason).toContain('VF 9');
    expect(result.data[0].reason).toContain('Showroom Q7');
    expect(result.data[0].reason).toContain('10:30');
    expect(result.data[0].reason).toContain('chưa có đơn hàng');
    expect(JSON.stringify(result)).not.toContain('tranb@example.com');
    expect(JSON.stringify(result)).not.toContain('lec@example.com');
    expect(mocks.quoteFindMany).not.toHaveBeenCalled();
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });

  it('TEST_DRIVE_FOLLOW_UP stops early when no bookings are completed in the window', async () => {
    const { service, mocks } = makeService();
    const result = await service.opportunities({ type: 'TEST_DRIVE_FOLLOW_UP', limit: 50, days: 7 }, NOW);
    expect(result).toEqual({
      summary: { total: 0, byType: { QUOTE_EXPIRING: 0, TEST_DRIVE_FOLLOW_UP: 0, AT_RISK_CUSTOMER: 0 } },
      data: [],
    });
    expect(mocks.orderGroupBy).not.toHaveBeenCalled();
    expect(mocks.vehicleModelFindMany).not.toHaveBeenCalled();
  });

  it('AT_RISK_CUSTOMER selects win-back groups bounded by historical spend and mask emails', async () => {
    const { service, mocks } = makeService();
    const cutoff = new Date(NOW.getTime() - AT_RISK_WINDOW_DAYS * DAY_MS);
    const oldOrderA = new Date(NOW.getTime() - 150 * DAY_MS);
    const oldOrderB = new Date(NOW.getTime() - 130 * DAY_MS);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _sum: { amountVnd: 300_000_000n }, _max: { createdAt: oldOrderA }, _count: { _all: 5 } },
      { userId: 'u2', _sum: { amountVnd: 100_000_000n }, _max: { createdAt: oldOrderB }, _count: { _all: 1 } },
    ]);
    mocks.userFindMany.mockResolvedValue([
      { id: 'u1', name: 'Nguyễn Văn A', email: 'nguyena@example.com' },
      { id: 'u2', name: '', email: 'not-an-email' },
    ]);

    const result = await service.opportunities({ type: 'AT_RISK_CUSTOMER', limit: 50, days: 30 }, NOW);

    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(2);
    const groupArgs = mocks.orderGroupBy.mock.calls[0][0];
    expect(groupArgs).toMatchObject({
      by: ['userId'],
      where: {
        status: { not: 'CANCELLED' },
        createdAt: { lt: cutoff, lte: NOW },
        user: {
          role: 'CUSTOMER',
          orders: {
            none: { status: { not: 'CANCELLED' }, createdAt: { gte: cutoff } },
          },
        },
      },
      _sum: { amountVnd: true },
      _max: { createdAt: true },
      orderBy: [{ _sum: { amountVnd: 'desc' } }, { userId: 'asc' }],
    });
    expect(groupArgs.take).toBeLessThanOrEqual(OPPORTUNITY_SCAN_LIMIT);
    const rfmArgs = mocks.orderGroupBy.mock.calls[1][0];
    expect(rfmArgs).toMatchObject({
      by: ['userId'],
      where: {
        userId: { in: ['u1', 'u2'] },
        status: { not: 'CANCELLED' },
        createdAt: { lte: NOW },
      },
      _count: { _all: true },
      _max: { createdAt: true },
      take: 2,
    });

    expect(mocks.userFindMany).toHaveBeenCalledTimes(1);
    const userArgs = mocks.userFindMany.mock.calls[0][0];
    expect(userArgs.where).toEqual({ id: { in: ['u1', 'u2'] }, role: 'CUSTOMER' });
    expect(userArgs.take).toBe(2);
    expect(userArgs.select).toEqual({ id: true, name: true, email: true });
    expect(mocks.quoteFindMany).not.toHaveBeenCalled();
    expect(mocks.testDriveFindMany).not.toHaveBeenCalled();

    expect(result.summary).toEqual({
      total: 2,
      byType: { QUOTE_EXPIRING: 0, TEST_DRIVE_FOLLOW_UP: 0, AT_RISK_CUSTOMER: 2 },
    });
    expect(result.data[0]).toMatchObject({
      id: 'at-risk:u1',
      type: 'AT_RISK_CUSTOMER',
      customerId: 'u1',
      customerName: 'Nguyễn Văn A',
      maskedEmail: 'ng***@example.com',
      valueVnd: '300000000',
      totalSpendVnd: '300000000',
      modelName: null,
      dealerName: null,
      quoteId: null,
      bookingId: null,
      expiresAt: null,
      lastOrderAt: oldOrderA.toISOString(),
      rfmSegment: 'AT_RISK',
      rfmLabel: 'Có nguy cơ rời bỏ',
      suggestedCoupon: null,
    });
    expect(result.data[0].reason).toContain('120');
    expect(result.data[0].reason).toContain('300.000.000');
    expect(result.data[1]).toMatchObject({
      customerName: 'Khách hàng',
      maskedEmail: '***',
      rfmSegment: 'HIBERNATING',
      rfmLabel: 'Tạm ngưng',
      suggestedCoupon: null,
    });
    expect(JSON.stringify(result)).not.toContain('nguyena@example.com');
    expect(JSON.stringify(result)).not.toContain('not-an-email');
  });

  it('ALL merges deterministically, deduplicates customers and applies the limit after merge', async () => {
    const { service, mocks } = makeService();
    const expiresAt = new Date(NOW.getTime() + 2 * DAY_MS);
    const slotDate = new Date(NOW.getTime() - 1 * DAY_MS);
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt,
        snapshot: { configuration: { modelName: 'VF 8' } },
        user: { name: 'Quote Customer', email: 'quote@example.com' },
      },
    ]);
    mocks.testDriveFindMany.mockResolvedValue([
      {
        id: 'b1',
        userId: 'u2',
        modelSlug: 'vf9',
        slot: { date: slotDate, startTime: '09:00' },
        dealer: { name: 'Showroom Q1' },
        user: { name: 'Drive Customer', email: 'drive@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockImplementation((args: { _sum?: unknown }) => {
      if (args._sum) {
        return Promise.resolve([
          { userId: 'u1', _sum: { amountVnd: 900_000_000n }, _max: { createdAt: new Date(NOW.getTime() - 200 * DAY_MS) } },
          { userId: 'u3', _sum: { amountVnd: 200_000_000n }, _max: { createdAt: new Date(NOW.getTime() - 180 * DAY_MS) } },
          { userId: 'u4', _sum: { amountVnd: 150_000_000n }, _max: { createdAt: new Date(NOW.getTime() - 170 * DAY_MS) } },
        ]);
      }
      return Promise.resolve([]);
    });
    mocks.userFindMany.mockResolvedValue([
      { id: 'u1', name: 'Quote Customer', email: 'quote@example.com' },
      { id: 'u3', name: 'Risk Customer', email: 'risk@example.com' },
      { id: 'u4', name: 'Lower Risk', email: 'lower@example.com' },
    ]);
    mocks.vehicleModelFindMany.mockResolvedValue([{ slug: 'vf9', name: 'VF 9' }]);

    const result = await service.opportunities({ type: 'ALL', limit: 3, days: 30 }, NOW);

    // u1 appears as a quote and a win-back candidate; quote priority wins once.
    expect(result.data.map((row) => row.id)).toEqual(['quote:q1', 'test-drive:b1', 'at-risk:u3']);
    expect(result.data.map((row) => row.type)).toEqual([
      'QUOTE_EXPIRING',
      'TEST_DRIVE_FOLLOW_UP',
      'AT_RISK_CUSTOMER',
    ]);
    expect(new Set(result.data.map((row) => row.customerId)).size).toBe(result.data.length);
    expect(result.summary).toEqual({
      total: 3,
      byType: { QUOTE_EXPIRING: 1, TEST_DRIVE_FOLLOW_UP: 1, AT_RISK_CUSTOMER: 1 },
    });

    const limited = await service.opportunities({ type: 'ALL', limit: 1, days: 30 }, NOW);
    expect(limited.data.map((row) => row.id)).toEqual(['quote:q1']);
    expect(limited.summary).toEqual({
      total: 1,
      byType: { QUOTE_EXPIRING: 1, TEST_DRIVE_FOLLOW_UP: 0, AT_RISK_CUSTOMER: 0 },
    });

    for (const mock of [mocks.quoteFindMany, mocks.testDriveFindMany, mocks.userFindMany, mocks.vehicleModelFindMany]) {
      for (const call of mock.mock.calls) {
        expect(call[0].take).toBeLessThanOrEqual(OPPORTUNITY_SCAN_LIMIT);
      }
    }
    for (const call of mocks.orderGroupBy.mock.calls) {
      expect(call[0].take).toBeLessThanOrEqual(OPPORTUNITY_SCAN_LIMIT);
    }
  });

  it('attaches all-time RFM segments and suggests public coupons with bounded grouped queries', async () => {
    const { service, mocks } = makeService();
    const quoteExpiresAt = new Date(NOW.getTime() + 3 * DAY_MS);
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt: quoteExpiresAt,
        snapshot: { configuration: { modelName: 'VF 8' } },
        user: { name: 'Khách Một', email: 'mot@example.com' },
      },
      {
        id: 'q2',
        userId: 'u2',
        totalVnd: 40_000_000n,
        expiresAt: quoteExpiresAt,
        snapshot: { configuration: { modelName: 'VF 9' } },
        user: { name: 'Khách Hai', email: 'hai@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _count: { _all: 5 }, _max: { createdAt: new Date(NOW.getTime() - 10 * DAY_MS) } },
      { userId: 'u2', _count: { _all: 4 }, _max: { createdAt: new Date(NOW.getTime() - 150 * DAY_MS) } },
    ]);
    const startsAt = new Date(NOW.getTime() - DAY_MS);
    const endsAt = new Date(NOW.getTime() + 4 * DAY_MS);
    mocks.couponFindMany.mockResolvedValue([
      opportunityCoupon({
        id: 'c1',
        code: 'PERC20',
        name: 'Giảm 20%',
        discountValue: 2000n,
        minOrderVnd: 100_000_000n,
        maxDiscountVnd: 20_000_000n,
        startsAt,
        endsAt,
        usageLimit: 10,
      }),
      opportunityCoupon({
        id: 'c2',
        code: 'FIXED5',
        name: 'Giảm 5 triệu',
        discountType: 'FIXED',
        discountValue: 5_000_000n,
        startsAt,
        endsAt,
      }),
    ]);
    mocks.couponRedemptionGroupBy.mockImplementation((args: { by?: string[] }) => {
      if (args.by && args.by.length === 1) {
        return Promise.resolve([{ couponId: 'c1', _count: { _all: 1 } }]);
      }
      return Promise.resolve([]);
    });

    const result = await service.opportunities({ type: 'QUOTE_EXPIRING', limit: 50, days: 30 }, NOW);

    expect(mocks.quoteFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(1);
    expect(mocks.orderGroupBy.mock.calls[0][0]).toMatchObject({
      by: ['userId'],
      where: {
        userId: { in: ['u1', 'u2'] },
        status: { not: 'CANCELLED' },
        createdAt: { lte: NOW },
      },
      _count: { _all: true },
      _max: { createdAt: true },
      take: 2,
    });
    expect(mocks.couponFindMany).toHaveBeenCalledTimes(1);
    const couponArgs = mocks.couponFindMany.mock.calls[0][0];
    expect(couponArgs.where).toEqual({
      status: 'ACTIVE',
      assignedUserId: null,
      startsAt: { lte: NOW },
      endsAt: { gte: NOW },
    });
    expect(couponArgs.take).toBe(CRM_COUPON_LIST_LIMIT);
    expect(couponArgs.orderBy).toEqual([{ endsAt: 'asc' }, { code: 'asc' }]);
    expect(Object.keys(couponArgs.select).sort()).toEqual([
      'assignedUserId',
      'code',
      'discountType',
      'discountValue',
      'endsAt',
      'id',
      'maxDiscountVnd',
      'minOrderVnd',
      'name',
      'perUserLimit',
      'startsAt',
      'status',
      'usageLimit',
    ]);
    expect(mocks.couponRedemptionGroupBy).toHaveBeenCalledTimes(2);
    expect(mocks.couponRedemptionGroupBy).toHaveBeenCalledWith({
      by: ['couponId'],
      where: { couponId: { in: ['c1', 'c2'] } },
      _count: { _all: true },
    });
    expect(mocks.couponRedemptionGroupBy).toHaveBeenCalledWith({
      by: ['couponId', 'userId'],
      where: { couponId: { in: ['c1', 'c2'] }, userId: { in: ['u1', 'u2'] } },
      _count: { _all: true },
      orderBy: [{ couponId: 'asc' }, { userId: 'asc' }],
      take: 4,
    });

    expect(result.data[0]).toMatchObject({
      customerId: 'u1',
      rfmSegment: 'CHAMPIONS',
      rfmLabel: 'Khách hàng vàng',
    });
    expect(result.data[0].suggestedCoupon).toEqual({
      code: 'PERC20',
      name: 'Giảm 20%',
      discountType: 'PERCENTAGE',
      discountValueVnd: '2000',
      minOrderVnd: '100000000',
      maxDiscountVnd: '20000000',
      endsAt: endsAt.toISOString(),
      reason: 'Khách hàng vàng — ưu đãi giữ chân cao cấp',
    });
    expect(result.data[1]).toMatchObject({
      customerId: 'u2',
      rfmSegment: 'AT_RISK',
      rfmLabel: 'Có nguy cơ rời bỏ',
    });
    expect(result.data[1].suggestedCoupon).toEqual({
      code: 'FIXED5',
      name: 'Giảm 5 triệu',
      discountType: 'FIXED',
      discountValueVnd: '5000000',
      minOrderVnd: '0',
      maxDiscountVnd: null,
      endsAt: endsAt.toISOString(),
      reason: 'Khách có nguy cơ rời bỏ — ưu tiên ưu đãi mạnh nhất',
    });
    expect(JSON.stringify(result)).not.toContain('mot@example.com');
    expect(JSON.stringify(result)).not.toContain('hai@example.com');
  });

  it('excludes assigned, inactive, out-of-window and globally full coupons from suggestions', async () => {
    const { service, mocks } = makeService();
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt: new Date(NOW.getTime() + 3 * DAY_MS),
        snapshot: {},
        user: { name: 'Khách Một', email: 'mot@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _count: { _all: 5 }, _max: { createdAt: new Date(NOW.getTime() - 5 * DAY_MS) } },
    ]);
    const startsAt = new Date(NOW.getTime() - DAY_MS);
    const endsAt = new Date(NOW.getTime() + 5 * DAY_MS);
    mocks.couponFindMany.mockResolvedValue([
      opportunityCoupon({ id: 'public', code: 'PUBLIC', discountValue: 500n, startsAt, endsAt }),
      opportunityCoupon({ id: 'assigned', code: 'ASSIGNED', discountValue: 9000n, assignedUserId: 'u1', startsAt, endsAt }),
      opportunityCoupon({ id: 'off', code: 'OFF', discountValue: 8000n, status: 'DISABLED', startsAt, endsAt }),
      opportunityCoupon({
        id: 'future',
        code: 'FUTURE',
        discountValue: 7000n,
        startsAt: new Date(NOW.getTime() + DAY_MS),
        endsAt,
      }),
      opportunityCoupon({
        id: 'expired',
        code: 'EXPIRED',
        discountValue: 6500n,
        startsAt,
        endsAt: new Date(NOW.getTime() - DAY_MS),
      }),
      opportunityCoupon({
        id: 'full',
        code: 'FULL',
        discountValue: 6000n,
        usageLimit: 1,
        startsAt,
        endsAt,
      }),
      opportunityCoupon({ id: 'used', code: 'USED', discountValue: 5500n, perUserLimit: 1, startsAt, endsAt }),
    ]);
    mocks.couponRedemptionGroupBy.mockImplementation((args: { by?: string[] }) => {
      if (args.by && args.by.length === 1) {
        return Promise.resolve([{ couponId: 'full', _count: { _all: 1 } }]);
      }
      return Promise.resolve([{ couponId: 'used', userId: 'u1', _count: { _all: 1 } }]);
    });

    const result = await service.opportunities({ type: 'QUOTE_EXPIRING', limit: 50, days: 30 }, NOW);

    expect(result.data[0].suggestedCoupon).toMatchObject({ code: 'PUBLIC', reason: 'Khách hàng vàng — ưu đãi giữ chân cao cấp' });
  });

  it('honours per-user limits and treats a missing perUserLimit as 1', async () => {
    const { service, mocks } = makeService();
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt: new Date(NOW.getTime() + 3 * DAY_MS),
        snapshot: {},
        user: { name: 'Khách Một', email: 'mot@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _count: { _all: 5 }, _max: { createdAt: new Date(NOW.getTime() - 5 * DAY_MS) } },
    ]);
    const startsAt = new Date(NOW.getTime() - DAY_MS);
    const endsAt = new Date(NOW.getTime() + 5 * DAY_MS);
    const missingLimit = opportunityCoupon({
      id: 'default-limit',
      code: 'DEFAULTLIMIT',
      discountValue: 3000n,
      startsAt,
      endsAt,
    });
    delete (missingLimit as { perUserLimit?: unknown }).perUserLimit;
    mocks.couponFindMany.mockResolvedValue([
      opportunityCoupon({ id: 'limit-1', code: 'LIMIT1', discountValue: 5000n, perUserLimit: 1, startsAt, endsAt }),
      opportunityCoupon({ id: 'limit-2', code: 'LIMIT2', discountValue: 4000n, perUserLimit: 2, startsAt, endsAt }),
      missingLimit,
      opportunityCoupon({ id: 'public', code: 'PUBLICLOW', discountValue: 100n, startsAt, endsAt }),
    ]);
    mocks.couponRedemptionGroupBy.mockImplementation((args: { by?: string[] }) => {
      if (args.by && args.by.length === 1) return Promise.resolve([]);
      return Promise.resolve([
        { couponId: 'limit-1', userId: 'u1', _count: { _all: 1 } },
        { couponId: 'limit-2', userId: 'u1', _count: { _all: 1 } },
        { couponId: 'default-limit', userId: 'u1', _count: { _all: 1 } },
      ]);
    });

    const result = await service.opportunities({ type: 'QUOTE_EXPIRING', limit: 50, days: 30 }, NOW);

    expect(result.data[0].suggestedCoupon?.code).toBe('LIMIT2');
  });

  it('returns a null suggestion without redemption queries when no public coupons exist', async () => {
    const { service, mocks } = makeService();
    mocks.quoteFindMany.mockResolvedValue([
      {
        id: 'q1',
        userId: 'u1',
        totalVnd: 50_000_000n,
        expiresAt: new Date(NOW.getTime() + 3 * DAY_MS),
        snapshot: {},
        user: { name: 'Khách Một', email: 'mot@example.com' },
      },
    ]);
    mocks.orderGroupBy.mockResolvedValue([
      { userId: 'u1', _count: { _all: 1 }, _max: { createdAt: new Date(NOW.getTime() - 5 * DAY_MS) } },
    ]);
    mocks.couponFindMany.mockResolvedValue([]);

    const result = await service.opportunities({ type: 'QUOTE_EXPIRING', limit: 50, days: 30 }, NOW);

    expect(result.data[0]).toMatchObject({
      rfmSegment: 'NEW',
      rfmLabel: 'Mới mua',
      suggestedCoupon: null,
    });
    expect(mocks.couponFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.couponRedemptionGroupBy).not.toHaveBeenCalled();
  });

  it('caps the per-segment scan even at the maximum limit', () => {
    expect(opportunityScanTake(1)).toBe(50);
    expect(opportunityScanTake(50)).toBe(200);
    expect(opportunityScanTake(200)).toBe(OPPORTUNITY_SCAN_LIMIT);
  });
});

describe('CrmService activeCoupons', () => {
  it('returns currently valid ACTIVE coupons with allowlisted bigint strings only', async () => {
    const { service, mocks } = makeService();
    const endsAt = new Date(NOW.getTime() + 5 * DAY_MS);
    mocks.couponFindMany.mockResolvedValue([
      {
        id: 'coupon-1',
        code: 'SAVE10',
        name: 'Giảm 10%',
        discountType: 'PERCENTAGE',
        discountValue: 1000n,
        minOrderVnd: 100_000_000n,
        maxDiscountVnd: 20_000_000n,
        endsAt,
        usageLimit: 5,
        // Extra fields a careless select might let through:
        createdById: 'admin-1',
        description: 'secret note',
      },
      {
        id: 'coupon-2',
        code: 'FIXED5',
        name: 'Giảm 5 triệu',
        discountType: 'FIXED',
        discountValue: 5_000_000n,
        minOrderVnd: 0n,
        maxDiscountVnd: null,
        endsAt,
        usageLimit: null,
      },
    ]);
    mocks.couponRedemptionGroupBy.mockResolvedValue([{ couponId: 'coupon-1', _count: { _all: 2 } }]);

    const result = await service.activeCoupons(NOW);

    expect(mocks.couponFindMany).toHaveBeenCalledTimes(1);
    const args = mocks.couponFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      status: 'ACTIVE',
      assignedUserId: null,
      startsAt: { lte: NOW },
      endsAt: { gte: NOW },
    });
    expect(args.orderBy).toEqual([{ endsAt: 'asc' }, { code: 'asc' }]);
    expect(args.take).toBe(CRM_COUPON_LIST_LIMIT);
    expect(Object.keys(args.select).sort()).toEqual([
      'code',
      'discountType',
      'discountValue',
      'endsAt',
      'id',
      'maxDiscountVnd',
      'minOrderVnd',
      'name',
      'usageLimit',
    ]);
    expect(mocks.couponRedemptionGroupBy).toHaveBeenCalledWith({
      by: ['couponId'],
      where: { couponId: { in: ['coupon-1', 'coupon-2'] } },
      _count: { _all: true },
    });
    expect(result.data).toEqual([
      {
        code: 'SAVE10',
        name: 'Giảm 10%',
        discountType: 'PERCENTAGE',
        discountValueVnd: '1000',
        minOrderVnd: '100000000',
        maxDiscountVnd: '20000000',
        endsAt: endsAt.toISOString(),
      },
      {
        code: 'FIXED5',
        name: 'Giảm 5 triệu',
        discountType: 'FIXED',
        discountValueVnd: '5000000',
        minOrderVnd: '0',
        maxDiscountVnd: null,
        endsAt: endsAt.toISOString(),
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('secret note');
    expect(JSON.stringify(result)).not.toContain('admin-1');
  });

  it('hides coupons whose global usage limit is already reached', async () => {
    const { service, mocks } = makeService();
    const endsAt = new Date(NOW.getTime() + 5 * DAY_MS);
    mocks.couponFindMany.mockResolvedValue([
      {
        id: 'coupon-full',
        code: 'FULL',
        name: 'Hết lượt',
        discountType: 'FIXED',
        discountValue: 1_000_000n,
        minOrderVnd: 0n,
        maxDiscountVnd: null,
        endsAt,
        usageLimit: 1,
      },
      {
        id: 'coupon-open',
        code: 'OPEN',
        name: 'Còn lượt',
        discountType: 'FIXED',
        discountValue: 1_000_000n,
        minOrderVnd: 0n,
        maxDiscountVnd: null,
        endsAt,
        usageLimit: 10,
      },
    ]);
    mocks.couponRedemptionGroupBy.mockResolvedValue([
      { couponId: 'coupon-full', _count: { _all: 1 } },
      { couponId: 'coupon-open', _count: { _all: 2 } },
    ]);

    const result = await service.activeCoupons(NOW);
    expect(result.data.map((row) => row.code)).toEqual(['OPEN']);
  });

  it('excludes personal assigned vouchers from the offer composer query', async () => {
    const { service, mocks } = makeService();
    await service.activeCoupons(NOW);
    expect(mocks.couponFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.couponFindMany.mock.calls[0][0].where).toMatchObject({
      status: 'ACTIVE',
      assignedUserId: null,
    });
  });
});

describe('CrmService sendOffer', () => {
  const activeCoupon = (overrides: Partial<Record<string, unknown>> = {}) => ({
    id: 'coupon-1',
    code: 'SAVE10',
    name: 'Giảm 10%',
    status: 'ACTIVE',
    startsAt: new Date(Date.now() - DAY_MS),
    endsAt: new Date(Date.now() + 5 * DAY_MS),
    usageLimit: null,
    perUserLimit: 1,
    assignedUserId: null,
    ...overrides,
  });

  it('writes inbox notification and audit inside one transaction with coupon facts and message', async () => {
    const { service, mocks } = makeService();
    const coupon = activeCoupon();
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
    mocks.couponFindUnique.mockResolvedValue(coupon);
    mocks.notify.mockResolvedValue({ id: 'notif-1' });

    const result = await service.sendOffer({
      actorId: ADMIN,
      userId: 'u1',
      couponCode: ' save10 ',
      message: '  Ưu đãi thêm cho anh  ',
    });

    expect(result).toEqual({ notificationId: 'notif-1', userId: 'u1', couponCode: 'SAVE10' });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.userFindUnique).toHaveBeenCalledWith({ where: { id: 'u1' }, select: { id: true, role: true } });
    expect(mocks.couponFindUnique).toHaveBeenCalledWith({
      where: { code: 'SAVE10' },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        startsAt: true,
        endsAt: true,
        usageLimit: true,
        perUserLimit: true,
        assignedUserId: true,
      },
    });
    expect(mocks.couponRedemptionCount).toHaveBeenCalledTimes(2);
    expect(mocks.couponRedemptionCount).toHaveBeenCalledWith({ where: { couponId: 'coupon-1' } });
    expect(mocks.couponRedemptionCount).toHaveBeenCalledWith({ where: { couponId: 'coupon-1', userId: 'u1' } });

    expect(mocks.notify).toHaveBeenCalledTimes(1);
    const notifyArgs = mocks.notify.mock.calls[0];
    expect(notifyArgs[0]).toBe('u1');
    expect(notifyArgs[1]).toBe('ADMIN_OFFER');
    expect(notifyArgs[2]).toBe('Ưu đãi từ Lạc Việt EV');
    expect(notifyArgs[3]).toContain('SAVE10');
    expect(notifyArgs[3]).toContain('Giảm 10%');
    expect(notifyArgs[3]).toContain(formatDateVi(coupon.endsAt));
    expect(notifyArgs[3]).toContain('Lời nhắn: Ưu đãi thêm cho anh');
    expect(notifyArgs[4]).toBe('/vehicles');
    expect(notifyArgs[5]).toBe(mocks.tx);

    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith(mocks.tx, {
      actorId: ADMIN,
      action: 'CRM_OFFER_SENT',
      resource: 'User',
      resourceId: 'u1',
      meta: { couponCode: 'SAVE10', hasMessage: true },
    });
  });

  it('sends an honest no-coupon offer without inventing a discount code', async () => {
    const { service, mocks } = makeService();
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });

    const result = await service.sendOffer({ actorId: ADMIN, userId: 'u1' });

    expect(result).toEqual({ notificationId: 'notification-1', userId: 'u1', couponCode: null });
    expect(mocks.couponFindUnique).not.toHaveBeenCalled();
    const notifyArgs = mocks.notify.mock.calls[0];
    expect(notifyArgs[3]).toContain('ưu đãi');
    expect(notifyArgs[3]).toContain('tư vấn');
    expect(notifyArgs[3]).not.toContain('mã giảm giá');
    expect(notifyArgs[3]).not.toContain('SAVE10');
    expect(mocks.record).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({ meta: { couponCode: null, hasMessage: false } }),
    );
  });

  it('rejects a missing customer with 404 and leaves notification/audit untouched', async () => {
    const { service, mocks } = makeService();
    mocks.userFindUnique.mockResolvedValue(null);

    await expect(service.sendOffer({ actorId: ADMIN, userId: 'missing' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.sendOffer({ actorId: ADMIN, userId: 'missing' })).rejects.toThrow(
      expect.objectContaining({ message: CRM_ERRORS.userNotFound }),
    );
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it.each(['ADMIN', 'SELLER', 'DEALER_MANAGER'])('rejects non-CUSTOMER target role %s with 400', async (role) => {
    const { service, mocks } = makeService();
    mocks.userFindUnique.mockResolvedValue({ id: 'staff-1', role });

    await expect(service.sendOffer({ actorId: ADMIN, userId: 'staff-1', couponCode: 'SAVE10' })).rejects.toThrow(
      expect.objectContaining({ message: CRM_ERRORS.targetNotCustomer }),
    );
    expect(mocks.couponFindUnique).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown', null],
    ['disabled', activeCoupon({ status: 'DISABLED' })],
    ['not started', activeCoupon({ startsAt: new Date(Date.now() + DAY_MS) })],
    ['expired', activeCoupon({ endsAt: new Date(Date.now() - DAY_MS) })],
  ])('rejects %s coupon with machine-prefixed 400', async (_name, couponRow) => {
    const { service, mocks } = makeService();
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
    mocks.couponFindUnique.mockResolvedValue(couponRow);

    await expect(
      service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10' }),
    ).rejects.toThrow(expect.objectContaining({ message: CRM_ERRORS.couponInvalid }));
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it.each(['u1', 'u2'])(
    'rejects a personal coupon assigned to %s with machine-prefixed 400',
    async (ownerId) => {
      const { service, mocks } = makeService();
      mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
      mocks.couponFindUnique.mockResolvedValue(activeCoupon({ assignedUserId: ownerId }));

      await expect(service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10' })).rejects.toThrow(
        expect.objectContaining({ message: CRM_ERRORS.couponInvalid }),
      );
      expect(mocks.couponRedemptionCount).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
      expect(mocks.record).not.toHaveBeenCalled();
    },
  );

  it('resolves a legacy lower-case coupon through the case-insensitive fallback', async () => {
    const { service, mocks } = makeService();
    const legacy = activeCoupon({ id: 'coupon-legacy', code: 'save10legacy', name: 'Mã cũ' });
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
    mocks.couponFindUnique.mockResolvedValue(null);
    mocks.couponFindFirst.mockResolvedValue(legacy);

    const result = await service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10LEGACY' });

    expect(result.couponCode).toBe('save10legacy');
    expect(mocks.couponFindFirst).toHaveBeenCalledWith({
      where: { code: { equals: 'SAVE10LEGACY', mode: 'insensitive' } },
      select: expect.objectContaining({ id: true, code: true }),
    });
  });

  it.each([
    ['global usage limit reached', { usageLimit: 2, perUserLimit: 1 }, [2, 0]],
    ['per-user limit reached', { usageLimit: null, perUserLimit: 1 }, [5, 1]],
  ])('rejects an offer when %s', async (_name, limits, [total, perUser]) => {
    const { service, mocks } = makeService();
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
    mocks.couponFindUnique.mockResolvedValue(activeCoupon(limits));
    mocks.couponRedemptionCount.mockResolvedValueOnce(total).mockResolvedValueOnce(perUser);

    await expect(service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode: 'SAVE10' })).rejects.toThrow(
      expect.objectContaining({ message: CRM_ERRORS.couponInvalid }),
    );
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('rejects malformed coupon codes and messages before opening a transaction', async () => {
    const { service, mocks } = makeService();
    for (const couponCode of ['', 'ab', 'bad code!', 'A@B', 'x'.repeat(33)]) {
      await expect(service.sendOffer({ actorId: ADMIN, userId: 'u1', couponCode })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    for (const message of ['  ', 'ab', '  ab  ', 'x'.repeat(281)]) {
      await expect(service.sendOffer({ actorId: ADMIN, userId: 'u1', message })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    await expect(service.sendOffer({ actorId: ADMIN, userId: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe('SendOfferDto validation', () => {
  async function errorsFor(payload: Record<string, unknown>) {
    const dto = plainToInstance(SendOfferDto, payload);
    return validate(dto);
  }

  it('trims message and uppercases the coupon code', async () => {
    const dto = plainToInstance(SendOfferDto, { couponCode: ' save10 ', message: '  Xin chào  ' });
    expect(dto.couponCode).toBe('SAVE10');
    expect(dto.message).toBe('Xin chào');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('accepts empty body because both fields are optional', async () => {
    expect(await errorsFor({})).toHaveLength(0);
    expect(await errorsFor({ message: 'a'.repeat(280) })).toHaveLength(0);
  });

  it.each([
    ['message too short', { message: '  ab  ' }],
    ['message too long', { message: 'a'.repeat(281) }],
    ['message non-string', { message: 123 }],
    ['coupon bad pattern', { couponCode: 'SAVE 10' }],
    ['coupon too short', { couponCode: 'AB' }],
    ['coupon lowercase symbol', { couponCode: 'SAVE@10' }],
    ['coupon non-string', { couponCode: 123 }],
  ])('rejects %s', async (_name, payload) => {
    expect((await errorsFor(payload)).length).toBeGreaterThan(0);
  });
});
