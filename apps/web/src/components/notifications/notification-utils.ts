/**
 * Pure helpers for the customer notification surfaces (header bell dropdown
 * and the /me notifications tab). Kept React-free so the Node test runner can
 * import the module directly — same contract as components/reviews/review-utils.ts.
 */

/** Row of GET /me/notifications as serialized by the API (readAt is canonical). */
export type CustomerNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  href?: string | null;
  readAt?: string | null;
  createdAt: string;
};

export type CustomerNotificationListResponse = {
  data: CustomerNotification[];
  unreadCount: number;
  meta: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

const relativeFormatter = new Intl.RelativeTimeFormat("vi-VN", { numeric: "always" });

const absoluteFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * Glanceable vi-VN timestamp for notification rows: relative while fresh
 * ("Vừa xong", "5 phút trước", "2 giờ trước", "3 ngày trước"), then the
 * absolute calendar date once the exact day matters more than the age.
 * `now` is injectable so tests and renders share one clock. Invalid input is
 * hidden (empty string) rather than rendered as a broken date, matching the
 * review date policy. Slight future timestamps (clock skew) read as "Vừa xong".
 */
export function formatNotificationTimeVi(value: string, now: number = Date.now()): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  const diff = now - timestamp;
  if (diff < MINUTE_MS) return "Vừa xong";
  if (diff < HOUR_MS) return relativeFormatter.format(-Math.floor(diff / MINUTE_MS), "minute");
  if (diff < DAY_MS) return relativeFormatter.format(-Math.floor(diff / HOUR_MS), "hour");
  if (diff < WEEK_MS) return relativeFormatter.format(-Math.floor(diff / DAY_MS), "day");
  return absoluteFormatter.format(new Date(timestamp));
}

/**
 * Compact badge label for the bell. Counts above two digits collapse to "99+"
 * so the badge never widens the header; the exact number still shows inside
 * the dropdown and on the /me notifications tab.
 */
export function formatUnreadBadgeCount(unreadCount: number): string {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) return "";
  return unreadCount > 99 ? "99+" : String(Math.floor(unreadCount));
}
