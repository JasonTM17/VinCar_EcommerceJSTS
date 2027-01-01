/**
 * Pure normalization + chart math for the customer `/me` overview strip.
 *
 * Everything here reuses data the portal already loads (`GET /orders`,
 * `/me/test-drives`, `/me/service-bookings`, `/me/finance`) — no extra network
 * calls — and tolerates partial/legacy payloads so a missing field can never
 * crash the landing page. Kept framework-free so node:test can import it.
 */

export type CustomerOverviewTab =
  | "orders"
  | "testdrives"
  | "service"
  | "tradein"
  | "referral"
  | "reviews"
  | "notifications"
  | "club";

export type OverviewUiState = "loading" | "ready" | "partial" | "error";

export const OVERVIEW_FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

export interface OverviewRefundLike {
  amountVnd?: string | number | null;
  status?: string | null;
}

export interface OverviewOrderLike {
  id?: string;
  status?: string | null;
  depositVnd?: string | number | null;
  amountVnd?: string | number | null;
  createdAt?: string | null;
  quote?: { totalVnd?: string | number | null } | null;
  refunds?: ReadonlyArray<OverviewRefundLike> | null;
}

export interface OverviewTestDriveLike {
  status?: string | null;
  slot?: { date?: string | null; startTime?: string | null } | null;
}

export interface OverviewServiceBookingLike {
  status?: string | null;
  scheduledAt?: string | null;
  slot?: { date?: string | null; startTime?: string | null } | null;
}

export interface OverviewMonthLike {
  month?: string | null;
  orders?: number | string | null;
  spendVnd?: string | number | null;
  depositsPaidVnd?: string | number | null;
}

export interface OverviewNextTierLike {
  tier?: string | null;
  tierLabel?: string | null;
  requiredPoints?: number | string | null;
  remainingPoints?: number | string | null;
}

export interface OverviewRedemptionLike {
  status?: string | null;
}

export interface OverviewLoyaltyLike {
  tier?: string | null;
  tierLabel?: string | null;
  points?: number | string | null;
  lifetimePoints?: number | string | null;
  redeemedPoints?: number | string | null;
  nextTier?: OverviewNextTierLike | null;
  spendVnd?: string | number | null;
  vouchersRedeemed?: number | string | null;
  vouchersAvailable?: number | string | null;
  recentRedemptions?: ReadonlyArray<OverviewRedemptionLike> | null;
}

export interface OverviewFinanceTotalsLike {
  orders?: number | string | null;
  activeOrders?: number | string | null;
  deliveredOrders?: number | string | null;
  cancelledOrders?: number | string | null;
  totalOrderValueVnd?: string | number | null;
  totalDepositsPaidVnd?: string | number | null;
  pendingRefundsVnd?: string | number | null;
  couponSavingsVnd?: string | number | null;
}

export interface OverviewFinanceLike {
  totals?: OverviewFinanceTotalsLike | null;
  refunds?: { pendingCount?: number | string | null } | null;
  monthly?: ReadonlyArray<OverviewMonthLike> | null;
  loyalty?: OverviewLoyaltyLike | null;
}

export interface OverviewErrors {
  orders?: boolean;
  testDrives?: boolean;
  serviceBookings?: boolean;
  finance?: boolean;
}

export interface CustomerOverviewInput {
  orders?: ReadonlyArray<OverviewOrderLike> | null;
  testDrives?: ReadonlyArray<OverviewTestDriveLike> | null;
  serviceBookings?: ReadonlyArray<OverviewServiceBookingLike> | null;
  finance?: OverviewFinanceLike | null;
  errors?: OverviewErrors | null;
  loading?: boolean;
  now?: Date | string | number;
}

export interface OverviewMonthPoint {
  month: string;
  shortLabel: string;
  longLabel: string;
  orders: number;
  spendVnd: string;
  depositsVnd: string;
}

export interface OverviewChartBar extends OverviewMonthPoint {
  spendRatio: number;
  depositRatio: number;
}

export interface OverviewChartModel {
  bars: OverviewChartBar[];
  maxValue: number;
  totalSpendValue: number;
  totalDepositsValue: number;
  totalOrders: number;
  hasData: boolean;
}

export interface OverviewLoyaltyModel {
  available: boolean;
  tier: string;
  tierLabel: string;
  points: number;
  lifetimePoints: number;
  redeemedPoints: number;
  nextTier: {
    tier: string;
    tierLabel: string;
    requiredPoints: number;
    remainingPoints: number;
  } | null;
  progressPercent: number;
  vouchersAvailable: number;
  vouchersRedeemed: number;
}

export interface OverviewTotalsModel {
  orders: number;
  activeOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalOrderValueVnd: string;
  totalDepositsPaidVnd: string;
  pendingRefundsVnd: string;
  pendingRefundsCount: number;
  couponSavingsVnd: string;
}

export interface OverviewAppointmentsModel {
  upcomingCount: number;
  nextAt: string | null;
  nextLabel: string | null;
  nextKind: "testdrive" | "service" | null;
}

export interface CustomerOverviewModel {
  states: {
    finance: OverviewUiState;
    orders: OverviewUiState;
    loyalty: OverviewUiState;
    appointments: OverviewUiState;
  };
  totals: OverviewTotalsModel;
  loyalty: OverviewLoyaltyModel;
  appointments: OverviewAppointmentsModel;
  monthly: OverviewMonthPoint[];
  chart: OverviewChartModel;
  hasError: boolean;
}

const ACTIVE_ORDER_STATUSES: readonly string[] = ["PENDING_DEPOSIT", "DEPOSIT_PAID", "ALLOCATED"];
const PAID_DEPOSIT_STATUSES: readonly string[] = ["DEPOSIT_PAID", "ALLOCATED", "DELIVERED"];
const UPCOMING_SERVICE_STATUSES: readonly string[] = ["BOOKED", "CONFIRMED"];
const MAX_OVERVIEW_MONTHS = 12;

const TIER_LABELS: Record<string, string> = {
  BRONZE: "Đồng",
  SILVER: "Bạc",
  GOLD: "Vàng",
  PLATINUM: "Bạch kim",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Defensive non-negative integer counter; malformed input becomes 0. */
export function overviewCount(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

/** Exact non-negative integer VND string (BigInt-safe), "0" for invalid/negative input. */
export function overviewAmount(value: unknown): string {
  if (typeof value === "bigint") return value > 0n ? value.toString() : "0";
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return "0";
    try {
      return BigInt(Math.trunc(value)).toString();
    } catch {
      return "0";
    }
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return "0";
    try {
      const parsed = BigInt(trimmed);
      return parsed > 0n ? parsed.toString() : "0";
    } catch {
      return "0";
    }
  }
  return "0";
}

/** Sums VND values without a float round-trip. */
export function sumOverviewAmounts(values: ReadonlyArray<unknown>): string {
  let total = 0n;
  for (const value of values) {
    const amount = overviewAmount(value);
    if (amount !== "0") total += BigInt(amount);
  }
  return total.toString();
}

function amountToChartNumber(value: unknown): number {
  const amount = overviewAmount(value);
  if (amount === "0") return 0;
  const n = Number(amount);
  if (!Number.isFinite(n)) return Number.MAX_SAFE_INTEGER;
  return Math.min(n, Number.MAX_SAFE_INTEGER);
}

export function overviewTierLabel(tier: unknown, label?: unknown): string {
  const explicit = typeof label === "string" ? label.trim() : "";
  if (explicit) return explicit;
  const key = typeof tier === "string" ? tier.trim() : "";
  if (!key) return TIER_LABELS.BRONZE;
  return TIER_LABELS[key] ?? key;
}

function trimNumberVi(n: number): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(n);
}

/** Compact Vietnamese VND label for chart axes (e.g. 1250000 -> "1,3 tr"). */
export function compactOverviewVnd(value: unknown): string {
  const n = Math.max(0, Number(value ?? 0));
  if (!Number.isFinite(n)) return "0 đ";
  if (n >= 1_000_000_000) return `${trimNumberVi(n / 1_000_000_000)} tỷ`;
  if (n >= 1_000_000) return `${trimNumberVi(n / 1_000_000)} tr`;
  if (n >= 1_000) return `${trimNumberVi(n / 1_000)} nghìn`;
  return `${trimNumberVi(n)} đ`;
}

/** "2025-06" -> "T6/25" for compact chart axis labels. */
export function overviewMonthShortLabel(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return month;
  return `T${Number(match[2])}/${match[1].slice(2)}`;
}

/** "2025-06" -> "Tháng 6/2025". */
export function overviewMonthLongLabel(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return month;
  return `Tháng ${Number(match[2])}/${match[1]}`;
}

/** Up to `maxLabels` evenly spaced indexes, always including first and last. */
export function overviewLabelIndexes(count: number, maxLabels = 6): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const labelCount = Math.min(Math.max(2, maxLabels), count);
  const indexes: number[] = [];
  for (let i = 0; i < labelCount; i += 1) {
    const idx = Math.round((i * (count - 1)) / (labelCount - 1));
    if (!indexes.includes(idx)) indexes.push(idx);
  }
  return indexes;
}

/** Rounded-up chart maximum (0 when there is no positive value to plot). */
export function niceOverviewMax(values: ReadonlyArray<unknown>): number {
  let max = 0;
  for (const value of values) {
    const n = amountToChartNumber(value);
    if (n > max) max = n;
  }
  if (!Number.isFinite(max) || max <= 0) return 0;
  const raw = max * 1.1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Keeps valid YYYY-MM months sorted ascending, deduplicated and bounded to the last 12. */
export function normalizeOverviewMonthly(raw: unknown): OverviewMonthPoint[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, OverviewMonthPoint>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const month = typeof entry.month === "string" ? entry.month.trim() : "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;
    map.set(month, {
      month,
      shortLabel: overviewMonthShortLabel(month),
      longLabel: overviewMonthLongLabel(month),
      orders: overviewCount(entry.orders),
      spendVnd: overviewAmount(entry.spendVnd),
      depositsVnd: overviewAmount(entry.depositsPaidVnd),
    });
  }
  return Array.from(map.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-MAX_OVERVIEW_MONTHS);
}

/** Builds the compact monthly spend/deposit bars; `hasData` is false when nothing positive exists. */
export function buildOverviewChart(rawMonths: unknown): OverviewChartModel {
  const months = normalizeOverviewMonthly(rawMonths);
  const maxValue = niceOverviewMax(months.flatMap((m) => [m.spendVnd, m.depositsVnd]));
  let totalSpendValue = 0;
  let totalDepositsValue = 0;
  let totalOrders = 0;
  const bars: OverviewChartBar[] = months.map((month) => {
    const spend = amountToChartNumber(month.spendVnd);
    const deposits = amountToChartNumber(month.depositsVnd);
    totalSpendValue += spend;
    totalDepositsValue += deposits;
    totalOrders += month.orders;
    return {
      ...month,
      spendRatio: maxValue > 0 ? Math.min(1, spend / maxValue) : 0,
      depositRatio: maxValue > 0 ? Math.min(1, deposits / maxValue) : 0,
    };
  });
  return {
    bars,
    maxValue,
    totalSpendValue,
    totalDepositsValue,
    totalOrders,
    hasData: bars.length > 0 && maxValue > 0,
  };
}

/**
 * Combines a slot's service day and HH:mm start time into an epoch timestamp,
 * or null when unparsable. Slots are stored as UTC midnight for a Vietnam
 * service day, so both date-only values (`YYYY-MM-DD`) and UTC-midnight ISO
 * strings are paired with the wall-clock time in UTC+7.
 */
export function appointmentTimestamp(date: unknown, startTime?: unknown): number | null {
  const rawDate = typeof date === "string" ? date.trim() : "";
  if (!rawDate) return null;
  const rawTime = typeof startTime === "string" ? startTime.trim() : "";
  const timeMatch = /^(\d{1,2}):(\d{2})/.exec(rawTime);
  const time = timeMatch ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}` : "";
  const dayMatch = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?Z)?$/.exec(rawDate);
  const candidate = dayMatch && time ? `${dayMatch[1]}T${time}:00+07:00` : rawDate;
  const ms = Date.parse(candidate);
  return Number.isNaN(ms) ? null : ms;
}

function parseNow(now: unknown): number {
  if (now instanceof Date) {
    const ms = now.getTime();
    return Number.isNaN(ms) ? Date.now() : ms;
  }
  if (typeof now === "number" && Number.isFinite(now)) return now;
  if (typeof now === "string" && now.trim()) {
    const ms = Date.parse(now);
    if (!Number.isNaN(ms)) return ms;
  }
  return Date.now();
}

function formatOverviewDateVi(ms: number): string {
  return new Date(ms).toLocaleDateString("vi-VN");
}

function pickCount(source: unknown, fallback: number): number {
  return source === undefined || source === null ? fallback : overviewCount(source);
}

function pickAmount(source: unknown, fallback: string): string {
  return source === undefined || source === null ? fallback : overviewAmount(source);
}

export function buildCustomerOverviewModel(input: CustomerOverviewInput = {}): CustomerOverviewModel {
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const testDrives = Array.isArray(input.testDrives) ? input.testDrives : [];
  const serviceBookings = Array.isArray(input.serviceBookings) ? input.serviceBookings : [];
  const finance = isRecord(input.finance) ? (input.finance as OverviewFinanceLike) : null;
  const errors = input.errors ?? {};
  const loading = Boolean(input.loading);

  const financeOk = finance !== null;
  const financeFailed = Boolean(errors.finance) && !financeOk;
  const ordersFailed = Boolean(errors.orders);
  const testDrivesFailed = Boolean(errors.testDrives);
  const serviceFailed = Boolean(errors.serviceBookings);

  const states: CustomerOverviewModel["states"] = {
    finance: financeOk ? "ready" : financeFailed ? "error" : loading ? "loading" : "ready",
    orders: financeOk ? "ready" : ordersFailed ? "error" : loading ? "loading" : "ready",
    loyalty:
      financeOk && isRecord(finance.loyalty)
        ? "ready"
        : financeFailed
          ? "error"
          : loading && !financeOk
            ? "loading"
            : "ready",
    appointments:
      testDrivesFailed && serviceFailed
        ? "error"
        : testDrivesFailed || serviceFailed
          ? "partial"
          : loading && testDrives.length === 0 && serviceBookings.length === 0
            ? "loading"
            : "ready",
  };

  // ---- Orders fallback (used only when /me/finance has not supplied totals) ----
  const safeOrders = orders.filter(isRecord);
  const derivedOrders = safeOrders.length;
  const derivedActive = safeOrders.filter((o) => ACTIVE_ORDER_STATUSES.includes(String(o.status ?? ""))).length;
  const derivedDelivered = safeOrders.filter((o) => o.status === "DELIVERED").length;
  const derivedCancelled = safeOrders.filter((o) => o.status === "CANCELLED").length;
  const derivedOrderValue = sumOverviewAmounts(
    safeOrders.map((o) => {
      const quote = isRecord(o.quote) ? o.quote : null;
      return o.amountVnd ?? quote?.totalVnd;
    }),
  );
  const derivedDeposits = sumOverviewAmounts(
    safeOrders.filter((o) => PAID_DEPOSIT_STATUSES.includes(String(o.status ?? ""))).map((o) => o.depositVnd),
  );
  const derivedPendingRefunds = safeOrders.flatMap((o) =>
    Array.isArray(o.refunds) ? o.refunds.filter((r) => isRecord(r) && r.status === "REQUESTED") : [],
  );
  const derivedPendingRefundsVnd = sumOverviewAmounts(derivedPendingRefunds.map((r) => r.amountVnd));

  const totalsSource = financeOk && isRecord(finance.totals) ? finance.totals : null;
  const pendingCountSource = financeOk && isRecord(finance.refunds) ? finance.refunds.pendingCount : null;
  const totals: OverviewTotalsModel = {
    orders: pickCount(totalsSource?.orders, derivedOrders),
    activeOrders: pickCount(totalsSource?.activeOrders, derivedActive),
    deliveredOrders: pickCount(totalsSource?.deliveredOrders, derivedDelivered),
    cancelledOrders: pickCount(totalsSource?.cancelledOrders, derivedCancelled),
    totalOrderValueVnd: pickAmount(totalsSource?.totalOrderValueVnd, derivedOrderValue),
    totalDepositsPaidVnd: pickAmount(totalsSource?.totalDepositsPaidVnd, derivedDeposits),
    pendingRefundsVnd: pickAmount(totalsSource?.pendingRefundsVnd, derivedPendingRefundsVnd),
    pendingRefundsCount: pickCount(pendingCountSource, derivedPendingRefunds.length),
    couponSavingsVnd: pickAmount(totalsSource?.couponSavingsVnd, "0"),
  };

  // ---- Loyalty (mirrored inside /me/finance; no duplicate /me/loyalty fetch) ----
  const loyaltySource = financeOk && isRecord(finance.loyalty) ? finance.loyalty : null;
  const points = loyaltySource ? overviewCount(loyaltySource.points) : 0;
  const lifetimePoints =
    loyaltySource && loyaltySource.lifetimePoints !== undefined && loyaltySource.lifetimePoints !== null
      ? overviewCount(loyaltySource.lifetimePoints)
      : points;
  const redeemedPoints = loyaltySource ? overviewCount(loyaltySource.redeemedPoints) : 0;
  const tierKey = loyaltySource && typeof loyaltySource.tier === "string" && loyaltySource.tier.trim()
    ? loyaltySource.tier.trim()
    : "BRONZE";
  const nextTierRaw = loyaltySource && isRecord(loyaltySource.nextTier) ? loyaltySource.nextTier : null;
  const nextTier = nextTierRaw
    ? {
        tier:
          typeof nextTierRaw.tier === "string" && nextTierRaw.tier.trim()
            ? nextTierRaw.tier.trim()
            : "",
        tierLabel: overviewTierLabel(nextTierRaw.tier, nextTierRaw.tierLabel),
        requiredPoints: overviewCount(nextTierRaw.requiredPoints),
        remainingPoints: overviewCount(nextTierRaw.remainingPoints),
      }
    : null;
  const progressPercent = nextTier
    ? nextTier.requiredPoints > 0
      ? Math.max(0, Math.min(100, Math.round((lifetimePoints / nextTier.requiredPoints) * 100)))
      : 0
    : lifetimePoints > 0
      ? 100
      : 0;
  const recentRedemptions =
    loyaltySource && Array.isArray(loyaltySource.recentRedemptions) ? loyaltySource.recentRedemptions : [];
  // Prefer the full server-side aggregate; only legacy payloads fall back to
  // counting the bounded recent list so an old response stays usable.
  const vouchersAvailable =
    loyaltySource && loyaltySource.vouchersAvailable !== undefined && loyaltySource.vouchersAvailable !== null
      ? overviewCount(loyaltySource.vouchersAvailable)
      : recentRedemptions.filter((row) => isRecord(row) && row.status === "AVAILABLE").length;
  const loyalty: OverviewLoyaltyModel = {
    available: loyaltySource !== null,
    tier: tierKey,
    tierLabel: overviewTierLabel(tierKey, loyaltySource?.tierLabel),
    points,
    lifetimePoints,
    redeemedPoints,
    nextTier,
    progressPercent,
    vouchersAvailable,
    vouchersRedeemed: loyaltySource ? overviewCount(loyaltySource.vouchersRedeemed) : 0,
  };

  // ---- Upcoming appointments (confirmed test drives + active service bookings) ----
  const nowMs = parseNow(input.now);
  const upcoming: Array<{ ts: number; kind: "testdrive" | "service" }> = [];
  if (!testDrivesFailed) {
    for (const booking of testDrives) {
      if (!isRecord(booking) || booking.status !== "CONFIRMED") continue;
      const slot = isRecord(booking.slot) ? booking.slot : null;
      const ts = appointmentTimestamp(slot?.date, slot?.startTime);
      if (ts !== null && ts > nowMs) upcoming.push({ ts, kind: "testdrive" });
    }
  }
  if (!serviceFailed) {
    for (const booking of serviceBookings) {
      if (!isRecord(booking) || !UPCOMING_SERVICE_STATUSES.includes(String(booking.status ?? ""))) continue;
      const slot = isRecord(booking.slot) ? booking.slot : null;
      const ts =
        appointmentTimestamp(booking.scheduledAt) ?? appointmentTimestamp(slot?.date, slot?.startTime);
      if (ts !== null && ts > nowMs) upcoming.push({ ts, kind: "service" });
    }
  }
  upcoming.sort((a, b) => a.ts - b.ts);
  const next = upcoming[0] ?? null;
  const appointments: OverviewAppointmentsModel = {
    upcomingCount: upcoming.length,
    nextAt: next ? new Date(next.ts).toISOString() : null,
    nextLabel: next ? formatOverviewDateVi(next.ts) : null,
    nextKind: next ? next.kind : null,
  };

  // ---- Compact monthly chart from the same /me/finance payload ----
  const chart = buildOverviewChart(financeOk ? finance.monthly : null);

  const hasError =
    states.finance === "error" ||
    states.orders === "error" ||
    states.loyalty === "error" ||
    states.appointments === "error";

  return {
    states,
    totals,
    loyalty,
    appointments,
    monthly: chart.bars,
    chart,
    hasError,
  };
}
