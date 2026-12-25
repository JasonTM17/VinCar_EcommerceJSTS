import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export const ADMIN_TEST_DRIVE_DEFAULT_DAYS = 30;
export const ADMIN_TEST_DRIVE_MIN_DAYS = 1;
export const ADMIN_TEST_DRIVE_MAX_DAYS = 180;
export const ADMIN_TEST_DRIVE_DEFAULT_CONVERSION_WINDOW_DAYS = 30;
export const ADMIN_TEST_DRIVE_MIN_CONVERSION_WINDOW_DAYS = 1;
export const ADMIN_TEST_DRIVE_MAX_CONVERSION_WINDOW_DAYS = 90;
export const ADMIN_TEST_DRIVE_COMPLETED_CAP = 5000;
export const ADMIN_TEST_DRIVE_ORDER_CAP = 10_000;
export const ADMIN_TEST_DRIVE_UPCOMING_LIMIT = 50;
export const ADMIN_TEST_DRIVE_UPCOMING_WINDOW_DAYS = 7;
export const ADMIN_TEST_DRIVE_BOOKINGS_DEFAULT_LIMIT = 25;
export const ADMIN_TEST_DRIVE_BOOKINGS_MAX_LIMIT = 100;
export const ADMIN_TEST_DRIVE_MAX_PAGE = 1_000_000;
export const ADMIN_TEST_DRIVE_LOW_UTILIZATION_BPS = 3000;
export const ADMIN_TEST_DRIVE_LOW_UTILIZATION_WARNING_BPS = 1500;

export const TEST_DRIVE_STATUSES = ['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;
export type TestDriveStatus = (typeof TEST_DRIVE_STATUSES)[number];
export const TEST_DRIVE_ADMIN_ACTIONS = ['complete', 'noShow'] as const;
export type TestDriveAdminAction = (typeof TEST_DRIVE_ADMIN_ACTIONS)[number];
export const TEST_DRIVE_ADMIN_DELIVERY_MODES = ['AT_DEALER', 'AT_HOME'] as const;
export const TEST_DRIVE_ERRORS = {
  notFound: 'TEST_DRIVE_NOT_FOUND: Không tìm thấy lịch lái thử.',
  transitionIllegal:
    'TEST_DRIVE_TRANSITION_ILLEGAL: Chỉ lịch đã xác nhận (CONFIRMED) mới có thể chuyển sang hoàn tất hoặc vắng mặt.',
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Vietnam has no daylight-saving transitions; service days are fixed UTC+7. */
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

export type AdminTestDriveAlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export type AdminTestDriveAlert = {
  code: 'HIGH_CANCELLATION' | 'HIGH_NO_SHOW' | 'LOW_CONVERSION' | 'LOW_SLOT_UTILIZATION';
  severity: AdminTestDriveAlertSeverity;
  count: number;
  valueBps: number;
  message: string;
};

export type AdminTestDriveCapacity = {
  capacity: number;
  booked: number;
  openCapacity: number;
  utilizationBps: number;
};

export type AdminTestDriveStatusCount = { status: string; count: number };
export type AdminTestDriveDeliveryCount = { deliveryMode: string; count: number };
export type AdminTestDriveModelStatusCount = { modelSlug: string; status: string; count: number };
export type AdminTestDriveDealerStatusCount = { dealerId: string; status: string; count: number };
export type AdminTestDriveDealerCount = { dealerId: string; count: number };
export type AdminTestDriveDealer = { id: string; name: string; province: string };
export type AdminTestDriveSlotCapacityGroup = { dealerId: string; capacity: number; booked: number };

export type AdminTestDriveCompletedRow = {
  id: string;
  userId: string;
  dealerId: string;
  modelSlug: string;
  slot: { date: Date };
};

export type AdminTestDriveOrderRow = {
  id: string;
  userId: string;
  dealerId: string;
  amountVnd: bigint;
  createdAt: Date;
  status: string;
};

export type AdminTestDriveUpcomingRow = {
  id: string;
  dealerId: string;
  modelSlug: string;
  status: string;
  deliveryMode: string;
  homeCity: string | null;
  createdAt: Date;
  dealer: { name: string };
  user: { name: string };
  slot: { date: Date; startTime: string };
};

export type BuildAdminTestDriveOverviewInput = {
  now: Date;
  days: number;
  conversionWindowDays: number;
  dealerId?: string;
  statusCounts: AdminTestDriveStatusCount[];
  deliveryModeCounts: AdminTestDriveDeliveryCount[];
  modelStatusCounts: AdminTestDriveModelStatusCount[];
  dealerStatusCounts: AdminTestDriveDealerStatusCount[];
  upcomingDealerCounts: AdminTestDriveDealerCount[];
  dealers: AdminTestDriveDealer[];
  slotCapacityGroups: AdminTestDriveSlotCapacityGroup[];
  upcomingRows: AdminTestDriveUpcomingRow[];
  upcoming7dCount: number;
  todayCount: number;
  futureConfirmedCount: number;
  completedRows: AdminTestDriveCompletedRow[];
  completedTruncated: boolean;
  orders: AdminTestDriveOrderRow[];
  ordersTruncated: boolean;
};

export type AdminTestDriveOverviewQuery = {
  days: number;
  dealerId?: string;
  conversionWindowDays: number;
};

export type AdminTestDriveBookingsQuery = {
  status?: TestDriveStatus;
  dealerId?: string;
  page: number;
  limit: number;
};

const ADMIN_TEST_DRIVE_DEFINITIONS = {
  window:
    'Bookings counted by TestDrive.createdAt in the inclusive window [now - days, now].',
  capacityWindow:
    'TestDriveSlot.date (UTC midnight of the Vietnam service day, fixed UTC+7) in [todayServiceDay, todayServiceDay + days).',
  upcoming:
    'CONFIRMED bookings with slot.date in [todayServiceDay, todayServiceDay + 7 days), ordered earliest slot date/time first and capped at 50.',
  today:
    'Bookings whose slot.date equals today Vietnam service day (any status, not limited to the created-at window).',
  futureConfirmed:
    'CONFIRMED bookings with slot.date >= today Vietnam service day.',
  rates:
    'Basis points (1% = 100 bps, rounded to nearest integer): completionRateBps = completed / totalBookings; cancellationRateBps = cancelled / totalBookings; noShowRateBps = noShow / totalBookings; 0 when totalBookings = 0. Statuses are CONFIRMED, COMPLETED, CANCELLED and NO_SHOW (staff-marked no-show via the ADMIN-only transition endpoints).',
  conversion:
    'A COMPLETED booking in the window converts when the same userId has a non-CANCELLED Order at the same dealerId with Order.createdAt in the half-open interval [startOfServiceDay(slot.date), startOfServiceDay(slot.date) + conversionWindowDays * 24h). completedBookings = analyzed completed rows (cap 5000, ordered by createdAt asc, id asc); conversionRateBps = convertedBookings / completedBookings (0 when denominator is 0).',
  attribution:
    'attributedOrders = distinct Order ids matching at least one analyzed completed booking (cap 10000 fetched, ordered by createdAt asc, id asc); attributedGmvVnd = BigInt sum of Order.amountVnd for those distinct orders; attributedAvgOrderValueVnd = floor(attributedGmvVnd / attributedOrders), 0 when no attributed orders.',
  slotCapacity:
    'capacity/booked are sums of TestDriveSlot.capacity/booked over the capacity window; openCapacity = max(0, capacity - booked); utilizationBps = booked * 10000 / capacity (raw, never capped) or 0 when capacity = 0.',
  alerts:
    'HIGH_CANCELLATION: totalBookings >= 5 and cancellationRateBps >= 3000 (WARNING). HIGH_NO_SHOW: totalBookings >= 5 and noShowRateBps >= 2000 (WARNING). LOW_CONVERSION: completedBookings >= 5 and conversionRateBps < 1000 (WARNING). LOW_SLOT_UTILIZATION: capacity > 0 and utilizationBps < 3000 (WARNING below 1500, otherwise INFO).',
} as const;

function zeroFill(keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

function rateBps(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part * 10000) / total);
}

export function capacitySummary(capacity: number, booked: number): AdminTestDriveCapacity {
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

function startOfUtcDayMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * UTC midnight of the current Vietnam (UTC+7) service day. This mirrors how
 * `TestDriveSlot.date` is stamped: the Vietnam calendar date stored as UTC midnight.
 */
export function vietnamServiceDayStart(now: Date): Date {
  const shifted = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

function compareUpcoming(left: AdminTestDriveUpcomingRow, right: AdminTestDriveUpcomingRow): number {
  const dateDiff = left.slot.date.getTime() - right.slot.date.getTime();
  if (dateDiff !== 0) return dateDiff;
  const timeDiff = left.slot.startTime.localeCompare(right.slot.startTime);
  if (timeDiff !== 0) return timeDiff;
  return left.id.localeCompare(right.id);
}

function mapUpcoming(row: AdminTestDriveUpcomingRow) {
  return {
    id: row.id,
    dealerId: row.dealerId,
    dealerName: row.dealer.name,
    customerName: row.user.name,
    modelSlug: row.modelSlug,
    status: row.status,
    deliveryMode: row.deliveryMode,
    deliveryCity: row.homeCity ?? null,
    slot: { date: row.slot.date.toISOString(), startTime: row.slot.startTime },
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Pure control-tower aggregation for the admin test-drive operations console.
 *
 * Window semantics:
 * - Volume/status/delivery-mode/model/dealer breakdowns cover TestDrive rows
 *   whose `createdAt` falls in `[now - days, now]` (inclusive).
 * - Capacity covers TestDriveSlot.date in `[todayServiceDay, todayServiceDay + days)`
 *   where todayServiceDay is the current Vietnam (UTC+7) date stamped as UTC midnight.
 * - Upcoming agenda / upcoming7dCount cover CONFIRMED bookings whose slot.date is in
 *   `[todayServiceDay, todayServiceDay + 7d)`; futureConfirmedCount covers CONFIRMED
 *   bookings with slot.date >= todayServiceDay; todayCount covers bookings whose slot.date
 *   is today's service day.
 * - Conversion attribution: a COMPLETED booking in the window converts when the same
 *   userId has a non-CANCELLED Order at the same dealerId with Order.createdAt in
 *   `[startOfServiceDay(slot.date), startOfServiceDay(slot.date) + conversionWindowDays * 24h)`.
 *   Attributed orders are distinct across all analyzed completed bookings.
 */
export function buildAdminTestDriveOverview(input: BuildAdminTestDriveOverviewInput) {
  const { now, days, conversionWindowDays } = input;
  const from = new Date(now.getTime() - days * DAY_MS);
  const todayServiceDay = vietnamServiceDayStart(now);
  const capacityEnd = new Date(todayServiceDay.getTime() + days * DAY_MS);
  const conversionWindowMs = conversionWindowDays * DAY_MS;

  const byStatus = zeroFill(TEST_DRIVE_STATUSES);
  let totalBookings = 0;
  for (const row of input.statusCounts) {
    if (row.status in byStatus) byStatus[row.status] = (byStatus[row.status] ?? 0) + row.count;
    totalBookings += row.count;
  }
  const confirmed = byStatus.CONFIRMED ?? 0;
  const completed = byStatus.COMPLETED ?? 0;
  const cancelled = byStatus.CANCELLED ?? 0;
  const noShow = byStatus.NO_SHOW ?? 0;

  const byDeliveryMode = zeroFill(TEST_DRIVE_ADMIN_DELIVERY_MODES);
  for (const row of input.deliveryModeCounts) {
    if (row.deliveryMode in byDeliveryMode) {
      byDeliveryMode[row.deliveryMode] = (byDeliveryMode[row.deliveryMode] ?? 0) + row.count;
    }
  }

  // --- Conversion attribution -------------------------------------------------
  // Bucket non-cancelled orders by (userId, dealerId), sorted by createdAt.
  type OrderBucketEntry = { id: string; amount: bigint; time: number; status: string };
  const orderBuckets = new Map<string, OrderBucketEntry[]>();
  const orderAmounts = new Map<string, bigint>();
  for (const order of input.orders) {
    if (order.status === 'CANCELLED') continue;
    const key = `${order.userId}\u0000${order.dealerId}`;
    const list = orderBuckets.get(key);
    const entry: OrderBucketEntry = {
      id: order.id,
      amount: BigInt(order.amountVnd),
      time: order.createdAt.getTime(),
      status: order.status,
    };
    if (list) list.push(entry);
    else orderBuckets.set(key, [entry]);
    orderAmounts.set(order.id, entry.amount);
  }
  for (const list of orderBuckets.values()) {
    list.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }

  const completedByDealer = new Map<string, number>();
  const completedByModel = new Map<string, number>();
  const convertedByDealer = new Map<string, number>();
  const convertedByModel = new Map<string, number>();
  const attributedOrderIds = new Set<string>();
  const dealerOrderIds = new Map<string, Set<string>>();
  const modelOrderIds = new Map<string, Set<string>>();
  let convertedBookings = 0;

  function addScopedOrder(map: Map<string, Set<string>>, scope: string, orderId: string) {
    let set = map.get(scope);
    if (!set) {
      set = new Set<string>();
      map.set(scope, set);
    }
    set.add(orderId);
  }

  for (const booking of input.completedRows) {
    completedByDealer.set(booking.dealerId, (completedByDealer.get(booking.dealerId) ?? 0) + 1);
    completedByModel.set(booking.modelSlug, (completedByModel.get(booking.modelSlug) ?? 0) + 1);

    const windowStart = startOfUtcDayMs(booking.slot.date);
    const windowEndExclusive = windowStart + conversionWindowMs;
    const bucket = orderBuckets.get(`${booking.userId}\u0000${booking.dealerId}`) ?? [];
    if (bucket.length === 0) continue;

    // Lower bound: first order with createdAt >= windowStart.
    let lo = 0;
    let hi = bucket.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bucket[mid].time < windowStart) lo = mid + 1;
      else hi = mid;
    }
    let matched = false;
    for (let index = lo; index < bucket.length; index++) {
      const order = bucket[index];
      if (order.time >= windowEndExclusive) break;
      matched = true;
      attributedOrderIds.add(order.id);
      addScopedOrder(dealerOrderIds, booking.dealerId, order.id);
      addScopedOrder(modelOrderIds, booking.modelSlug, order.id);
    }
    if (matched) {
      convertedBookings += 1;
      convertedByDealer.set(booking.dealerId, (convertedByDealer.get(booking.dealerId) ?? 0) + 1);
      convertedByModel.set(booking.modelSlug, (convertedByModel.get(booking.modelSlug) ?? 0) + 1);
    }
  }

  function sumOrderSet(ids: Set<string> | undefined): bigint {
    if (!ids || ids.size === 0) return 0n;
    let sum = 0n;
    for (const id of ids) sum += orderAmounts.get(id) ?? 0n;
    return sum;
  }

  const attributedGmvVnd = sumOrderSet(attributedOrderIds);
  const attributedOrders = attributedOrderIds.size;
  const attributedAvgOrderValueVnd =
    attributedOrders > 0 ? attributedGmvVnd / BigInt(attributedOrders) : 0n;
  const completedBookings = input.completedRows.length;

  // --- Dealer breakdown --------------------------------------------------------
  const dealerMap = new Map(input.dealers.map((dealer) => [dealer.id, dealer]));
  const upcomingDealerMap = new Map(input.upcomingDealerCounts.map((row) => [row.dealerId, row.count]));
  const slotDealerMap = new Map(input.slotCapacityGroups.map((row) => [row.dealerId, row]));
  const dealerAcc = new Map<string, { total: number; byStatus: Record<string, number> }>();
  const ensureDealer = (dealerId: string) => {
    let entry = dealerAcc.get(dealerId);
    if (!entry) {
      entry = { total: 0, byStatus: zeroFill(TEST_DRIVE_STATUSES) };
      dealerAcc.set(dealerId, entry);
    }
    return entry;
  };
  for (const row of input.dealerStatusCounts) {
    const entry = ensureDealer(row.dealerId);
    if (row.status in entry.byStatus) entry.byStatus[row.status] = (entry.byStatus[row.status] ?? 0) + row.count;
    entry.total += row.count;
  }
  for (const row of input.slotCapacityGroups) ensureDealer(row.dealerId);
  for (const row of input.upcomingDealerCounts) ensureDealer(row.dealerId);
  for (const dealerId of completedByDealer.keys()) ensureDealer(dealerId);

  const byDealer = [...dealerAcc.entries()]
    .map(([dealerId, entry]) => {
      const dealer = dealerMap.get(dealerId);
      const capacityGroup = slotDealerMap.get(dealerId);
      const dealerCompleted = completedByDealer.get(dealerId) ?? 0;
      const dealerConverted = convertedByDealer.get(dealerId) ?? 0;
      return {
        dealerId,
        dealerName: dealer?.name ?? dealerId,
        province: dealer?.province ?? '',
        total: entry.total,
        confirmed: entry.byStatus.CONFIRMED ?? 0,
        completed: entry.byStatus.COMPLETED ?? 0,
        cancelled: entry.byStatus.CANCELLED ?? 0,
        noShow: entry.byStatus.NO_SHOW ?? 0,
        upcoming7d: upcomingDealerMap.get(dealerId) ?? 0,
        completedBookings: dealerCompleted,
        convertedBookings: dealerConverted,
        conversionRateBps: rateBps(dealerConverted, dealerCompleted),
        attributedGmvVnd: sumOrderSet(dealerOrderIds.get(dealerId)).toString(),
        slotCapacity: capacitySummary(capacityGroup?.capacity ?? 0, capacityGroup?.booked ?? 0),
      };
    })
    .sort(
      (left, right) =>
        right.total - left.total ||
        left.dealerName.localeCompare(right.dealerName) ||
        left.dealerId.localeCompare(right.dealerId),
    );

  // --- Model breakdown ---------------------------------------------------------
  const modelAcc = new Map<string, { total: number; byStatus: Record<string, number> }>();
  for (const row of input.modelStatusCounts) {
    let entry = modelAcc.get(row.modelSlug);
    if (!entry) {
      entry = { total: 0, byStatus: zeroFill(TEST_DRIVE_STATUSES) };
      modelAcc.set(row.modelSlug, entry);
    }
    if (row.status in entry.byStatus) entry.byStatus[row.status] = (entry.byStatus[row.status] ?? 0) + row.count;
    entry.total += row.count;
  }
  for (const modelSlug of completedByModel.keys()) {
    if (!modelAcc.has(modelSlug)) {
      modelAcc.set(modelSlug, { total: 0, byStatus: zeroFill(TEST_DRIVE_STATUSES) });
    }
  }
  const byModel = [...modelAcc.entries()]
    .map(([modelSlug, entry]) => {
      const modelCompleted = completedByModel.get(modelSlug) ?? 0;
      const modelConverted = convertedByModel.get(modelSlug) ?? 0;
      return {
        modelSlug,
        total: entry.total,
        confirmed: entry.byStatus.CONFIRMED ?? 0,
        completed: entry.byStatus.COMPLETED ?? 0,
        cancelled: entry.byStatus.CANCELLED ?? 0,
        noShow: entry.byStatus.NO_SHOW ?? 0,
        completedBookings: modelCompleted,
        convertedBookings: modelConverted,
        conversionRateBps: rateBps(modelConverted, modelCompleted),
        attributedGmvVnd: sumOrderSet(modelOrderIds.get(modelSlug)).toString(),
      };
    })
    .sort((left, right) => right.total - left.total || left.modelSlug.localeCompare(right.modelSlug));

  // --- Slot capacity -----------------------------------------------------------
  const totalCapacity = input.slotCapacityGroups.reduce((sum, row) => sum + Math.max(0, row.capacity), 0);
  const totalBooked = input.slotCapacityGroups.reduce((sum, row) => sum + Math.max(0, row.booked), 0);
  const slotCapacity = capacitySummary(totalCapacity, totalBooked);

  // --- Upcoming agenda ---------------------------------------------------------
  const upcomingSorted = [...input.upcomingRows].sort(compareUpcoming);
  const upcomingTruncated = upcomingSorted.length > ADMIN_TEST_DRIVE_UPCOMING_LIMIT;
  const upcoming = upcomingSorted.slice(0, ADMIN_TEST_DRIVE_UPCOMING_LIMIT).map(mapUpcoming);

  // --- Rates & alerts ----------------------------------------------------------
  const completionRateBps = rateBps(completed, totalBookings);
  const cancellationRateBps = rateBps(cancelled, totalBookings);
  const noShowRateBps = rateBps(noShow, totalBookings);
  const conversionRateBps = rateBps(convertedBookings, completedBookings);

  const alerts: AdminTestDriveAlert[] = [];
  if (totalBookings >= 5 && cancellationRateBps >= 3000) {
    alerts.push({
      code: 'HIGH_CANCELLATION',
      severity: 'WARNING',
      count: cancelled,
      valueBps: cancellationRateBps,
      message: `Tỷ lệ hủy lịch lái thử trong ${days} ngày qua ở mức ${formatPercentBps(cancellationRateBps)} (${cancelled}/${totalBookings} lịch).`,
    });
  }
  if (totalBookings >= 5 && noShowRateBps >= 2000) {
    alerts.push({
      code: 'HIGH_NO_SHOW',
      severity: 'WARNING',
      count: noShow,
      valueBps: noShowRateBps,
      message: `Tỷ lệ khách vắng mặt trong ${days} ngày qua ở mức ${formatPercentBps(noShowRateBps)} (${noShow}/${totalBookings} lịch).`,
    });
  }
  if (completedBookings >= 5 && conversionRateBps < 1000) {
    alerts.push({
      code: 'LOW_CONVERSION',
      severity: 'WARNING',
      count: completedBookings,
      valueBps: conversionRateBps,
      message: `Tỷ lệ chuyển đổi lái thử sang đơn hàng chỉ đạt ${formatPercentBps(conversionRateBps)} (${convertedBookings}/${completedBookings} lịch hoàn tất trong ${days} ngày).`,
    });
  }
  if (slotCapacity.capacity > 0 && slotCapacity.utilizationBps < ADMIN_TEST_DRIVE_LOW_UTILIZATION_BPS) {
    const lowDealerCount = input.slotCapacityGroups.filter(
      (row) =>
        row.capacity > 0 &&
        capacitySummary(row.capacity, row.booked).utilizationBps < ADMIN_TEST_DRIVE_LOW_UTILIZATION_BPS,
    ).length;
    alerts.push({
      code: 'LOW_SLOT_UTILIZATION',
      severity:
        slotCapacity.utilizationBps < ADMIN_TEST_DRIVE_LOW_UTILIZATION_WARNING_BPS ? 'WARNING' : 'INFO',
      count: lowDealerCount,
      valueBps: slotCapacity.utilizationBps,
      message: `Công suất khung giờ lái thử ${days} ngày tới mới đạt ${formatPercentBps(slotCapacity.utilizationBps)} (${totalBooked}/${totalCapacity} lượt).`,
    });
  }

  return {
    generatedAt: now.toISOString(),
    days,
    conversionWindowDays,
    dealerId: input.dealerId ?? null,
    window: {
      from: from.toISOString(),
      to: now.toISOString(),
      days,
      basis: 'createdAt' as const,
    },
    capacityWindow: {
      from: todayServiceDay.toISOString(),
      toExclusive: capacityEnd.toISOString(),
      days,
      basis: 'slot.date' as const,
    },
    conversionWindow: {
      days: conversionWindowDays,
      basis: 'Order.createdAt' as const,
      interval: 'half-open [startOfServiceDay(slot.date), startOfServiceDay(slot.date) + conversionWindowDays * 24h)' as const,
    },
    summary: {
      totalBookings,
      byStatus,
      byDeliveryMode,
      completionRateBps,
      cancellationRateBps,
      noShowCount: noShow,
      noShowRateBps,
      upcoming7dCount: input.upcoming7dCount,
      todayCount: input.todayCount,
      futureConfirmedCount: input.futureConfirmedCount,
      slotCapacity,
      completedBookings,
      convertedBookings,
      conversionRateBps,
      attributedOrders,
      attributedGmvVnd: attributedGmvVnd.toString(),
      attributedAvgOrderValueVnd: attributedAvgOrderValueVnd.toString(),
    },
    byDealer,
    byModel,
    upcoming,
    alerts,
    truncated: {
      completedBookings: input.completedTruncated,
      orders: input.ordersTruncated,
      upcoming: upcomingTruncated,
    },
    limits: {
      completedBookings: ADMIN_TEST_DRIVE_COMPLETED_CAP,
      orders: ADMIN_TEST_DRIVE_ORDER_CAP,
      upcoming: ADMIN_TEST_DRIVE_UPCOMING_LIMIT,
      upcomingWindowDays: ADMIN_TEST_DRIVE_UPCOMING_WINDOW_DAYS,
    },
    definitions: { ...ADMIN_TEST_DRIVE_DEFINITIONS },
  };
}

/** RFC-4180-style cell escaping; every scalar is neutralized against spreadsheet formula injection. */
export function csvCell(value: string | number | bigint | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | bigint | null | undefined>): string {
  return values.map(csvCell).join(',');
}

export type AdminTestDriveOverview = ReturnType<typeof buildAdminTestDriveOverview>;

/**
 * Sectioned CSV export (summary, dealer, model, alerts). Pure function so the
 * layout, escaping and formula neutralization are testable without a database.
 */
export function buildTestDrivePerformanceCsv(report: AdminTestDriveOverview): string {
  const header = 'section,key,label,total,confirmed,completed,cancelled,rate_bps,gmv_vnd,extra';
  const lines: string[] = [header];
  const summary = report.summary;

  lines.push(
    csvLine([
      'window',
      'window',
      `${report.window.from}..${report.window.to}`,
      '',
      '',
      '',
      '',
      '',
      '',
      `days=${report.days};conversion_window_days=${report.conversionWindowDays};capacity_from=${report.capacityWindow.from};capacity_to_exclusive=${report.capacityWindow.toExclusive};dealer_id=${report.dealerId ?? ''};truncated_completed=${report.truncated.completedBookings};truncated_orders=${report.truncated.orders}`,
    ]),
  );

  lines.push(
    csvLine([
      'summary',
      'bookings',
      'Tổng lịch lái thử',
      summary.totalBookings,
      summary.byStatus.CONFIRMED ?? 0,
      summary.byStatus.COMPLETED ?? 0,
      summary.byStatus.CANCELLED ?? 0,
      summary.completionRateBps,
      '',
      `cancellation_rate_bps=${summary.cancellationRateBps};no_show=${summary.byStatus.NO_SHOW ?? 0};no_show_rate_bps=${summary.noShowRateBps};upcoming_7d=${summary.upcoming7dCount};today=${summary.todayCount};future_confirmed=${summary.futureConfirmedCount}`,
    ]),
  );

  for (const [mode, count] of Object.entries(summary.byDeliveryMode)) {
    lines.push(csvLine(['summary', `delivery_${mode}`, mode, count, '', '', '', '', '', '']));
  }

  lines.push(
    csvLine([
      'summary',
      'slot_capacity',
      'Công suất khung giờ',
      summary.slotCapacity.capacity,
      summary.slotCapacity.booked,
      summary.slotCapacity.openCapacity,
      '',
      summary.slotCapacity.utilizationBps,
      '',
      `capacity=${summary.slotCapacity.capacity};booked=${summary.slotCapacity.booked};open=${summary.slotCapacity.openCapacity};utilization_bps=${summary.slotCapacity.utilizationBps}`,
    ]),
  );

  lines.push(
    csvLine([
      'summary',
      'conversion',
      'Chuyển đổi lái thử',
      summary.completedBookings,
      summary.convertedBookings,
      summary.attributedOrders,
      '',
      summary.conversionRateBps,
      summary.attributedGmvVnd,
      `attributed_orders=${summary.attributedOrders};attributed_avg_order_value_vnd=${summary.attributedAvgOrderValueVnd}`,
    ]),
  );

  for (const dealer of report.byDealer) {
    lines.push(
      csvLine([
        'dealer',
        dealer.dealerId,
        dealer.dealerName,
        dealer.total,
        dealer.confirmed,
        dealer.completed,
        dealer.cancelled,
        dealer.conversionRateBps,
        dealer.attributedGmvVnd,
        `province=${dealer.province};no_show=${dealer.noShow};upcoming_7d=${dealer.upcoming7d};completed_bookings=${dealer.completedBookings};converted_bookings=${dealer.convertedBookings};capacity=${dealer.slotCapacity.capacity};booked=${dealer.slotCapacity.booked};open_capacity=${dealer.slotCapacity.openCapacity};utilization_bps=${dealer.slotCapacity.utilizationBps}`,
      ]),
    );
  }

  for (const model of report.byModel) {
    lines.push(
      csvLine([
        'model',
        model.modelSlug,
        model.modelSlug,
        model.total,
        model.confirmed,
        model.completed,
        model.cancelled,
        model.conversionRateBps,
        model.attributedGmvVnd,
        `no_show=${model.noShow};completed_bookings=${model.completedBookings};converted_bookings=${model.convertedBookings}`,
      ]),
    );
  }

  for (const alert of report.alerts) {
    lines.push(
      csvLine([
        'alert',
        alert.code,
        alert.message,
        alert.count,
        '',
        '',
        '',
        alert.valueBps,
        '',
        `severity=${alert.severity};count=${alert.count};value_bps=${alert.valueBps}`,
      ]),
    );
  }

  return lines.join('\n');
}

const APPOINTMENT_BOOKING_SELECT = {
  id: true,
  userId: true,
  dealerId: true,
  modelSlug: true,
  status: true,
  deliveryMode: true,
  homeCity: true,
  createdAt: true,
  dealer: { select: { name: true } },
  user: { select: { name: true } },
  slot: { select: { date: true, startTime: true } },
} satisfies Prisma.TestDriveSelect;

type AdminTestDriveBookingRow = Prisma.TestDriveGetPayload<{ select: typeof APPOINTMENT_BOOKING_SELECT }>;

function mapBookingRow(row: AdminTestDriveBookingRow) {
  return {
    id: row.id,
    userId: row.userId,
    customerName: row.user.name,
    dealerId: row.dealerId,
    dealerName: row.dealer.name,
    modelSlug: row.modelSlug,
    status: row.status,
    deliveryMode: row.deliveryMode,
    deliveryCity: row.homeCity ?? null,
    slot: { date: row.slot.date.toISOString(), startTime: row.slot.startTime },
    createdAt: row.createdAt.toISOString(),
    allowedActions: (row.status === 'CONFIRMED' ? [...TEST_DRIVE_ADMIN_ACTIONS] : []) as TestDriveAdminAction[],
  };
}

@Injectable()
export class AdminTestDriveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Cross-dealer test-drive operations & lead conversion control tower. Every
   * query is bounded: grouped counts are exact aggregates, completed bookings
   * and attribution orders are capped with explicit truncation flags.
   */
  async overview(query: AdminTestDriveOverviewQuery) {
    const { days, dealerId, conversionWindowDays } = query;
    const now = new Date();
    const from = new Date(now.getTime() - days * DAY_MS);
    const todayServiceDay = vietnamServiceDayStart(now);
    const nextServiceDay = new Date(todayServiceDay.getTime() + DAY_MS);
    const capacityEnd = new Date(todayServiceDay.getTime() + days * DAY_MS);
    const upcomingEnd = new Date(
      todayServiceDay.getTime() + ADMIN_TEST_DRIVE_UPCOMING_WINDOW_DAYS * DAY_MS,
    );
    const dealerFilter: Prisma.TestDriveWhereInput = dealerId ? { dealerId } : {};

    const windowWhere: Prisma.TestDriveWhereInput = {
      ...dealerFilter,
      createdAt: { gte: from, lte: now },
    };
    const upcomingWhere: Prisma.TestDriveWhereInput = {
      ...dealerFilter,
      status: 'CONFIRMED',
      slot: { date: { gte: todayServiceDay, lt: upcomingEnd } },
    };
    const todayWhere: Prisma.TestDriveWhereInput = {
      ...dealerFilter,
      slot: { date: { gte: todayServiceDay, lt: nextServiceDay } },
    };
    const futureConfirmedWhere: Prisma.TestDriveWhereInput = {
      ...dealerFilter,
      status: 'CONFIRMED',
      slot: { date: { gte: todayServiceDay } },
    };
    const completedWhere: Prisma.TestDriveWhereInput = {
      ...dealerFilter,
      status: 'COMPLETED',
      createdAt: { gte: from, lte: now },
    };
    const slotWhere: Prisma.TestDriveSlotWhereInput = {
      ...(dealerId ? { dealerId } : {}),
      date: { gte: todayServiceDay, lt: capacityEnd },
    };

    const [
      statusGroups,
      deliveryGroups,
      modelGroups,
      dealerStatusGroups,
      upcomingDealerGroups,
      slotGroups,
      upcoming7dCount,
      todayCount,
      futureConfirmedCount,
      upcomingRowsRaw,
      completedRowsRaw,
    ] = await Promise.all([
      this.prisma.testDrive.groupBy({ by: ['status'], where: windowWhere, _count: { _all: true } }),
      this.prisma.testDrive.groupBy({ by: ['deliveryMode'], where: windowWhere, _count: { _all: true } }),
      this.prisma.testDrive.groupBy({
        by: ['modelSlug', 'status'],
        where: windowWhere,
        _count: { _all: true },
      }),
      this.prisma.testDrive.groupBy({
        by: ['dealerId', 'status'],
        where: windowWhere,
        _count: { _all: true },
      }),
      this.prisma.testDrive.groupBy({
        by: ['dealerId'],
        where: upcomingWhere,
        _count: { _all: true },
      }),
      this.prisma.testDriveSlot.groupBy({
        by: ['dealerId'],
        where: slotWhere,
        _sum: { capacity: true, booked: true },
      }),
      this.prisma.testDrive.count({ where: upcomingWhere }),
      this.prisma.testDrive.count({ where: todayWhere }),
      this.prisma.testDrive.count({ where: futureConfirmedWhere }),
      this.prisma.testDrive.findMany({
        where: upcomingWhere,
        orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }, { id: 'asc' }],
        take: ADMIN_TEST_DRIVE_UPCOMING_LIMIT + 1,
        select: {
          id: true,
          dealerId: true,
          modelSlug: true,
          status: true,
          deliveryMode: true,
          homeCity: true,
          createdAt: true,
          dealer: { select: { name: true } },
          user: { select: { name: true } },
          slot: { select: { date: true, startTime: true } },
        },
      }),
      this.prisma.testDrive.findMany({
        where: completedWhere,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ADMIN_TEST_DRIVE_COMPLETED_CAP + 1,
        select: {
          id: true,
          userId: true,
          dealerId: true,
          modelSlug: true,
          slot: { select: { date: true } },
        },
      }),
    ]);

    const completedTruncated = completedRowsRaw.length > ADMIN_TEST_DRIVE_COMPLETED_CAP;
    const completedRows = completedRowsRaw.slice(0, ADMIN_TEST_DRIVE_COMPLETED_CAP);

    const dealerIds = new Set<string>();
    for (const group of dealerStatusGroups) dealerIds.add(group.dealerId);
    for (const group of slotGroups) dealerIds.add(group.dealerId);
    for (const group of upcomingDealerGroups) dealerIds.add(group.dealerId);
    for (const row of completedRows) dealerIds.add(row.dealerId);

    let orders: AdminTestDriveOrderRow[] = [];
    let ordersTruncated = false;
    if (completedRows.length > 0) {
      const userIds = [...new Set(completedRows.map((row) => row.userId))];
      const orderDealerIds = [...new Set(completedRows.map((row) => row.dealerId))];
      let minStart = Number.POSITIVE_INFINITY;
      let maxEnd = Number.NEGATIVE_INFINITY;
      for (const row of completedRows) {
        const start = startOfUtcDayMs(row.slot.date);
        if (start < minStart) minStart = start;
        const end = start + conversionWindowDays * DAY_MS;
        if (end > maxEnd) maxEnd = end;
      }
      const ordersRaw = await this.prisma.order.findMany({
        where: {
          userId: { in: userIds },
          dealerId: { in: orderDealerIds },
          status: { not: 'CANCELLED' },
          createdAt: { gte: new Date(minStart), lt: new Date(maxEnd) },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ADMIN_TEST_DRIVE_ORDER_CAP + 1,
        select: {
          id: true,
          userId: true,
          dealerId: true,
          amountVnd: true,
          createdAt: true,
          status: true,
        },
      });
      ordersTruncated = ordersRaw.length > ADMIN_TEST_DRIVE_ORDER_CAP;
      orders = ordersRaw.slice(0, ADMIN_TEST_DRIVE_ORDER_CAP);
    }

    const dealers = dealerIds.size
      ? await this.prisma.dealer.findMany({
          where: { id: { in: [...dealerIds] } },
          select: { id: true, name: true, province: true },
        })
      : [];

    return buildAdminTestDriveOverview({
      now,
      days,
      conversionWindowDays,
      dealerId,
      statusCounts: statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
      deliveryModeCounts: deliveryGroups.map((group) => ({
        deliveryMode: group.deliveryMode,
        count: group._count._all,
      })),
      modelStatusCounts: modelGroups.map((group) => ({
        modelSlug: group.modelSlug,
        status: group.status,
        count: group._count._all,
      })),
      dealerStatusCounts: dealerStatusGroups.map((group) => ({
        dealerId: group.dealerId,
        status: group.status,
        count: group._count._all,
      })),
      upcomingDealerCounts: upcomingDealerGroups.map((group) => ({
        dealerId: group.dealerId,
        count: group._count._all,
      })),
      dealers,
      slotCapacityGroups: slotGroups.map((group) => ({
        dealerId: group.dealerId,
        capacity: group._sum.capacity ?? 0,
        booked: group._sum.booked ?? 0,
      })),
      upcomingRows: upcomingRowsRaw as AdminTestDriveUpcomingRow[],
      upcoming7dCount,
      todayCount,
      futureConfirmedCount,
      completedRows,
      completedTruncated,
      orders,
      ordersTruncated,
    });
  }

  /** Marks a CONFIRMED booking as COMPLETED (staff check-in/out action). */
  complete(actorId: string, id: string) {
    return this.transition(actorId, id, 'COMPLETED', 'TEST_DRIVE_COMPLETED');
  }

  /** Marks a CONFIRMED booking as NO_SHOW (customer did not attend). */
  markNoShow(actorId: string, id: string) {
    return this.transition(actorId, id, 'NO_SHOW', 'TEST_DRIVE_NO_SHOW');
  }

  /**
   * Single legal admin edge: CONFIRMED -> COMPLETED | NO_SHOW. The conditional
   * updateMany keeps concurrent actions linearizable; audit + customer inbox
   * notification share the same transaction as the status claim.
   */
  private async transition(actorId: string, id: string, to: 'COMPLETED' | 'NO_SHOW', action: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const booking = await tx.testDrive.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          dealerId: true,
          modelSlug: true,
          status: true,
          dealer: { select: { name: true } },
          slot: { select: { date: true, startTime: true } },
        },
      });
      if (!booking) throw new NotFoundException(TEST_DRIVE_ERRORS.notFound);
      if (booking.status !== 'CONFIRMED') {
        throw new ConflictException(`${TEST_DRIVE_ERRORS.transitionIllegal} (current: ${booking.status})`);
      }
      const claimed = await tx.testDrive.updateMany({
        where: { id, status: 'CONFIRMED' },
        data: { status: to },
      });
      if (claimed.count === 0) {
        throw new ConflictException(`${TEST_DRIVE_ERRORS.transitionIllegal} (state changed)`);
      }
      await this.audit.record(tx, {
        actorId,
        action,
        resource: 'TestDrive',
        resourceId: id,
        meta: {
          dealerId: booking.dealerId,
          modelSlug: booking.modelSlug,
          from: 'CONFIRMED',
          to,
          slotDate: booking.slot.date.toISOString(),
          startTime: booking.slot.startTime,
        },
      });
      const completed = to === 'COMPLETED';
      await this.notifications.notify(
        booking.userId,
        completed ? 'TEST_DRIVE_COMPLETED' : 'TEST_DRIVE_NO_SHOW',
        completed ? 'Lịch lái thử đã hoàn tất' : 'Lịch lái thử chưa đến',
        completed
          ? `Lịch lái thử ${booking.modelSlug} tại ${booking.dealer.name} đã được ghi nhận hoàn tất.`
          : `Lịch lái thử ${booking.modelSlug} tại ${booking.dealer.name} đã được ghi nhận vắng mặt.`,
        '/me?tab=testdrives',
        tx,
      );
      return {
        id: booking.id,
        status: to,
        dealerId: booking.dealerId,
        modelSlug: booking.modelSlug,
        slot: { date: booking.slot.date.toISOString(), startTime: booking.slot.startTime },
      };
    });
  }

  async listBookings(query: AdminTestDriveBookingsQuery) {
    const where: Prisma.TestDriveWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.dealerId) where.dealerId = query.dealerId;

    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.testDrive.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
        select: APPOINTMENT_BOOKING_SELECT,
      }),
      this.prisma.testDrive.count({ where }),
    ]);

    const pages = total === 0 ? 0 : Math.ceil(total / query.limit);
    return {
      data: rows.map((row) => mapBookingRow(row as AdminTestDriveBookingRow)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        pages,
        hasNext: query.page < pages,
      },
    };
  }
}
