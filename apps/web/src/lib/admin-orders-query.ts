/**
 * Pure helpers for the admin order list's server-side search/filter/summary
 * contract. `GET /admin/orders` and `GET /admin/orders/summary` accept the same
 * filter params; these builders keep the two URLs in lockstep and normalize the
 * additive summary payload defensively (BigInt-safe money strings, bounded
 * status counts) so the page never crashes on an older/partial API response.
 */

export const ADMIN_ORDER_STATUSES = [
  "PENDING_DEPOSIT",
  "DEPOSIT_PAID",
  "ALLOCATED",
  "DELIVERED",
  "CANCELLED",
] as const;

export type AdminOrderStatus = (typeof ADMIN_ORDER_STATUSES)[number];

export const ADMIN_ORDER_SORTS = [
  "createdAt_desc",
  "createdAt_asc",
  "amount_desc",
  "amount_asc",
  "deposit_desc",
  "deposit_asc",
] as const;

export type AdminOrderSort = (typeof ADMIN_ORDER_SORTS)[number];

export const ADMIN_ORDER_SEARCH_MAX_LENGTH = 120;
export const ADMIN_ORDER_DEFAULT_TAKE = 100;

export type AdminOrdersFilters = {
  q?: string | null;
  status?: string | null;
  dealerId?: string | null;
  from?: string | null;
  to?: string | null;
  sort?: string | null;
};

export type NormalizedAdminOrdersFilters = {
  q: string;
  status: AdminOrderStatus | "";
  dealerId: string;
  from: string;
  to: string;
  sort: AdminOrderSort;
};

export type AdminOrdersSummaryStatusCount = {
  status: string;
  count: number;
};

export type AdminOrdersSummary = {
  total: number;
  scoped: boolean;
  gmvVnd: string;
  depositVnd: string;
  discountVnd: string;
  byStatus: AdminOrdersSummaryStatusCount[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Integer digit string (BigInt-safe); malformed values degrade to "0". */
export function orderMoneyString(value: unknown): string {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(Math.trunc(value)) : "0";
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return "0";
    if (/^-?\d+$/.test(trimmed)) return trimmed;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? String(Math.trunc(parsed)) : "0";
  }
  return "0";
}

export function normalizeAdminOrderFilters(
  filters: AdminOrdersFilters | null | undefined,
): NormalizedAdminOrdersFilters {
  const q =
    typeof filters?.q === "string"
      ? filters.q.trim().slice(0, ADMIN_ORDER_SEARCH_MAX_LENGTH)
      : "";
  const status =
    typeof filters?.status === "string" &&
    (ADMIN_ORDER_STATUSES as readonly string[]).includes(filters.status)
      ? (filters.status as AdminOrderStatus)
      : "";
  const dealerId =
    typeof filters?.dealerId === "string" ? filters.dealerId.trim() : "";
  const from = typeof filters?.from === "string" ? filters.from.trim() : "";
  const to = typeof filters?.to === "string" ? filters.to.trim() : "";
  const sort =
    typeof filters?.sort === "string" &&
    (ADMIN_ORDER_SORTS as readonly string[]).includes(filters.sort)
      ? (filters.sort as AdminOrderSort)
      : "createdAt_desc";
  return { q, status, dealerId, from, to, sort };
}

/** Query string (no leading `?`) shared by the list and summary endpoints. */
export function buildAdminOrdersFilterParams(
  filters: AdminOrdersFilters | null | undefined,
): string {
  const normalized = normalizeAdminOrderFilters(filters);
  const params = new URLSearchParams();
  if (normalized.q) params.set("q", normalized.q);
  if (normalized.status) params.set("status", normalized.status);
  if (normalized.dealerId) params.set("dealerId", normalized.dealerId);
  if (normalized.from) params.set("from", normalized.from);
  if (normalized.to) params.set("to", normalized.to);
  if (normalized.sort !== "createdAt_desc") params.set("sort", normalized.sort);
  return params.toString();
}

/** Stable key used to avoid duplicate filter reloads. Empty for defaults. */
export function adminOrdersFilterKey(
  filters: AdminOrdersFilters | null | undefined,
): string {
  return buildAdminOrdersFilterParams(filters);
}

/** `&...` suffix for an existing `?skip=...&take=...` URL, or "". */
export function adminOrdersFilterSuffix(
  filters: AdminOrdersFilters | null | undefined,
): string {
  const query = buildAdminOrdersFilterParams(filters);
  return query ? `&${query}` : "";
}

export function adminOrdersListPath(
  filters: AdminOrdersFilters | null | undefined,
  paging: { skip?: number; take?: number } = {},
): string {
  const params = new URLSearchParams(buildAdminOrdersFilterParams(filters));
  const rawSkip = paging.skip;
  const rawTake = paging.take;
  const skip =
    typeof rawSkip === "number" && Number.isFinite(rawSkip) && rawSkip > 0
      ? Math.trunc(rawSkip)
      : 0;
  const take =
    typeof rawTake === "number" && Number.isFinite(rawTake) && rawTake > 0
      ? Math.min(200, Math.trunc(rawTake))
      : ADMIN_ORDER_DEFAULT_TAKE;
  params.set("skip", String(skip));
  params.set("take", String(take));
  return `/admin/orders?${params.toString()}`;
}

export function adminOrdersSummaryPath(
  filters: AdminOrdersFilters | null | undefined,
): string {
  const query = buildAdminOrdersFilterParams(filters);
  return query ? `/admin/orders/summary?${query}` : "/admin/orders/summary";
}

/** True when any non-default filter is active (drives the clear button). */
export function hasActiveAdminOrderFilters(
  filters: AdminOrdersFilters | null | undefined,
): boolean {
  const normalized = normalizeAdminOrderFilters(filters);
  return Boolean(
    normalized.q ||
      normalized.status ||
      normalized.dealerId ||
      normalized.from ||
      normalized.to ||
      normalized.sort !== "createdAt_desc",
  );
}

/**
 * Client-side guard for the date-only inputs. The API re-validates every
 * bound (including impossible calendar dates); this only stops an obviously
 * inverted range before a wasted request.
 */
export function adminOrdersDateRangeError(from: string, to: string): string | null {
  const start = (from ?? "").trim();
  const end = (to ?? "").trim();
  if (!start || !end) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  if (dateOnly.test(start) && dateOnly.test(end) && start > end) {
    return "Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.";
  }
  return null;
}

/** Defensive normalization of `GET /admin/orders/summary`. Never throws. */
export function normalizeAdminOrdersSummary(
  raw: unknown,
  fallbackTotal = 0,
): AdminOrdersSummary {
  const record = asRecord(raw);
  const totalRaw = record.total;
  const parsedTotal =
    typeof totalRaw === "number" && Number.isFinite(totalRaw) && totalRaw >= 0
      ? Math.trunc(totalRaw)
      : typeof totalRaw === "string" && /^\d+$/.test(totalRaw.trim())
        ? Number(totalRaw.trim())
        : NaN;
  const total = Number.isSafeInteger(parsedTotal)
    ? parsedTotal
    : typeof fallbackTotal === "number" && Number.isFinite(fallbackTotal) && fallbackTotal >= 0
      ? Math.trunc(fallbackTotal)
      : 0;

  const counts = new Map<string, number>();
  const rawStatuses = Array.isArray(record.byStatus) ? record.byStatus : [];
  for (const entry of rawStatuses) {
    const row = asRecord(entry);
    const status = typeof row.status === "string" ? row.status.trim() : "";
    if (!status) continue;
    const countRaw = row.count;
    const count =
      typeof countRaw === "number" && Number.isFinite(countRaw) && countRaw > 0
        ? Math.trunc(countRaw)
        : typeof countRaw === "string" && /^\d+$/.test(countRaw.trim())
          ? Number(countRaw.trim())
          : 0;
    if (!Number.isSafeInteger(count) || count <= 0) continue;
    counts.set(status, (counts.get(status) ?? 0) + count);
  }
  const knownOrder = ADMIN_ORDER_STATUSES as readonly string[];
  const byStatus: AdminOrdersSummaryStatusCount[] = [];
  for (const status of knownOrder) {
    if (counts.has(status)) byStatus.push({ status, count: counts.get(status) ?? 0 });
  }
  for (const status of [...counts.keys()].filter((key) => !knownOrder.includes(key)).sort()) {
    byStatus.push({ status, count: counts.get(status) ?? 0 });
  }

  return {
    total,
    scoped: record.scoped === true,
    gmvVnd: orderMoneyString(record.gmvVnd),
    depositVnd: orderMoneyString(record.depositVnd),
    discountVnd: orderMoneyString(record.discountVnd),
    byStatus,
  };
}

/** Canonical status count list (all known statuses, zero-filled). */
export function adminOrderStatusCountList(
  summary: Pick<AdminOrdersSummary, "byStatus"> | null | undefined,
): Array<{ status: AdminOrderStatus; count: number }> {
  const counts = new Map<string, number>();
  for (const entry of summary?.byStatus ?? []) {
    if (!entry || typeof entry.status !== "string") continue;
    const count = Number.isFinite(entry.count) && entry.count > 0 ? Math.trunc(entry.count) : 0;
    counts.set(entry.status, (counts.get(entry.status) ?? 0) + count);
  }
  return ADMIN_ORDER_STATUSES.map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));
}
