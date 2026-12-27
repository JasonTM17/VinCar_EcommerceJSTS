import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';

import {
  AdminServiceOpsController,
  parseServiceOpsDays,
  parseServiceOpsDealerId,
  parseServiceOpsLimit,
  parseServiceOpsPage,
  parseServiceOpsStatus,
} from './admin-service-ops.controller';
import {
  AdminServiceOpsService,
  allowedServiceActions,
  buildServiceOpsOverview,
  type BuildServiceOpsOverviewInput,
  type ServiceOpsAppointmentRow,
} from './admin-service-ops.service';
import { SERVICE_BOOKING_ERRORS, ServiceBookingService, type AuthUser } from './service-booking.service';

const NOW = new Date('2026-06-15T10:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ADMIN_AUTH: AuthUser = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };

function row(overrides: Partial<ServiceOpsAppointmentRow> & { id: string }): ServiceOpsAppointmentRow {
  return {
    dealerId: 'dealerA',
    vehiclePlate: '30A-123.45',
    modelSlug: 'lv-5-suv',
    serviceType: 'MAINTENANCE',
    status: 'BOOKED',
    scheduledAt: new Date(NOW.getTime() - 60 * MINUTE),
    dealer: { name: 'Showroom A' },
    user: { name: 'Nguyen Van A' },
    slot: { date: new Date('2026-06-15T00:00:00.000Z'), startTime: '09:00' },
    ...overrides,
  };
}

function baseInput(overrides: Partial<BuildServiceOpsOverviewInput> = {}): BuildServiceOpsOverviewInput {
  return {
    now: NOW,
    days: 30,
    statusCounts: [],
    typeCounts: [],
    modelCounts: [],
    dealerStatusCounts: [],
    overdueDealerCounts: [],
    dealers: [],
    slotCapacityGroups: [],
    overdueRows: [],
    upcomingRows: [],
    upcoming7dCount: 0,
    unconfirmedUpcomingCount: 0,
    todayCount: 0,
    ...overrides,
  };
}

describe('buildServiceOpsOverview pure aggregation', () => {
  it('zero-fills statuses and service types and guards divide-by-zero when there is no data', () => {
    const overview = buildServiceOpsOverview(baseInput());

    expect(overview.summary).toEqual({
      totalAppointments: 0,
      byStatus: { BOOKED: 0, CONFIRMED: 0, IN_SERVICE: 0, COMPLETED: 0, CANCELLED: 0 },
      byServiceType: { MAINTENANCE: 0, BATTERY_CHECK: 0, SOFTWARE_UPDATE: 0, REPAIR_INSPECTION: 0 },
      completionRateBps: 0,
      cancellationRateBps: 0,
      overdueCount: 0,
      upcoming7dCount: 0,
      todayCount: 0,
      slotCapacity: { capacity: 0, booked: 0, openCapacity: 0, utilizationBps: 0 },
    });
    expect(overview.byDealer).toEqual([]);
    expect(overview.byModel).toEqual([]);
    expect(overview.overdue).toEqual([]);
    expect(overview.upcoming).toEqual([]);
    expect(overview.alerts).toEqual([]);
    expect(overview.truncated).toEqual({ overdue: false, upcoming: false });
    expect(overview.window).toEqual({
      from: new Date(NOW.getTime() - 30 * DAY).toISOString(),
      to: NOW.toISOString(),
      days: 30,
      basis: 'scheduledAt',
    });
    expect(overview.capacityWindow).toEqual({
      from: '2026-06-15T00:00:00.000Z',
      toExclusive: '2026-07-15T00:00:00.000Z',
      days: 30,
      basis: 'slot.date',
    });
  });

  it('aggregates summary, rates, dealer/model breakdowns and slot utilization from grouped counts', () => {
    const overview = buildServiceOpsOverview(
      baseInput({
        dealerId: 'dealerA',
        statusCounts: [
          { status: 'BOOKED', count: 1 },
          { status: 'CONFIRMED', count: 1 },
          { status: 'IN_SERVICE', count: 1 },
          { status: 'COMPLETED', count: 2 },
          { status: 'CANCELLED', count: 1 },
        ],
        typeCounts: [
          { serviceType: 'MAINTENANCE', count: 3 },
          { serviceType: 'BATTERY_CHECK', count: 2 },
          { serviceType: 'SOFTWARE_UPDATE', count: 1 },
        ],
        modelCounts: [
          { modelSlug: 'lv-5-suv', status: 'COMPLETED', count: 2 },
          { modelSlug: 'lv-5-suv', status: 'CANCELLED', count: 1 },
          { modelSlug: 'lv-8', status: 'CONFIRMED', count: 1 },
          { modelSlug: 'lv-8', status: 'BOOKED', count: 1 },
        ],
        dealerStatusCounts: [
          { dealerId: 'dealerA', status: 'COMPLETED', count: 2 },
          { dealerId: 'dealerA', status: 'CANCELLED', count: 1 },
          { dealerId: 'dealerA', status: 'IN_SERVICE', count: 1 },
          { dealerId: 'dealerA', status: 'BOOKED', count: 1 },
          { dealerId: 'dealerB', status: 'CONFIRMED', count: 1 },
        ],
        overdueDealerCounts: [
          { dealerId: 'dealerA', count: 2 },
          { dealerId: 'dealerB', count: 1 },
        ],
        dealers: [
          { id: 'dealerA', name: 'Showroom A', province: 'HCM' },
          { id: 'dealerB', name: 'Showroom B', province: 'HN' },
        ],
        slotCapacityGroups: [
          { dealerId: 'dealerA', capacity: 10, booked: 8 },
          { dealerId: 'dealerB', capacity: 4, booked: 5 },
          { dealerId: 'dealerC', capacity: 0, booked: 0 },
        ],
        overdueRows: [
          row({ id: 'od-2', scheduledAt: new Date(NOW.getTime() - 90 * MINUTE) }),
          row({ id: 'od-1', scheduledAt: new Date(NOW.getTime() - 2 * HOUR) }),
        ],
        upcomingRows: [
          row({ id: 'up-2', scheduledAt: new Date(NOW.getTime() + 2 * DAY), status: 'CONFIRMED' }),
          row({ id: 'up-1', scheduledAt: new Date(NOW.getTime() + 1 * HOUR) }),
        ],
        upcoming7dCount: 5,
        unconfirmedUpcomingCount: 3,
        todayCount: 2,
      }),
    );

    expect(overview.dealerId).toBe('dealerA');
    expect(overview.summary.totalAppointments).toBe(6);
    expect(overview.summary.byStatus).toEqual({
      BOOKED: 1,
      CONFIRMED: 1,
      IN_SERVICE: 1,
      COMPLETED: 2,
      CANCELLED: 1,
    });
    expect(overview.summary.byServiceType).toEqual({
      MAINTENANCE: 3,
      BATTERY_CHECK: 2,
      SOFTWARE_UPDATE: 1,
      REPAIR_INSPECTION: 0,
    });
    // 2/6 = 3333.33 bps -> 3333; 1/6 = 1666.67 bps -> 1667.
    expect(overview.summary.completionRateBps).toBe(3333);
    expect(overview.summary.cancellationRateBps).toBe(1667);
    expect(overview.summary.overdueCount).toBe(3);
    expect(overview.summary.upcoming7dCount).toBe(5);
    expect(overview.summary.todayCount).toBe(2);
    // 8 + 5 = 13 booked over 14 capacity = 9285.71 bps -> 9286.
    expect(overview.summary.slotCapacity).toEqual({
      capacity: 14,
      booked: 13,
      openCapacity: 1,
      utilizationBps: 9286,
    });

    expect(overview.byDealer).toEqual([
      {
        dealerId: 'dealerA',
        dealerName: 'Showroom A',
        province: 'HCM',
        total: 5,
        completed: 2,
        cancelled: 1,
        inProgress: 1,
        byStatus: { BOOKED: 1, CONFIRMED: 0, IN_SERVICE: 1, COMPLETED: 2, CANCELLED: 1 },
        overdueCount: 2,
        completionRateBps: 4000,
        slotCapacity: { capacity: 10, booked: 8, openCapacity: 2, utilizationBps: 8000 },
      },
      {
        dealerId: 'dealerB',
        dealerName: 'Showroom B',
        province: 'HN',
        total: 1,
        completed: 0,
        cancelled: 0,
        inProgress: 0,
        byStatus: { BOOKED: 0, CONFIRMED: 1, IN_SERVICE: 0, COMPLETED: 0, CANCELLED: 0 },
        overdueCount: 1,
        completionRateBps: 0,
        // Overbooked data is surfaced raw (125%) rather than clamped; open capacity floors at 0.
        slotCapacity: { capacity: 4, booked: 5, openCapacity: 0, utilizationBps: 12500 },
      },
    ]);

    expect(overview.byModel).toEqual([
      {
        modelSlug: 'lv-5-suv',
        total: 3,
        byStatus: { BOOKED: 0, CONFIRMED: 0, IN_SERVICE: 0, COMPLETED: 2, CANCELLED: 1 },
      },
      {
        modelSlug: 'lv-8',
        total: 2,
        byStatus: { BOOKED: 1, CONFIRMED: 1, IN_SERVICE: 0, COMPLETED: 0, CANCELLED: 0 },
      },
    ]);

    // Oldest overdue first; upcoming ascending; overdue rows carry minutesOverdue.
    expect(overview.overdue.map((item) => [item.id, item.minutesOverdue])).toEqual([
      ['od-1', 120],
      ['od-2', 90],
    ]);
    expect(overview.overdue[0]).toEqual({
      id: 'od-1',
      dealerId: 'dealerA',
      dealerName: 'Showroom A',
      customerName: 'Nguyen Van A',
      vehiclePlate: '30A-123.45',
      modelSlug: 'lv-5-suv',
      serviceType: 'MAINTENANCE',
      status: 'BOOKED',
      scheduledAt: new Date(NOW.getTime() - 2 * HOUR).toISOString(),
      slot: { date: '2026-06-15T00:00:00.000Z', startTime: '09:00' },
      minutesOverdue: 120,
    });
    expect(overview.upcoming.map((item) => item.id)).toEqual(['up-1', 'up-2']);
    expect(overview.upcoming[0]).not.toHaveProperty('minutesOverdue');

    // Overall utilization 92.86% is healthy -> no low-utilization alert.
    expect(overview.alerts).toEqual([
      {
        code: 'OVERDUE_APPOINTMENTS',
        severity: 'CRITICAL',
        count: 3,
        message: 'Có 3 lịch hẹn đã quá giờ nhưng chưa hoàn tất.',
      },
      {
        code: 'UNCONFIRMED_UPCOMING',
        severity: 'WARNING',
        count: 3,
        message: 'Có 3 lịch hẹn trong 7 ngày tới chưa được xác nhận.',
      },
    ]);
  });

  it('bounds overdue and upcoming lists to 50 oldest/earliest rows and exposes truncation', () => {
    const overdueRows = Array.from({ length: 55 }, (_, index) =>
      row({ id: `od-${String(index).padStart(2, '0')}`, scheduledAt: new Date(NOW.getTime() - (index + 1) * MINUTE) }),
    ).reverse();
    const upcomingRows = Array.from({ length: 51 }, (_, index) =>
      row({ id: `up-${String(index).padStart(2, '0')}`, scheduledAt: new Date(NOW.getTime() + (index + 1) * MINUTE) }),
    ).reverse();

    const overview = buildServiceOpsOverview(
      baseInput({
        overdueDealerCounts: [{ dealerId: 'dealerA', count: 55 }],
        overdueRows,
        upcomingRows,
        upcoming7dCount: 51,
      }),
    );

    expect(overview.overdue).toHaveLength(50);
    expect(overview.upcoming).toHaveLength(50);
    expect(overview.truncated).toEqual({ overdue: true, upcoming: true });
    expect(overview.overdue[0].id).toBe('od-54');
    expect(overview.overdue[49].id).toBe('od-05');
    expect(overview.upcoming[0].id).toBe('up-00');
    expect(overview.upcoming[49].id).toBe('up-49');
    expect(overview.summary.overdueCount).toBe(55);
    expect(overview.limits).toEqual({ overdue: 50, upcoming: 50, upcomingWindowDays: 7 });
  });

  it('raises LOW_SLOT_UTILIZATION only when capacity > 0 and utilization < 30%', () => {
    const warning = buildServiceOpsOverview(
      baseInput({ slotCapacityGroups: [{ dealerId: 'dealerA', capacity: 10, booked: 1 }] }),
    );
    expect(warning.alerts).toEqual([
      {
        code: 'LOW_SLOT_UTILIZATION',
        severity: 'WARNING',
        count: 1,
        message: 'Công suất khung giờ bảo dưỡng 30 ngày tới mới đạt 10% (1/10 lượt).',
      },
    ]);

    const info = buildServiceOpsOverview(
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
        message: 'Công suất khung giờ bảo dưỡng 30 ngày tới mới đạt 25% (5/20 lượt).',
      },
    ]);

    // 3/10 = 30% is not below the threshold; zero capacity never alerts.
    const boundary = buildServiceOpsOverview(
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

  it('maps allowed actions to the legal forward edge plus staff cancellation', () => {
    expect(allowedServiceActions('BOOKED')).toEqual(['confirm', 'cancel']);
    expect(allowedServiceActions('CONFIRMED')).toEqual(['start', 'cancel']);
    expect(allowedServiceActions('IN_SERVICE')).toEqual(['complete']);
    expect(allowedServiceActions('COMPLETED')).toEqual([]);
    expect(allowedServiceActions('CANCELLED')).toEqual([]);
    expect(allowedServiceActions('SOMETHING_NEW')).toEqual([]);
  });
});

describe('AdminServiceOpsService queries and mutations', () => {
  const bookingRow = {
    id: 'bk-1',
    dealerId: 'dealer-1',
    userId: 'u-1',
    vehiclePlate: '30A-123.45',
    modelSlug: 'lv-5-suv',
    serviceType: 'MAINTENANCE',
    scheduledAt: new Date('2026-06-16T02:00:00.000Z'),
    status: 'BOOKED',
    note: null,
    createdAt: new Date('2026-06-10T01:00:00.000Z'),
    updatedAt: new Date('2026-06-10T02:00:00.000Z'),
    dealer: { name: 'Showroom 1' },
    user: { id: 'u-1', name: 'Tran Thi B' },
    slot: { date: new Date('2026-06-16T00:00:00.000Z'), startTime: '09:00' },
  };

  function makeService() {
    const prisma = {
      serviceAppointment: {
        groupBy: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
      dealerServiceSlot: { groupBy: jest.fn() },
      dealer: { findMany: jest.fn() },
    };
    const serviceBookings = {
      confirm: jest.fn(),
      start: jest.fn(),
      complete: jest.fn(),
    };
    const service = new AdminServiceOpsService(
      prisma as unknown as PrismaService,
      serviceBookings as unknown as ServiceBookingService,
    );
    return { service, prisma, serviceBookings };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('computes the overview with UTC/Vietnam window bounds, bounded lists and exact aggregates', async () => {
    const { service, prisma } = makeService();
    const overdueRow = row({ id: 'od-1', scheduledAt: new Date(NOW.getTime() - 30 * MINUTE) });
    const upcomingRow = row({
      id: 'up-1',
      scheduledAt: new Date(NOW.getTime() + 2 * HOUR),
      status: 'CONFIRMED',
    });

    prisma.serviceAppointment.groupBy.mockImplementation(async (args: { by: string[] }) => {
      const key = args.by.join(',');
      if (key === 'status') return [{ status: 'COMPLETED', _count: { _all: 1 } }];
      if (key === 'serviceType') return [{ serviceType: 'MAINTENANCE', _count: { _all: 1 } }];
      if (key === 'modelSlug,status') return [{ modelSlug: 'lv-5-suv', status: 'COMPLETED', _count: { _all: 1 } }];
      if (key === 'dealerId,status') return [{ dealerId: 'dealer-1', status: 'COMPLETED', _count: { _all: 1 } }];
      return [{ dealerId: 'dealer-1', _count: { _all: 2 } }];
    });
    prisma.serviceAppointment.count.mockImplementation(async (args: { where?: { status?: unknown } }) => {
      if (args.where?.status === 'BOOKED') return 3;
      if (args.where?.status) return 5;
      return 4;
    });
    prisma.serviceAppointment.findMany.mockImplementation(async (args: { where?: { scheduledAt?: { lt?: Date } } }) =>
      args.where?.scheduledAt?.lt ? [overdueRow] : [upcomingRow],
    );
    prisma.dealerServiceSlot.groupBy.mockResolvedValue([
      { dealerId: 'dealer-1', _sum: { capacity: 10, booked: 4 } },
    ]);
    prisma.dealer.findMany.mockResolvedValue([{ id: 'dealer-1', name: 'Showroom 1', province: 'HCM' }]);

    const overview = await service.overview({ days: 30, dealerId: 'dealer-1' });

    const groupCalls = prisma.serviceAppointment.groupBy.mock.calls.map(([args]) => args as { by: string[]; where: Record<string, unknown> });
    const statusArgs = groupCalls.find((args) => args.by.join(',') === 'status');
    const windowFrom = new Date(NOW.getTime() - 30 * DAY);
    expect(statusArgs?.where).toEqual({
      dealerId: 'dealer-1',
      scheduledAt: { gte: windowFrom, lte: NOW },
    });
    const overdueArgs = groupCalls.find((args) => args.by.join(',') === 'dealerId');
    expect(overdueArgs?.where).toEqual({
      dealerId: 'dealer-1',
      scheduledAt: { lt: NOW },
      status: { in: ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] },
    });

    const countCalls = prisma.serviceAppointment.count.mock.calls.map(([args]) => args as { where: Record<string, unknown> });
    const upcomingCountArgs = countCalls.find(
      (args) => Array.isArray((args.where.status as { in?: unknown[] } | undefined)?.in),
    );
    expect(upcomingCountArgs?.where).toEqual({
      dealerId: 'dealer-1',
      scheduledAt: { gte: NOW, lte: new Date(NOW.getTime() + 7 * DAY) },
      status: { in: ['BOOKED', 'CONFIRMED'] },
    });
    const unconfirmedCountArgs = countCalls.find((args) => args.where.status === 'BOOKED');
    expect(unconfirmedCountArgs?.where).toEqual({
      dealerId: 'dealer-1',
      scheduledAt: { gte: NOW, lte: new Date(NOW.getTime() + 7 * DAY) },
      status: 'BOOKED',
    });
    const todayCountArgs = countCalls.find((args) => args.where.status === undefined);
    expect(todayCountArgs?.where).toEqual({
      dealerId: 'dealer-1',
      scheduledAt: {
        gte: new Date('2026-06-14T17:00:00.000Z'),
        lt: new Date('2026-06-15T17:00:00.000Z'),
      },
    });

    const findManyCalls = prisma.serviceAppointment.findMany.mock.calls.map(
      ([args]) => args as { where: Record<string, unknown>; orderBy: unknown; take: number; select: Record<string, unknown> },
    );
    expect(findManyCalls).toHaveLength(2);
    expect(findManyCalls[0]).toEqual(
      expect.objectContaining({
        where: {
          dealerId: 'dealer-1',
          scheduledAt: { lt: NOW },
          status: { in: ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] },
        },
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take: 51,
      }),
    );
    expect(findManyCalls[1]).toEqual(
      expect.objectContaining({
        where: {
          dealerId: 'dealer-1',
          scheduledAt: { gte: NOW, lte: new Date(NOW.getTime() + 7 * DAY) },
          status: { in: ['BOOKED', 'CONFIRMED'] },
        },
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take: 51,
      }),
    );
    // Customer PII is limited to the display name; no email is selected.
    expect(findManyCalls[0].select.user).toEqual({ select: { name: true } });

    expect(prisma.dealerServiceSlot.groupBy).toHaveBeenCalledWith({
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
    expect(prisma.dealer.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['dealer-1'] } },
      select: { id: true, name: true, province: true },
    });

    expect(overview.dealerId).toBe('dealer-1');
    expect(overview.summary).toEqual({
      totalAppointments: 1,
      byStatus: { BOOKED: 0, CONFIRMED: 0, IN_SERVICE: 0, COMPLETED: 1, CANCELLED: 0 },
      byServiceType: { MAINTENANCE: 1, BATTERY_CHECK: 0, SOFTWARE_UPDATE: 0, REPAIR_INSPECTION: 0 },
      completionRateBps: 10000,
      cancellationRateBps: 0,
      overdueCount: 2,
      upcoming7dCount: 5,
      todayCount: 4,
      slotCapacity: { capacity: 10, booked: 4, openCapacity: 6, utilizationBps: 4000 },
    });
    expect(overview.overdue).toEqual([
      expect.objectContaining({ id: 'od-1', minutesOverdue: 30 }),
    ]);
    expect(overview.upcoming).toEqual([expect.objectContaining({ id: 'up-1' })]);
    expect(overview.alerts[0]).toEqual(
      expect.objectContaining({ code: 'OVERDUE_APPOINTMENTS', severity: 'CRITICAL', count: 2 }),
    );
  });

  it('omits dealer scoping when dealerId is absent and skips dealer lookup with no window dealers', async () => {
    const { service, prisma } = makeService();
    prisma.serviceAppointment.groupBy.mockResolvedValue([]);
    prisma.serviceAppointment.count.mockResolvedValue(0);
    prisma.serviceAppointment.findMany.mockResolvedValue([]);
    prisma.dealerServiceSlot.groupBy.mockResolvedValue([]);

    await service.overview({ days: 7 });

    const statusArgs = prisma.serviceAppointment.groupBy.mock.calls
      .map(([args]) => args as { by: string[]; where: Record<string, unknown> })
      .find((args) => args.by.join(',') === 'status');
    expect(statusArgs?.where).toEqual({
      scheduledAt: { gte: new Date(NOW.getTime() - 7 * DAY), lte: NOW },
    });
    expect(statusArgs?.where).not.toHaveProperty('dealerId');
    expect(prisma.dealerServiceSlot.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          date: {
            gte: new Date('2026-06-15T00:00:00.000Z'),
            lt: new Date('2026-06-22T00:00:00.000Z'),
          },
        },
      }),
    );
    expect(prisma.dealer.findMany).not.toHaveBeenCalled();
  });

  it('lists bookings with filters, deterministic ordering, pagination meta and allowedActions', async () => {
    const { service, prisma } = makeService();
    const completedRow = {
      ...bookingRow,
      id: 'bk-2',
      status: 'COMPLETED',
      note: 'Đã kiểm tra phanh',
    };
    const inServiceRow = {
      ...bookingRow,
      id: 'bk-3',
      status: 'IN_SERVICE',
    };
    prisma.serviceAppointment.findMany.mockResolvedValue([bookingRow, completedRow, inServiceRow]);
    prisma.serviceAppointment.count.mockResolvedValue(12);

    const result = await service.listBookings({
      status: 'CANCELLED',
      dealerId: 'dealer-1',
      page: 2,
      limit: 5,
    });

    expect(prisma.serviceAppointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'CANCELLED', dealerId: 'dealer-1' },
        orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
        skip: 5,
        take: 5,
      }),
    );
    expect(prisma.serviceAppointment.count).toHaveBeenCalledWith({
      where: { status: 'CANCELLED', dealerId: 'dealer-1' },
    });
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 12, pages: 3, hasNext: true });
    expect(result.data[0]).toEqual({
      id: 'bk-1',
      dealerId: 'dealer-1',
      dealerName: 'Showroom 1',
      userId: 'u-1',
      customerName: 'Tran Thi B',
      vehiclePlate: '30A-123.45',
      modelSlug: 'lv-5-suv',
      serviceType: 'MAINTENANCE',
      scheduledAt: '2026-06-16T02:00:00.000Z',
      status: 'BOOKED',
      note: null,
      slot: { date: '2026-06-16T00:00:00.000Z', startTime: '09:00' },
      createdAt: '2026-06-10T01:00:00.000Z',
      updatedAt: '2026-06-10T02:00:00.000Z',
      allowedActions: ['confirm', 'cancel'],
    });
    expect(result.data[0]).not.toHaveProperty('customerEmail');
    expect(result.data[1].allowedActions).toEqual([]);
    expect(result.data[2].allowedActions).toEqual(['complete']);
  });

  it('returns empty page meta without hasNext when there are no bookings', async () => {
    const { service, prisma } = makeService();
    prisma.serviceAppointment.findMany.mockResolvedValue([]);
    prisma.serviceAppointment.count.mockResolvedValue(0);

    const result = await service.listBookings({ page: 1, limit: 25 });

    expect(prisma.serviceAppointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        skip: 0,
        take: 25,
      }),
    );
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 25, total: 0, pages: 0, hasNext: false },
    });
  });

  it.each(['confirm', 'start', 'complete'] as const)(
    'resolves the booking dealerId and forwards the admin actor for %s',
    async (action) => {
      const { service, prisma, serviceBookings } = makeService();
      prisma.serviceAppointment.findUnique.mockResolvedValue({ id: 'bk-1', dealerId: 'dealer-7' });
      const transitionMock = serviceBookings[action];
      transitionMock.mockResolvedValue({ id: 'bk-1', status: 'TRANSITIONED' });

      const result = await service[action](ADMIN_AUTH, 'bk-1');

      expect(prisma.serviceAppointment.findUnique).toHaveBeenCalledWith({
        where: { id: 'bk-1' },
        select: { id: true, dealerId: true },
      });
      expect(transitionMock).toHaveBeenCalledWith(ADMIN_AUTH, 'bk-1', 'dealer-7');
      expect(result).toEqual({ id: 'bk-1', status: 'TRANSITIONED' });
    },
  );

  it('throws 404 before any transition when the booking does not exist', async () => {
    const { service, prisma, serviceBookings } = makeService();
    prisma.serviceAppointment.findUnique.mockResolvedValue(null);

    await expect(service.confirm(ADMIN_AUTH, 'missing')).rejects.toThrow(NotFoundException);
    await expect(service.confirm(ADMIN_AUTH, 'missing')).rejects.toThrow(SERVICE_BOOKING_ERRORS.notFound);
    await expect(service.start(ADMIN_AUTH, 'missing')).rejects.toThrow(NotFoundException);
    await expect(service.complete(ADMIN_AUTH, 'missing')).rejects.toThrow(NotFoundException);
    expect(serviceBookings.confirm).not.toHaveBeenCalled();
    expect(serviceBookings.start).not.toHaveBeenCalled();
    expect(serviceBookings.complete).not.toHaveBeenCalled();
  });
});

describe('AdminServiceOpsController auth, validation and forwarding', () => {
  function makeController() {
    const ops = {
      overview: jest.fn().mockResolvedValue({ summary: {} }),
      listBookings: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      confirm: jest.fn().mockResolvedValue({ id: 'bk-1' }),
      start: jest.fn().mockResolvedValue({ id: 'bk-1' }),
      complete: jest.fn().mockResolvedValue({ id: 'bk-1' }),
    };
    const controller = new AdminServiceOpsController(ops as unknown as AdminServiceOpsService);
    return { controller, ops };
  }

  it('is guarded by AuthGuard at the controller level so unauthenticated requests fail with 401 first', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, AdminServiceOpsController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])(
    'rejects %s with 403 on every endpoint before validation or service calls',
    (role) => {
      const { controller, ops } = makeController();
      const user = { sub: 'u-1', email: 'u@example.vn', role };

      expect(() => controller.overview(user)).toThrow(ForbiddenException);
      expect(() => controller.overview(user, 'not-a-day', 'x'.repeat(100))).toThrow(ForbiddenException);
      expect(() => controller.bookings(user)).toThrow(ForbiddenException);
      expect(() => controller.bookings(user, 'BAD', 'x'.repeat(100), '-1', '999')).toThrow(ForbiddenException);
      expect(() => controller.confirm(user, 'bk-1')).toThrow(ForbiddenException);
      expect(() => controller.start(user, 'bk-1')).toThrow(ForbiddenException);
      expect(() => controller.complete(user, 'bk-1')).toThrow(ForbiddenException);

      expect(ops.overview).not.toHaveBeenCalled();
      expect(ops.listBookings).not.toHaveBeenCalled();
      expect(ops.confirm).not.toHaveBeenCalled();
      expect(ops.start).not.toHaveBeenCalled();
      expect(ops.complete).not.toHaveBeenCalled();
    },
  );

  it('fails closed with 403 when the user object is missing', () => {
    const { controller, ops } = makeController();
    expect(() => controller.overview(undefined as never)).toThrow(ForbiddenException);
    expect(() => controller.bookings(null as never)).toThrow(ForbiddenException);
    expect(() => controller.confirm({ role: undefined } as never, 'bk-1')).toThrow(ForbiddenException);
    expect(ops.overview).not.toHaveBeenCalled();
    expect(ops.confirm).not.toHaveBeenCalled();
  });

  it('forwards the parsed overview query for ADMIN and trims dealerId', async () => {
    const { controller, ops } = makeController();

    await controller.overview({ role: 'ADMIN' }, '7', '  dealer-1  ');

    expect(ops.overview).toHaveBeenCalledWith({ days: 7, dealerId: 'dealer-1' });
  });

  it('defaults overview days to 30 and omits a blank dealerId', async () => {
    const { controller, ops } = makeController();

    await controller.overview({ role: 'ADMIN' });

    expect(ops.overview).toHaveBeenCalledWith({ days: 30, dealerId: undefined });
  });

  it('forwards parsed booking list query for ADMIN with defaults', async () => {
    const { controller, ops } = makeController();

    await controller.bookings({ role: 'ADMIN' }, 'CONFIRMED', ' dealer-1 ', '2', '10');
    expect(ops.listBookings).toHaveBeenLastCalledWith({
      status: 'CONFIRMED',
      dealerId: 'dealer-1',
      page: 2,
      limit: 10,
    });

    await controller.bookings({ role: 'ADMIN' });
    expect(ops.listBookings).toHaveBeenLastCalledWith({
      status: undefined,
      dealerId: undefined,
      page: 1,
      limit: 25,
    });
  });

  it('forwards the ADMIN actor and id to confirm/start/complete', async () => {
    const { controller, ops } = makeController();

    await controller.confirm(ADMIN_AUTH, 'bk-1');
    await controller.start(ADMIN_AUTH, 'bk-1');
    await controller.complete(ADMIN_AUTH, 'bk-1');

    expect(ops.confirm).toHaveBeenCalledWith(ADMIN_AUTH, 'bk-1');
    expect(ops.start).toHaveBeenCalledWith(ADMIN_AUTH, 'bk-1');
    expect(ops.complete).toHaveBeenCalledWith(ADMIN_AUTH, 'bk-1');
  });

  it('rejects invalid query parameters with 400 before calling the service', () => {
    const { controller, ops } = makeController();
    const admin = { role: 'ADMIN' };

    for (const badDays of ['0', '181', '-1', '1.5', 'abc', ['30'] as unknown as string]) {
      expect(() => controller.overview(admin, badDays)).toThrow(BadRequestException);
    }
    expect(() => controller.overview(admin, '30', 'x'.repeat(65))).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, 'UNKNOWN')).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, 'booked')).toThrow(BadRequestException);
    expect(() => controller.bookings(admin, undefined, 'x'.repeat(65))).toThrow(BadRequestException);
    for (const badPage of ['0', '-2', 'abc', '1.5', '1000001']) {
      expect(() => controller.bookings(admin, undefined, undefined, badPage)).toThrow(BadRequestException);
    }
    for (const badLimit of ['0', '101', 'abc', '2.5']) {
      expect(() => controller.bookings(admin, undefined, undefined, '1', badLimit)).toThrow(BadRequestException);
    }

    expect(ops.overview).not.toHaveBeenCalled();
    expect(ops.listBookings).not.toHaveBeenCalled();
  });

  it('parses valid days/dealerId/status/page/limit boundaries', () => {
    expect(parseServiceOpsDays(undefined)).toBe(30);
    expect(parseServiceOpsDays('')).toBe(30);
    expect(parseServiceOpsDays(' 30 ')).toBe(30);
    expect(parseServiceOpsDays('1')).toBe(1);
    expect(parseServiceOpsDays('180')).toBe(180);

    expect(parseServiceOpsDealerId(undefined)).toBeUndefined();
    expect(parseServiceOpsDealerId('   ')).toBeUndefined();
    expect(parseServiceOpsDealerId('  dealer-1 ')).toBe('dealer-1');
    expect(parseServiceOpsDealerId('x'.repeat(64))).toBe('x'.repeat(64));

    expect(parseServiceOpsStatus(undefined)).toBeUndefined();
    expect(parseServiceOpsStatus('')).toBeUndefined();
    expect(parseServiceOpsStatus(' COMPLETED ')).toBe('COMPLETED');
    for (const status of ['BOOKED', 'CONFIRMED', 'IN_SERVICE', 'COMPLETED', 'CANCELLED']) {
      expect(parseServiceOpsStatus(status)).toBe(status);
    }

    expect(parseServiceOpsPage(undefined)).toBe(1);
    expect(parseServiceOpsPage(' 7 ')).toBe(7);
    expect(parseServiceOpsPage('1000000')).toBe(1000000);
    expect(parseServiceOpsLimit(undefined)).toBe(25);
    expect(parseServiceOpsLimit('1')).toBe(1);
    expect(parseServiceOpsLimit('100')).toBe(100);
  });
});
