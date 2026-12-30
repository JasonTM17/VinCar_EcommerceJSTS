// Isolated integration fixture for the conversion-phase2 delivery:
// PDP CTAs, SSR reviews/JSON-LD, notification preferences, paused watches,
// test-drive reminders, admin paging/funnel, experiments and web-vitals.
// Refuses to run outside the fixed local isolated fixture database.
/* global document, window, localStorage */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const { PrismaClient } = createRequire(new URL("../apps/api/package.json", import.meta.url))("@prisma/client");
const outbox = require(fileURLToPath(new URL("../packages/outbox/dist/index.js", import.meta.url)));

const api = process.env.EV_GROWTH_API ?? "http://127.0.0.1:45941/api/v1";
const web = process.env.EV_GROWTH_WEB ?? "http://127.0.0.1:35941";
const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
assert.ok(
  process.env.NODE_ENV === "test" &&
    databaseUrl.protocol === "postgresql:" &&
    databaseUrl.hostname === "127.0.0.1" &&
    databaseUrl.port === "55941" &&
    databaseUrl.pathname === "/evtest" &&
    databaseUrl.username === "evtest" &&
    !databaseUrl.search,
  "Refusing to run outside the isolated 127.0.0.1:55941/evtest fixture database",
);
assert.ok(api.startsWith("http://127.0.0.1:") && web.startsWith("http://127.0.0.1:"), "API/web must be local isolated origins");

const prisma = new PrismaClient();
const flagKeys = ["growthEvents", "guidedFinder", "costPreview", "garageDrafts", "priceAlerts", "homeResume", "funnelDashboard"];
const originalFlags = await prisma.featureFlag.findMany({ where: { key: { in: flagKeys } } });
assert.equal(originalFlags.length, flagKeys.length, "growth flag migration must be applied before running this fixture");

let customerId = null;
let customerToken = null;
let adminToken = null;
let model = null;
let trim = null;
let originalPrice = null;
let originalPriceAlertEmail = null;
let watchId = null;
let slotId = null;
let bookingId = null;
let pendingBookingIdsBeforeReminder = [];
let notificationPrefix = null;
let vitalsSession = null;
const cleanupFns = [];

async function call(path, token, body, method = body === undefined ? "GET" : "POST", status) {
  const response = await fetch(api + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (status) assert.equal(response.status, status, `${method} ${path} expected ${status}, got ${response.status}`);
  else assert.ok(response.ok, `${method} ${path} HTTP ${response.status}`);
  return response.status === 204 ? null : response.json().catch(() => null);
}

const login = (role) =>
  call("/auth/login", null, {
    email: role + "@autonova.local",
    password: role[0].toUpperCase() + role.slice(1) + "123!",
  });

try {
  // Flags ON for the acceptance checks; restored in finally.
  for (const key of flagKeys) await prisma.featureFlag.update({ where: { key }, data: { enabled: true } });

  const health = await call("/health");
  assert.equal(health.status, "ok");
  const customer = await login("customer");
  const admin = await login("admin");
  customerToken = customer.token;
  adminToken = admin.token;
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: "customer@autonova.local" }, select: { id: true } });
  customerId = owner.id;
  console.log("PASS health + logins");

  // ---------------------------------------------------------------- reviews SSR + SEO
  model = await prisma.vehicleModel.findFirst({
    where: {
      status: "PUBLISHED",
      slug: { not: "lv-sedan-s8" },
      category: { in: ["SUV", "Sedan", "Coupe", "MPV", "Mini", "Van"] },
      reviews: { some: { status: "PUBLISHED" } },
      trims: { some: { basePriceVnd: { gt: 0n }, colors: { some: {} } } },
    },
    orderBy: { slug: "asc" },
    select: { id: true, slug: true, name: true, trims: { where: { basePriceVnd: { gt: 0n }, colors: { some: {} } }, take: 1, select: { id: true } } },
  });
  assert.ok(model && model.trims.length === 1, "seeded published model with reviews/trim required");
  const summary = await call(`/vehicles/reviews/summary?modelIds=${model.id},unknown-model-id`);
  const summaryRow = summary.data.find((row) => row.modelId === model.id);
  assert.ok(summaryRow && summaryRow.count > 0 && summaryRow.averageRating >= 1 && summaryRow.averageRating <= 5);
  assert.equal(summary.data.some((row) => row.modelId === "unknown-model-id"), false);
  const legacyReviews = await call(`/vehicles/${model.id}/reviews?page=1&limit=5`);
  assert.equal(legacyReviews.aggregate.count, summaryRow.count);
  assert.equal(legacyReviews.aggregate.averageRating, summaryRow.averageRating);
  await call(`/vehicles/reviews/summary?modelIds=${model.id}&modelIds=${model.id}`, undefined, undefined, "GET", 400);
  await call("/vehicles/reviews/summary?modelIds=", undefined, undefined, "GET", 400);
  await call(`/vehicles/reviews/summary?modelIds=${encodeURIComponent("bad id!")}`, undefined, undefined, "GET", 400);
  const tooMany = Array.from({ length: 21 }, (_, i) => `model-${i}`).join(",");
  await call(`/vehicles/reviews/summary?modelIds=${tooMany}`, undefined, undefined, "GET", 400);

  const detailResponse = await fetch(`${web}/vehicles/${model.slug}`);
  assert.equal(detailResponse.status, 200);
  const detailHtml = await detailResponse.text();
  assert.match(detailHtml, /AggregateRating/);
  assert.match(detailHtml, /"reviewCount"\s*:\s*\d+/);
  assert.ok(detailHtml.includes("đánh giá"), "SSR hero review badge should render real review count");
  assert.match(detailHtml, /Đặt cọc giữ chỗ/);
  assert.match(detailHtml, /Chi phí lăn bánh/);
  const listingHtml = await (await fetch(`${web}/vehicles`)).text();
  assert.ok(listingHtml.includes("Đánh giá"), "listing cards should render real review badges");
  console.log("PASS reviews summary + SSR JSON-LD/badges");

  // ---------------------------------------------------------------- preferences + inbox pagination API
  await call("/me/notification-preferences", undefined, undefined, "GET", 401);
  await call("/me/notification-preferences", undefined, { priceAlertEmail: true }, "PUT", 401);
  const pref0 = await call("/me/notification-preferences", customerToken);
  assert.equal(typeof pref0.priceAlertEmail, "boolean");
  originalPriceAlertEmail = pref0.priceAlertEmail;
  await call("/me/notification-preferences", customerToken, { priceAlertEmail: "yes" }, "PUT", 400);
  await call("/me/notification-preferences", customerToken, {}, "PUT", 400);
  assert.deepEqual(await call("/me/notification-preferences", customerToken, { priceAlertEmail: true }, "PUT"), { priceAlertEmail: true });
  assert.deepEqual(await call("/me/notification-preferences", customerToken), { priceAlertEmail: true });
  const inbox = await call("/me/notifications?page=1&limit=20", customerToken);
  assert.ok(Array.isArray(inbox.data));
  assert.equal(inbox.meta.page, 1);
  assert.equal(inbox.meta.limit, 20);
  assert.ok(inbox.meta.total >= inbox.data.length);
  await call("/me/notifications?page=0&limit=20", customerToken, undefined, "GET", 400);

  // Temporary extra notifications guarantee the UI has >20 rows to paginate.
  notificationPrefix = `phase2-notify-${Date.now()}-`;
  const tempNotifications = Array.from({ length: 25 }, (_, index) => ({
    id: `${notificationPrefix}${index}`,
    userId: customerId,
    type: "SYSTEM",
    title: `Thông báo kiểm thử ${index + 1}`,
    body: "Thông báo tạm dùng cho kiểm thử phân trang.",
    href: "/me?tab=notifications",
  }));
  await prisma.notification.createMany({ data: tempNotifications });
  cleanupFns.push(() => prisma.notification.deleteMany({ where: { id: { startsWith: notificationPrefix } } }));
  const inboxFull = await call("/me/notifications?page=1&limit=20", customerToken);
  assert.ok(inboxFull.meta.pages >= 2 && inboxFull.meta.total >= 25);
  console.log("PASS notification preferences + inbox API pagination");

  // ---------------------------------------------------------------- price-watch consent email + paused watch
  const existingWatches = await prisma.priceWatch.findMany({ where: { ownerId: customerId }, select: { trimId: true } });
  const excluded = existingWatches.map((row) => row.trimId);
  trim = await prisma.vehicleTrim.findFirst({
    where: {
      id: { notIn: excluded.length ? excluded : ["__none__"] },
      basePriceVnd: { gt: 0n },
      model: { status: "PUBLISHED" },
    },
    select: { id: true, basePriceVnd: true, modelId: true, model: { select: { slug: true } } },
  });
  assert.ok(trim, "published trim without an existing watch required");
  originalPrice = trim.basePriceVnd;
  cleanupFns.push(() => prisma.vehicleTrim.update({ where: { id: trim.id }, data: { basePriceVnd: originalPrice } }).catch(() => undefined));

  const watchPath = `/me/price-watches/${trim.id}`;
  // Use a fresh baseline so the subsequent reduction is a real drop.
  const baseline = 600_000_000n;
  await prisma.vehicleTrim.update({ where: { id: trim.id }, data: { basePriceVnd: baseline } });
  const created = await call(watchPath, customerToken, undefined, "PUT");
  assert.equal(created.already, false);
  const watchRow = await prisma.priceWatch.findUniqueOrThrow({ where: { ownerId_trimId: { ownerId: customerId, trimId: trim.id } } });
  watchId = watchRow.id;
  cleanupFns.push(async () => {
    await prisma.notification.deleteMany({ where: { id: { startsWith: `price:${watchId}:` } } }).catch(() => undefined);
    await prisma.outboxEvent.deleteMany({ where: { id: { startsWith: `price:${watchId}:` } } }).catch(() => undefined);
    await prisma.priceWatch.deleteMany({ where: { id: watchId } }).catch(() => undefined);
  });

  await prisma.vehicleTrim.update({ where: { id: trim.id }, data: { basePriceVnd: baseline - 20_000_000n } });
  await outbox.observe(prisma);
  await outbox.deliver(prisma);
  await outbox.deliver(prisma);
  const priceNotifications = await prisma.notification.findMany({ where: { id: { startsWith: `price:${watchId}:` } } });
  assert.equal(priceNotifications.length, 1);
  assert.equal(priceNotifications[0].userId, customerId);
  assert.equal(priceNotifications[0].href, `/vehicles/${trim.model.slug}?from=price-alert&trim=${trim.id}`);
  const emailEvents = await prisma.outboxEvent.findMany({ where: { id: { startsWith: `price:${watchId}:` }, type: "PRICE_DROP_ALERT" } });
  assert.equal(emailEvents.length, 1, "opted-in drop must enqueue exactly one email alert event");
  assert.equal(emailEvents[0].id, `price:${watchId}:${watchRow.version + 1}:email`);
  const emailPayload = emailEvents[0].payload;
  assert.equal(emailPayload.userId, customerId);
  assert.deepEqual(emailPayload.channels, ["email"]);
  assert.equal(emailPayload.href, `/vehicles/${trim.model.slug}?from=price-alert&trim=${trim.id}`);
  assert.match(outbox.renderTransactionalEmail("PRICE_DROP_ALERT", emailPayload).html, /giảm giá/i);

  // Price 0 pauses the watch with a reason; DELETE works on paused rows and is idempotent.
  await prisma.vehicleTrim.update({ where: { id: trim.id }, data: { basePriceVnd: 0n } });
  await outbox.observe(prisma);
  const pausedRow = await prisma.priceWatch.findUniqueOrThrow({ where: { id: watchId } });
  assert.equal(pausedRow.enabled, false);
  assert.equal(pausedRow.paused, true);
  const watchesPaused = await call("/me/price-watches", customerToken);
  const listedPaused = watchesPaused.find((row) => row.trimId === trim.id);
  assert.ok(listedPaused, "paused watch must remain visible");
  assert.equal(listedPaused.enabled, false);
  assert.equal(listedPaused.paused, true);
  assert.equal(listedPaused.pausedReason, "PRICE_UNAVAILABLE");
  await prisma.vehicleTrim.update({ where: { id: trim.id }, data: { basePriceVnd: originalPrice } });
  const stopped = await call(watchPath, customerToken, undefined, "DELETE");
  assert.equal(stopped.count, 1, "paused watch stop must disable/clear it");
  const stoppedAgain = await call(watchPath, customerToken, undefined, "DELETE");
  assert.equal(stoppedAgain.count, 0, "repeated stop must be idempotent");
  const watchesAfterStop = await call("/me/price-watches", customerToken);
  assert.equal(watchesAfterStop.some((row) => row.trimId === trim.id), false);
  console.log("PASS price-alert consent email + paused watch visibility/stop");

  // ---------------------------------------------------------------- test-drive reminder sweep
  pendingBookingIdsBeforeReminder = (
    await prisma.testDrive.findMany({ where: { status: "CONFIRMED", reminderSentAt: null }, select: { id: true } })
  ).map((row) => row.id);

  const dealer = await prisma.dealer.findFirst({ where: { status: "ACTIVE" }, select: { id: true, name: true } });
  assert.ok(dealer, "an active dealer is required");
  const now = new Date();
  let slot = null;
  for (let attempt = 0; attempt < 8 && !slot; attempt += 1) {
    const targetVn = new Date(now.getTime() + (7 + 2) * 3_600_000 + (attempt * 7 + Math.floor(Math.random() * 5)) * 60_000);
    const dateStr = `${targetVn.getUTCFullYear()}-${String(targetVn.getUTCMonth() + 1).padStart(2, "0")}-${String(targetVn.getUTCDate()).padStart(2, "0")}`;
    const startTime = `${String(targetVn.getUTCHours()).padStart(2, "0")}:${String(targetVn.getUTCMinutes()).padStart(2, "0")}`;
    const slotDate = new Date(`${dateStr}T00:00:00.000Z`);
    try {
      slot = await prisma.testDriveSlot.create({
        data: { dealerId: dealer.id, date: slotDate, startTime, capacity: 2 },
        select: { id: true, date: true, startTime: true },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
    }
  }
  assert.ok(slot, "could create a future slot for the reminder window");
  slotId = slot.id;
  cleanupFns.push(() => prisma.testDriveSlot.deleteMany({ where: { id: slotId } }).catch(() => undefined));

  const booking = await prisma.testDrive.create({
    data: {
      userId: customerId,
      dealerId: dealer.id,
      slotId: slot.id,
      modelSlug: model.slug,
      status: "CONFIRMED",
      deliveryMode: "AT_DEALER",
    },
    select: { id: true },
  });
  bookingId = booking.id;
  cleanupFns.push(async () => {
    await prisma.notification.deleteMany({ where: { id: `test_drive_reminder:${bookingId}` } }).catch(() => undefined);
    await prisma.outboxEvent.deleteMany({ where: { id: `test_drive_reminder:${bookingId}:email` } }).catch(() => undefined);
    await prisma.testDrive.deleteMany({ where: { id: bookingId } }).catch(() => undefined);
  });

  // Register restoration of unrelated due bookings before the sweep so even a
  // failed assertion cannot leak reminders into the fixture database.
  cleanupFns.push(async () => {
    const otherIds = pendingBookingIdsBeforeReminder.filter((id) => id !== bookingId);
    if (!otherIds.length) return;
    await prisma.notification.deleteMany({ where: { id: { in: otherIds.map((id) => `test_drive_reminder:${id}`) } } });
    await prisma.outboxEvent.deleteMany({ where: { id: { in: otherIds.map((id) => `test_drive_reminder:${id}:email`) } } });
    await prisma.testDrive.updateMany({ where: { id: { in: otherIds } }, data: { reminderSentAt: null } });
  });

  const reminded = await outbox.remindTestDrives(prisma, now);
  assert.ok(reminded >= 1);
  const remindedRow = await prisma.testDrive.findUniqueOrThrow({ where: { id: bookingId } });
  assert.ok(remindedRow.reminderSentAt, "reminderSentAt must be claimed");
  const reminder = await prisma.notification.findUnique({ where: { id: `test_drive_reminder:${bookingId}` } });
  assert.ok(reminder);
  assert.equal(reminder.type, "TEST_DRIVE_REMINDER");
  assert.equal(reminder.userId, customerId);
  assert.equal(reminder.href, "/me?tab=testdrives");
  assert.ok(reminder.title.includes(model.slug));
  const reminderEmail = await prisma.outboxEvent.findUnique({ where: { id: `test_drive_reminder:${bookingId}:email` } });
  assert.ok(reminderEmail);
  assert.equal(reminderEmail.type, "TEST_DRIVE_REMINDER");
  assert.equal(reminderEmail.payload.userId, customerId);
  assert.deepEqual(reminderEmail.payload.channels, ["email"]);
  assert.match(outbox.renderTransactionalEmail("TEST_DRIVE_REMINDER", reminderEmail.payload).html, /lái thử/i);
  const sentAt = remindedRow.reminderSentAt.toISOString();
  await outbox.remindTestDrives(prisma, now);
  assert.equal((await prisma.notification.count({ where: { id: `test_drive_reminder:${bookingId}` } })), 1);
  assert.equal((await prisma.outboxEvent.count({ where: { id: `test_drive_reminder:${bookingId}:email` } })), 1);
  assert.equal((await prisma.testDrive.findUniqueOrThrow({ where: { id: bookingId } })).reminderSentAt.toISOString(), sentAt);

  console.log("PASS test-drive reminder claim + inbox/email idempotency");

  // ---------------------------------------------------------------- admin paging/funnel/experiments
  const deepOrders = await call("/admin/orders?skip=25000&take=100", adminToken);
  assert.ok(Array.isArray(deepOrders), "deep admin orders page must stay reachable");
  for (const bad of ["skip=12abc", "skip=-1", "skip=1000001", "take=201", "skip=1.5"]) {
    await call(`/admin/orders?${bad}`, adminToken, undefined, "GET", 400);
  }
  await call("/admin/orders", customerToken, undefined, "GET", 403);
  const statsFrom = new Date(Date.now() - 85 * 86_400_000).toISOString();
  const statsTo = new Date(Date.now() + 86_400_000).toISOString();
  const stats = await call(
    `/admin/settlement/stats?from=${encodeURIComponent(statsFrom)}&to=${encodeURIComponent(statsTo)}&granularity=DAILY`,
    adminToken,
  );
  for (const key of ["totalCount", "pendingCount", "depositPaidCount", "paidCumulativeCount", "allocatedCount", "deliveredCount", "cancelledCount"]) {
    assert.equal(typeof stats.funnel[key], "number", `funnel.${key} must be a windowed number`);
  }
  assert.ok(stats.funnel.totalCount > 0, "seeded populated window should have orders");
  assert.equal(stats.funnel.paidCumulativeCount, stats.funnel.depositPaidCount + stats.funnel.allocatedCount);
  assert.equal(
    stats.funnel.totalCount,
    stats.funnel.pendingCount + stats.funnel.depositPaidCount + stats.funnel.allocatedCount + stats.funnel.cancelledCount,
  );
  assert.ok(stats.funnel.allocatedCount >= stats.funnel.deliveredCount);
  const dbWindowCounts = await prisma.order.groupBy({
    by: ["status"],
    where: { createdAt: { gte: new Date(statsFrom), lt: new Date(statsTo) } },
    _count: { _all: true },
  });
  const dbCount = (status) => dbWindowCounts.find((row) => row.status === status)?._count._all ?? 0;
  assert.equal(stats.funnel.deliveredCount, dbCount("DELIVERED"));
  assert.equal(stats.funnel.allocatedCount, dbCount("ALLOCATED") + dbCount("DELIVERED"));
  assert.equal(stats.funnel.cancelledCount, dbCount("CANCELLED"));
  const experiment = await call("/admin/analytics/experiments?days=30&baselineRate=0.05&mdeRelative=0.1", adminToken);
  assert.ok(experiment.requiredPerArm > 0);
  assert.equal(experiment.totalRequired, experiment.requiredPerArm * 2);
  assert.deepEqual(
    experiment.arms.map((arm) => arm.group).sort(),
    ["control", "personal"],
  );
  assert.ok(["invalid_srm", "collect_more", "ship", "stop", "no_winner"].includes(experiment.evaluation.status));
  await call("/admin/analytics/experiments?experiment=unknown", adminToken, undefined, "GET", 400);
  await call("/admin/analytics/experiments?baselineRate=0", adminToken, undefined, "GET", 400);
  await call("/admin/analytics/experiments?power=0.4", adminToken, undefined, "GET", 400);
  await call("/admin/analytics/experiments", customerToken, undefined, "GET", 403);
  console.log("PASS admin paging/funnel/experiments API");

  // ---------------------------------------------------------------- web vitals ingestion allowlist
  vitalsSession = randomUUID();
  const goodVital = randomUUID();
  const badVital = randomUUID();
  await call("/growth/events", null, {
    session: vitalsSession,
    source: "direct",
    events: [
      { id: randomUUID(), kind: "session_start" },
      { id: goodVital, kind: "web_vital", metric: "lcp", value: 1234, rating: "good", note: "private free text" },
      { id: badVital, kind: "web_vital", metric: "evil", value: 9_999_999, rating: "great" },
    ],
  });
  const vitalRows = await prisma.growthEvent.findMany({ where: { sessionId: vitalsSession, kind: "web_vital" } });
  assert.equal(vitalRows.length, 2);
  assert.deepEqual(vitalRows.find((row) => row.id === goodVital)?.detail, { metric: "lcp", value: 1234, rating: "good" });
  assert.deepEqual(vitalRows.find((row) => row.id === badVital)?.detail, {});
  cleanupFns.push(() => prisma.growthSession.deleteMany({ where: { id: vitalsSession } }).catch(() => undefined));
  console.log("PASS web_vital server allowlist/sanitization");

  // ---------------------------------------------------------------- browser checks
  const executablePath = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((candidate) => candidate && existsSync(candidate));
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const pageErrors = [];
    const openPage = async (width, token = null) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "vi-VN" });
      if (token) {
        await context.addInitScript((value) => {
          try {
            localStorage.setItem("lacviet_token", value);
          } catch {
            // ignore storage failure
          }
        }, token);
      }
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      page.on("pageerror", (error) => pageErrors.push(error.message));
      return { context, page };
    };

    // 360px vehicle detail: hero deposit CTA, transparency links, sticky bar, review badge, no overflow.
    {
      const { context, page } = await openPage(360);
      await page.goto(`${web}/vehicles/${model.slug}`, { waitUntil: "domcontentloaded" });
      const heroDeposit = page.getByRole("link", { name: "Đặt cọc giữ chỗ" }).first();
      await heroDeposit.waitFor();
      assert.match((await heroDeposit.getAttribute("href")) ?? "", new RegExp(`^/configurator\\?model=${model.slug}(?:&|$)`));
      for (const label of ["Chi phí lăn bánh", "Trả góp & chi phí sở hữu", "Thu cũ đổi mới", "Đại lý & showroom"]) {
        const link = page.getByRole("link", { name: label, exact: true }).first();
        await link.waitFor({ state: "visible" });
        assert.ok(await link.isVisible(), `${label} link visible`);
        if (label === "Chi phí lăn bánh") {
          const onRoadHref = await link.getAttribute("href");
          assert.match(onRoadHref ?? "", new RegExp(`^/on-road\\?model=${model.slug}(?:&trimId=|&trim=)`));
        }
      }
      const sticky = page.getByRole("region", { name: "Thao tác nhanh đặt cọc và lái thử" });
      await sticky.waitFor({ state: "visible" });
      assert.ok(await sticky.getByRole("link", { name: "Đặt cọc giữ chỗ" }).isVisible());
      assert.ok(await sticky.getByRole("link", { name: "Đăng ký lái thử" }).isVisible());
      const badge = page.getByRole("link", { name: /\/5 · .* đánh giá/ }).first();
      await badge.waitFor({ state: "visible" });
      assert.equal(await badge.getAttribute("href"), "#reviews");
      const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      assert.ok(noOverflow, "360px vehicle detail must not overflow horizontally");
      await context.close();
    }

    // 1440px: sticky bar is mobile-only, listing cards expose real review badges.
    {
      const { context, page } = await openPage(1440);
      await page.goto(`${web}/vehicles/${model.slug}`, { waitUntil: "domcontentloaded" });
      await page.getByRole("link", { name: "Đặt cọc giữ chỗ" }).first().waitFor();
      assert.equal(await page.getByRole("region", { name: "Thao tác nhanh đặt cọc và lái thử" }).isVisible(), false);
      await page.goto(`${web}/vehicles`, { waitUntil: "domcontentloaded" });
      await page.locator('[role="img"][aria-label*="Đánh giá"]').first().waitFor({ state: "visible" });
      await context.close();
    }

    // /me inbox pagination with authenticated customer token.
    {
      const { context, page } = await openPage(390, customerToken);
      await page.goto(`${web}/me?tab=notifications`, { waitUntil: "domcontentloaded" });
      await page.getByText(/Trang 1 \/ \d+/).first().waitFor();
      const next = page.getByRole("button", { name: "Trang sau" });
      await next.waitFor({ state: "visible" });
      assert.equal(await next.isDisabled(), false);
      await next.click();
      await page.getByText(/Trang 2 \/ \d+/).first().waitFor();
      assert.equal(await page.getByText(/Thông báo kiểm thử/).first().isVisible(), true);
      await context.close();
    }

    // Admin analytics ExperimentPanel + admin dashboard funnel period label.
    {
      const { context, page } = await openPage(1440, adminToken);
      await page.goto(`${web}/admin/analytics`, { waitUntil: "domcontentloaded" });
      await page.getByText(/Thí nghiệm A\/B/).first().waitFor();
      await page.getByLabel("Tỷ lệ cơ sở giả định (%)").waitFor();
      await page.getByLabel("Tự động dùng tỷ lệ nhóm đối chứng").waitFor();
      await page.getByLabel("Mức cải thiện tương đối tối thiểu (%)").waitFor();
      await page.getByText(/Chưa đủ mẫu|Phát hiện lệch phân bổ \(SRM\)|Có thể triển khai|Dừng biến thể|Chưa có khác biệt/).first().waitFor();
      await page.goto(`${web}/admin`, { waitUntil: "domcontentloaded" });
      await page.getByText("Phễu chuyển đổi theo kỳ").first().waitFor();
      await context.close();
    }
    assert.deepEqual(pageErrors, [], "browser checks must not produce uncaught page errors");
  } finally {
    await browser.close();
  }
  console.log("PASS browser 360/1440 PDP, listing badge, inbox pagination, admin analytics/dashboard");
} finally {
  // Restore preference + flags, then cleanup fixture rows in safe order.
  if (customerId && originalPriceAlertEmail !== null) {
    await prisma.user.update({ where: { id: customerId }, data: { priceAlertEmail: originalPriceAlertEmail } }).catch(() => undefined);
  }
  for (const cleanup of cleanupFns.reverse()) {
    await cleanup().catch(() => undefined);
  }
  for (const flag of originalFlags) {
    await prisma.featureFlag.update({ where: { id: flag.id }, data: { enabled: flag.enabled } }).catch(() => undefined);
  }
  await prisma.$disconnect();
}
