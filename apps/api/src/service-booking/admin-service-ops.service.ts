import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SERVICE_APPOINTMENT_STATUSES, SERVICE_TYPES, type ServiceAppointmentStatus } from './dto';
import { SERVICE_BOOKING_ERRORS, ServiceBookingService, type AuthUser } from './service-booking.service';

export const SERVICE_OPS_DEFAULT_DAYS = 30;
export const SERVICE_OPS_MIN_DAYS = 1;
export const SERVICE_OPS_MAX_DAYS = 180;
export const SERVICE_OPS_OVERDUE_LIMIT = 50;
export const SERVICE_OPS_UPCOMING_LIMIT = 50;
export const SERVICE_OPS_UPCOMING_WINDOW_DAYS = 7;
export const SERVICE_OPS_LOW_UTILIZATION_BPS = 3000;
export const SERVICE_OPS_BOOKINGS_DEFAULT_LIMIT = 25;
export const SERVICE_OPS_BOOKINGS_MAX_LIMIT = 100;
export const SERVICE_OPS_MAX_PAGE = 1_000_000;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Vietnam has no daylight-saving transitions; service days are fixed UTC+7. */
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const OVERDUE_STATUSES = ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] as const;
const UPCOMING_STATUSES = ['BOOKED', 'CONFIRMED'] as const;

export type ServiceOpsAlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export type ServiceOpsAlert = {
  code: 'OVERDUE_APPOINTMENTS' | 'UNCONFIRMED_UPCOMING' | 'LOW_SLOT_UTILIZATION';
  severity: ServiceOpsAlertSeverity;
  count: number;
  message: string;
};

export type ServiceOpsStatusCount = { status: string; count: number };
export type ServiceOpsTypeCount = { serviceType: string; count: number };
export type ServiceOpsModelCount = { modelSlug: string; status: string; count: number };
export type ServiceOpsDealerStatusCount = { dealerId: string; status: string; count: number };
export type ServiceOpsDealerOverdueCount = { dealerId: string; count: number };
export type ServiceOpsDealer = { id: string; name: string; province: string };
export type ServiceOpsSlotCapacityGroup = { dealerId: string; capacity: number; booked: number };

export type ServiceOpsAppointmentRow = {
  id: string;
  dealerId: string;
  vehiclePlate: string;
  modelSlug: string;
  serviceType: string;
  status: string;
  scheduledAt: Date;
  dealer: { name: string };
  user: { name: string };
  slot: { date: Date; startTime: string };
};

export type BuildServiceOpsOverviewInput = {
  now: Date;
  days: number;
  dealerId?: string;
  statusCounts: ServiceOpsStatusCount[];
  typeCounts: ServiceOpsTypeCount[];
  modelCounts: ServiceOpsModelCount[];
  dealerStatusCounts: ServiceOpsDealerStatusCount[];
  overdueDealerCounts: ServiceOpsDealerOverdueCount[];
  dealers: ServiceOpsDealer[];
  slotCapacityGroups: ServiceOpsSlotCapacityGroup[];
  overdueRows: ServiceOpsAppointmentRow[];
  upcomingRows: ServiceOpsAppointmentRow[];
  upcoming7dCount: number;
  unconfirmedUpcomingCount: number;
  todayCount: number;
};

export type ServiceOpsAllowedAction = 'confirm' | 'start' | 'complete' | 'cancel';

export type ServiceOpsOverviewQuery = { days: number; dealerId?: string };
export type ServiceOpsBookingsQuery = {
  status?: ServiceAppointmentStatus;
  dealerId?: string;
  page: number;
  limit: number;
};

function zeroFill(keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

function rateBps(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part * 10000) / total);
}

function capacitySummary(capacity: number, booked: number) {
  const safeCapacity = Math.max(0, capacity);
  const safeBooked = Math.max(0, booked);
  return {
    capacity: safeCapacity,
    booked: safeBooked,
    openCapacity: Math.max(0, safeCapacity - safeBooked),
    utilizationBps: safeCapacity > 0 ? Math.round((safeBooked * 10000) / safeCapacity) : 0,
  };
}

function formatPercentBps(bps: number): string {
  const pct = Math.round(bps) / 100;
  return `${String(pct).replace('.', ',')}%`;
}

/**
 * Vietnam service-day bounds derived from a UTC instant:
 * - `serviceDayStart` is UTC midnight of the current Vietnam date, matching how
 *   `DealerServiceSlot.date` is stamped (used for the future slot-capacity window).
 * - `todayStart`/`todayEnd` are the UTC instants bounding today's Vietnam day
 *   (used for `todayCount` against `ServiceAppointment.scheduledAt`).
 */
export function vietnamServiceDayBounds(now: Date, days: number) {
  const shifted = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  const serviceDayStart = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const todayStart = new Date(serviceDayStart.getTime() - VIETNAM_OFFSET_MS);
  const todayEnd = new Date(todayStart.getTime() + DAY_MS);
  const capacityEnd = new Date(serviceDayStart.getTime() + days * DAY_MS);
  return { serviceDayStart, capacityEnd, todayStart, todayEnd };
}

function sortAppointments(rows: ServiceOpsAppointmentRow[]): ServiceOpsAppointmentRow[] {
  return [...rows].sort(
    (left, right) => left.scheduledAt.getTime() - right.scheduledAt.getTime() || left.id.localeCompare(right.id),
  );
}

function mapAppointmentBase(row: ServiceOpsAppointmentRow) {
  return {
    id: row.id,
    dealerId: row.dealerId,
    dealerName: row.dealer.name,
    customerName: row.user.name,
    vehiclePlate: row.vehiclePlate,
    modelSlug: row.modelSlug,
    serviceType: row.serviceType,
    status: row.status,
    scheduledAt: row.scheduledAt.toISOString(),
    slot: { date: row.slot.date.toISOString(), startTime: row.slot.startTime },
  };
}

/**
 * Pure control-tower aggregation for the admin after-sales console.
 *
 * Window semantics:
 * - Volume/status/type/model/dealer breakdowns cover appointments whose
 *   `scheduledAt` falls in `[now - days, now]` (the last `days` days of the
 *   service agenda, inclusive). Rates are integer basis points of that total.
 * - `overdueCount` / per-dealer `overdueCount` and `overdue` list are the
 *   current backlog: `scheduledAt < now` and status in
 *   BOOKED/CONFIRMED/IN_SERVICE (not bounded by the window).
 * - `upcoming7dCount` / `upcoming` list are the next 7 days:
 *   `scheduledAt in [now, now + 7d]` with status BOOKED/CONFIRMED.
 * - `todayCount` covers the whole current Vietnam day (UTC+7) regardless of
 *   window or status.
 * - `slotCapacity` uses `DealerServiceSlot.date` over the next `days` Vietnam
 *   service days from today: `[todayServiceDay, todayServiceDay + days)`.
 */
export function buildServiceOpsOverview(input: BuildServiceOpsOverviewInput) {
  const { now, days } = input;
  const from = new Date(now.getTime() - days * DAY_MS);
  const todayBounds = vietnamServiceDayBounds(now, days);

  const byStatus = zeroFill(SERVICE_APPOINTMENT_STATUSES);
  let totalAppointments = 0;
  for (const row of input.statusCounts) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + row.count;
    totalAppointments += row.count;
  }
  const byServiceType = zeroFill(SERVICE_TYPES);
  for (const row of input.typeCounts) {
    byServiceType[row.serviceType] = (byServiceType[row.serviceType] ?? 0) + row.count;
  }
  const completed = byStatus.COMPLETED ?? 0;
  const cancelled = byStatus.CANCELLED ?? 0;

  const modelAcc = new Map<string, { total: number; byStatus: Record<string, number> }>();
  for (const row of input.modelCounts) {
    let entry = modelAcc.get(row.modelSlug);
    if (!entry) {
      entry = { total: 0, byStatus: zeroFill(SERVICE_APPOINTMENT_STATUSES) };
      modelAcc.set(row.modelSlug, entry);
    }
    entry.byStatus[row.status] = (entry.byStatus[row.status] ?? 0) + row.count;
    entry.total += row.count;
  }
  const byModel = [...modelAcc.entries()]
    .map(([modelSlug, entry]) => ({ modelSlug, total: entry.total, byStatus: entry.byStatus }))
    .sort((left, right) => right.total - left.total || left.modelSlug.localeCompare(right.modelSlug));

  const dealerMap = new Map(input.dealers.map((dealer) => [dealer.id, dealer]));
  const overdueDealerMap = new Map(input.overdueDealerCounts.map((row) => [row.dealerId, row.count]));
  const slotDealerMap = new Map(input.slotCapacityGroups.map((row) => [row.dealerId, row]));
  const dealerAcc = new Map<string, { total: number; byStatus: Record<string, number> }>();
  for (const row of input.dealerStatusCounts) {
    let entry = dealerAcc.get(row.dealerId);
    if (!entry) {
      entry = { total: 0, byStatus: zeroFill(SERVICE_APPOINTMENT_STATUSES) };
      dealerAcc.set(row.dealerId, entry);
    }
    entry.byStatus[row.status] = (entry.byStatus[row.status] ?? 0) + row.count;
    entry.total += row.count;
  }
  const byDealer = [...dealerAcc.entries()]
    .map(([dealerId, entry]) => {
      const dealer = dealerMap.get(dealerId);
      const capacityGroup = slotDealerMap.get(dealerId);
      return {
        dealerId,
        dealerName: dealer?.name ?? dealerId,
        province: dealer?.province ?? '',
        total: entry.total,
        completed: entry.byStatus.COMPLETED ?? 0,
        cancelled: entry.byStatus.CANCELLED ?? 0,
        inProgress: entry.byStatus.IN_SERVICE ?? 0,
        byStatus: entry.byStatus,
        overdueCount: overdueDealerMap.get(dealerId) ?? 0,
        completionRateBps: rateBps(entry.byStatus.COMPLETED ?? 0, entry.total),
        slotCapacity: capacitySummary(capacityGroup?.capacity ?? 0, capacityGroup?.booked ?? 0),
      };
    })
    .sort(
      (left, right) =>
        right.total - left.total ||
        left.dealerName.localeCompare(right.dealerName) ||
        left.dealerId.localeCompare(right.dealerId),
    );

  const overdueCount = input.overdueDealerCounts.reduce((sum, row) => sum + row.count, 0);

  const overdueSorted = sortAppointments(input.overdueRows);
  const overdueTruncated = overdueSorted.length > SERVICE_OPS_OVERDUE_LIMIT;
  const overdue = overdueSorted.slice(0, SERVICE_OPS_OVERDUE_LIMIT).map((row) => ({
    ...mapAppointmentBase(row),
    minutesOverdue: Math.max(0, Math.floor((now.getTime() - row.scheduledAt.getTime()) / 60_000)),
  }));

  const upcomingSorted = sortAppointments(input.upcomingRows);
  const upcomingTruncated = upcomingSorted.length > SERVICE_OPS_UPCOMING_LIMIT;
  const upcoming = upcomingSorted.slice(0, SERVICE_OPS_UPCOMING_LIMIT).map(mapAppointmentBase);

  const totalCapacity = input.slotCapacityGroups.reduce((sum, row) => sum + Math.max(0, row.capacity), 0);
  const totalBooked = input.slotCapacityGroups.reduce((sum, row) => sum + Math.max(0, row.booked), 0);
  const slotCapacity = capacitySummary(totalCapacity, totalBooked);

  const alerts: ServiceOpsAlert[] = [];
  if (overdueCount > 0) {
    alerts.push({
      code: 'OVERDUE_APPOINTMENTS',
      severity: 'CRITICAL',
      count: overdueCount,
      message: `Có ${overdueCount} lịch hẹn đã quá giờ nhưng chưa hoàn tất.`,
    });
  }
  if (input.unconfirmedUpcomingCount > 0) {
    alerts.push({
      code: 'UNCONFIRMED_UPCOMING',
      severity: 'WARNING',
      count: input.unconfirmedUpcomingCount,
      message: `Có ${input.unconfirmedUpcomingCount} lịch hẹn trong ${SERVICE_OPS_UPCOMING_WINDOW_DAYS} ngày tới chưa được xác nhận.`,
    });
  }
  if (slotCapacity.capacity > 0 && slotCapacity.utilizationBps < SERVICE_OPS_LOW_UTILIZATION_BPS) {
    const lowDealerCount = input.slotCapacityGroups.filter(
      (row) => row.capacity > 0 && capacitySummary(row.capacity, row.booked).utilizationBps < SERVICE_OPS_LOW_UTILIZATION_BPS,
    ).length;
    alerts.push({
      code: 'LOW_SLOT_UTILIZATION',
      severity: slotCapacity.utilizationBps < 1500 ? 'WARNING' : 'INFO',
      count: lowDealerCount,
      message: `Công suất khung giờ bảo dưỡng ${days} ngày tới mới đạt ${formatPercentBps(slotCapacity.utilizationBps)} (${totalBooked}/${totalCapacity} lượt).`,
    });
  }

  return {
    generatedAt: now.toISOString(),
    days,
    dealerId: input.dealerId ?? null,
    window: {
      from: from.toISOString(),
      to: now.toISOString(),
      days,
      basis: 'scheduledAt' as const,
    },
    capacityWindow: {
      from: todayBounds.serviceDayStart.toISOString(),
      toExclusive: todayBounds.capacityEnd.toISOString(),
      days,
      basis: 'slot.date' as const,
    },
    summary: {
      totalAppointments,
      byStatus,
      byServiceType,
      completionRateBps: rateBps(completed, totalAppointments),
      cancellationRateBps: rateBps(cancelled, totalAppointments),
      overdueCount,
      upcoming7dCount: input.upcoming7dCount,
      todayCount: input.todayCount,
      slotCapacity,
    },
    byDealer,
    byModel,
    overdue,
    upcoming,
    alerts,
    truncated: {
      overdue: overdueTruncated,
      upcoming: upcomingTruncated,
    },
    limits: {
      overdue: SERVICE_OPS_OVERDUE_LIMIT,
      upcoming: SERVICE_OPS_UPCOMING_LIMIT,
      upcomingWindowDays: SERVICE_OPS_UPCOMING_WINDOW_DAYS,
    },
  };
}

/**
 * Mirrors the backend transition edges exactly: BOOKED→CONFIRMED→IN_SERVICE→COMPLETED,
 * plus staff cancellation from any non-terminal state.
 */
export function allowedServiceActions(status: string): ServiceOpsAllowedAction[] {
  if (status === 'BOOKED') return ['confirm', 'cancel'];
  if (status === 'CONFIRMED') return ['start', 'cancel'];
  if (status === 'IN_SERVICE') return ['complete'];
  return [];
}

const APPOINTMENT_OPS_SELECT = {
  id: true,
  dealerId: true,
  vehiclePlate: true,
  modelSlug: true,
  serviceType: true,
  status: true,
  scheduledAt: true,
  dealer: { select: { name: true } },
  user: { select: { name: true } },
  slot: { select: { date: true, startTime: true } },
} satisfies Prisma.ServiceAppointmentSelect;

const BOOKING_LIST_SELECT = {
  id: true,
  dealerId: true,
  userId: true,
  vehiclePlate: true,
  modelSlug: true,
  serviceType: true,
  scheduledAt: true,
  status: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  dealer: { select: { name: true } },
  user: { select: { id: true, name: true } },
  slot: { select: { date: true, startTime: true } },
} satisfies Prisma.ServiceAppointmentSelect;

type AdminBookingListRow = Prisma.ServiceAppointmentGetPayload<{ select: typeof BOOKING_LIST_SELECT }>;

function mapBookingListRow(row: AdminBookingListRow) {
  return {
    id: row.id,
    dealerId: row.dealerId,
    dealerName: row.dealer.name,
    userId: row.userId,
    customerName: row.user.name,
    vehiclePlate: row.vehiclePlate,
    modelSlug: row.modelSlug,
    serviceType: row.serviceType,
    scheduledAt: row.scheduledAt.toISOString(),
    status: row.status,
    note: row.note ?? null,
    slot: { date: row.slot.date.toISOString(), startTime: row.slot.startTime },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    allowedActions: allowedServiceActions(row.status),
  };
}

@Injectable()
export class AdminServiceOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly serviceBookings: ServiceBookingService,
  ) {}

  /**
   * Cross-dealer after-sales control tower. Every query is bounded: grouped
   * counts are exact aggregates, while overdue/upcoming lists fetch `limit + 1`
   * rows to expose truncation without loading unbounded history.
   */
  async overview(query: ServiceOpsOverviewQuery) {
    const { days, dealerId } = query;
    const now = new Date();
    const from = new Date(now.getTime() - days * DAY_MS);
    const upcomingTo = new Date(now.getTime() + SERVICE_OPS_UPCOMING_WINDOW_DAYS * DAY_MS);
    const bounds = vietnamServiceDayBounds(now, days);
    const dealerFilter: Prisma.ServiceAppointmentWhereInput = dealerId ? { dealerId } : {};

    const windowWhere: Prisma.ServiceAppointmentWhereInput = {
      ...dealerFilter,
      scheduledAt: { gte: from, lte: now },
    };
    const overdueWhere: Prisma.ServiceAppointmentWhereInput = {
      ...dealerFilter,
      scheduledAt: { lt: now },
      status: { in: [...OVERDUE_STATUSES] },
    };
    const upcomingWhere: Prisma.ServiceAppointmentWhereInput = {
      ...dealerFilter,
      scheduledAt: { gte: now, lte: upcomingTo },
      status: { in: [...UPCOMING_STATUSES] },
    };
    const unconfirmedWhere: Prisma.ServiceAppointmentWhereInput = {
      ...dealerFilter,
      scheduledAt: { gte: now, lte: upcomingTo },
      status: 'BOOKED',
    };
    const todayWhere: Prisma.ServiceAppointmentWhereInput = {
      ...dealerFilter,
      scheduledAt: { gte: bounds.todayStart, lt: bounds.todayEnd },
    };
    const slotWhere: Prisma.DealerServiceSlotWhereInput = {
      ...(dealerId ? { dealerId } : {}),
      date: { gte: bounds.serviceDayStart, lt: bounds.capacityEnd },
    };

    const [
      statusGroups,
      typeGroups,
      modelGroups,
      dealerStatusGroups,
      overdueDealerGroups,
      upcoming7dCount,
      unconfirmedUpcomingCount,
      todayCount,
      slotGroups,
      overdueRows,
      upcomingRows,
    ] = await Promise.all([
      this.prisma.serviceAppointment.groupBy({ by: ['status'], where: windowWhere, _count: { _all: true } }),
      this.prisma.serviceAppointment.groupBy({ by: ['serviceType'], where: windowWhere, _count: { _all: true } }),
      this.prisma.serviceAppointment.groupBy({ by: ['modelSlug', 'status'], where: windowWhere, _count: { _all: true } }),
      this.prisma.serviceAppointment.groupBy({ by: ['dealerId', 'status'], where: windowWhere, _count: { _all: true } }),
      this.prisma.serviceAppointment.groupBy({ by: ['dealerId'], where: overdueWhere, _count: { _all: true } }),
      this.prisma.serviceAppointment.count({ where: upcomingWhere }),
      this.prisma.serviceAppointment.count({ where: unconfirmedWhere }),
      this.prisma.serviceAppointment.count({ where: todayWhere }),
      this.prisma.dealerServiceSlot.groupBy({
        by: ['dealerId'],
        where: slotWhere,
        _sum: { capacity: true, booked: true },
      }),
      this.prisma.serviceAppointment.findMany({
        where: overdueWhere,
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take: SERVICE_OPS_OVERDUE_LIMIT + 1,
        select: APPOINTMENT_OPS_SELECT,
      }),
      this.prisma.serviceAppointment.findMany({
        where: upcomingWhere,
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take: SERVICE_OPS_UPCOMING_LIMIT + 1,
        select: APPOINTMENT_OPS_SELECT,
      }),
    ]);

    const windowDealerIds = [...new Set(dealerStatusGroups.map((group) => group.dealerId))];
    const dealers = windowDealerIds.length
      ? await this.prisma.dealer.findMany({
          where: { id: { in: windowDealerIds } },
          select: { id: true, name: true, province: true },
        })
      : [];

    return buildServiceOpsOverview({
      now,
      days,
      dealerId,
      statusCounts: statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
      typeCounts: typeGroups.map((group) => ({ serviceType: group.serviceType, count: group._count._all })),
      modelCounts: modelGroups.map((group) => ({
        modelSlug: group.modelSlug,
        status: group.status,
        count: group._count._all,
      })),
      dealerStatusCounts: dealerStatusGroups.map((group) => ({
        dealerId: group.dealerId,
        status: group.status,
        count: group._count._all,
      })),
      overdueDealerCounts: overdueDealerGroups.map((group) => ({
        dealerId: group.dealerId,
        count: group._count._all,
      })),
      dealers,
      slotCapacityGroups: slotGroups.map((group) => ({
        dealerId: group.dealerId,
        capacity: group._sum.capacity ?? 0,
        booked: group._sum.booked ?? 0,
      })),
      overdueRows: overdueRows as ServiceOpsAppointmentRow[],
      upcomingRows: upcomingRows as ServiceOpsAppointmentRow[],
      upcoming7dCount,
      unconfirmedUpcomingCount,
      todayCount,
    });
  }

  async listBookings(query: ServiceOpsBookingsQuery) {
    const where: Prisma.ServiceAppointmentWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.dealerId) where.dealerId = query.dealerId;

    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.serviceAppointment.findMany({
        where,
        orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
        select: BOOKING_LIST_SELECT,
      }),
      this.prisma.serviceAppointment.count({ where }),
    ]);

    const pages = total === 0 ? 0 : Math.ceil(total / query.limit);
    return {
      data: rows.map((row) => mapBookingListRow(row as AdminBookingListRow)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        pages,
        hasNext: query.page < pages,
      },
    };
  }

  confirm(user: AuthUser, id: string) {
    return this.transition(user, id, 'confirm');
  }

  start(user: AuthUser, id: string) {
    return this.transition(user, id, 'start');
  }

  complete(user: AuthUser, id: string) {
    return this.transition(user, id, 'complete');
  }

  /**
   * Platform cancellation. The dealer is resolved from the booking itself (the
   * admin UI lists every dealer) and the reason is required by the service, so
   * the audit trail always explains who cancelled a customer's appointment.
   */
  async cancel(user: AuthUser, id: string, reason: string) {
    const booking = await this.prisma.serviceAppointment.findUnique({
      where: { id },
      select: { id: true, dealerId: true },
    });
    if (!booking) throw new NotFoundException(SERVICE_BOOKING_ERRORS.notFound);
    return this.serviceBookings.cancelByStaff(user, id, reason, booking.dealerId);
  }

  /**
   * Resolves the booking's dealer first (404 when missing) and delegates to the
   * existing ServiceBookingService transition so the legal edge check,
   * transactional audit (SERVICE_BOOKING_*) and customer notification stay in
   * one place. ADMIN callers must name a dealer to resolveDealerId, so the
   * looked-up dealerId is forwarded explicitly.
   */
  private async transition(user: AuthUser, id: string, action: 'confirm' | 'start' | 'complete') {
    const booking = await this.prisma.serviceAppointment.findUnique({
      where: { id },
      select: { id: true, dealerId: true },
    });
    if (!booking) throw new NotFoundException(SERVICE_BOOKING_ERRORS.notFound);
    if (action === 'confirm') return this.serviceBookings.confirm(user, id, booking.dealerId);
    if (action === 'start') return this.serviceBookings.start(user, id, booking.dealerId);
    return this.serviceBookings.complete(user, id, booking.dealerId);
  }
}
