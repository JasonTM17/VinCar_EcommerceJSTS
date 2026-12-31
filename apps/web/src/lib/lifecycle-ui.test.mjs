import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  NOTIFICATIONS_PAGE_SIZE,
  marketingEmailEnabled,
  normalizeNotificationPage,
  normalizePriceWatches,
  partitionPriceWatches,
  priceAlertEmailEnabled,
  profileBirthday,
  watchPauseReasonVi,
} = await import("./lifecycle-ui.ts");

const pageSource = readFileSync(new URL("../app/(storefront)/me/page.tsx", import.meta.url), "utf8");
const garageSource = readFileSync(new URL("../components/customer/Garage.tsx", import.meta.url), "utf8");
const emailPreferencesSource = readFileSync(
  new URL("../components/customer/EmailPreferences.tsx", import.meta.url),
  "utf8",
);
const loginSource = readFileSync(new URL("../app/(storefront)/login/page.tsx", import.meta.url), "utf8");

test("notification pagination uses a bounded page size and normalizes paged responses", () => {
  assert.equal(NOTIFICATIONS_PAGE_SIZE, 20);
  assert.equal(NOTIFICATIONS_PAGE_SIZE <= 50, true);
  const page = normalizeNotificationPage(
    {
      data: [
        { id: "n1", type: "PRICE_DROP", title: "A", body: "a", readAt: null, createdAt: "2026-01-01T00:00:00.000Z" },
        {
          id: "n2",
          type: "PRICE_DROP",
          title: "B",
          body: "b",
          read: false,
          readAt: "2026-01-02T00:00:00.000Z",
          createdAt: "2026-01-02T00:00:00.000Z",
        },
        {
          id: "n3",
          type: "PRICE_DROP",
          title: "C",
          body: "c",
          readAt: "2026-01-03T00:00:00.000Z",
          createdAt: "2026-01-03T00:00:00.000Z",
        },
      ],
      unreadCount: 7,
      meta: { page: 2, limit: 20, total: 45, pages: 3 },
    },
    2,
    20,
  );
  assert.equal(page.legacy, false);
  assert.deepEqual(page.meta, { page: 2, limit: 20, total: 45, pages: 3 });
  assert.equal(page.unreadCount, 7);
  assert.deepEqual(
    page.rows.map((row) => row.read),
    [false, false, true],
  );
});

test("legacy bare notification arrays degrade to a single page with total and unread count", () => {
  const page = normalizeNotificationPage(
    [
      { id: "a", type: "PRICE_DROP", title: "A", body: "", read: false, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "b", type: "PRICE_DROP", title: "B", body: "", read: true, createdAt: "2026-01-02T00:00:00.000Z" },
    ],
    1,
    20,
  );
  assert.equal(page.legacy, true);
  assert.deepEqual(page.meta, { page: 1, limit: 20, total: 2, pages: 1 });
  assert.equal(page.unreadCount, 1);
  assert.equal(page.rows.length, 2);
});

test("missing notification meta falls back safely and caps requested limit at 50", () => {
  const page = normalizeNotificationPage(
    {
      data: [{ id: "only", type: "PRICE_DROP", title: "Only", body: "", readAt: null, createdAt: "2026-01-01T00:00:00.000Z" }],
      unreadCount: 4,
    },
    2,
    80,
  );
  assert.equal(page.meta.page, 2);
  assert.equal(page.meta.limit, 50);
  assert.equal(page.meta.total, 1);
  assert.equal(page.meta.pages, 1);
  assert.equal(page.unreadCount, 4);
  assert.deepEqual(normalizeNotificationPage(null).rows, []);
});

test("price watches are partitioned into active and paused without counting paused as active", () => {
  const { active, paused } = partitionPriceWatches([
    {
      trimId: "active-1",
      name: "Active",
      baselineVnd: "100",
      lastObservedVnd: "90",
      enabled: true,
      paused: false,
      pausedReason: null,
    },
    {
      trimId: "hidden-1",
      name: "Tạm ngưng bán",
      baselineVnd: "200",
      lastObservedVnd: "200",
      enabled: false,
      paused: true,
      pausedReason: "MODEL_UNAVAILABLE",
    },
    {
      trimId: "unpriced-1",
      name: "Unpriced",
      baselineVnd: "0",
      lastObservedVnd: "0",
      enabled: false,
      paused: true,
      pausedReason: "PRICE_UNAVAILABLE",
    },
    {
      trimId: "paused-1",
      name: "Paused",
      baselineVnd: "300",
      lastObservedVnd: "300",
      enabled: false,
      paused: true,
      pausedReason: "PAUSED",
    },
    // Customer-stopped rows are not returned by the API and must never show as active.
    {
      trimId: "stopped-1",
      name: "Stopped",
      baselineVnd: "400",
      lastObservedVnd: "400",
      enabled: false,
      paused: false,
      pausedReason: null,
    },
    // Legacy rows before enabled/paused existed stay active.
    { trimId: "legacy-1", name: "Legacy", lastObservedVnd: "50" },
  ]);
  assert.deepEqual(
    active.map((watch) => watch.trimId),
    ["active-1", "legacy-1"],
  );
  assert.deepEqual(
    paused.map((watch) => watch.trimId),
    ["hidden-1", "unpriced-1", "paused-1"],
  );
  assert.equal(active[0].paused, false);
  assert.equal(active[0].pausedReason, null);
  assert.equal(paused[0].paused, true);
  assert.equal(paused[1].pausedReason, "PRICE_UNAVAILABLE");
  assert.equal(paused[2].pausedReason, "PAUSED");
  // Disabled rows never leak into the active list even if paused is omitted.
  assert.equal(normalizePriceWatches([{ trimId: "d", name: "Disabled", enabled: false }])[0].paused, true);
});

test("paused watch reasons render honest Vietnamese labels", () => {
  assert.equal(watchPauseReasonVi("MODEL_UNAVAILABLE"), "Mẫu xe tạm ngưng bán");
  assert.equal(watchPauseReasonVi("PRICE_UNAVAILABLE"), "Chưa có giá niêm yết");
  assert.equal(watchPauseReasonVi("PAUSED"), "Đã tạm dừng — bật lại để tiếp tục theo dõi.");
  assert.equal(watchPauseReasonVi(null), "Tạm ngưng theo dõi");
});

test("email price-alert preference defaults to false unless explicitly enabled", () => {
  assert.equal(priceAlertEmailEnabled(undefined), false);
  assert.equal(priceAlertEmailEnabled(null), false);
  assert.equal(priceAlertEmailEnabled({}), false);
  assert.equal(priceAlertEmailEnabled({ priceAlertEmail: false }), false);
  assert.equal(priceAlertEmailEnabled({ priceAlertEmail: "true" }), false);
  assert.equal(priceAlertEmailEnabled({ priceAlertEmail: true }), true);
});

test("marketing email consent defaults to false unless explicitly enabled", () => {
  assert.equal(marketingEmailEnabled(undefined), false);
  assert.equal(marketingEmailEnabled({}), false);
  assert.equal(marketingEmailEnabled({ marketingEmail: false }), false);
  assert.equal(marketingEmailEnabled({ marketingEmail: "true" }), false);
  assert.equal(marketingEmailEnabled({ marketingEmail: true }), true);
});

test("profile birthday parser accepts only strict YYYY-MM-DD or empty", () => {
  assert.equal(profileBirthday({ dateOfBirth: "1995-06-15" }), "1995-06-15");
  assert.equal(profileBirthday({ dateOfBirth: null }), "");
  assert.equal(profileBirthday({ dateOfBirth: "15/06/1995" }), "");
  assert.equal(profileBirthday({ dateOfBirth: 19950615 }), "");
  assert.equal(profileBirthday(undefined), "");
});

test("registration opt-in and /me email preferences expose consent-gated marketing emails", () => {
  assert.match(loginSource, /marketingEmail/);
  assert.match(loginSource, /Nhận email ưu đãi, khuyến mãi dịp đặc biệt từ Lạc Việt EV/);
  assert.match(loginSource, /type="checkbox"/);
  assert.match(loginSource, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(pageSource, /import \{ EmailPreferences \} from "@\/components\/customer\/EmailPreferences"/);
  assert.match(pageSource, /<EmailPreferences key=\{token\} token=\{token\} \/>/);
  assert.match(emailPreferencesSource, /\/me\/notification-preferences/);
  assert.match(emailPreferencesSource, /marketingEmail/);
  assert.match(emailPreferencesSource, /priceAlertEmail/);
  assert.match(emailPreferencesSource, /role="switch"/);
  assert.match(emailPreferencesSource, /aria-checked=\{prefs\.marketingEmail\}/);
  assert.match(emailPreferencesSource, /Nhận ưu đãi, khuyến mãi dịp đặc biệt/);
  assert.match(emailPreferencesSource, /apiErrorMessageVi\(err\)/);
  assert.match(emailPreferencesSource, /\/me\/profile/);
  assert.match(emailPreferencesSource, /profileBirthday/);
  assert.match(emailPreferencesSource, /Ngày sinh để nhận ưu đãi sinh nhật/);
  assert.match(emailPreferencesSource, /type="date"/);
  assert.match(emailPreferencesSource, /Lưu ngày sinh/);
});

test("/me inbox source paginates with total count, accessible controls, mark-all-read and legacy support", () => {
  assert.match(pageSource, /\/me\/notifications\?page=\$\{notificationsPage\}&limit=\$\{NOTIFICATIONS_PAGE_SIZE\}/);
  assert.doesNotMatch(pageSource, /\/me\/notifications\?limit=50/);
  assert.match(pageSource, /normalizeNotificationPage/);
  assert.match(pageSource, /Thông báo \(\{notificationsMeta\.total\}\)/);
  assert.match(pageSource, /aria-label="Phân trang thông báo"/);
  assert.match(pageSource, /Trang trước/);
  assert.match(pageSource, /Trang sau/);
  assert.match(pageSource, /\/me\/notifications\/read-all/);
  assert.match(pageSource, /Đánh dấu tất cả đã đọc/);
  assert.match(pageSource, /\/me\/notifications\/\$\{id\}\/read/);
  assert.match(pageSource, /setNotificationsReloadKey/);
});

test("PriceWatches source separates paused rows, offers opt-in email toggle, and adds no window.prompt", () => {
  assert.match(garageSource, /partitionPriceWatches\(rows\)/);
  assert.match(garageSource, /Đang theo dõi · \{active\.length\}/);
  assert.match(garageSource, /Tạm ngưng theo dõi · \{paused\.length\}/);
  assert.match(garageSource, /watchPauseReasonVi\(watch\.pausedReason\)/);
  assert.match(garageSource, /\/me\/notification-preferences/);
  assert.match(garageSource, /priceAlertEmail/);
  assert.match(garageSource, /Nhận email khi phiên bản đang theo dõi giảm giá/);
  assert.match(garageSource, /role="switch"/);
  assert.match(garageSource, /htmlFor="price-watch-email"/);
  assert.match(garageSource, /apiErrorMessageVi\(error\)/);
  assert.match(garageSource, /href="\/me\?tab=notifications"/);
  // Existing GarageDrafts prompts are untouched; no prompt was added.
  assert.equal((garageSource.match(/window\.prompt/g) ?? []).length, 2);
});

test("/me mark-read guards duplicate clicks and ignores stale page/session responses", () => {
  assert.match(pageSource, /const markingNotificationIdsRef = useRef<Set<string>>\(new Set\(\)\);/);
  assert.match(pageSource, /if \(markingNotificationIdsRef\.current\.has\(id\)\) return;/);
  assert.match(pageSource, /if \(row && row\.read\) return;/);
  assert.match(pageSource, /const requestFetchVersion = notificationsFetchVersionRef\.current;/);
  assert.match(pageSource, /tokenRef\.current !== requestToken/);
  assert.match(pageSource, /notificationsPageRef\.current !== requestPage/);
  assert.match(pageSource, /notificationsFetchVersionRef\.current !== requestFetchVersion/);
  assert.match(pageSource, /disabled=\{markingNotificationIds\.has\(n\.id\)\}/);
  assert.match(pageSource, /Đang đánh dấu\.\.\./);
  assert.match(pageSource, /if \(!token \|\| markAllReadInFlightRef\.current\) return;/);
  assert.match(pageSource, /markAllReadRequestRef\.current !== requestId/);
  assert.equal(
    (pageSource.match(/setNotificationsUnreadCount\(\(count\) => Math\.max\(0, count - 1\)\)/g) ?? []).length,
    1,
  );
});

test("PriceWatches paused rows can be resumed via PUT with busy/status handling", () => {
  assert.match(garageSource, /async function resume\(watch: Watch\)/);
  assert.match(
    garageSource,
    /apiFetch\(WATCHES_PATH \+ "\/" \+ encodeURIComponent\(watch\.trimId\), \{ method: "PUT", token \}\)/,
  );
  assert.match(garageSource, /Bật lại theo dõi/);
  assert.match(garageSource, /onClick=\{\(\) => void resume\(watch\)\}/);
  assert.match(garageSource, /Đã bật lại theo dõi phiên bản này\./);
  assert.match(garageSource, /busyWatchId/);
  assert.match(garageSource, /disabled=\{busy\}/);
});
