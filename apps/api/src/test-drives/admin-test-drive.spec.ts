import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';

import {
  AdminTestDriveController,
  parseAdminTestDriveConversionWindowDays,
  parseAdminTestDriveDays,
  parseAdminTestDriveDealerId,
  parseAdminTestDriveLimit,
  parseAdminTestDrivePage,
  parseAdminTestDriveStatus,
} from './admin-test-drive.controller';
import {
  ADMIN_TEST_DRIVE_COMPLETED_CAP,
  ADMIN_TEST_DRIVE_ORDER_CAP,
  AdminTestDriveService,
  buildAdminTestDriveOverview,
  buildTestDrivePerformanceCsv,
  csvCell,
  vietnamServiceDayStart,
  type AdminTestDriveCompletedRow,
  type AdminTestDriveOrderRow,
  type AdminTestDriveUpcomingRow,
  type BuildAdminTestDriveOverviewInput,
} from './admin-test-drive.service';

const NOW = new Date('2026-06-15T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const ADMIN_AUTH = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };

function completedRow(
  overrides: Partial<AdminTestDriveCompletedRow> & { id: string },
): AdminTestDriveCompletedRow {
  return {
    userId: 'u-1',
    dealerId: 'dealerA',
    modelSlug: 'm-1',
    slot: { date: new Date('2026-06-01T00:00:00.000Z') },
    ...overrides,
  };
}

function orderRow(overrides: Partial<AdminTestDriveOrderRow> & { id: string }): AdminTestDriveOrderRow {
  return {
    userId: 'u-1',
    dealerId: 'dealerA',
    amountVnd: 1000n,
    createdAt: new Date('2026-06-05T00:00:00.000Z'),
    status: 'DEPOSIT_PAID',
    ...overrides,
  };
}

function upcomingRow(
  overrides: Partial<AdminTestDriveUpcomingRow> & { id: string },
): AdminTestDriveUpcomingRow {
  return {
    dealerId: 'dealerA',
    modelSlug: 'm-1',
    status: 'CONFIRMED',
    deliveryMode: 'AT_DEALER',
    homeCity: null,
    createdAt: new Date('2026-06-10T01:00:00.000Z'),
    dealer: { name: 'Showroom A' },
    user: { name: 'Nguyen Van A' },
    slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
    ...overrides,
  };
}

function baseInput(overrides: Partial<BuildAdminTestDriveOverviewInput> = {}): BuildAdminTestDriveOverviewInput {
  return {
    now: NOW,
    days: 30,
    conversionWindowDays: 30,
    statusCounts: [],
    deliveryModeCounts: [],
    modelStatusCounts: [],
    dealerStatusCounts: [],
    upcomingDealerCounts: [],
    dealers: [],
    slotCapacityGroups: [],
    upcomingRows: [],
    upcoming7dCount: 0,
    todayCount: 0,
    futureConfirmedCount: 0,
    completedRows: [],
    completedTruncated: false,
    orders: [],
    ordersTruncated: false,
    ...overrides,
  };
}

describe('buildAdminTestDriveOverview pure aggregation', () => {
  it('zero-fills statuses and delivery modes and guards divide-by-zero on empty data', () => {
    const overview = buildAdminTestDriveOverview(baseInput());

    expect(overview.summary).toEqual({
      totalBookings: 0,
      byStatus: { CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0 },
      byDeliveryMode: { AT_DEALER: 0, AT_HOME: 0 },
      completionRateBps: 0,
      cancellationRateBps: 0,
      noShowCount: 0,
      noShowRateBps: 0,
      upcoming7dCount: 0,
      todayCount: 0,
      futureConfirmedCount: 0,
      slotCapacity: { capacity: 0, booked: 0, openCapacity: 0, utilizationBps: 0 },
      completedBookings: 0,
      convertedBookings: 0,
      conversionRateBps: 0,
      attributedOrders: 0,
      attributedGmvVnd: '0',
      attributedAvgOrderValueVnd: '0',
    });
    expect(overview.byDealer).toEqual([]);
    expect(overview.byModel).toEqual([]);
    expect(overview.upcoming).toEqual([]);
    expect(overview.alerts).toEqual([]);
    expect(overview.truncated).toEqual({ completedBookings: false, orders: false, upcoming: false });
    expect(overview.window).toEqual({
      from: new Date(NOW.getTime() - 30 * DAY).toISOString(),
      to: NOW.toISOString(),
      days: 30,
      basis: 'createdAt',
    });
    // 2026-06-15T10:00Z is 17:00 in Vietnam (UTC+7) -> service day 2026-06-15.
    expect(overview.capacityWindow).toEqual({
      from: '2026-06-15T00:00:00.000Z',
      toExclusive: '2026-07-15T00:00:00.000Z',
      days: 30,
      basis: 'slot.date',
    });
    expect(overview.definitions).toEqual(
      expect.objectContaining({
        window: expect.any(String),
        capacityWindow: expect.any(String),
        conversion: expect.any(String),
        attribution: expect.any(String),
        slotCapacity: expect.any(String),
        alerts: expect.any(String),
      }),
    );
  });

  it('resolves the Vietnam service day across the UTC date boundary', () => {
    // 2026-06-15T18:30Z is 01:30 on 2026-06-16 in Vietnam.
    expect(vietnamServiceDayStart(new Date('2026-06-15T18:30:00.000Z')).toISOString()).toBe(
      '2026-06-16T00:00:00.000Z',
    );
    expect(vietnamServiceDayStart(new Date('2026-06-15T16:59:59.000Z')).toISOString()).toBe(
      '2026-06-15T00:00:00.000Z',
    );
  });

  it('aggregates summary rates, delivery modes, dealer/model breakdowns and raw slot utilization', () => {
    const overview = buildAdminTestDriveOverview(
      baseInput({
        dealerId: 'dealerA',
        statusCounts: [
          { status: 'CONFIRMED', count: 2 },
          { status: 'COMPLETED', count: 6 },
          { status: 'CANCELLED', count: 2 },
        ],
        deliveryModeCounts: [
          { deliveryMode: 'AT_DEALER', count: 8 },
          { deliveryMode: 'AT_HOME', count: 2 },
        ],
        modelStatusCounts: [
          { modelSlug: 'm-1', status: 'COMPLETED', count: 4 },
          { modelSlug: 'm-1', status: 'CANCELLED', count: 1 },
          { modelSlug: 'm-2', status: 'CONFIRMED', count: 2 },
          { modelSlug: 'm-2', status: 'COMPLETED', count: 1 },
        ],
        dealerStatusCounts: [
          { dealerId: 'dealerA', status: 'CONFIRMED', count: 2 },
          { dealerId: 'dealerA', status: 'COMPLETED', count: 6 },
          { dealerId: 'dealerA', status: 'CANCELLED', count: 2 },
        ],
        upcomingDealerCounts: [{ dealerId: 'dealerA', count: 3 }],
        dealers: [{ id: 'dealerA', name: 'Showroom A', province: 'HCM' }],
        slotCapacityGroups: [
          { dealerId: 'dealerA', capacity: 10, booked: 8 },
          { dealerId: 'dealerB', capacity: 4, booked: 5 },
          { dealerId: 'dealerC', capacity: 0, booked: 0 },
        ],
        upcoming7dCount: 4,
        todayCount: 2,
        futureConfirmedCount: 5,
      }),
    );

    expect(overview.dealerId).toBe('dealerA');
    expect(overview.summary.totalBookings).toBe(10);
    expect(overview.summary.byStatus).toEqual({ CONFIRMED: 2, COMPLETED: 6, CANCELLED: 2, NO_SHOW: 0 });
    expect(overview.summary.byDeliveryMode).toEqual({ AT_DEALER: 8, AT_HOME: 2 });
    expect(overview.summary.completionRateBps).toBe(6000);
    expect(overview.summary.cancellationRateBps).toBe(2000);
    expect(overview.summary.noShowCount).toBe(0);
    expect(overview.summary.noShowRateBps).toBe(0);
    expect(overview.summary.upcoming7dCount).toBe(4);
    expect(overview.summary.todayCount).toBe(2);
    expect(overview.summary.futureConfirmedCount).toBe(5);
    // 8 + 5 = 13 booked over 14 capacity = 9285.71 bps -> 9286.
    expect(overview.summary.slotCapacity).toEqual({
      capacity: 14,
      booked: 13,
      openCapacity: 1,
      utilizationBps: 9286,
    });

    // dealerB has no window bookings but has capacity slots -> included; overbooked raw 12500.
    expect(overview.byDealer).toEqual([
      {
        dealerId: 'dealerA',
        dealerName: 'Showroom A',
        province: 'HCM',
        total: 10,
        confirmed: 2,
        completed: 6,
        cancelled: 2,
        noShow: 0,
        upcoming7d: 3,
        completedBookings: 0,
        convertedBookings: 0,
        conversionRateBps: 0,
        attributedGmvVnd: '0',
        slotCapacity: { capacity: 10, booked: 8, openCapacity: 2, utilizationBps: 8000 },
      },
      {
        dealerId: 'dealerB',
        dealerName: 'dealerB',
        province: '',
        total: 0,
        confirmed: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0,
        upcoming7d: 0,
        completedBookings: 0,
        convertedBookings: 0,
        conversionRateBps: 0,
        attributedGmvVnd: '0',
        slotCapacity: { capacity: 4, booked: 5, openCapacity: 0, utilizationBps: 12500 },
      },
      {
        dealerId: 'dealerC',
        dealerName: 'dealerC',
        province: '',
        total: 0,
        confirmed: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0,
        upcoming7d: 0,
        completedBookings: 0,
        convertedBookings: 0,
        conversionRateBps: 0,
        attributedGmvVnd: '0',
        slotCapacity: { capacity: 0, booked: 0, openCapacity: 0, utilizationBps: 0 },
      },
    ]);

    expect(overview.byModel).toEqual([
      {
        modelSlug: 'm-1',
        total: 5,
        confirmed: 0,
        completed: 4,
        cancelled: 1,
        noShow: 0,
        completedBookings: 0,
        convertedBookings: 0,
        conversionRateBps: 0,
        attributedGmvVnd: '0',
      },
      {
        modelSlug: 'm-2',
        total: 3,
        confirmed: 2,
        completed: 1,
        cancelled: 0,
        noShow: 0,
        completedBookings: 0,
        convertedBookings: 0,
        conversionRateBps: 0,
        attributedGmvVnd: '0',
      },
    ]);
  });

  it('attributes conversion with exact user/dealer/window boundaries and distinct non-cancelled orders', () => {
    const overview = buildAdminTestDriveOverview(
      baseInput({
        dealerStatusCounts: [
          { dealerId: 'dealerA', status: 'COMPLETED', count: 3 },
          { dealerId: 'dealerB', status: 'COMPLETED', count: 1 },
        ],
        modelStatusCounts: [
          { modelSlug: 'm-1', status: 'COMPLETED', count: 4 },
          { modelSlug: 'm-2', status: 'COMPLETED', count: 1 },
        ],
        dealers: [
          { id: 'dealerA', name: 'Showroom A', province: 'HCM' },
          { id: 'dealerB', name: 'Showroom B', province: 'HN' },
        ],
        completedRows: [
          completedRow({ id: 'b-1', userId: 'u-1', dealerId: 'dealerA', modelSlug: 'm-1' }),
          // Same user/dealer/date as b-1: order o-1 matches both bookings but is counted once.
          completedRow({ id: 'b-5', userId: 'u-1', dealerId: 'dealerA', modelSlug: 'm-1' }),
          completedRow({
            id: 'b-2',
            userId: 'u-2',
            dealerId: 'dealerA',
            modelSlug: 'm-2',
            slot: { date: new Date('2026-06-02T00:00:00.000Z') },
          }),
          completedRow({
            id: 'b-3',
            userId: 'u-3',
            dealerId: 'dealerB',
            modelSlug: 'm-1',
            slot: { date: new Date('2026-06-03T00:00:00.000Z') },
          }),
          completedRow({
            id: 'b-4',
            userId: 'u-4',
            dealerId: 'dealerA',
            modelSlug: 'm-1',
            slot: { date: new Date('2026-06-04T00:00:00.000Z') },
          }),
        ],
        orders: [
          // Inclusive window start boundary.
          orderRow({ id: 'o-1', userId: 'u-1', dealerId: 'dealerA', amountVnd: 1000n, createdAt: new Date('2026-06-01T00:00:00.000Z') }),
          // Exclusive window end boundary -> not attributed.
          orderRow({ id: 'o-2', userId: 'u-1', dealerId: 'dealerA', amountVnd: 999n, createdAt: new Date('2026-07-01T00:00:00.000Z') }),
          // Wrong dealer for u-1 -> not attributed to dealerA or dealerB bookings.
          orderRow({ id: 'o-3', userId: 'u-1', dealerId: 'dealerB', amountVnd: 500n, createdAt: new Date('2026-06-05T00:00:00.000Z') }),
          // Cancelled order never counts.
          orderRow({ id: 'o-4', userId: 'u-1', dealerId: 'dealerA', amountVnd: 700n, status: 'CANCELLED', createdAt: new Date('2026-06-06T00:00:00.000Z') }),
          orderRow({ id: 'o-5', userId: 'u-2', dealerId: 'dealerA', amountVnd: 2000n, createdAt: new Date('2026-06-10T00:00:00.000Z') }),
          orderRow({ id: 'o-6', userId: 'u-2', dealerId: 'dealerA', amountVnd: 3000n, createdAt: new Date('2026-06-11T00:00:00.000Z') }),
          orderRow({ id: 'o-7', userId: 'u-3', dealerId: 'dealerB', amountVnd: 4000n, createdAt: new Date('2026-06-04T00:00:00.000Z') }),
        ],
      }),
    );

    expect(overview.summary.completedBookings).toBe(5);
    expect(overview.summary.convertedBookings).toBe(4);
    expect(overview.summary.conversionRateBps).toBe(8000);
    expect(overview.summary.attributedOrders).toBe(4);
    expect(overview.summary.attributedGmvVnd).toBe('10000');
    expect(overview.summary.attributedAvgOrderValueVnd).toBe('2500');

    const dealerA = overview.byDealer.find((row) => row.dealerId === 'dealerA');
    const dealerB = overview.byDealer.find((row) => row.dealerId === 'dealerB');
    expect(dealerA).toEqual(
      expect.objectContaining({
        completedBookings: 4,
        convertedBookings: 3,
        conversionRateBps: 7500,
        attributedGmvVnd: '6000',
      }),
    );
    expect(dealerB).toEqual(
      expect.objectContaining({
        completedBookings: 1,
        convertedBookings: 1,
        conversionRateBps: 10000,
        attributedGmvVnd: '4000',
      }),
    );

    const model1 = overview.byModel.find((row) => row.modelSlug === 'm-1');
    const model2 = overview.byModel.find((row) => row.modelSlug === 'm-2');
    expect(model1).toEqual(
      expect.objectContaining({
        completedBookings: 4,
        convertedBookings: 3,
        conversionRateBps: 7500,
        attributedGmvVnd: '5000',
      }),
    );
    expect(model2).toEqual(
      expect.objectContaining({
        completedBookings: 1,
        convertedBookings: 1,
        conversionRateBps: 10000,
        attributedGmvVnd: '5000',
      }),
    );
  });

  it('uses a half-open conversion window tied to conversionWindowDays', () => {
    const overview = buildAdminTestDriveOverview(
      baseInput({
        conversionWindowDays: 7,
        completedRows: [
          completedRow({ id: 'b-1', slot: { date: new Date('2026-06-01T00:00:00.000Z') } }),
          completedRow({ id: 'b-2', userId: 'u-2', slot: { date: new Date('2026-06-01T00:00:00.000Z') } }),
        ],
        orders: [
          // Exactly start + 7 days -> excluded (half-open).
          orderRow({ id: 'o-1', userId: 'u-1', createdAt: new Date('2026-06-08T00:00:00.000Z'), amountVnd: 1000n }),
          // One second before end -> included.
          orderRow({ id: 'o-2', userId: 'u-2', createdAt: new Date('2026-06-07T23:59:59.000Z'), amountVnd: 2500n }),
        ],
      }),
    );

    expect(overview.conversionWindow).toEqual({
      days: 7,
      basis: 'Order.createdAt',
      interval: 'half-open [startOfServiceDay(slot.date), startOfServiceDay(slot.date) + conversionWindowDays * 24h)',
    });
    expect(overview.summary.completedBookings).toBe(2);
    expect(overview.summary.convertedBookings).toBe(1);
    expect(overview.summary.conversionRateBps).toBe(5000);
    expect(overview.summary.attributedOrders).toBe(1);
    expect(overview.summary.attributedGmvVnd).toBe('2500');
    expect(overview.summary.attributedAvgOrderValueVnd).toBe('2500');
  });

  it('raises HIGH_CANCELLATION only with at least 5 bookings and >= 30% cancellation', () => {
    const warning = buildAdminTestDriveOverview(
      baseInput({
        statusCounts: [
          { status: 'CONFIRMED', count: 4 },
          { status: 'CANCELLED', count: 3 },
        ],
      }),
    );
    expect(warning.alerts).toEqual([
      {
        code: 'HIGH_CANCELLATION',
        severity: 'WARNING',
        count: 3,
        valueBps: 4286,
        message: 'Tỷ lệ hủy lịch lái thử trong 30 ngày qua ở mức 42,86% (3/7 lịch).',
      },
    ]);

    // Below 5 bookings never alerts even at 100% cancellation.
    expect(
      buildAdminTestDriveOverview(baseInput({ statusCounts: [{ status: 'CANCELLED', count: 4 }] })).alerts,
    ).toEqual([]);
    // Exactly 30% at 10 bookings (>= 5) alerts.
    expect(
      buildAdminTestDriveOverview(
        baseInput({
          statusCounts: [
            { status: 'CONFIRMED', count: 7 },
            { status: 'CANCELLED', count: 3 },
          ],
        }),
      ).alerts.map((alert) => alert.code),
    ).toEqual(['HIGH_CANCELLATION']);
    // 29% does not alert.
    expect(
      buildAdminTestDriveOverview(
        baseInput({
          statusCounts: [
            { status: 'CONFIRMED', count: 71 },
            { status: 'CANCELLED', count: 29 },
          ],
        }),
      ).alerts,
    ).toEqual([]);
  });

  it('raises LOW_CONVERSION only with at least 5 analyzed completed bookings and < 10% conversion', () => {
    const completedRows = Array.from({ length: 5 }, (_, index) =>
      completedRow({ id: `b-${index}`, userId: `u-${index}` }),
    );
    const low = buildAdminTestDriveOverview(baseInput({ completedRows }));
    expect(low.alerts).toEqual([
      {
        code: 'LOW_CONVERSION',
        severity: 'WARNING',
        count: 5,
        valueBps: 0,
        message: 'Tỷ lệ chuyển đổi lái thử sang đơn hàng chỉ đạt 0% (0/5 lịch hoàn tất trong 30 ngày).',
      },
    ]);

    // 4 completed bookings -> no alert even at 0%.
    expect(buildAdminTestDriveOverview(baseInput({ completedRows: completedRows.slice(0, 4) })).alerts).toEqual([]);

    // 10 completed with 1 converted = 10% (1000 bps) -> not below threshold.
    const ten = Array.from({ length: 10 }, (_, index) =>
      completedRow({ id: `b-${index}`, userId: `u-${index}` }),
    );
    const boundary = buildAdminTestDriveOverview(
      baseInput({
        completedRows: ten,
        orders: [orderRow({ id: 'o-1', userId: 'u-0', createdAt: new Date('2026-06-05T00:00:00.000Z') })],
      }),
    );
    expect(boundary.summary.conversionRateBps).toBe(1000);
    expect(boundary.alerts).toEqual([]);
  });

  it('raises LOW_SLOT_UTILIZATION with WARNING below 15% and INFO below 30% when capacity exists', () => {
    const warning = buildAdminTestDriveOverview(
      baseInput({ slotCapacityGroups: [{ dealerId: 'dealerA', capacity: 10, booked: 1 }] }),
    );
    expect(warning.alerts).toEqual([
      {
        code: 'LOW_SLOT_UTILIZATION',
        severity: 'WARNING',
        count: 1,
        valueBps: 1000,
        message: 'Công suất khung giờ lái thử 30 ngày tới mới đạt 10% (1/10 lượt).',
      },
    ]);

    const info = buildAdminTestDriveOverview(
      baseInput({
        slotCapacityGroups: [
          { dealerId: 'dealerA', capacity: 10, booked: 2 },
          { dealerId: 'dealerB', capacity: 10, booked: 3 },
        ],
      }),
    );
    expect(info.alerts).toEqual([
      {
        code: 'LOW_SLOT_UTILIZATION',
        severity: 'INFO',
        count: 1,
        valueBps: 2500,
        message: 'Công suất khung giờ lái thử 30 ngày tới mới đạt 25% (5/20 lượt).',
      },
    ]);

    // Exactly 30% is not below threshold; zero capacity never alerts.
    const boundary = buildAdminTestDriveOverview(
      baseInput({
        slotCapacityGroups: [
          { dealerId: 'dealerA', capacity: 10, booked: 3 },
          { dealerId: 'dealerB', capacity: 0, booked: 0 },
        ],
      }),
    );
    expect(boundary.alerts).toEqual([]);
    expect(boundary.summary.slotCapacity.utilizationBps).toBe(3000);
  });

  it('orders upcoming agenda earliest first, maps safe fields only and caps at 50 with truncation', () => {
    const rows = Array.from({ length: 51 }, (_, index) =>
      upcomingRow({
        id: `up-${String(index).padStart(2, '0')}`,
        slot: { date: new Date('2026-06-17T00:00:00.000Z'), startTime: `08:${String(index % 60).padStart(2, '0')}` },
        homeCity: index === 0 ? 'Hà Nội' : null,
      }),
    ).reverse();
    // Earlier date + earlier time must sort before the bulk rows.
    rows.push(
      upcomingRow({
        id: 'up-earliest',
        slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
        deliveryMode: 'AT_HOME',
        homeCity: 'Đà Nẵng',
      }),
    );

    const overview = buildAdminTestDriveOverview(
      baseInput({
        upcomingRows: rows,
        upcoming7dCount: 52,
        upcomingDealerCounts: [{ dealerId: 'dealerA', count: 52 }],
      }),
    );

    expect(overview.upcoming).toHaveLength(50);
    expect(overview.truncated.upcoming).toBe(true);
    expect(overview.summary.upcoming7dCount).toBe(52);
    expect(overview.upcoming[0]).toEqual({
      id: 'up-earliest',
      dealerId: 'dealerA',
      dealerName: 'Showroom A',
      customerName: 'Nguyen Van A',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      deliveryMode: 'AT_HOME',
      deliveryCity: 'Đà Nẵng',
      slot: { date: '2026-06-16T00:00:00.000Z', startTime: '09:00' },
      createdAt: '2026-06-10T01:00:00.000Z',
    });
    expect(overview.upcoming[0]).not.toHaveProperty('customerEmail');
    expect(overview.upcoming[0]).not.toHaveProperty('homeAddress');
    expect(overview.upcoming[1].slot.startTime).toBe('08:00');
    expect(overview.upcoming[49].id).toBe('up-48');
  });

  it('surfaces completed/order truncation flags', () => {
    const overview = buildAdminTestDriveOverview(
      baseInput({ completedTruncated: true, ordersTruncated: true }),
    );
    expect(overview.truncated).toEqual({ completedBookings: true, orders: true, upcoming: false });
  });
});

describe('test-drive performance CSV', () => {
  it('escapes RFC-4180 cells and neutralizes spreadsheet formula prefixes', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-1+1')).toBe("'-1+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\t=1')).toBe("'\t=1");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(123n)).toBe('123');
  });

  it('emits sectioned summary/dealer/model/alert rows without raw formula cells', () => {
    const report = buildAdminTestDriveOverview(
      baseInput({
        statusCounts: [
          { status: 'COMPLETED', count: 5 },
          { status: 'CANCELLED', count: 3 },
        ],
        deliveryModeCounts: [
          { deliveryMode: 'AT_DEALER', count: 7 },
          { deliveryMode: 'AT_HOME', count: 1 },
        ],
        modelStatusCounts: [{ modelSlug: '=evil,model', status: 'COMPLETED', count: 5 }],
        dealerStatusCounts: [
          { dealerId: 'dealerA', status: 'COMPLETED', count: 5 },
          { dealerId: 'dealerA', status: 'CANCELLED', count: 3 },
        ],
        dealers: [{ id: 'dealerA', name: '=HYPERLINK("http://x","click")', province: 'HCM' }],
        completedRows: [completedRow({ id: 'b-1' })],
        orders: [orderRow({ id: 'o-1', amountVnd: 5000n, createdAt: new Date('2026-06-05T00:00:00.000Z') })],
        slotCapacityGroups: [{ dealerId: 'dealerA', capacity: 10, booked: 1 }],
      }),
    );
    const csv = buildTestDrivePerformanceCsv(report);
    const lines = csv.split('\n');

    expect(lines[0]).toBe('section,key,label,total,confirmed,completed,cancelled,rate_bps,gmv_vnd,extra');
    expect(csv).toContain('summary,bookings,');
    expect(csv).toContain('summary,delivery_AT_DEALER,AT_DEALER,7');
    expect(csv).toContain('summary,slot_capacity,');
    expect(csv).toContain('summary,conversion,');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""click"")"`);
    expect(csv).toContain('"\'=evil,model"');
    expect(csv).toContain('alert,HIGH_CANCELLATION,');
    expect(csv).toContain('section,key,label,total,confirmed,completed,cancelled,rate_bps,gmv_vnd,extra');
    expect(lines.some((line) => line.startsWith('dealer,dealerA,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('model,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('alert,LOW_SLOT_UTILIZATION,'))).toBe(true);
  });
});

describe('AdminTestDriveService queries', () => {
  function makeService() {
    const tx = {
      testDrive: { findUnique: jest.fn(), updateMany: jest.fn() },
    };
    const prisma = {
      testDrive: {
        groupBy: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
      },
      testDriveSlot: { groupBy: jest.fn() },
      order: { findMany: jest.fn() },
      dealer: { findMany: jest.fn() },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const notifications = { notify: jest.fn().mockResolvedValue(undefined) };
    const service = new AdminTestDriveService(
      prisma as unknown as PrismaService,
      audit as never,
      notifications as never,
    );
    return { service, prisma, tx, audit, notifications };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('computes the overview with bounded queries, UTC/Vietnam windows and attribution', async () => {
    const { service, prisma } = makeService();
    const completed = completedRow({
      id: 'b-1',
      userId: 'u-1',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      slot: { date: new Date('2026-06-01T00:00:00.000Z') },
    });
    const upcoming = upcomingRow({
      id: 'up-1',
      dealerId: 'dealer-1',
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
    });

    prisma.testDrive.groupBy.mockImplementation(async (args: { by: string[]; where?: { status?: string } }) => {
      const key = args.by.join(',');
      if (key === 'status') return [{ status: 'COMPLETED', _count: { _all: 1 } }];
      if (key === 'deliveryMode') return [{ deliveryMode: 'AT_DEALER', _count: { _all: 1 } }];
      if (key === 'modelSlug,status') return [{ modelSlug: 'm-1', status: 'COMPLETED', _count: { _all: 1 } }];
      if (key === 'dealerId,status') return [{ dealerId: 'dealer-1', status: 'COMPLETED', _count: { _all: 1 } }];
      return [{ dealerId: 'dealer-1', _count: { _all: 2 } }];
    });
    prisma.testDrive.count.mockImplementation(async (args: { where?: { status?: unknown; slot?: { date?: { lt?: Date } } } }) => {
      if (args.where?.status === 'CONFIRMED' && args.where.slot?.date?.lt) return 5;
      if (args.where?.status === 'CONFIRMED') return 7;
      return 3;
    });
    prisma.testDrive.findMany.mockImplementation(async (args: { where?: { status?: string } }) =>
      args.where?.status === 'COMPLETED' ? [completed] : [upcoming],
    );
    prisma.testDriveSlot.groupBy.mockResolvedValue([
      { dealerId: 'dealer-1', _sum: { capacity: 10, booked: 4 } },
    ]);
    prisma.order.findMany.mockResolvedValue([
      {
        id: 'o-1',
        userId: 'u-1',
        dealerId: 'dealer-1',
        amountVnd: 5000n,
        createdAt: new Date('2026-06-05T00:00:00.000Z'),
        status: 'DEPOSIT_PAID',
      },
    ]);
    prisma.dealer.findMany.mockResolvedValue([{ id: 'dealer-1', name: 'Showroom 1', province: 'HCM' }]);

    const overview = await service.overview({ days: 30, dealerId: 'dealer-1', conversionWindowDays: 30 });

    const windowFrom = new Date(NOW.getTime() - 30 * DAY);
    const groupCalls = prisma.testDrive.groupBy.mock.calls.map(
      ([args]) => args as { by: string[]; where: Record<string, unknown> },
    );
    expect(groupCalls.find((args) => args.by.join(',') === 'status')?.where).toEqual({
      dealerId: 'dealer-1',
      createdAt: { gte: windowFrom, lte: NOW },
    });
    expect(groupCalls.find((args) => args.by.join(',') === 'deliveryMode')?.where).toEqual({
      dealerId: 'dealer-1',
      createdAt: { gte: windowFrom, lte: NOW },
    });
    expect(groupCalls.filter((args) => args.by.join(',') === 'dealerId')[0]?.where).toEqual({
      dealerId: 'dealer-1',
      status: 'CONFIRMED',
      slot: {
        date: {
          gte: new Date('2026-06-15T00:00:00.000Z'),
          lt: new Date('2026-06-22T00:00:00.000Z'),
        },
      },
    });

    expect(prisma.testDriveSlot.groupBy).toHaveBeenCalledWith({
      by: ['dealerId'],
      where: {
        dealerId: 'dealer-1',
        date: {
          gte: new Date('2026-06-15T00:00:00.000Z'),
          lt: new Date('2026-07-15T00:00:00.000Z'),
        },
      },
      _sum: { capacity: true, booked: true },
    });

    const countCalls = prisma.testDrive.count.mock.calls.map(([args]) => args as { where: Record<string, unknown> });
    expect(countCalls).toContainEqual({
      where: {
        dealerId: 'dealer-1',
        status: 'CONFIRMED',
        slot: {
          date: {
            gte: new Date('2026-06-15T00:00:00.000Z'),
            lt: new Date('2026-06-22T00:00:00.000Z'),
          },
        },
      },
    });
    expect(countCalls).toContainEqual({
      where: {
        dealerId: 'dealer-1',
        status: 'CONFIRMED',
        slot: { date: { gte: new Date('2026-06-15T00:00:00.000Z') } },
      },
    });
    expect(countCalls).toContainEqual({
      where: {
        dealerId: 'dealer-1',
        slot: {
          date: {
            gte: new Date('2026-06-15T00:00:00.000Z'),
            lt: new Date('2026-06-16T00:00:00.000Z'),
          },
        },
      },
    });

    const findManyCalls = prisma.testDrive.findMany.mock.calls.map(
      ([args]) => args as { where: Record<string, unknown>; orderBy: unknown; take: number; select: Record<string, unknown> },
    );
    expect(findManyCalls).toHaveLength(2);
    expect(findManyCalls[0]).toEqual(
      expect.objectContaining({
        where: {
          dealerId: 'dealer-1',
          status: 'CONFIRMED',
          slot: {
            date: {
              gte: new Date('2026-06-15T00:00:00.000Z'),
              lt: new Date('2026-06-22T00:00:00.000Z'),
            },
          },
        },
        orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }, { id: 'asc' }],
        take: 51,
      }),
    );
    expect(findManyCalls[0].select.user).toEqual({ select: { name: true } });
    expect(findManyCalls[0].select).not.toHaveProperty('homeAddress');
    expect(findManyCalls[1]).toEqual(
      expect.objectContaining({
        where: {
          dealerId: 'dealer-1',
          status: 'COMPLETED',
          createdAt: { gte: windowFrom, lte: NOW },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ADMIN_TEST_DRIVE_COMPLETED_CAP + 1,
      }),
    );

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: { in: ['u-1'] },
          dealerId: { in: ['dealer-1'] },
          status: { not: 'CANCELLED' },
          createdAt: {
            gte: new Date('2026-06-01T00:00:00.000Z'),
            lt: new Date('2026-07-01T00:00:00.000Z'),
          },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ADMIN_TEST_DRIVE_ORDER_CAP + 1,
      }),
    );
    expect(prisma.dealer.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['dealer-1'] } },
      select: { id: true, name: true, province: true },
    });

    expect(overview.summary).toEqual({
      totalBookings: 1,
      byStatus: { CONFIRMED: 0, COMPLETED: 1, CANCELLED: 0, NO_SHOW: 0 },
      byDeliveryMode: { AT_DEALER: 1, AT_HOME: 0 },
      completionRateBps: 10000,
      cancellationRateBps: 0,
      noShowCount: 0,
      noShowRateBps: 0,
      upcoming7dCount: 5,
      todayCount: 3,
      futureConfirmedCount: 7,
      slotCapacity: { capacity: 10, booked: 4, openCapacity: 6, utilizationBps: 4000 },
      completedBookings: 1,
      convertedBookings: 1,
      conversionRateBps: 10000,
      attributedOrders: 1,
      attributedGmvVnd: '5000',
      attributedAvgOrderValueVnd: '5000',
    });
    expect(overview.upcoming).toEqual([expect.objectContaining({ id: 'up-1' })]);
  });

  it('omits dealer scoping when dealerId is absent and skips lookups with no data', async () => {
    const { service, prisma } = makeService();
    prisma.testDrive.groupBy.mockResolvedValue([]);
    prisma.testDrive.count.mockResolvedValue(0);
    prisma.testDrive.findMany.mockResolvedValue([]);
    prisma.testDriveSlot.groupBy.mockResolvedValue([]);

    const overview = await service.overview({ days: 7, conversionWindowDays: 14 });

    const statusArgs = prisma.testDrive.groupBy.mock.calls
      .map(([args]) => args as { by: string[]; where: Record<string, unknown> })
      .find((args) => args.by.join(',') === 'status');
    expect(statusArgs?.where).toEqual({
      createdAt: { gte: new Date(NOW.getTime() - 7 * DAY), lte: NOW },
    });
    expect(statusArgs?.where).not.toHaveProperty('dealerId');
    expect(prisma.testDriveSlot.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          date: {
            gte: new Date('2026-06-15T00:00:00.000Z'),
            lt: new Date('2026-06-22T00:00:00.000Z'),
          },
        },
      }),
    );
    expect(prisma.order.findMany).not.toHaveBeenCalled();
    expect(prisma.dealer.findMany).not.toHaveBeenCalled();
    expect(overview.dealerId).toBeNull();
    expect(overview.conversionWindowDays).toBe(14);
  });

  it('caps completed bookings and orders, slicing to bounds and flagging truncation', async () => {
    const { service, prisma } = makeService();
    const completed = Array.from({ length: ADMIN_TEST_DRIVE_COMPLETED_CAP + 1 }, (_, index) =>
      completedRow({
        id: `b-${index}`,
        userId: `u-${index}`,
        dealerId: 'dealer-1',
        slot: { date: new Date('2026-06-01T00:00:00.000Z') },
      }),
    );
    const orders = Array.from({ length: ADMIN_TEST_DRIVE_ORDER_CAP + 1 }, (_, index) =>
      orderRow({ id: `o-${index}`, userId: 'unmatched-user', dealerId: 'dealer-1' }),
    );
    prisma.testDrive.groupBy.mockResolvedValue([]);
    prisma.testDrive.count.mockResolvedValue(0);
    prisma.testDrive.findMany.mockImplementation(async (args: { where?: { status?: string } }) =>
      args.where?.status === 'COMPLETED' ? completed : [],
    );
    prisma.testDriveSlot.groupBy.mockResolvedValue([]);
    prisma.order.findMany.mockResolvedValue(orders);
    prisma.dealer.findMany.mockResolvedValue([{ id: 'dealer-1', name: 'Showroom 1', province: 'HCM' }]);

    const overview = await service.overview({ days: 30, conversionWindowDays: 30 });

    expect(overview.summary.completedBookings).toBe(ADMIN_TEST_DRIVE_COMPLETED_CAP);
    expect(overview.truncated).toEqual({ completedBookings: true, orders: true, upcoming: false });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ADMIN_TEST_DRIVE_ORDER_CAP + 1 }),
    );
  });

  it('lists bookings with filters, deterministic ordering, pagination meta and safe fields', async () => {
    const { service, prisma } = makeService();
    const baseRow = {
      id: 'bk-1',
      userId: 'u-1',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      deliveryMode: 'AT_HOME',
      homeCity: 'Hà Nội',
      createdAt: new Date('2026-06-10T01:00:00.000Z'),
      dealer: { name: 'Showroom 1' },
      user: { name: 'Tran Thi B' },
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
    };
    prisma.testDrive.findMany.mockResolvedValue([baseRow, { ...baseRow, id: 'bk-2' }]);
    prisma.testDrive.count.mockResolvedValue(12);

    const result = await service.listBookings({
      status: 'CONFIRMED',
      dealerId: 'dealer-1',
      page: 2,
      limit: 5,
    });

    expect(prisma.testDrive.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'CONFIRMED', dealerId: 'dealer-1' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 5,
        take: 5,
      }),
    );
    const select = prisma.testDrive.findMany.mock.calls[0][0].select as Record<string, unknown>;
    expect(select.user).toEqual({ select: { name: true } });
    expect(select).not.toHaveProperty('homeAddress');
    expect(select).not.toHaveProperty('homeWard');
    expect(select).not.toHaveProperty('homeDistrict');
    expect(select.homeCity).toBe(true);
    expect(prisma.testDrive.count).toHaveBeenCalledWith({
      where: { status: 'CONFIRMED', dealerId: 'dealer-1' },
    });
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 12, pages: 3, hasNext: true });
    expect(result.data[0]).toEqual({
      id: 'bk-1',
      userId: 'u-1',
      customerName: 'Tran Thi B',
      dealerId: 'dealer-1',
      dealerName: 'Showroom 1',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      deliveryMode: 'AT_HOME',
      deliveryCity: 'Hà Nội',
      slot: { date: '2026-06-16T00:00:00.000Z', startTime: '09:00' },
      createdAt: '2026-06-10T01:00:00.000Z',
      allowedActions: ['complete', 'noShow'],
    });
    expect(result.data[0]).not.toHaveProperty('customerEmail');
    expect(result.data[0]).not.toHaveProperty('homeAddress');
  });

  it('completes a CONFIRMED booking atomically with audit + notification in the same transaction', async () => {
    const { service, tx, audit, notifications } = makeService();
    tx.testDrive.findUnique.mockResolvedValue({
      id: 'bk-1',
      userId: 'u-1',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      dealer: { name: 'Showroom 1' },
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
    });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.complete('admin-1', 'bk-1');

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({
      where: { id: 'bk-1', status: 'CONFIRMED' },
      data: { status: 'COMPLETED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'TEST_DRIVE_COMPLETED',
        resource: 'TestDrive',
        resourceId: 'bk-1',
        meta: expect.objectContaining({ from: 'CONFIRMED', to: 'COMPLETED', dealerId: 'dealer-1' }),
      }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      'u-1',
      'TEST_DRIVE_COMPLETED',
      expect.any(String),
      expect.stringContaining('hoàn tất'),
      '/me?tab=testdrives',
      tx,
    );
    expect(result).toEqual({
      id: 'bk-1',
      status: 'COMPLETED',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      slot: { date: '2026-06-16T00:00:00.000Z', startTime: '09:00' },
    });
  });

  it('marks NO_SHOW atomically with distinct audit action and notification', async () => {
    const { service, tx, audit, notifications } = makeService();
    tx.testDrive.findUnique.mockResolvedValue({
      id: 'bk-2',
      userId: 'u-2',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      dealer: { name: 'Showroom 1' },
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '10:00' },
    });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.markNoShow('admin-1', 'bk-2');

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({
      where: { id: 'bk-2', status: 'CONFIRMED' },
      data: { status: 'NO_SHOW' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'TEST_DRIVE_NO_SHOW',
        resourceId: 'bk-2',
        meta: expect.objectContaining({ to: 'NO_SHOW' }),
      }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      'u-2',
      'TEST_DRIVE_NO_SHOW',
      expect.any(String),
      expect.stringContaining('vắng mặt'),
      '/me?tab=testdrives',
      tx,
    );
    expect(result.status).toBe('NO_SHOW');
  });

  it('rejects missing bookings with 404 and illegal or raced transitions with 409 before side effects', async () => {
    const { service, tx, audit, notifications } = makeService();
    tx.testDrive.findUnique.mockResolvedValueOnce(null);
    await expect(service.complete('admin-1', 'missing')).rejects.toThrow(NotFoundException);

    tx.testDrive.findUnique.mockResolvedValueOnce({
      id: 'bk-3',
      userId: 'u-3',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      status: 'CANCELLED',
      dealer: { name: 'Showroom 1' },
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '11:00' },
    });
    await expect(service.complete('admin-1', 'bk-3')).rejects.toThrow(ConflictException);

    tx.testDrive.findUnique.mockResolvedValueOnce({
      id: 'bk-4',
      userId: 'u-4',
      dealerId: 'dealer-1',
      modelSlug: 'm-1',
      status: 'CONFIRMED',
      dealer: { name: 'Showroom 1' },
      slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '12:00' },
    });
    tx.testDrive.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.markNoShow('admin-1', 'bk-4')).rejects.toThrow(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('raises HIGH_NO_SHOW only with at least 5 bookings and >= 20% no-show', () => {
    const statusCounts = [
      { status: 'COMPLETED', count: 3 },
      { status: 'NO_SHOW', count: 2 },
    ];
    const withAlert = buildAdminTestDriveOverview(baseInput({ statusCounts }));
    expect(withAlert.summary.byStatus).toMatchObject({ COMPLETED: 3, NO_SHOW: 2 });
    expect(withAlert.summary.noShowCount).toBe(2);
    expect(withAlert.summary.noShowRateBps).toBe(4000);
    expect(withAlert.alerts).toEqual([
      {
        code: 'HIGH_NO_SHOW',
        severity: 'WARNING',
        count: 2,
        valueBps: 4000,
        message: expect.stringContaining('vắng mặt'),
      },
    ]);

    const underThreshold = buildAdminTestDriveOverview(
      baseInput({ statusCounts: [{ status: 'COMPLETED', count: 5 }, { status: 'NO_SHOW', count: 1 }] }),
    );
    expect(underThreshold.summary.noShowRateBps).toBe(1667);
    expect(underThreshold.alerts).toEqual([]);
  });

  it('returns empty page meta without hasNext when there are no bookings', async () => {
    const { service, prisma } = makeService();
    prisma.testDrive.findMany.mockResolvedValue([]);
    prisma.testDrive.count.mockResolvedValue(0);

    const result = await service.listBookings({ page: 1, limit: 25 });

    expect(prisma.testDrive.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {}, skip: 0, take: 25 }),
    );
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 25, total: 0, pages: 0, hasNext: false },
    });
  });
});

describe('AdminTestDriveController auth, validation and forwarding', () => {
  function makeController() {
    const report = buildAdminTestDriveOverview(baseInput());
    const service = {
      overview: jest.fn().mockResolvedValue(report),
      listBookings: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      complete: jest.fn().mockResolvedValue({ id: 'bk-1', status: 'COMPLETED' }),
      markNoShow: jest.fn().mockResolvedValue({ id: 'bk-2', status: 'NO_SHOW' }),
    };
    const controller = new AdminTestDriveController(service as unknown as AdminTestDriveService);
    return { controller, service, report };
  }

  it('is guarded by AuthGuard at the controller level so unauthenticated requests fail with 401 first', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, AdminTestDriveController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])(
    'rejects %s with 403 on every endpoint before validation or service calls',
    async (role) => {
      const { controller, service } = makeController();
      const user = { sub: 'u-1', email: 'u@example.vn', role };

      expect(() => controller.overview(user)).toThrow(ForbiddenException);
      expect(() => controller.overview(user, 'not-a-day', 'x'.repeat(100), '999')).toThrow(ForbiddenException);
      expect(() => controller.bookings(user)).toThrow(ForbiddenException);
      expect(() => controller.bookings(user, 'BAD', 'x'.repeat(100), '-1', '999')).toThrow(ForbiddenException);
      expect(() => controller.complete(user, 'bk-1')).toThrow(ForbiddenException);
      expect(() => controller.noShow(user, 'bk-2')).toThrow(ForbiddenException);
      await expect(
        controller.performanceCsv(user, 'not-a-day', 'x'.repeat(100), '999'),
      ).rejects.toThrow(ForbiddenException);

      expect(service.overview).not.toHaveBeenCalled();
      expect(service.listBookings).not.toHaveBeenCalled();
      expect(service.complete).not.toHaveBeenCalled();
      expect(service.markNoShow).not.toHaveBeenCalled();
    },
  );

  it('fails closed with 403 when the user object is missing or has no admin role', async () => {
    const { controller, service } = makeController();
    expect(() => controller.overview(undefined as never)).toThrow(ForbiddenException);
    expect(() => controller.bookings(null as never)).toThrow(ForbiddenException);
    await expect(controller.performanceCsv({ role: undefined } as never)).rejects.toThrow(ForbiddenException);
    expect(() => controller.overview({ role: 'admin' } as never)).toThrow(ForbiddenException);
    expect(() => controller.complete(null as never, 'bk-1')).toThrow(ForbiddenException);
    expect(() => controller.noShow({ role: 'admin' } as never, 'bk-2')).toThrow(ForbiddenException);
    expect(service.overview).not.toHaveBeenCalled();
    expect(service.listBookings).not.toHaveBeenCalled();
  });

  it('forwards complete/no-show transitions with the authenticated admin actor', async () => {
    const { controller, service } = makeController();
    await controller.complete(ADMIN_AUTH, 'bk-1');
    await controller.noShow(ADMIN_AUTH, 'bk-2');
    expect(service.complete).toHaveBeenCalledWith('admin-1', 'bk-1');
    expect(service.markNoShow).toHaveBeenCalledWith('admin-1', 'bk-2');
  });

  it('forwards parsed overview query for ADMIN, trimming dealerId', async () => {
    const { controller, service } = makeController();

    await controller.overview({ role: 'ADMIN' }, '7', '  dealer-1  ', '14');

    expect(service.overview).toHaveBeenCalledWith({
      days: 7,
      dealerId: 'dealer-1',
      conversionWindowDays: 14,
    });
  });

  it('defaults overview params to days=30, conversionWindowDays=30 and omits blank dealerId', async () => {
    const { controller, service } = makeController();

    await controller.overview({ role: 'ADMIN' });

    expect(service.overview).toHaveBeenCalledWith({
      days: 30,
      dealerId: undefined,
      conversionWindowDays: 30,
    });
  });

  it('forwards parsed booking list query for ADMIN with defaults', async () => {
    const { controller, service } = makeController();

    await controller.bookings({ role: 'ADMIN' }, 'CONFIRMED', ' dealer-1 ', '2', '10');
    expect(service.listBookings).toHaveBeenLastCalledWith({
      status: 'CONFIRMED',
      dealerId: 'dealer-1',
      page: 2,
      limit: 10,
    });

    await controller.bookings({ role: 'ADMIN' });
    expect(service.listBookings).toHaveBeenLastCalledWith({
      status: undefined,
      dealerId: undefined,
      page: 1,
      limit: 25,
    });
  });

  it('streams the sectioned CSV using the same parsed overview query', async () => {
    const { controller, service, report } = makeController();

    const csv = await controller.performanceCsv({ role: 'ADMIN' }, '90', ' dealer-1 ', '60');

    expect(service.overview).toHaveBeenCalledWith({
      days: 90,
      dealerId: 'dealer-1',
      conversionWindowDays: 60,
    });
    expect(csv).toBe(`\uFEFF${buildTestDrivePerformanceCsv(report)}`);
    expect(csv.replace(/^\uFEFF/, '').split('\n')[0]).toBe(
      'section,key,label,total,confirmed,completed,cancelled,rate_bps,gmv_vnd,extra',
    );
  });

  it('rejects invalid query parameters with 400 before calling the service', async () => {
    const { controller, service } = makeController();
    const admin = { role: 'ADMIN' };

    for (const badDays of ['0', '181', '-1', '1.5', 'abc', ['30'] as unknown as string]) {
      expect(() => controller.overview(admin, badDays)).toThrow(BadRequestException);
    }
    for (const badWindow of ['0', '91', '-1', '1.5', 'abc', ['30'] as unknown as string]) {
      expect(() => controller.overview(admin, '30', undefined, badWindow)).toThrow(BadRequestException);
      await expect(controller.performanceCsv(admin, '30', undefined, badWindow)).rejects.toThrow(
        BadRequestException,
      );
    }
    expect(() => controller.overview(admin, '30', 'x'.repeat(65))).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, 'UNKNOWN')).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, 'confirmed')).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, undefined, 'x'.repeat(65))).toThrow(BadRequestException);
    for (const badPage of ['0', '-2', 'abc', '1.5', '1000001']) {
      expect(() => controller.bookings(admin, undefined, undefined, badPage)).toThrow(BadRequestException);
    }
    for (const badLimit of ['0', '101', 'abc', '2.5']) {
      expect(() => controller.bookings(admin, undefined, undefined, '1', badLimit)).toThrow(BadRequestException);
    }
    await expect(controller.performanceCsv(admin, '0')).rejects.toThrow(BadRequestException);
    await expect(controller.performanceCsv(admin, '30', 'x'.repeat(65))).rejects.toThrow(BadRequestException);

    expect(service.overview).not.toHaveBeenCalled();
    expect(service.listBookings).not.toHaveBeenCalled();
  });

  it('parses valid days/conversionWindowDays/dealerId/status/page/limit boundaries', () => {
    expect(parseAdminTestDriveDays(undefined)).toBe(30);
    expect(parseAdminTestDriveDays('')).toBe(30);
    expect(parseAdminTestDriveDays(' 30 ')).toBe(30);
    expect(parseAdminTestDriveDays('1')).toBe(1);
    expect(parseAdminTestDriveDays('180')).toBe(180);

    expect(parseAdminTestDriveConversionWindowDays(undefined)).toBe(30);
    expect(parseAdminTestDriveConversionWindowDays('')).toBe(30);
    expect(parseAdminTestDriveConversionWindowDays(' 30 ')).toBe(30);
    expect(parseAdminTestDriveConversionWindowDays('1')).toBe(1);
    expect(parseAdminTestDriveConversionWindowDays('90')).toBe(90);

    expect(parseAdminTestDriveDealerId(undefined)).toBeUndefined();
    expect(parseAdminTestDriveDealerId('   ')).toBeUndefined();
    expect(parseAdminTestDriveDealerId('  dealer-1 ')).toBe('dealer-1');
    expect(parseAdminTestDriveDealerId('x'.repeat(64))).toBe('x'.repeat(64));

    expect(parseAdminTestDriveStatus(undefined)).toBeUndefined();
    expect(parseAdminTestDriveStatus('')).toBeUndefined();
    expect(parseAdminTestDriveStatus(' COMPLETED ')).toBe('COMPLETED');
    for (const status of ['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) {
      expect(parseAdminTestDriveStatus(status)).toBe(status);
    }

    expect(parseAdminTestDrivePage(undefined)).toBe(1);
    expect(parseAdminTestDrivePage(' 7 ')).toBe(7);
    expect(parseAdminTestDrivePage('1000000')).toBe(1000000);
    expect(parseAdminTestDriveLimit(undefined)).toBe(25);
    expect(parseAdminTestDriveLimit('1')).toBe(1);
    expect(parseAdminTestDriveLimit('100')).toBe(100);
  });
});
