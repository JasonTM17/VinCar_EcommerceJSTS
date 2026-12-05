import assert from "node:assert/strict";
import test from "node:test";

const {
  formatNotificationTimeVi,
  formatUnreadBadgeCount,
} = await import("../components/notifications/notification-utils.ts");

const NOW = Date.parse("2026-01-10T12:00:00.000Z");
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();

test("notification times under a minute read as just-now, including slight clock skew", () => {
  assert.equal(formatNotificationTimeVi(iso(0), NOW), "Vừa xong");
  assert.equal(formatNotificationTimeVi(iso(30_000), NOW), "Vừa xong");
  // A timestamp a few seconds in the future (server/client skew) must not
  // render a negative duration.
  assert.equal(formatNotificationTimeVi(new Date(NOW + 20_000).toISOString(), NOW), "Vừa xong");
});

test("notification times degrade through minute, hour and day buckets in vi-VN", () => {
  assert.equal(formatNotificationTimeVi(iso(5 * 60_000), NOW), "5 phút trước");
  assert.equal(formatNotificationTimeVi(iso(59 * 60_000), NOW), "59 phút trước");
  assert.equal(formatNotificationTimeVi(iso(2 * 3_600_000), NOW), "2 giờ trước");
  assert.equal(formatNotificationTimeVi(iso(23 * 3_600_000), NOW), "23 giờ trước");
  assert.equal(formatNotificationTimeVi(iso(3 * 86_400_000), NOW), "3 ngày trước");
  assert.equal(formatNotificationTimeVi(iso(6 * 86_400_000), NOW), "6 ngày trước");
});

test("notification times older than a week render the absolute vi-VN calendar date", () => {
  // NOW is 10/01/2026 UTC; eight days earlier is 02/01/2026 in every timezone
  // the CI runner can plausibly use, but derive the expectation from the same
  // Intl pipeline to stay timezone-exact.
  const eightDaysAgo = new Date(NOW - 8 * 86_400_000);
  const expected = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(eightDaysAgo);
  assert.equal(formatNotificationTimeVi(iso(8 * 86_400_000), NOW), expected);
});

test("invalid notification timestamps are hidden, never rendered broken", () => {
  assert.equal(formatNotificationTimeVi("not-a-date", NOW), "");
  assert.equal(formatNotificationTimeVi("", NOW), "");
});

test("unread badge counts collapse above two digits and hide non-positive values", () => {
  assert.equal(formatUnreadBadgeCount(0), "");
  assert.equal(formatUnreadBadgeCount(-3), "");
  assert.equal(formatUnreadBadgeCount(1), "1");
  assert.equal(formatUnreadBadgeCount(99), "99");
  assert.equal(formatUnreadBadgeCount(100), "99+");
  assert.equal(formatUnreadBadgeCount(1042), "99+");
  assert.equal(formatUnreadBadgeCount(Number.NaN), "");
});
