// Isolated seeded integration fixture for the EV-growth plan.
// Never target a deployment or shared database: the script asserts an isolated
// localhost database and API/web origins before touching anything.
/* global document, window, localStorage, sessionStorage */
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const { PrismaClient } = createRequire(new URL("../apps/api/package.json", import.meta.url))("@prisma/client");
const { observe, deliver } = require(fileURLToPath(new URL("../packages/outbox/dist/index.js", import.meta.url)));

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
const originalPrices = new Map();
const tempCampaignCodes = [];
let watchIdForCleanup = null;

async function call(path, token, body, method = body === undefined ? "GET" : "POST", status, session, signature) {
  const response = await fetch(api + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(session ? { "x-growth-session": session } : {}),
      ...(signature ? { "x-signature": signature } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (status) assert.equal(response.status, status, `${method} ${path.split("?")[0]} expected ${status}, got ${response.status}`);
  else assert.ok(response.ok, `${method} ${path.split("?")[0]} HTTP ${response.status}`);
  return response.status === 204 ? null : response.json().catch(() => null);
}

const login = (role) =>
  call("/auth/login", null, {
    email: role + "@autonova.local",
    password: role[0].toUpperCase() + role.slice(1) + "123!",
  });

const flags = (enabled) => prisma.featureFlag.updateMany({ where: { key: { in: flagKeys } }, data: { enabled } });
const serviceDate = (offsetDays) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function flow(customerToken, adminToken) {
  const dashboard = "/admin/analytics/journey?source=";
  const model = "lv-sedan-s8";
  const dealerId = "dealer-hcm";
  const sid = randomUUID();
  const source = "qa-" + sid;
  const events = (...kinds) => ({
    session: sid,
    source,
    events: kinds.map((kind) => ({ kind, id: randomUUID(), model })),
  });

  await call(dashboard, null, undefined, "GET", 401);
  await call(dashboard, customerToken, undefined, "GET", 403);
  await call("/growth/events", null, events("deposit_paid"), "POST", 400);
  await call("/growth/events", null, events("unknown_kind"), "POST", 400);
  await call("/growth/events", null, { session: randomUUID(), source, events: events("vehicle_view").events }, "POST", 400);
  const batchTooLarge = {
    session: randomUUID(),
    source,
    events: Array.from({ length: 21 }, () => ({ id: randomUUID(), kind: "vehicle_view" })),
  };
  await call("/growth/events", null, batchTooLarge, "POST", 400);

  // Verified campaign only; unknown campaign codes are stored empty.
  const campaignCode = "EVQA" + randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  tempCampaignCodes.push(campaignCode);
  await prisma.marketingCampaign.create({
    data: {
      code: campaignCode,
      name: "EV growth QA",
      channel: "SOCIAL",
      objective: "SALES",
      budgetVnd: 0n,
      status: "RUNNING",
      startsAt: new Date(Date.now() - 86_400_000),
      endsAt: new Date(Date.now() + 86_400_000),
    },
  });
  const campaignSid = randomUUID();
  await call("/growth/events", null, {
    session: campaignSid,
    source: "facebook",
    medium: "paid",
    campaign: campaignCode.toLowerCase(),
    device: "mobile",
    events: [{ id: randomUUID(), kind: "session_start" }, { id: randomUUID(), kind: "vehicle_view", model }],
  });
  const unknownSid = randomUUID();
  await call("/growth/events", null, {
    session: unknownSid,
    source: "direct",
    campaign: "NOTAREALCAMPAIGN",
    events: [{ id: randomUUID(), kind: "session_start" }],
  });
  const storedCampaign = await prisma.growthSession.findUnique({ where: { id: campaignSid } });
  const storedUnknown = await prisma.growthSession.findUnique({ where: { id: unknownSid } });
  assert.equal(storedCampaign?.campaign, campaignCode);
  assert.equal(storedUnknown?.campaign, "");
  assert.equal(storedCampaign?.device, "mobile");

  // Idempotent session/event ingestion + server-side time only.
  const start = events("session_start", "vehicle_view");
  await call("/growth/events", null, start);
  await call("/growth/events", null, start);
  await call("/growth/events", null, events("test_drive_start"));
  assert.equal(await prisma.growthEvent.count({ where: { sessionId: sid, kind: "session_start" } }), 1);
  assert.equal(await prisma.growthEvent.count({ where: { sessionId: sid, kind: "vehicle_view" } }), 1);

  const vehicleData = await call("/vehicles?limit=50");
  const trimId = vehicleData.data.find((vehicle) => vehicle.slug === model).trims[0].id;

  // Garage drafts: allowlisted selections, ownership, version check, quota semantics.
  const draftPath = "/me/garage/drafts";
  const draft = { name: "Demo EV", trimId, model, optionIds: [], batteryMode: "PURCHASE" };
  const saved = await call(draftPath, customerToken, draft);
  const draftList = await call(draftPath, customerToken);
  assert.ok(draftList.some((entry) => entry.id === saved.id && entry.available && entry.reason === null));
  assert.ok(!(await call(draftPath, adminToken)).some((entry) => entry.id === saved.id));
  await call(draftPath + "/" + saved.id, adminToken, { name: "Other", version: 1 }, "PATCH", 409);
  const adminDelete = await call(draftPath + "/" + saved.id, adminToken, undefined, "DELETE");
  assert.equal(adminDelete.count, 0);
  await call(draftPath + "/" + saved.id, customerToken, { name: "Updated", version: 1 }, "PATCH");
  await call(draftPath + "/" + saved.id, customerToken, { name: "Stale", version: 1 }, "PATCH", 409);
  await call(draftPath + "/" + saved.id, customerToken, undefined, "DELETE");

  // Price watch is owner-scoped, PUT is idempotent and returns baseline/current.
  const watchPath = "/me/price-watches/" + trimId;
  const firstWatch = await call(watchPath, customerToken, undefined, "PUT");
  const secondWatch = await call(watchPath, customerToken, undefined, "PUT");
  assert.equal(firstWatch.already, false);
  assert.equal(secondWatch.already, true);
  assert.equal(secondWatch.id, firstWatch.id);
  watchIdForCleanup = firstWatch.id;
  assert.equal((await call(watchPath, adminToken, undefined, "DELETE")).count, 0);
  const watches = await call("/me/price-watches", customerToken);
  assert.ok(watches.some((watch) => watch.trimId === trimId && watch.baselineVnd && watch.lastObservedVnd));

  // Price-drop worker observe/deliver: one notification, no user id in link, replay-safe.
  const trimBefore = await prisma.vehicleTrim.findUniqueOrThrow({ where: { id: trimId }, select: { basePriceVnd: true } });
  originalPrices.set(trimId, trimBefore.basePriceVnd);
  const droppedPrice = trimBefore.basePriceVnd - 15_000_000n;
  assert.ok(droppedPrice > 0n);
  await prisma.vehicleTrim.update({ where: { id: trimId }, data: { basePriceVnd: droppedPrice } });
  await Promise.all([observe(prisma), observe(prisma)]);
  await Promise.all([deliver(prisma), deliver(prisma)]);
  await deliver(prisma);
  const notifications = await call("/me/notifications?limit=50", customerToken);
  const priceNotifications = notifications.data.filter(
    (row) => row.type === "PRICE_DROP" && row.id.startsWith("price:" + firstWatch.id + ":"),
  );
  assert.equal(priceNotifications.length, 1);
  assert.match(priceNotifications[0].body, /Giá niêm yết từ/);
  assert.equal(priceNotifications[0].href, `/vehicles/${model}?from=price-alert`);
  assert.ok(!JSON.stringify(priceNotifications[0]).includes('"userId"'));
  await prisma.vehicleTrim.update({ where: { id: trimId }, data: { basePriceVnd: trimBefore.basePriceVnd } });
  await call(watchPath, customerToken, undefined, "DELETE");
  assert.equal((await call(watchPath, customerToken, undefined, "DELETE")).count, 0);

  // Guest/direct purchase flow with a valid growth session.
  const slot = await call("/admin/test-drive-slots", adminToken, {
    dealerId,
    date: serviceDate(1200 + Math.floor(Math.random() * 4000)),
    startTime: "16:45",
    capacity: 3,
  });
  const booking = await call(
    "/test-drives",
    customerToken,
    { dealerId, slotId: slot.id, modelSlug: model },
    "POST",
    undefined,
    sid,
  );
  const quote = await call("/quotes", customerToken, { trimId, province: "Ho Chi Minh" });
  const orderInput = { quoteId: quote.id, dealerId, idempotencyKey: randomUUID() };
  const order = await call("/orders", customerToken, orderInput, "POST", undefined, sid);
  assert.equal((await call("/orders", customerToken, orderInput, "POST", undefined, sid)).id, order.id);
  const paymentId = order.payments[0].id;
  const paymentEvent = { id: randomUUID(), type: "payment.succeeded", paymentId, amountVnd: order.depositVnd };
  const signature = createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET ?? "mock-secret")
    .update(JSON.stringify(paymentEvent))
    .digest("hex");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await call("/webhooks/payments/mock", null, paymentEvent, "POST", undefined, undefined, signature);
  }
  assert.equal(await prisma.growthEvent.count({ where: { sessionId: sid, kind: "deposit_paid" } }), 1);
  const report = await call(dashboard + source + "&model=" + model, adminToken);
  for (const key of ["sessions", "views", "starts", "booked", "bookings", "orders", "paid"]) {
    assert.equal(report.total[key], 1, key);
  }

  // Cancellation + refund lifecycle events stay separate from paid.
  await call("/test-drives/" + booking.id + "/cancel", customerToken, undefined, "POST");
  await call("/orders/" + order.id + "/cancel", customerToken, { reason: "growth e2e" });
  const refundQueue = await call("/admin/refunds?status=REQUESTED&limit=200", adminToken);
  const refund = refundQueue.data.find((entry) => entry.orderId === order.id);
  assert.ok(refund, "cancelled paid order should produce a REQUESTED refund");
  await call("/admin/refunds/" + refund.id + "/approve", adminToken, { note: "growth e2e" });
  const afterCancel = await call(dashboard + source + "&model=" + model, adminToken);
  assert.equal(afterCancel.total.paid, 1);
  assert.equal(afterCancel.total.cancellations, 1);
  assert.equal(afterCancel.total.refunds, 1);

  // Unlinked direct business is reported separately by Vietnam creation day.
  const directSlot = await call("/admin/test-drive-slots", adminToken, {
    dealerId,
    date: serviceDate(1500 + Math.floor(Math.random() * 4000)),
    startTime: "17:05",
    capacity: 2,
  });
  await call("/test-drives", customerToken, { dealerId, slotId: directSlot.id, modelSlug: model });
  const directQuote = await call("/quotes", customerToken, { trimId, province: "Ho Chi Minh" });
  await call("/orders", customerToken, { quoteId: directQuote.id, dealerId, idempotencyKey: randomUUID() });
  const unlinkedReport = await call("/admin/analytics/journey?days=30", adminToken);
  assert.ok(unlinkedReport.unlinked.orders >= 1);
  assert.ok(unlinkedReport.unlinked.bookings >= 1);
  assert.ok(unlinkedReport.unlinked.byDay.length >= 1);
  console.log("PASS guards, consent/campaign validation, drafts, watches, orders, refunds, unlinked");
}

async function browsers() {
  const executablePath = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((candidate) => candidate && existsSync(candidate));
  const browser = await chromium.launch({ executablePath, headless: true });
  const model = "lv-sedan-s8";
  try {
    for (const width of [360, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(20_000);
      const errors = [];
      let hits = 0;
      page.on("pageerror", (error) => errors.push(error.name));
      page.on("request", (request) => {
        if (request.url().endsWith("/growth/events")) hits += 1;
      });
      await page.route("**/*", (route) =>
        route.request().url().startsWith("http") && !route.request().url().startsWith("http://127.0.0.1:")
          ? route.abort()
          : route.continue(),
      );

      // Consent is off by default: guided finder + cost preview + test-drive visit still work, zero analytics requests.
      await page.goto(web + "/recommend", { waitUntil: "domcontentloaded" });
      await page.getByText("500 triệu", { exact: true }).click();
      await page.getByText("5 chỗ", { exact: true }).click();
      await page.getByText("Bỏ qua", { exact: true }).click();
      await page.getByText("Không yêu cầu kiểu xe", { exact: true }).click();
      const cost = page.getByRole("link", { name: "So chi phí", exact: true }).first();
      await cost.waitFor();
      const href = await cost.getAttribute("href");
      assert.ok(href.includes("trimId="));
      await page.goto(web + href, { waitUntil: "domcontentloaded" });
      await page.getByText("Chênh lệch (xăng trừ điện)", { exact: false }).first().waitFor();
      assert.equal(hits, 0, "no analytics request before consent");
      await page.goto(web + "/test-drive?model=" + model, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: /Đăng Ký Lái Thử/ }).first().waitFor().catch(() => {});
      assert.equal(hits, 0);

      await page.goto(web, { waitUntil: "domcontentloaded" });
      await page.getByText("Bắt đầu từ nhu cầu của bạn", { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), "home overflow " + width);
      await page.locator("summary").filter({ hasText: "Quyền riêng tư" }).click();
      await page.getByLabel(/Gợi ý từ 5 xe/).check();
      await page.goto(web + "/vehicles/" + model, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => localStorage.getItem("ev.recent")?.includes("lv-sedan-s8"));
      await page.goto(web, { waitUntil: "domcontentloaded" });
      await page.getByText("Xe bạn vừa xem", { exact: true }).waitFor();
      assert.equal(hits, 0, "personal consent alone never sends analytics");

      if (width === 1440) {
        // Enable measurement -> consent revoke clears session/resume IDs.
        await page.locator("summary").filter({ hasText: "Quyền riêng tư" }).click();
        await page.getByLabel(/Cho phép đo/).check();
        await page.waitForFunction(() => !!sessionStorage.getItem("ev.journey"));
        assert.ok(hits > 0);
        await page.getByLabel(/Cho phép đo/).uncheck();
        assert.equal(await page.evaluate(() => sessionStorage.getItem("ev.journey")), null);
        assert.equal(await page.evaluate(() => sessionStorage.getItem("ev.resume")), null);
        await page.getByLabel(/Cho phép đo/).check();
        await page.waitForFunction(() => !!sessionStorage.getItem("ev.journey"));

        // Real UI login from a configurator link, save a draft, then open the Garage tab.
        await page.goto(web + "/login?next=" + encodeURIComponent("/configurator?model=" + model), {
          waitUntil: "domcontentloaded",
        });
        await page.locator("#login-email").fill("customer@autonova.local");
        await page.locator("#login-password").fill("Customer123!");
        await page.getByRole("button", { name: "Đăng nhập ngay" }).click();
        await page.waitForURL((url) => url.pathname === "/configurator");
        page.once("dialog", (dialog) => dialog.accept("Browser EV"));
        await page.getByRole("button", { name: "Lưu cấu hình", exact: true }).click();
        await page.getByText(/Đã lưu cấu hình vào gara/).waitFor();
        await page.goto(web + "/me#garage", { waitUntil: "domcontentloaded" });
        await page.getByRole("tab", { name: "Cấu hình" }).click();
        await page.getByText("Browser EV", { exact: true }).first().waitFor();
        const sidBeforeLogout = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ev.journey") ?? "null")?.id ?? null);

        // Logout/account switch rotates the journey id and drops account-scoped history.
        await page.getByRole("button", { name: "Đăng xuất" }).first().click();
        await page.waitForURL((url) => url.pathname !== "/me", { timeout: 15_000 }).catch(() => {});
        await page.goto(web + "/login?next=" + encodeURIComponent("/admin/analytics"), { waitUntil: "domcontentloaded" });
        await page.locator("#login-email").fill("admin@autonova.local");
        await page.locator("#login-password").fill("Admin123!");
        await page.getByRole("button", { name: "Đăng nhập ngay" }).click();
        await page.waitForURL((url) => url.pathname === "/admin/analytics");
        const sidAfterSwitch = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ev.journey") ?? "null")?.id ?? null);
        assert.notEqual(sidAfterSwitch, sidBeforeLogout);
        assert.equal(await page.evaluate(() => localStorage.getItem("ev.recent")), null);
        await page.getByRole("tab", { name: "Hành trình mua xe" }).click();
        await page.getByText("Cọc thành công", { exact: true }).waitFor();
      }
      assert.deepEqual(errors, []);
      console.log("PASS browser " + width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

try {
  await flags(true);
  const customer = await login("customer");
  const admin = await login("admin");
  if (!process.argv.includes("--browser-only")) await flow(customer.token, admin.token);
  if (!process.argv.includes("--api-only")) await browsers();

  // The browser journey logs out through the real UI, which intentionally revokes
  // the old customer token, so take fresh sessions before checking the disabled gates.
  const disabledCustomer = await login("customer");
  const disabledAdmin = await login("admin");
  await flags(false);
  await call("/admin/analytics/journey", disabledAdmin.token, undefined, "GET", 404);
  await call("/me/garage/drafts", disabledCustomer.token, undefined, "GET", 404);
  await call("/me/price-watches", disabledCustomer.token, undefined, "GET", 404);
  await call("/recommendations", null, { filters: { minSeats: 5 } }, "POST", 404);
  await call("/growth/events", null, {
    session: randomUUID(),
    events: [{ id: randomUUID(), kind: "session_start" }],
  }, "POST", 404);
  const legacy = await call("/recommendations", null, { need: "Tôi cần xe 5 chỗ" });
  assert.ok(Array.isArray(legacy.recommendations));
  assert.ok((await call("/vehicles?limit=50")).data.length);
  const publicFlags = await call("/feature-flags");
  assert.ok(!publicFlags.some((flag) => flag.key === "funnelDashboard"));
  console.log("PASS disabled gates and legacy flows");
} finally {
  for (const flag of originalFlags) {
    await prisma.featureFlag.update({ where: { id: flag.id }, data: { enabled: flag.enabled } });
  }
  for (const [trimId, price] of originalPrices) {
    await prisma.vehicleTrim.update({ where: { id: trimId }, data: { basePriceVnd: price } }).catch(() => undefined);
  }
  if (watchIdForCleanup) {
    await prisma.priceWatch.deleteMany({ where: { id: watchIdForCleanup } }).catch(() => undefined);
  }
  if (tempCampaignCodes.length) {
    await prisma.marketingCampaign.deleteMany({ where: { code: { in: tempCampaignCodes } } }).catch(() => undefined);
  }
  await prisma.$disconnect();
}
