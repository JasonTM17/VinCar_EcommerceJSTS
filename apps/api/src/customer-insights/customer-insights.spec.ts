import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { CustomerInsightsController } from './customer-insights.controller';
import {
  assignMonetaryQuintiles,
  buildCustomerInsightsCsv,
  buildUtcMonthLabels,
  CUSTOMER_INSIGHTS_CSV_HEADER,
  CustomerInsightsService,
  csvCell,
  maskEmail,
  parseCustomerListQuery,
  parseInsightsAt,
  parseInsightsQuery,
  rfmFrequencyScore,
  rfmRecencyScore,
  rfmSegment,
  type CustomerInsightsParams,
  type CustomerInsightsReport,
  type CustomerListResponse,
} from './customer-insights.service';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

const INSIGHTS_PARAMS = (): CustomerInsightsParams =>
  parseInsightsQuery({ days: '180', months: '6', at: NOW.toISOString() }, NOW);

const invalidInsightQueries: Array<[string, { days?: string; months?: string; at?: string }]> = [
  ['days below min', { days: '29' }],
  ['days above max', { days: '731' }],
  ['days junk', { days: 'abc' }],
  ['days negative', { days: '-5' }],
  ['days float', { days: '90.5' }],
  ['days unsafe integer', { days: '99999999999999999999' }],
  ['months zero', { months: '0' }],
  ['months above max', { months: '13' }],
  ['months junk', { months: '6;drop' }],
  ['at missing timezone', { at: '2026-06-15T12:00:00' }],
  ['at date only', { at: '2026-06-15' }],
  ['at impossible date', { at: '2026-02-30T00:00:00Z' }],
];

const invalidCustomerQueries: Array<
  [string, { segment?: string; page?: string; limit?: string; sort?: string }]
> = [
  ['segment unknown', { segment: 'VIP' }],
  ['segment lowercase', { segment: 'loyal' }],
  ['page zero', { page: '0' }],
  ['page junk', { page: 'abc' }],
  ['page too large', { page: '1000001' }],
  ['limit zero', { limit: '0' }],
  ['limit above max', { limit: '101' }],
  ['limit junk', { limit: 'x' }],
  ['sort unknown', { sort: 'spend' }],
  ['sort case mismatch', { sort: 'Monetary' }],
];

type FakeUser = { id: string; name: string; email: string; role: string; createdAt: Date };
type FakeOrder = { userId: string; amountVnd: bigint; status: string; createdAt: Date };
type FakeCountRow = { userId: string; status?: string; createdAt?: Date };

interface FakeDataset {
  users?: FakeUser[];
  orders?: FakeOrder[];
  testDrives?: FakeCountRow[];
  serviceAppointments?: FakeCountRow[];
  reviews?: FakeCountRow[];
}

function matchesDateFilter(value: Date, filter: { gte?: Date; lte?: Date; lt?: Date; gt?: Date } | undefined): boolean {
  if (!filter) return true;
  if (filter.gte && value.getTime() < filter.gte.getTime()) return false;
  if (filter.lte && value.getTime() > filter.lte.getTime()) return false;
  if (filter.lt && value.getTime() >= filter.lt.getTime()) return false;
  if (filter.gt && value.getTime() <= filter.gt.getTime()) return false;
  return true;
}

function matchesOrderWhere(order: FakeOrder, where: Record<string, any> | undefined): boolean {
  if (!where) return true;
  if (where.userId && Array.isArray(where.userId.in) && !where.userId.in.includes(order.userId)) return false;
  if (where.status !== undefined) {
    if (typeof where.status === 'object' && where.status !== null) {
      if (where.status.not !== undefined && order.status === where.status.not) return false;
    } else if (typeof where.status === 'string' && order.status !== where.status) {
      return false;
    }
  }
  if (where.createdAt && !matchesDateFilter(order.createdAt, where.createdAt)) return false;
  return true;
}

function makeFakePrisma(data: FakeDataset = {}) {
  const users = data.users ?? [];
  const orders = data.orders ?? [];

  const userFindMany = jest.fn(async (args: Record<string, any>) => {
    const where = args?.where ?? {};
    let list = users.filter((user) => (where.role ? user.role === where.role : true));
    list = [...list].sort((a, b) => {
      const byDate = a.createdAt.getTime() - b.createdAt.getTime();
      if (byDate !== 0) return byDate;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    if (typeof args?.take === 'number') list = list.slice(0, args.take);
    return list.map((user) => ({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }));
  });

  const orderGroupBy = jest.fn(async (args: Record<string, any>) => {
    const filtered = orders.filter((order) => matchesOrderWhere(order, args?.where));
    const groups = new Map<string, FakeOrder[]>();
    for (const order of filtered) {
      const bucket = groups.get(order.userId);
      if (bucket) bucket.push(order);
      else groups.set(order.userId, [order]);
    }
    return [...groups.entries()].map(([userId, list]) => {
      let sum = 0n;
      let min = list[0].createdAt;
      let max = list[0].createdAt;
      for (const order of list) {
        sum += order.amountVnd;
        if (order.createdAt < min) min = order.createdAt;
        if (order.createdAt > max) max = order.createdAt;
      }
      return {
        userId,
        _count: { _all: list.length },
        _sum: { amountVnd: sum },
        _min: { createdAt: min },
        _max: { createdAt: max },
      };
    });
  });

  const orderFindMany = jest.fn(async (args: Record<string, any>) => {
    let filtered = orders.filter((order) => matchesOrderWhere(order, args?.where));
    filtered = [...filtered].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (typeof args?.take === 'number') filtered = filtered.slice(0, args.take);
    return filtered.map((order) => ({ userId: order.userId, createdAt: order.createdAt }));
  });

  const makeCountGroupBy = (rows: FakeCountRow[]) =>
    jest.fn(async (args: Record<string, any>) => {
      const ids: string[] | undefined = args?.where?.userId?.in;
      const filtered = rows.filter((row) => (ids ? ids.includes(row.userId) : true));
      const groups = new Map<string, number>();
      for (const row of filtered) groups.set(row.userId, (groups.get(row.userId) ?? 0) + 1);
      return [...groups.entries()].map(([userId, count]) => ({ userId, _count: { _all: count } }));
    });

  const testDriveGroupBy = makeCountGroupBy(data.testDrives ?? []);
  const serviceGroupBy = makeCountGroupBy(data.serviceAppointments ?? []);
  const reviewGroupBy = makeCountGroupBy(data.reviews ?? []);

  const prisma = {
    user: { findMany: userFindMany },
    order: { groupBy: orderGroupBy, findMany: orderFindMany },
    testDrive: { groupBy: testDriveGroupBy },
    serviceAppointment: { groupBy: serviceGroupBy },
    vehicleReview: { groupBy: reviewGroupBy },
  } as unknown as PrismaService;

  return { prisma, userFindMany, orderGroupBy, orderFindMany, testDriveGroupBy, serviceGroupBy, reviewGroupBy };
}

const OLD_MEMBER = new Date('2024-06-01T00:00:00.000Z');

function fixtureDataset(): FakeDataset {
  return {
    users: [
      { id: 'c1', name: 'Nguyễn Văn A', email: 'nguyenvana@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
      { id: 'c2', name: 'Trần Thị B', email: 'tranthib@example.com', role: 'CUSTOMER', createdAt: new Date('2024-06-02T00:00:00.000Z') },
      { id: 'c3', name: 'Lê Văn C', email: 'levanc@example.com', role: 'CUSTOMER', createdAt: new Date('2024-06-03T00:00:00.000Z') },
      { id: 'c4', name: 'Phạm Thị D', email: 'phamthid@example.com', role: 'CUSTOMER', createdAt: new Date('2024-06-04T00:00:00.000Z') },
      { id: 'c5', name: 'Hoàng Văn E', email: 'hoangvane@example.com', role: 'CUSTOMER', createdAt: new Date('2024-06-05T00:00:00.000Z') },
      { id: 'c6', name: 'Vũ Thị F', email: 'vuthif@example.com', role: 'CUSTOMER', createdAt: new Date('2024-06-06T00:00:00.000Z') },
      { id: 'c7', name: 'Đỗ Văn G', email: 'ab@example.com', role: 'CUSTOMER', createdAt: new Date('2026-05-01T00:00:00.000Z') },
      { id: 'c8', name: 'Bùi Thị H', email: 'buithih@example.com', role: 'CUSTOMER', createdAt: new Date('2026-06-10T00:00:00.000Z') },
      { id: 'admin1', name: 'Admin', email: 'admin@autonova.local', role: 'ADMIN', createdAt: new Date('2024-01-01T00:00:00.000Z') },
      { id: 'seller1', name: 'Seller', email: 'seller@autonova.local', role: 'SELLER', createdAt: new Date('2024-01-02T00:00:00.000Z') },
    ],
    orders: [
      // c1: 5 non-cancelled orders (500M, F=4 -> CHAMPIONS) + 1 cancelled order that must be ignored.
      { userId: 'c1', amountVnd: 100_000_000n, status: 'DELIVERED', createdAt: daysAgo(5) },
      { userId: 'c1', amountVnd: 100_000_000n, status: 'DELIVERED', createdAt: daysAgo(20) },
      { userId: 'c1', amountVnd: 100_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(40) },
      { userId: 'c1', amountVnd: 100_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(60) },
      { userId: 'c1', amountVnd: 100_000_000n, status: 'ALLOCATED', createdAt: daysAgo(70) },
      { userId: 'c1', amountVnd: 500_000_000n, status: 'CANCELLED', createdAt: daysAgo(2) },
      // c2: 3 orders (300M); first order before the cohort window, 2 orders in the activity window.
      { userId: 'c2', amountVnd: 100_000_000n, status: 'DELIVERED', createdAt: daysAgo(90) },
      { userId: 'c2', amountVnd: 100_000_000n, status: 'DELIVERED', createdAt: daysAgo(140) },
      { userId: 'c2', amountVnd: 100_000_000n, status: 'DELIVERED', createdAt: daysAgo(200) },
      // c3: 1 order (50M).
      { userId: 'c3', amountVnd: 50_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(50) },
      // c4: 3 orders (150M), last 200 days ago -> AT_RISK + churned.
      { userId: 'c4', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(200) },
      { userId: 'c4', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(260) },
      { userId: 'c4', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(310) },
      // c5: 2 orders (100M), last 300 days ago -> HIBERNATING + churned.
      { userId: 'c5', amountVnd: 40_000_000n, status: 'DELIVERED', createdAt: daysAgo(300) },
      { userId: 'c5', amountVnd: 60_000_000n, status: 'DELIVERED', createdAt: daysAgo(350) },
      // c6: 1 order (20M).
      { userId: 'c6', amountVnd: 20_000_000n, status: 'DELIVERED', createdAt: daysAgo(100) },
      // c7: only a cancelled order -> NO_ORDERS.
      { userId: 'c7', amountVnd: 999_000_000n, status: 'CANCELLED', createdAt: daysAgo(3) },
      // c8: 2 orders (50M) that tie c3 on spend but win on orderCount.
      { userId: 'c8', amountVnd: 20_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(25) },
      { userId: 'c8', amountVnd: 30_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(10) },
      // Non-customer role order must never enter the customer universe aggregates.
      { userId: 'admin1', amountVnd: 777_000_000n, status: 'DEPOSIT_PAID', createdAt: daysAgo(1) },
    ],
    testDrives: [
      { userId: 'c1', status: 'CONFIRMED' },
      { userId: 'c1', status: 'CANCELLED' },
      { userId: 'c4', status: 'COMPLETED' },
      { userId: 'c7', status: 'BOOKED' },
      { userId: 'admin1', status: 'COMPLETED' },
    ],
    serviceAppointments: [
      { userId: 'c1', status: 'COMPLETED' },
      { userId: 'c2', status: 'COMPLETED' },
      { userId: 'c2', status: 'CANCELLED' },
    ],
    reviews: [
      { userId: 'c1', status: 'PUBLISHED' },
      { userId: 'c8', status: 'PUBLISHED' },
    ],
  };
}

async function runFixture(months = '6', days = '180') {
  const fake = makeFakePrisma(fixtureDataset());
  const service = new CustomerInsightsService(fake.prisma);
  const params = parseInsightsQuery({ days, months, at: NOW.toISOString() }, NOW);
  const report = await service.insights(params);
  return { fake, service, report };
}

describe('parseInsightsQuery / parseCustomerListQuery helpers', () => {
  it('defaults to days=180, months=6 and the 6 UTC months ending in now month', () => {
    const params = parseInsightsQuery({}, NOW);
    expect(params.days).toBe(180);
    expect(params.months).toBe(6);
    expect(params.now.toISOString()).toBe(NOW.toISOString());
    expect(params.from.toISOString()).toBe('2025-12-17T12:00:00.000Z');
    expect(params.monthLabels).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
    expect(params.monthStart.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('handles year boundaries and single-month windows', () => {
    const january = new Date('2026-01-15T00:00:00.000Z');
    expect(buildUtcMonthLabels(january, 3).monthLabels).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(buildUtcMonthLabels(january, 3).monthStart.toISOString()).toBe('2025-11-01T00:00:00.000Z');
    expect(buildUtcMonthLabels(NOW, 1)).toEqual({
      monthLabels: ['2026-06'],
      monthStart: new Date('2026-06-01T00:00:00.000Z'),
    });
    expect(buildUtcMonthLabels(NOW, 12).monthLabels[0]).toBe('2025-07');
  });

  it('accepts ISO-8601 datetimes with timezone for at', () => {
    expect(parseInsightsAt('2026-06-15T19:00:00+07:00').toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(parseInsightsAt('2026-06-15T12:00:00Z', NOW).toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(parseInsightsAt(undefined, NOW).toISOString()).toBe(NOW.toISOString());
  });

  it.each(invalidInsightQueries)('rejects invalid insights query (%s) with 400', (_label, query) => {
    expect(() => parseInsightsQuery(query, NOW)).toThrow(BadRequestException);
  });

  it('parses customer list defaults and explicit values', () => {
    expect(parseCustomerListQuery({})).toEqual({ segment: undefined, page: 1, limit: 25, sort: 'monetary' });
    expect(parseCustomerListQuery({ segment: 'LOYAL', page: '2', limit: '100', sort: 'recency' })).toEqual({
      segment: 'LOYAL',
      page: 2,
      limit: 100,
      sort: 'recency',
    });
    expect(parseCustomerListQuery({ segment: '', page: '', limit: '', sort: '' })).toEqual({
      segment: undefined,
      page: 1,
      limit: 25,
      sort: 'monetary',
    });
  });

  it.each(invalidCustomerQueries)('rejects invalid customer list query (%s) with 400', (_label, query) => {
    expect(() => parseCustomerListQuery(query)).toThrow(BadRequestException);
  });
});

describe('RFM, segment, mask and quintile pure helpers', () => {
  it('masks emails without exposing the raw local part', () => {
    expect(maskEmail('nguyenvana@example.com')).toBe('ng***@example.com');
    expect(maskEmail('abc@example.com')).toBe('ab***@example.com');
    expect(maskEmail('ab@example.com')).toBe('a***@example.com');
    expect(maskEmail('a@example.com')).toBe('a***@example.com');
    expect(maskEmail('  user@sub.example.com  ')).toBe('us***@sub.example.com');
    expect(maskEmail('not-an-email')).toBe('***');
    expect(maskEmail('missing@')).toBe('***');
    expect(maskEmail('@domain.com')).toBe('***');
    expect(maskEmail('')).toBe('***');
    expect(maskEmail(null)).toBe('***');
  });

  it('scores recency at exact boundaries', () => {
    expect([0, 30, 31, 60, 61, 120, 121, 240, 241, 999].map(rfmRecencyScore)).toEqual([5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
    expect(rfmRecencyScore(-1)).toBe(0);
  });

  it('scores frequency at exact boundaries', () => {
    expect([0, 1, 2, 3, 4, 5, 7, 8, 100].map(rfmFrequencyScore)).toEqual([0, 1, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('assigns deterministic segments with documented precedence', () => {
    expect(rfmSegment(5, 5)).toBe('CHAMPIONS');
    expect(rfmSegment(4, 4)).toBe('CHAMPIONS');
    expect(rfmSegment(3, 4)).toBe('LOYAL');
    expect(rfmSegment(3, 3)).toBe('LOYAL');
    expect(rfmSegment(4, 3)).toBe('LOYAL');
    expect(rfmSegment(4, 1)).toBe('NEW');
    expect(rfmSegment(5, 1)).toBe('NEW');
    expect(rfmSegment(3, 2)).toBe('PROMISING');
    expect(rfmSegment(3, 1)).toBe('PROMISING');
    expect(rfmSegment(4, 2)).toBe('PROMISING');
    expect(rfmSegment(2, 3)).toBe('AT_RISK');
    expect(rfmSegment(1, 5)).toBe('AT_RISK');
    expect(rfmSegment(2, 2)).toBe('HIBERNATING');
    expect(rfmSegment(2, 1)).toBe('HIBERNATING');
    expect(rfmSegment(5, 0)).toBe('NO_ORDERS');
    expect(rfmSegment(0, 0)).toBe('NO_ORDERS');
  });

  it('computes monetary quintiles with exact BigInt comparisons and deterministic ties', () => {
    const distinct = assignMonetaryQuintiles([
      { customerId: 'a', totalSpend: 10n },
      { customerId: 'b', totalSpend: 20n },
      { customerId: 'c', totalSpend: 30n },
      { customerId: 'd', totalSpend: 40n },
      { customerId: 'e', totalSpend: 50n },
    ]);
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => distinct.get(id))).toEqual([1, 2, 3, 4, 5]);

    const tied = assignMonetaryQuintiles([
      { customerId: 'low', totalSpend: 10n },
      { customerId: 'tie-b', totalSpend: 20n },
      { customerId: 'tie-c', totalSpend: 20n },
      { customerId: 'tie-a', totalSpend: 20n },
      { customerId: 'high', totalSpend: 30n },
    ]);
    expect(['low', 'tie-a', 'tie-b', 'tie-c', 'high'].map((id) => tied.get(id))).toEqual([1, 3, 3, 3, 5]);

    const allEqual = assignMonetaryQuintiles([
      { customerId: 'a', totalSpend: 5n },
      { customerId: 'b', totalSpend: 5n },
      { customerId: 'c', totalSpend: 5n },
      { customerId: 'd', totalSpend: 5n },
    ]);
    expect([...allEqual.values()]).toEqual([2, 2, 2, 2]);

    expect(assignMonetaryQuintiles([{ customerId: 'solo', totalSpend: 1n }]).get('solo')).toBe(5);
    expect(assignMonetaryQuintiles([]).size).toBe(0);
    expect(assignMonetaryQuintiles([{ customerId: 'zero', totalSpend: 0n }]).size).toBe(0);
    // Values beyond Number.MAX_SAFE_INTEGER compare exactly through BigInt.
    const huge = assignMonetaryQuintiles([
      { customerId: 'big', totalSpend: 9_007_199_254_740_993n },
      { customerId: 'small', totalSpend: 9_007_199_254_740_992n },
    ]);
    expect(huge.get('big')).toBeGreaterThan(huge.get('small') ?? 0);
  });
});

describe('CustomerInsightsController', () => {
  function setup() {
    const insights = jest.fn();
    const listCustomers = jest.fn();
    const service = { insights, listCustomers } as unknown as CustomerInsightsService;
    const controller = new CustomerInsightsController(service);
    return { controller, insights, listCustomers };
  }

  it('is protected by AuthGuard (401 unauthenticated)', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, CustomerInsightsController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER', ''])(
    'denies %s fail-closed with 403 on every route and reads nothing',
    async (role) => {
      const { controller, insights, listCustomers } = setup();
      expect(() => controller.insights({ role })).toThrow(ForbiddenException);
      expect(() => controller.customers({ role })).toThrow(ForbiddenException);
      await expect(controller.insightsCsv({ role })).rejects.toBeInstanceOf(ForbiddenException);
      // Admin check happens before query validation.
      expect(() => controller.insights({ role }, 'bad', 'bad', 'bad')).toThrow(ForbiddenException);
      expect(() => controller.customers({ role }, 'BAD', 'bad', '999', 'bad')).toThrow(ForbiddenException);
      await expect(controller.insightsCsv({ role }, 'bad')).rejects.toBeInstanceOf(ForbiddenException);
      expect(insights).not.toHaveBeenCalled();
      expect(listCustomers).not.toHaveBeenCalled();
    },
  );

  it('serves insights to ADMIN with the default 180-day / 6-month window', async () => {
    const { controller, insights } = setup();
    insights.mockResolvedValue({ ok: true });
    const before = Date.now();
    await expect(controller.insights({ role: 'ADMIN' })).resolves.toEqual({ ok: true });
    const after = Date.now();
    const arg = insights.mock.calls[0][0] as CustomerInsightsParams;
    expect(arg.days).toBe(180);
    expect(arg.months).toBe(6);
    expect(arg.now.getTime()).toBeGreaterThanOrEqual(before);
    expect(arg.now.getTime()).toBeLessThanOrEqual(after);
    expect(arg.from.getTime()).toBe(arg.now.getTime() - 180 * DAY);
    expect(arg.monthLabels).toHaveLength(6);
  });

  it('forwards explicit days/months/at to the service', async () => {
    const { controller, insights } = setup();
    insights.mockResolvedValue({ ok: true });
    await controller.insights({ role: 'ADMIN' }, '90', '3', '2026-06-15T12:00:00.000Z');
    const arg = insights.mock.calls[0][0] as CustomerInsightsParams;
    expect(arg.days).toBe(90);
    expect(arg.months).toBe(3);
    expect(arg.now.toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(arg.from.toISOString()).toBe('2026-03-17T12:00:00.000Z');
    expect(arg.monthLabels).toEqual(['2026-04', '2026-05', '2026-06']);
    expect(arg.monthStart.toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });

  it.each(invalidInsightQueries)(
    'rejects invalid insights query (%s) with 400 before calling the service',
    async (_label, query) => {
      const { controller, insights } = setup();
      expect(() => controller.insights({ role: 'ADMIN' }, query.days, query.months, query.at)).toThrow(
        BadRequestException,
      );
      await expect(
        controller.insightsCsv({ role: 'ADMIN' }, query.days, query.months, query.at),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(insights).not.toHaveBeenCalled();
    },
  );

  it.each(invalidCustomerQueries)(
    'rejects invalid customer list query (%s) with 400 before calling the service',
    (_label, query) => {
      const { controller, listCustomers } = setup();
      expect(() =>
        controller.customers({ role: 'ADMIN' }, query.segment, query.page, query.limit, query.sort),
      ).toThrow(BadRequestException);
      expect(listCustomers).not.toHaveBeenCalled();
    },
  );

  it('forwards the validated customer list query to the service', async () => {
    const { controller, listCustomers } = setup();
    const response: CustomerListResponse = {
      data: [],
      meta: { page: 2, limit: 10, total: 0, pages: 0, hasNext: false, truncated: false },
      segments: ['CHAMPIONS'],
    };
    listCustomers.mockResolvedValue(response);
    await expect(controller.customers({ role: 'ADMIN' }, 'LOYAL', '2', '10', 'recency')).resolves.toBe(response);
    expect(listCustomers).toHaveBeenCalledWith({ segment: 'LOYAL', page: 2, limit: 10, sort: 'recency' });
  });

  it('exports CSV to ADMIN with the resolved window and no customer rows', async () => {
    const { report } = await runFixture();
    const { controller, insights } = setup();
    insights.mockResolvedValue(report);
    const csv = await controller.insightsCsv({ role: 'ADMIN' }, '180', '6', NOW.toISOString());
    expect(csv.startsWith(`\uFEFF${CUSTOMER_INSIGHTS_CSV_HEADER}\n`)).toBe(true);
    expect(csv).toContain('window,window,2025-12-17T12:00:00.000Z..2026-06-15T12:00:00.000Z');
    expect(csv).toContain('HIGH_AT_RISK_RATE');
    expect(csv).not.toContain('nguyenvana@example.com');
    expect(insights).toHaveBeenCalledWith(
      expect.objectContaining({ days: 180, months: 6, now: expect.any(Date) }),
    );
  });
});

describe('CustomerInsightsService insights report', () => {
  it('aggregates exact summary, segments, cohorts, top customers and alerts from the fixture', async () => {
    const { fake, report } = await runFixture();

    expect(fake.userFindMany).toHaveBeenCalledWith({
      where: { role: 'CUSTOMER' },
      select: { id: true, name: true, email: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 5001,
    });
    expect(fake.orderGroupBy).toHaveBeenCalledTimes(2);
    expect(fake.orderGroupBy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        by: ['userId'],
        where: { userId: { in: expect.any(Array) }, status: { not: 'CANCELLED' }, createdAt: { lte: NOW } },
      }),
    );
    expect(fake.orderGroupBy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        by: ['userId'],
        where: {
          userId: { in: expect.any(Array) },
          status: { not: 'CANCELLED' },
          createdAt: { gte: new Date('2025-12-17T12:00:00.000Z'), lte: NOW },
        },
      }),
    );
    expect(fake.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: { in: expect.any(Array) },
          status: { not: 'CANCELLED' },
          createdAt: { gte: new Date('2026-01-01T00:00:00.000Z'), lte: NOW },
        },
        take: 20_001,
      }),
    );

    expect(report.generatedAt).toBe(NOW.toISOString());
    expect(report.window).toEqual({
      days: 180,
      months: 6,
      fromIso: '2025-12-17T12:00:00.000Z',
      toIso: NOW.toISOString(),
      semantics: 'UTC [from, now] for activity window; calendar UTC months for cohorts',
    });
    expect(report.truncated).toBe(false);
    expect(report.cohortTruncated).toBe(false);

    expect(report.summary).toEqual({
      totalCustomers: 8,
      customersWithOrders: 7,
      newCustomersInWindow: 2,
      activeCustomers: 5,
      repeatCustomers: 5,
      repeatRateBps: 6250,
      totalRevenueVnd: '1170000000',
      windowRevenueVnd: '820000000',
      avgLifetimeValueVnd: '167142857',
      avgOrdersPerCustomer: 2.43,
      atRiskCount: 1,
      churnedCount: 2,
      winBackCustomers: 2,
    });

    expect(report.segmentCounts).toEqual({
      CHAMPIONS: 1,
      LOYAL: 1,
      NEW: 1,
      AT_RISK: 1,
      HIBERNATING: 1,
      PROMISING: 2,
      NO_ORDERS: 1,
    });
    expect(report.segments).toEqual([
      { segment: 'CHAMPIONS', count: 1, customerShareBps: 1250, revenueVnd: '500000000', revenueShareBps: 4274 },
      { segment: 'LOYAL', count: 1, customerShareBps: 1250, revenueVnd: '300000000', revenueShareBps: 2564 },
      { segment: 'NEW', count: 1, customerShareBps: 1250, revenueVnd: '50000000', revenueShareBps: 427 },
      { segment: 'AT_RISK', count: 1, customerShareBps: 1250, revenueVnd: '150000000', revenueShareBps: 1282 },
      { segment: 'HIBERNATING', count: 1, customerShareBps: 1250, revenueVnd: '100000000', revenueShareBps: 855 },
      { segment: 'PROMISING', count: 2, customerShareBps: 2500, revenueVnd: '70000000', revenueShareBps: 598 },
      { segment: 'NO_ORDERS', count: 1, customerShareBps: 1250, revenueVnd: '0', revenueShareBps: 0 },
    ]);

    expect(report.monthLabels).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
    expect(report.cohorts.map((cohort) => cohort.cohort)).toEqual(report.monthLabels);
    expect(report.cohorts.map((cohort) => cohort.size)).toEqual([0, 0, 1, 2, 1, 0]);
    expect(report.cohorts.map((cohort) => cohort.retention.length)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(report.cohorts[2].retention).toEqual([
      { monthOffset: 0, month: '2026-03', retained: 1, rateBps: 10000 },
      { monthOffset: 1, month: '2026-04', retained: 0, rateBps: 0 },
      { monthOffset: 2, month: '2026-05', retained: 0, rateBps: 0 },
      { monthOffset: 3, month: '2026-06', retained: 0, rateBps: 0 },
    ]);
    expect(report.cohorts[3].retention).toEqual([
      { monthOffset: 0, month: '2026-04', retained: 2, rateBps: 10000 },
      { monthOffset: 1, month: '2026-05', retained: 1, rateBps: 5000 },
      { monthOffset: 2, month: '2026-06', retained: 1, rateBps: 5000 },
    ]);
    expect(report.cohorts[4].retention).toEqual([
      { monthOffset: 0, month: '2026-05', retained: 1, rateBps: 10000 },
      { monthOffset: 1, month: '2026-06', retained: 1, rateBps: 10000 },
    ]);
    expect(report.cohorts[0].retention.every((cell) => cell.retained === 0 && cell.rateBps === 0)).toBe(true);

    expect(report.topCustomers.map((row) => row.customerId)).toEqual([
      'c1',
      'c2',
      'c4',
      'c5',
      'c8',
      'c3',
      'c6',
    ]);
    expect(report.topCustomers[0]).toEqual({
      customerId: 'c1',
      name: 'Nguyễn Văn A',
      maskedEmail: 'ng***@example.com',
      orderCount: 5,
      totalSpendVnd: '500000000',
      lastOrderAt: daysAgo(5).toISOString(),
      daysSinceLastOrder: 5,
      segment: 'CHAMPIONS',
      rfm: { r: 5, f: 4, m: 5 },
    });
    expect(report.topCustomers.map((row) => ({ id: row.customerId, rfm: row.rfm, segment: row.segment }))).toEqual([
      { id: 'c1', rfm: { r: 5, f: 4, m: 5 }, segment: 'CHAMPIONS' },
      { id: 'c2', rfm: { r: 3, f: 3, m: 4 }, segment: 'LOYAL' },
      { id: 'c4', rfm: { r: 2, f: 3, m: 3 }, segment: 'AT_RISK' },
      { id: 'c5', rfm: { r: 1, f: 2, m: 3 }, segment: 'HIBERNATING' },
      { id: 'c8', rfm: { r: 5, f: 2, m: 2 }, segment: 'PROMISING' },
      { id: 'c3', rfm: { r: 4, f: 1, m: 2 }, segment: 'NEW' },
      { id: 'c6', rfm: { r: 3, f: 1, m: 1 }, segment: 'PROMISING' },
    ]);

    expect(report.alerts).toEqual([
      {
        code: 'HIGH_AT_RISK_RATE',
        severity: 'WARNING',
        count: 2,
        valueBps: 2500,
        message: '2/8 khách hàng (25.0%) có nguy cơ rời bỏ hoặc đã quá 180 ngày chưa mua lại.',
      },
    ]);

    // Privacy: no raw email, phone or raw email property leaks anywhere.
    const serialized = JSON.stringify(report);
    for (const email of [
      'nguyenvana@example.com',
      'tranthib@example.com',
      'levanc@example.com',
      'phamthid@example.com',
      'hoangvane@example.com',
      'vuthif@example.com',
      'ab@example.com',
      'buithih@example.com',
    ]) {
      expect(serialized).not.toContain(email);
    }
    expect(Object.keys(report.topCustomers[0])).not.toContain('email');
    expect(report.definitions.rfm).toContain('BigInt');
    expect(report.definitions.cohort).toContain('20,000');
  });

  it('keeps exact BigInt sums above Number.MAX_SAFE_INTEGER', async () => {
    const huge = 9_007_199_254_740_993n;
    const fake = makeFakePrisma({
      users: [{ id: 'u1', name: 'Huge', email: 'huge@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER }],
      orders: [
        { userId: 'u1', amountVnd: huge, status: 'DELIVERED', createdAt: daysAgo(10) },
        { userId: 'u1', amountVnd: 2n, status: 'DELIVERED', createdAt: daysAgo(20) },
      ],
    });
    const service = new CustomerInsightsService(fake.prisma);
    const report = await service.insights(INSIGHTS_PARAMS());
    expect(report.summary.totalRevenueVnd).toBe('9007199254740995');
    expect(report.summary.windowRevenueVnd).toBe('9007199254740995');
    expect(report.summary.avgLifetimeValueVnd).toBe('9007199254740995');
    expect(report.topCustomers[0].totalSpendVnd).toBe('9007199254740995');
    expect(report.topCustomers[0].orderCount).toBe(2);
    expect(report.topCustomers[0].rfm).toEqual({ r: 5, f: 2, m: 5 });
  });

  it('zero-fills all segment keys and guards divide-by-zero on an empty universe', async () => {
    const fake = makeFakePrisma({});
    const service = new CustomerInsightsService(fake.prisma);
    const report = await service.insights(INSIGHTS_PARAMS());

    expect(fake.orderGroupBy).not.toHaveBeenCalled();
    expect(fake.orderFindMany).not.toHaveBeenCalled();
    expect(report.summary).toEqual({
      totalCustomers: 0,
      customersWithOrders: 0,
      newCustomersInWindow: 0,
      activeCustomers: 0,
      repeatCustomers: 0,
      repeatRateBps: 0,
      totalRevenueVnd: '0',
      windowRevenueVnd: '0',
      avgLifetimeValueVnd: '0',
      avgOrdersPerCustomer: 0,
      atRiskCount: 0,
      churnedCount: 0,
      winBackCustomers: 0,
    });
    expect(report.segmentCounts).toEqual({
      CHAMPIONS: 0,
      LOYAL: 0,
      NEW: 0,
      AT_RISK: 0,
      HIBERNATING: 0,
      PROMISING: 0,
      NO_ORDERS: 0,
    });
    expect(report.segments).toHaveLength(7);
    expect(
      report.segments.every(
        (row) => row.count === 0 && row.revenueVnd === '0' && row.customerShareBps === 0 && row.revenueShareBps === 0,
      ),
    ).toBe(true);
    expect(report.cohorts).toHaveLength(6);
    expect(report.cohorts.every((cohort) => cohort.size === 0 && cohort.retention.every((cell) => cell.retained === 0 && cell.rateBps === 0))).toBe(true);
    expect(report.cohorts.map((cohort) => cohort.retention.length)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(report.topCustomers).toEqual([]);
    expect(report.alerts).toEqual([]);
    expect(report.truncated).toBe(false);
  });

  it('scores a single positive spender as M=5', async () => {
    const fake = makeFakePrisma({
      users: [{ id: 'u1', name: 'Solo', email: 'solo@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER }],
      orders: [{ userId: 'u1', amountVnd: 100n, status: 'DELIVERED', createdAt: daysAgo(5) }],
    });
    const service = new CustomerInsightsService(fake.prisma);
    const report = await service.insights(INSIGHTS_PARAMS());
    expect(report.topCustomers[0].rfm).toEqual({ r: 5, f: 1, m: 5 });
    expect(report.topCustomers[0].segment).toBe('NEW');
    expect(report.segmentCounts.CHAMPIONS).toBe(0);
  });

  it('raises LOW_REPEAT_RATE and COHORT_DROP deterministically for a 3-month window', async () => {
    const mayOrder = new Date('2026-05-10T00:00:00.000Z');
    const users: FakeUser[] = Array.from({ length: 5 }, (_, index) => ({
      id: `u${index + 1}`,
      name: `Khách ${index + 1}`,
      email: `user${index + 1}@example.com`,
      role: 'CUSTOMER',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    }));
    const orders: FakeOrder[] = users.map((user) => ({
      userId: user.id,
      amountVnd: 10_000_000n,
      status: 'DELIVERED',
      createdAt: mayOrder,
    }));
    const fake = makeFakePrisma({ users, orders });
    const service = new CustomerInsightsService(fake.prisma);
    const params = parseInsightsQuery({ days: '180', months: '3', at: NOW.toISOString() }, NOW);
    const report = await service.insights(params);

    expect(report.monthLabels).toEqual(['2026-04', '2026-05', '2026-06']);
    expect(report.cohorts.map((cohort) => cohort.size)).toEqual([0, 5, 0]);
    expect(report.cohorts[1].retention).toEqual([
      { monthOffset: 0, month: '2026-05', retained: 5, rateBps: 10000 },
      { monthOffset: 1, month: '2026-06', retained: 0, rateBps: 0 },
    ]);
    expect(report.alerts.map((alert) => alert.code)).toEqual(['LOW_REPEAT_RATE', 'COHORT_DROP']);
    expect(report.alerts[0]).toMatchObject({ severity: 'WARNING', count: 5, valueBps: 0 });
    expect(report.alerts[1]).toMatchObject({ severity: 'WARNING', count: 5, valueBps: 0 });
    expect(report.alerts[1].message).toContain('2026-05');
    expect(report.summary.atRiskCount).toBe(0);
    expect(report.summary.winBackCustomers).toBe(0);
  });

  it('marks truncation when the customer universe cap or cohort order cap is reached', async () => {
    // 5001 CUSTOMER rows hit the 5000 universe cap.
    const users: FakeUser[] = Array.from({ length: 5001 }, (_, index) => ({
      id: `u${String(index).padStart(5, '0')}`,
      name: `User ${index}`,
      email: `u${index}@example.com`,
      role: 'CUSTOMER',
      createdAt: OLD_MEMBER,
    }));
    const fake = makeFakePrisma({ users });
    const service = new CustomerInsightsService(fake.prisma);
    const report = await service.insights(INSIGHTS_PARAMS());
    expect(report.truncated).toBe(true);
    expect(report.cohortTruncated).toBe(false);
    expect(report.summary.totalCustomers).toBe(5000);
    expect(report.segmentCounts.NO_ORDERS).toBe(5000);

    const list = await service.listCustomers(parseCustomerListQuery({ limit: '25' }), NOW);
    expect(list.meta.truncated).toBe(true);
    expect(list.meta.total).toBe(5000);
    expect(list.data).toHaveLength(25);

    // 20,001 cohort orders hit the 20,000 order cap.
    const cohortRows = Array.from({ length: 20_001 }, () => ({
      userId: 'u1',
      createdAt: new Date('2026-05-10T00:00:00.000Z'),
    }));
    const cappedPrisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'u1', name: 'One', email: 'one@example.com', createdAt: OLD_MEMBER },
        ]),
      },
      order: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([
            {
              userId: 'u1',
              _count: { _all: 1 },
              _sum: { amountVnd: 100n },
              _min: { createdAt: new Date('2026-05-10T00:00:00.000Z') },
              _max: { createdAt: new Date('2026-05-10T00:00:00.000Z') },
            },
          ])
          .mockResolvedValueOnce([
            { userId: 'u1', _count: { _all: 1 }, _sum: { amountVnd: 100n } },
          ]),
        findMany: jest.fn().mockResolvedValue(cohortRows),
      },
    } as unknown as PrismaService;
    const cappedService = new CustomerInsightsService(cappedPrisma);
    const cappedReport = await cappedService.insights(INSIGHTS_PARAMS());
    expect(cappedReport.cohortTruncated).toBe(true);
    expect(cappedReport.truncated).toBe(true);
  });

  it('breaks top-customer ties by orderCount, then name, then customerId', async () => {
    const fake = makeFakePrisma({
      users: [
        { id: 'u2', name: 'An', email: 'an@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
        { id: 'u1', name: 'Bình', email: 'binh@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
        { id: 'u3', name: 'An', email: 'an2@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
        { id: 'u4', name: 'Cường', email: 'cuong@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
      ],
      orders: [
        { userId: 'u2', amountVnd: 100n, status: 'DELIVERED', createdAt: daysAgo(5) },
        { userId: 'u1', amountVnd: 100n, status: 'DELIVERED', createdAt: daysAgo(5) },
        { userId: 'u3', amountVnd: 100n, status: 'DELIVERED', createdAt: daysAgo(5) },
        // u4 wins on orderCount at the same spend.
        { userId: 'u4', amountVnd: 50n, status: 'DELIVERED', createdAt: daysAgo(5) },
        { userId: 'u4', amountVnd: 50n, status: 'DELIVERED', createdAt: daysAgo(6) },
      ],
    });
    const service = new CustomerInsightsService(fake.prisma);
    const report = await service.insights(INSIGHTS_PARAMS());
    expect(report.topCustomers.map((row) => row.customerId)).toEqual(['u4', 'u2', 'u3', 'u1']);
  });
});

describe('CustomerInsightsService customer list', () => {
  it('returns masked, enriched, paginated rows from bounded aggregate queries', async () => {
    const fake = makeFakePrisma(fixtureDataset());
    const service = new CustomerInsightsService(fake.prisma);
    const response = await service.listCustomers(parseCustomerListQuery({}), NOW);

    expect(fake.orderGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['userId'],
        where: {
          userId: { in: expect.any(Array) },
          status: { not: 'CANCELLED' },
          createdAt: { lte: NOW },
        },
      }),
    );
    expect(fake.testDriveGroupBy).toHaveBeenCalledWith({
      by: ['userId'],
      where: { userId: { in: expect.any(Array) } },
      _count: { _all: true },
    });
    expect(fake.serviceGroupBy).toHaveBeenCalledTimes(1);
    expect(fake.reviewGroupBy).toHaveBeenCalledTimes(1);

    expect(response.meta).toEqual({ page: 1, limit: 25, total: 8, pages: 1, hasNext: false, truncated: false });
    expect(response.segments).toEqual([
      'CHAMPIONS',
      'LOYAL',
      'NEW',
      'AT_RISK',
      'HIBERNATING',
      'PROMISING',
      'NO_ORDERS',
    ]);
    expect(response.data.map((row) => row.customerId)).toEqual([
      'c1',
      'c2',
      'c4',
      'c5',
      'c8',
      'c3',
      'c6',
      'c7',
    ]);

    const c1 = response.data[0];
    expect(c1).toEqual({
      customerId: 'c1',
      name: 'Nguyễn Văn A',
      maskedEmail: 'ng***@example.com',
      memberSince: OLD_MEMBER.toISOString(),
      orderCount: 5,
      totalSpendVnd: '500000000',
      avgOrderValueVnd: '100000000',
      lastOrderAt: daysAgo(5).toISOString(),
      daysSinceLastOrder: 5,
      rfm: { r: 5, f: 4, m: 5 },
      segment: 'CHAMPIONS',
      testDriveCount: 2,
      serviceCount: 1,
      reviewCount: 1,
      riskFlags: [],
    });

    const byId = new Map(response.data.map((row) => [row.customerId, row]));
    expect(byId.get('c4')).toMatchObject({
      segment: 'AT_RISK',
      rfm: { r: 2, f: 3, m: 3 },
      riskFlags: ['AT_RISK', 'CHURNED'],
      testDriveCount: 1,
      serviceCount: 0,
      reviewCount: 0,
      avgOrderValueVnd: '50000000',
    });
    expect(byId.get('c5')).toMatchObject({
      segment: 'HIBERNATING',
      riskFlags: ['HIBERNATING', 'CHURNED'],
    });
    expect(byId.get('c7')).toMatchObject({
      orderCount: 0,
      totalSpendVnd: '0',
      avgOrderValueVnd: '0',
      lastOrderAt: null,
      daysSinceLastOrder: null,
      rfm: { r: 0, f: 0, m: 0 },
      segment: 'NO_ORDERS',
      testDriveCount: 1,
      riskFlags: ['NO_ORDERS'],
    });
    expect(byId.get('c8')).toMatchObject({ segment: 'PROMISING', riskFlags: [], reviewCount: 1 });
    const serialized = JSON.stringify(response);
    for (const email of [
      'nguyenvana@example.com',
      'tranthib@example.com',
      'levanc@example.com',
      'phamthid@example.com',
      'hoangvane@example.com',
      'vuthif@example.com',
      'ab@example.com',
      'buithih@example.com',
    ]) {
      expect(serialized).not.toContain(email);
    }
    expect(Object.keys(c1)).not.toContain('email');
  });

  it('paginates in memory with hasNext and empty out-of-range pages', async () => {
    const service = new CustomerInsightsService(makeFakePrisma(fixtureDataset()).prisma);

    const first = await service.listCustomers(parseCustomerListQuery({ page: '1', limit: '3' }), NOW);
    expect(first.data.map((row) => row.customerId)).toEqual(['c1', 'c2', 'c4']);
    expect(first.meta).toEqual({ page: 1, limit: 3, total: 8, pages: 3, hasNext: true, truncated: false });

    const last = await service.listCustomers(parseCustomerListQuery({ page: '3', limit: '3' }), NOW);
    expect(last.data.map((row) => row.customerId)).toEqual(['c6', 'c7']);
    expect(last.meta.hasNext).toBe(false);

    const beyond = await service.listCustomers(parseCustomerListQuery({ page: '9', limit: '3' }), NOW);
    expect(beyond.data).toEqual([]);
    expect(beyond.meta).toMatchObject({ page: 9, total: 8, pages: 3, hasNext: false });
  });

  it('filters by segment after computing rows and applies every sort deterministically', async () => {
    const service = new CustomerInsightsService(makeFakePrisma(fixtureDataset()).prisma);

    const promising = await service.listCustomers(parseCustomerListQuery({ segment: 'PROMISING' }), NOW);
    expect(promising.data.map((row) => row.customerId)).toEqual(['c8', 'c6']);
    expect(promising.meta.total).toBe(2);

    const noOrders = await service.listCustomers(parseCustomerListQuery({ segment: 'NO_ORDERS' }), NOW);
    expect(noOrders.data.map((row) => row.customerId)).toEqual(['c7']);

    const byRecency = await service.listCustomers(parseCustomerListQuery({ sort: 'recency' }), NOW);
    expect(byRecency.data.map((row) => row.customerId)).toEqual([
      'c1',
      'c8',
      'c3',
      'c2',
      'c6',
      'c4',
      'c5',
      'c7',
    ]);

    const byOrders = await service.listCustomers(parseCustomerListQuery({ sort: 'orders' }), NOW);
    expect(byOrders.data.map((row) => row.customerId)).toEqual([
      'c1',
      'c2',
      'c4',
      'c5',
      'c8',
      'c3',
      'c6',
      'c7',
    ]);

    const simple = makeFakePrisma({
      users: [
        { id: 'x', name: 'Bình', email: 'binh@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
        { id: 'y', name: 'An', email: 'an@example.com', role: 'CUSTOMER', createdAt: OLD_MEMBER },
      ],
      orders: [
        // x: one huge order; y: three smaller orders -> monetary orders x first, orders sort y first.
        { userId: 'x', amountVnd: 500_000_000n, status: 'DELIVERED', createdAt: daysAgo(5) },
        { userId: 'y', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(5) },
        { userId: 'y', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(10) },
        { userId: 'y', amountVnd: 50_000_000n, status: 'DELIVERED', createdAt: daysAgo(15) },
      ],
    });
    const simpleService = new CustomerInsightsService(simple.prisma);
    const monetary = await simpleService.listCustomers(parseCustomerListQuery({ sort: 'monetary' }), NOW);
    expect(monetary.data.map((row) => row.customerId)).toEqual(['x', 'y']);
    const ordersSort = await simpleService.listCustomers(parseCustomerListQuery({ sort: 'orders' }), NOW);
    expect(ordersSort.data.map((row) => row.customerId)).toEqual(['y', 'x']);
    const nameSort = await simpleService.listCustomers(parseCustomerListQuery({ sort: 'name' }), NOW);
    expect(nameSort.data.map((row) => row.customerId)).toEqual(['y', 'x']);
  });
});

describe('buildCustomerInsightsCsv', () => {
  it('emits sectioned aggregate CSV without customer rows or PII', async () => {
    const { report } = await runFixture();
    const csv = buildCustomerInsightsCsv(report);
    const lines = csv.split('\n');

    expect(lines[0]).toBe(CUSTOMER_INSIGHTS_CSV_HEADER);
    expect(lines[1]).toBe(
      'window,window,2025-12-17T12:00:00.000Z..2026-06-15T12:00:00.000Z,,,,,,,days=180;months=6;generated_at=2026-06-15T12:00:00.000Z;truncated=false;cohort_truncated=false',
    );
    expect(lines).toContain('summary,total_customers,Tổng khách hàng,8,,,,,,');
    expect(lines).toContain('summary,total_revenue,Tổng doanh thu,,1170000000,,,,,');
    expect(lines).toContain('summary,window_revenue,Doanh thu trong kỳ,,820000000,,,,,');
    expect(lines).toContain('summary,avg_lifetime_value,LTV trung bình,,167142857,,,,,');
    expect(lines).toContain('summary,repeat_customers,Khách quay lại,5,,6250,,,,repeat_rate_bps=6250');
    expect(lines).toContain(
      'segment,CHAMPIONS,Khách hàng vàng,1,500000000,1250,,,,revenue_share_bps=4274',
    );
    expect(lines).toContain('segment,NO_ORDERS,Chưa mua hàng,1,0,1250,,,,revenue_share_bps=0');
    expect(lines).toContain('cohort,2026-04,2026-05,1,,5000,1,2,1,cohort_size=2');
    expect(lines).toContain('alert,HIGH_AT_RISK_RATE,WARNING,2,,2500,,,,2/8 khách hàng (25.0%) có nguy cơ rời bỏ hoặc đã quá 180 ngày chưa mua lại.');

    const sectionCounts = lines.reduce<Record<string, number>>((acc, line) => {
      const section = line.split(',')[0];
      acc[section] = (acc[section] ?? 0) + 1;
      return acc;
    }, {});
    expect(sectionCounts.summary).toBe(12);
    expect(sectionCounts.segment).toBe(7);
    expect(sectionCounts.cohort).toBe(21);
    expect(sectionCounts.alert).toBe(1);

    expect(csv).not.toContain('@');
    expect(csv).not.toContain('Nguyễn Văn A');
    for (const line of lines) {
      const cells = splitCsvLine(line);
      expect(cells).toHaveLength(10);
      for (const cell of cells) expect(/^[=+\-@]/.test(cell)).toBe(false);
    }
  });

  it('quotes RFC-style cells and neutralizes formula injection', async () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+CMD')).toBe("'+CMD");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('\tlead')).toBe("'\tlead");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(1_000n)).toBe('1000');

    const { report } = await runFixture();
    const malicious: CustomerInsightsReport = {
      ...report,
      alerts: [
        {
          code: 'COHORT_DROP',
          severity: 'WARNING',
          count: 1,
          valueBps: 0,
          message: '=HYPERLINK("http://evil.test","click"), "quoted"',
        },
      ],
    };
    const csv = buildCustomerInsightsCsv(malicious);
    const alertLine = csv.split('\n').find((line) => line.startsWith('alert,'));
    expect(alertLine).toBeDefined();
    expect(alertLine).toContain('"\'=HYPERLINK(""http://evil.test"",""click""), ""quoted"""');
    const cells = splitCsvLine(alertLine ?? '');
    expect(cells).toHaveLength(10);
    expect(cells[9].startsWith("'=HYPERLINK")).toBe(true);
    for (const cell of cells) expect(/^[=+\-@]/.test(cell)).toBe(false);
  });
});

/** Minimal CSV row splitter for assertions (handles quotes and escaped quotes). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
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
