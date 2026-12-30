import fs from "node:fs";
import { chromium } from "playwright-core";

const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const WEB = (process.env.WEB_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);
const UI_TIMEOUT_MS = Number(process.env.E2E_UI_TIMEOUT_MS ?? 90_000);

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(fn, timeoutMs = UI_TIMEOUT_MS, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await fn()) return true;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  if (lastError) throw lastError;
  return false;
}

async function api(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/opt/google/chrome/chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

// --- Fixture setup through the API (fresh per run) ---------------------------
const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
const adminLogin = await api("/auth/login", {
  method: "POST",
  body: { email: "admin@autonova.local", password: "Admin123!" },
});
const adminToken = adminLogin.json?.token;
if (!adminToken) throw new Error(`admin API login failed: ${JSON.stringify(adminLogin).slice(0, 200)}`);

const slot = await api("/admin/test-drive-slots", {
  method: "POST",
  token: adminToken,
  body: {
    dealerId: "dealer-hcm",
    date: new Date(Date.now() + (700 + Math.floor(Math.random() * 5000)) * 86_400_000).toISOString().slice(0, 10),
    startTime: "10:00",
    capacity: 1,
  },
});
if (![200, 201].includes(slot.status) || !slot.json?.id) {
  throw new Error(`failed to create browser E2E slot: ${JSON.stringify(slot).slice(0, 240)}`);
}
const customerEmail = `e2e-browser-${suffix}@example.com`;
const customerName = `Browser TD ${suffix}`;
const registration = await api("/auth/register", {
  method: "POST",
  body: { email: customerEmail, password: "Password123!", name: customerName },
});
const customerToken = registration.json?.token;
if (!customerToken) throw new Error(`failed to register browser E2E customer: ${JSON.stringify(registration).slice(0, 240)}`);
const booking = await api("/test-drives", {
  method: "POST",
  token: customerToken,
  body: { dealerId: "dealer-hcm", slotId: slot.json.id, modelSlug: "lv-sedan-s8" },
});
if (![200, 201].includes(booking.status) || booking.json?.status !== "CONFIRMED") {
  throw new Error(`failed to create browser E2E booking: ${JSON.stringify(booking).slice(0, 240)}`);
}

// --- Browser session ----------------------------------------------------------
const executablePath = findBrowserExecutable();
if (!executablePath) {
  console.error("FAIL  browser executable not found (set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)");
  process.exit(1);
}
console.log(`INFO  browser executable: ${executablePath}`);
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "vi-VN" });
const page = await context.newPage();
page.setDefaultTimeout(UI_TIMEOUT_MS);
page.setDefaultNavigationTimeout(UI_TIMEOUT_MS);
const pageErrors = [];
page.on("pageerror", (err) => pageErrors.push(err.message));

try {
  // 1. Fail-closed admin guard for unauthenticated visitors.
  await page.goto(`${WEB}/admin/customers`, { waitUntil: "domcontentloaded" });
  let redirectedToLogin = false;
  try {
    await page.waitForURL((url) => url.pathname === "/login", { timeout: 30_000 });
    redirectedToLogin = true;
  } catch {
    redirectedToLogin = page.url().includes("/login");
  }
  const loginHeadingVisible = await page
    .getByRole("heading", { name: /Đăng Nhập Lạc Việt ID/ })
    .first()
    .isVisible()
    .catch(() => false);
  check("unauthenticated /admin/customers redirects to login", redirectedToLogin && loginHeadingVisible, page.url());

  // 2. Real UI login as admin with the `next` redirect.
  await page.goto(`${WEB}/login?next=${encodeURIComponent("/admin")}`, { waitUntil: "domcontentloaded" });
  await page.locator("#login-email").fill("admin@autonova.local");
  await page.locator("#login-password").fill("Admin123!");
  await page.getByRole("button", { name: "Đăng nhập ngay" }).click();
  await page.waitForURL((url) => url.pathname === "/admin", { timeout: UI_TIMEOUT_MS });
  await page.getByText("Tổng quan").first().waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  check("admin login via UI lands on /admin", page.url().endsWith("/admin"), page.url());

  // 3. Admin test-drive console: complete the fresh booking through the real UI.
  await page.goto(`${WEB}/admin/test-drives`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Vận hành lái thử" }).first().waitFor({ timeout: UI_TIMEOUT_MS });
  const bookingRow = page.locator("tr", { hasText: customerName }).first();
  await bookingRow.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await bookingRow.getByRole("button", { name: "Hoàn tất", exact: true }).click();
  const confirmPopover = page.locator(".ant-popover").filter({ hasText: "Đánh dấu lịch này đã hoàn tất?" });
  await confirmPopover.getByRole("button", { name: "Hoàn tất", exact: true }).click();
  await page.getByText("Đã ghi nhận lịch lái thử hoàn tất.").first().waitFor({ timeout: UI_TIMEOUT_MS });
  const rowCompleted = await waitUntil(
    async () => (await bookingRow.innerText().catch(() => "")).includes("Hoàn thành"),
    20_000,
  );
  const persistedCompleted = await waitUntil(async () => {
    const mine = await api("/me/test-drives", { token: customerToken });
    return mine.json?.some((row) => row.id === booking.json.id && row.status === "COMPLETED");
  }, 15_000);
  check("test-drive booking completed through admin UI", rowCompleted && persistedCompleted, `row=${rowCompleted} persisted=${persistedCompleted}`);

  // 4. Audit explorer: filter by the action just written and see the Vietnamese label.
  await page.goto(`${WEB}/admin/audit`, { waitUntil: "domcontentloaded" });
  await page.getByText("Nhật ký quản trị").first().waitFor({ timeout: UI_TIMEOUT_MS });
  await page.getByLabel("Tìm theo hành động, đối tượng hoặc mã").fill("TEST_DRIVE_COMPLETED");
  await page.getByRole("button", { name: /Lọc/ }).click();
  // Scoped to the table body: the same label can appear in more than one cell
  // of the logged row (action + target), so the assertion is "the filtered
  // table renders at least one data row that carries the localized label",
  // not a global text match. A waitFor alone cannot tell an empty table from a
  // populated one, which is what the old `check(name, true)` silently did.
  const auditRows = page.locator(".ant-table-tbody tr.ant-table-row");
  const auditLabels = auditRows.getByText("Hoàn tất lịch lái thử");
  await auditLabels.first().waitFor({ timeout: UI_TIMEOUT_MS });
  check(
    "audit explorer filters rows and shows localized action label",
    (await auditLabels.first().isVisible()) &&
      (await auditLabels.count()) >= 1 &&
      (await auditRows.count()) >= 1,
    `visible=${await auditLabels.first().isVisible()} labels=${await auditLabels.count()} rows=${await auditRows.count()}`,
  );

  // 5. New admin analytics/ops pages render their heading and loaded table rows.
  const adminPages = [
    { path: "/admin/customers", heading: /Khách hàng/ },
    { path: "/admin/marketing-pacing", heading: /Nhịp ngân sách/ },
    { path: "/admin/promotion-analytics", heading: /Hiệu quả khuyến mãi/ },
    { path: "/admin/service", heading: /Vận hành hậu mãi/ },
    { path: "/admin/dealer-scorecard", heading: /Bảng điểm hiệu suất/ },
    { path: "/admin/inventory", heading: /Sức khỏe kho xe/ },
  ];
  for (const item of adminPages) {
    await page.goto(`${WEB}${item.path}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: item.heading }).first().waitFor({ timeout: UI_TIMEOUT_MS });
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    const headingVisible = await page.getByRole("heading", { name: item.heading }).first().isVisible();
    const loadedRows = await page.locator(".ant-table-tbody tr.ant-table-row").count();
    check(
      `admin page ${item.path} renders heading and loaded data table`,
      headingVisible && loadedRows > 0,
      `heading=${headingVisible} rows=${loadedRows}`,
    );
  }
  await page.goto(`${WEB}/admin/customers`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Khách hàng/ }).first().waitFor({ timeout: UI_TIMEOUT_MS });
  const hasMaskedEmail = await waitUntil(async () => (await page.locator("body").innerText()).includes("***@"), UI_TIMEOUT_MS);
  check("customer page masks customer emails in the browser", hasMaskedEmail);

  // 5b. Crawl every remaining admin route as an authenticated ADMIN.
  const errorBoundaryPattern = /Application error|Unhandled Runtime Error|This page could not be found/i;
  async function checkRoute(targetPage, path, label, errors) {
    const before = errors.length;
    const response = await targetPage.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" });
    await sleep(1200);
    const text = await targetPage.locator("body").innerText();
    const routeErrors = errors.slice(before);
    const ok =
      response?.status() === 200 &&
      !errorBoundaryPattern.test(text.slice(0, 2000)) &&
      routeErrors.length === 0 &&
      text.trim().length > 80;
    check(label, ok, `status=${response?.status()} errors=${routeErrors.join(" | ").slice(0, 160)}`);
  }

  const remainingAdminPaths = [
    "/admin",
    "/admin/catalog",
    "/admin/marketing",
    "/admin/seo",
    "/admin/referrals",
    "/admin/reviews",
    "/admin/analytics",
    "/admin/finance",
    "/admin/finance/owner",
    "/admin/fees",
    "/admin/sellers",
    "/admin/cms",
    "/admin/assistant",
    "/admin/feature-flags",
    "/admin/dealers",
    "/admin/trade-in",
    "/admin/operations",
  ];
  for (const path of remainingAdminPaths) {
    await checkRoute(page, path, `admin route ${path} renders without runtime error`, pageErrors);
  }

  // 6. Storefront finance calculator performs a live simulation.
  await page.goto(`${WEB}/finance`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Ước Tính Vay Mua Xe Trả Góp/ }).first().waitFor({ timeout: UI_TIMEOUT_MS });
  await page.getByText(/Lịch trả góp 12 tháng đầu tiên/).first().waitFor({ timeout: UI_TIMEOUT_MS });
  const financeBody = await page.locator("body").innerText();
  check(
    "storefront finance renders live schedule and DTI tool",
    financeBody.includes("SỐ TIỀN THANH TOÁN HỢP ĐỒNG MỖI THÁNG") && financeBody.includes("Kiểm tra khả năng trả nợ"),
  );

  // 7. Storefront on-road calculator loads province catalog and calculates fees.
  await page.goto(`${WEB}/on-road`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Ước Tính Chi Phí Lăn Bánh/ }).first().waitFor({ timeout: UI_TIMEOUT_MS });
  await page.getByText(/Bảng phí hiện hành/).first().waitFor({ timeout: UI_TIMEOUT_MS });
  const calculateButton = page.getByRole("button", { name: /Tính chi phí lăn bánh ngay/ }).first();
  await waitUntil(async () => calculateButton.isEnabled().catch(() => false), 15_000);
  await calculateButton.click();
  await page.getByText("TỔNG CHI PHÍ LĂN BÁNH DỰ KIẾN:").first().waitFor({ timeout: UI_TIMEOUT_MS });
  const onRoadBody = await page.locator("body").innerText();
  check("storefront on-road shows province fee catalog and calculated total", onRoadBody.includes("Lệ phí trước bạ"));

  // 7b. Public storefront routes render without runtime errors (logged-out context).
  const publicContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "vi-VN" });
  const publicPage = await publicContext.newPage();
  publicPage.setDefaultTimeout(UI_TIMEOUT_MS);
  publicPage.setDefaultNavigationTimeout(UI_TIMEOUT_MS);
  const publicErrors = [];
  publicPage.on("pageerror", (err) => publicErrors.push(err.message));
  const publicPaths = [
    "/",
    "/vehicles",
    "/vehicles/lv-sedan-s8",
    "/cms",
    "/cms/chinh-sach-bao-hanh",
    "/compare",
    "/charging",
    "/services",
    "/dealers",
    "/trade-in",
    "/service",
    "/recommend",
  ];
  for (const path of publicPaths) {
    await checkRoute(publicPage, path, `storefront route ${path} renders without runtime error`, publicErrors);
  }
  await publicPage.goto(`${WEB}/#showcase`, { waitUntil: "domcontentloaded" });
  const showcaseCards = publicPage.locator("#showcase article");
  await showcaseCards.first().waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const showcaseCount = await showcaseCards.count();
  const showcaseSrcs = await showcaseCards
    .locator("img")
    .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("src") ?? ""));
  // Other E2E journeys (e.g. presales catalog CRUD) may add an image-less test
  // model to the shared DB, so count cards that actually render an <img>.
  check(
    "homepage showcase cards use distinct color-forward images",
    showcaseCount >= 6 &&
      showcaseSrcs.length >= 10 &&
      new Set(showcaseSrcs).size === showcaseSrcs.length &&
      showcaseSrcs.every((src) => src && !src.includes("-pearl.webp")),
    `${showcaseCount} cards / ${showcaseSrcs.length} images / ${new Set(showcaseSrcs).size} unique :: ${JSON.stringify(showcaseSrcs).slice(0, 260)}`,
  );
  const swatchCard = showcaseCards
    .filter({ has: publicPage.locator('button[aria-label^="Chọn màu"][aria-pressed="false"]') })
    .first();
  if ((await swatchCard.count()) > 0) {
    const cardImage = swatchCard.locator("img").first();
    const beforeSrc = await cardImage.getAttribute("src");
    await swatchCard.locator('button[aria-label^="Chọn màu"][aria-pressed="false"]').first().click();
    const srcChanged = await waitUntil(async () => (await cardImage.getAttribute("src")) !== beforeSrc, 5_000);
    check("homepage showcase color swatch switches the card image", srcChanged, String(beforeSrc));
  } else {
    check("homepage showcase color swatch switches the card image", false, "no unpressed color swatch found");
  }
  await publicContext.close();

  // 7c. Seller portal login + every seller route renders without runtime errors.
  const sellerContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "vi-VN" });
  const sellerPage = await sellerContext.newPage();
  sellerPage.setDefaultTimeout(UI_TIMEOUT_MS);
  sellerPage.setDefaultNavigationTimeout(UI_TIMEOUT_MS);
  const sellerErrors = [];
  sellerPage.on("pageerror", (err) => sellerErrors.push(err.message));
  sellerPage.on("response", (res) => {
    if (res.url().includes("/auth/login")) console.log(`INFO  seller login POST ${res.status()}`);
  });
  // `next dev` serves the SSR shell before the page is interactive, so a click
  // can land on a not-yet-hydrated form and do nothing. Re-load the page with
  // its `next` parameter on every attempt (a client-side navigation can drop the
  // query), click, and require /seller within a bounded window. On failure print
  // what the form actually shows so the next run is diagnosable.
  const sellerLoginButton = sellerPage.getByRole("button", { name: "Đăng nhập ngay" });
  // CI runs `next dev`, so the first request to /login pays the Turbopack
  // compile while the form is still inert; two red `main` runs traced here.
  // Warm the route once, then allow a longer window per attempt (a cold
  // compile plus hydration can exceed the old 12 s).
  await sellerPage.goto(`${WEB}/login?next=${encodeURIComponent("/seller")}`, { waitUntil: "domcontentloaded" }).catch(() => {});
  let sellerLoggedIn = false;
  for (let attempt = 1; attempt <= 5 && !sellerLoggedIn; attempt++) {
    await sellerPage.goto(`${WEB}/login?next=${encodeURIComponent("/seller")}`, { waitUntil: "domcontentloaded" });
    await sellerPage.locator("#login-email").fill("seller@autonova.local");
    await sellerPage.locator("#login-password").fill("Seller123!");
    await sellerLoginButton.click();
    sellerLoggedIn = await waitUntil(async () => new URL(sellerPage.url()).pathname === "/seller", 20_000).catch(() => false);
    if (!sellerLoggedIn) {
      const shown = await sellerPage
        .evaluate(() => {
          const alertEl = globalThis.document.querySelector('[role="alert"]');
          const body = globalThis.document.body.innerText.replace(/\n+/g, " | ").slice(0, 220);
          return `${alertEl?.textContent?.trim() ?? "no alert"} :: ${body}`;
        })
        .catch(() => "unavailable");
      console.log(`INFO  seller login attempt ${attempt} failed at ${sellerPage.url()} :: ${shown}`);
    }
  }
  if (!sellerLoggedIn) {
    throw new Error(`seller UI login never reached /seller (still at ${sellerPage.url()})`);
  }
  await sellerPage.waitForURL((url) => url.pathname === "/seller", { timeout: UI_TIMEOUT_MS });
  await waitUntil(
    async () => (await sellerPage.locator("body").innerText()).includes("Trung tâm Chỉ số Bán hàng"),
    UI_TIMEOUT_MS,
  );
  check("seller login via UI lands on /seller", sellerPage.url().endsWith("/seller"), sellerPage.url());
  for (const path of [
    "/seller",
    "/seller/orders",
    "/seller/inventory",
    "/seller/payouts",
    "/seller/service",
    "/seller/stats",
    "/seller/trade-in",
  ]) {
    await checkRoute(sellerPage, path, `seller route ${path} renders without runtime error`, sellerErrors);
  }
  await sellerContext.close();

  // 8. Mobile viewport storefront smoke.
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "vi-VN" });
  const mobilePage = await mobileContext.newPage();
  const mobileErrors = [];
  mobilePage.on("pageerror", (err) => mobileErrors.push(err.message));
  const homeResponse = await mobilePage.goto(`${WEB}/`, { waitUntil: "domcontentloaded", timeout: UI_TIMEOUT_MS });
  await mobilePage.locator("h1, h2").first().waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  check(
    "storefront mobile home renders without uncaught page errors",
    homeResponse?.status() === 200 && mobileErrors.length === 0,
    mobileErrors.join(" | ").slice(0, 200),
  );
  await mobileContext.close();

  check("admin browser session produced no uncaught page errors", pageErrors.length === 0, pageErrors.join(" | ").slice(0, 300));
} finally {
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
