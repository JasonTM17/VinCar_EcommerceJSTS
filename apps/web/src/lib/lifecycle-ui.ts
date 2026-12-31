/**
 * Pure helpers shared by the customer lifecycle surfaces (/me inbox
 * pagination, paused price watches and the email-alert preference). Keeping
 * them here makes the API-shape edge cases unit-testable without rendering
 * the client components.
 */

export const NOTIFICATIONS_PAGE_SIZE = 20;

export type NotificationInboxItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  readAt?: string | null;
  href?: string | null;
  createdAt: string;
};

export type NotificationPageMeta = {
  page: number;
  limit: number;
  total: number;
  pages: number;
};

export type NormalizedNotificationPage = {
  rows: NotificationInboxItem[];
  unreadCount: number;
  meta: NotificationPageMeta;
  /** True when the endpoint returned the legacy bare-array shape. */
  legacy: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function positiveInt(value: unknown): number | null {
  const normalized = nonNegativeInt(value);
  return normalized !== null && normalized > 0 ? normalized : null;
}

function normalizeNotificationRow(raw: unknown): NotificationInboxItem | null {
  const row = asRecord(raw);
  if (!row || typeof row.id !== "string") return null;
  // `readAt` is the canonical server state; legacy rows may only carry the boolean.
  const read = row.read === true || (row.read == null && row.readAt != null);
  return { ...(row as unknown as Omit<NotificationInboxItem, "read">), read };
}

/**
 * Normalizes both the paged response
 * `{ data, unreadCount, meta: { page, limit, total, pages } }` and the legacy
 * bare-array response. Page size is bounded to at most 50 per request.
 */
export function normalizeNotificationPage(
  raw: unknown,
  requestedPage = 1,
  requestedLimit = NOTIFICATIONS_PAGE_SIZE,
): NormalizedNotificationPage {
  const safeRequestedPage = positiveInt(requestedPage) ?? 1;
  const safeRequestedLimit = Math.min(positiveInt(requestedLimit) ?? NOTIFICATIONS_PAGE_SIZE, 50);

  if (Array.isArray(raw)) {
    const rows = raw
      .map(normalizeNotificationRow)
      .filter((row): row is NotificationInboxItem => row !== null);
    const total = rows.length;
    return {
      rows,
      unreadCount: rows.filter((row) => !row.read).length,
      meta: { page: 1, limit: safeRequestedLimit, total, pages: total > 0 ? 1 : 0 },
      legacy: true,
    };
  }

  const envelope = asRecord(raw) ?? {};
  const data = Array.isArray(envelope.data) ? envelope.data : [];
  const rows = data
    .map(normalizeNotificationRow)
    .filter((row): row is NotificationInboxItem => row !== null);
  const rawMeta = asRecord(envelope.meta) ?? {};
  const limit = positiveInt(rawMeta.limit) ?? safeRequestedLimit;
  const total = nonNegativeInt(rawMeta.total) ?? rows.length;
  const pages = nonNegativeInt(rawMeta.pages) ?? (total > 0 ? Math.ceil(total / Math.max(1, limit)) : 0);
  const page = positiveInt(rawMeta.page) ?? safeRequestedPage;
  const unreadCount = nonNegativeInt(envelope.unreadCount) ?? rows.filter((row) => !row.read).length;

  return {
    rows,
    unreadCount,
    meta: { page, limit, total, pages },
    legacy: false,
  };
}

export type PriceWatchPauseReason = "MODEL_UNAVAILABLE" | "PRICE_UNAVAILABLE" | "PAUSED";

export type GaragePriceWatch = {
  trimId: string;
  name: string;
  baselineVnd?: string;
  lastObservedVnd: string;
  enabled: boolean;
  paused: boolean;
  pausedReason: PriceWatchPauseReason | null;
};

function pauseReasonOf(value: unknown): PriceWatchPauseReason | null {
  return value === "MODEL_UNAVAILABLE" || value === "PRICE_UNAVAILABLE" || value === "PAUSED" ? value : null;
}

/**
 * Normalizes GET /me/price-watches rows. Legacy rows (before enabled/paused
 * existed) are treated as active; disabled rows are paused so the active
 * counter never includes them.
 */
export function normalizePriceWatches(raw: unknown): GaragePriceWatch[] {
  if (!Array.isArray(raw)) return [];
  const watches: GaragePriceWatch[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (!row || typeof row.trimId !== "string" || typeof row.name !== "string") continue;
    const enabledField = row.enabled;
    const enabled = enabledField === false ? false : true;
    const paused = typeof row.paused === "boolean" ? row.paused : !enabled;
    watches.push({
      trimId: row.trimId,
      name: row.name,
      baselineVnd: typeof row.baselineVnd === "string" ? row.baselineVnd : undefined,
      lastObservedVnd: typeof row.lastObservedVnd === "string" ? row.lastObservedVnd : "0",
      enabled,
      paused,
      pausedReason: paused ? pauseReasonOf(row.pausedReason) : null,
    });
  }
  return watches;
}

export function partitionPriceWatches(raw: unknown): { active: GaragePriceWatch[]; paused: GaragePriceWatch[] } {
  const watches = normalizePriceWatches(raw);
  return {
    active: watches.filter((watch) => !watch.paused && watch.enabled),
    paused: watches.filter((watch) => watch.paused),
  };
}

export function watchPauseReasonVi(reason: PriceWatchPauseReason | null | undefined): string {
  if (reason === "MODEL_UNAVAILABLE") return "Mẫu xe tạm ngưng bán";
  if (reason === "PRICE_UNAVAILABLE") return "Chưa có giá niêm yết";
  if (reason === "PAUSED") return "Đã tạm dừng — bật lại để tiếp tục theo dõi.";
  return "Tạm ngưng theo dõi";
}

export function priceAlertEmailEnabled(raw: unknown): boolean {
  const preference = asRecord(raw);
  return preference?.priceAlertEmail === true;
}

export function marketingEmailEnabled(raw: unknown): boolean {
  const preference = asRecord(raw);
  return preference?.marketingEmail === true;
}

export function profileBirthday(raw: unknown): string {
  const profile = asRecord(raw);
  const value = profile?.dateOfBirth;
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}
