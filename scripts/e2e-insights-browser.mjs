// Browser acceptance checks for the deep insights surfaces. Read-only in the
// UI: opens drawers/dialogs, changes filters/search/pagination and measures
// layout, but never clicks refund approval, allocation, delivery, payment,
// cancellation or mark-read actions.
import fs from "node:fs";
import { chromium } from "playwright-core";
import { hasHorizontalOverflow, isLoopback, storageSeed } from "./lib/insights-e2e.mjs";

const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const WEB = (process.env.WEB_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 20_000);
const UI_TIMEOUT_MS = Number(process.env.E2E_UI_TIMEOUT_MS ?? 90_000);
const MOBILE_TOLERANCE_PX = 2;
const HELP = `Usage: node scripts/e2e-insights-browser.mjs [--help]

Playwright (system Chrome/Edge) read-only UI checks for admin/seller/customer
deep-insight pages, order drawers/dialogs, AI panels and mobile overflow.

Environment:
  API_URL                  API base (default http://127.0.0.1:4000/api/v1)
  WEB_URL                  web base (default http://127.0.0.1:3000)
  E2E_REQUEST_TIMEOUT_MS   API request timeout (default 20000)
  E2E_UI_TIMEOUT_MS        Playwright timeout (default 90000)
  ALLOW_NON_LOCAL_E2E=1    required when API_URL or WEB_URL is not loopback
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / CHROME_PATH
                           explicit browser executable override

Tokens are obtained through POST /auth/login and injected into localStorage
(lacviet_token / lacviet_user); no credentials are written to logs.`;

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}

if (process.env.ALLOW_NON_LOCAL_E2E !== "1" && (!isLoopback(API) || !isLoopback(WEB))) {
  console.error(
    "Refusing to run browser insights E2E against non-local API_URL/WEB_URL (logs in with demo accounts). Set ALLOW_NON_LOCAL_E2E=1 only on a dedicated/demo environment.",
  );
  process.exit(2);
}

let pass = 0;
let fail = 0;
let skipCount = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}
function skip(name, reason = "") {
  skipCount++;
  console.log(`SKIP  ${name}${reason ? ` :: ${reason}` : ""}`);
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
const snippet = (value, max = 220) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return (text ?? "").slice(0, max);
};

async function api(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`API request failed: ${method} ${API}${path}: ${reason}`);
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function loginRequired(email, password, label) {
  const res = await api("/auth/login", { method: "POST", body: { email, password } });
  const token = res.json?.token;
  check(`${label} API login`, [200, 201].includes(res.status) && !!token, `status=${res.status}`);
  return token ? { token, user: res.json?.user ?? {} } : null;
}
async function loginOptional(email, password, label) {
  const res = await api("/auth/login", { method: "POST", body: { email, password } });
  const token = res.json?.token;
  if ([200, 201].includes(res.status) && token) return { token, user: res.json?.user ?? {} };
  if ([401, 403, 404].includes(res.status)) {
    console.log(`INFO  optional ${label} login unavailable (status=${res.status})`);
    return null;
  }
  check(`${label} API login`, false, `status=${res.status}`);
  return null;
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

const ERROR_BOUNDARY = /Application error|Unhandled Runtime Error|This page could not be found/i;
const ORDER_STATUS_LABELS = {
  PENDING_DEPOSIT: "Chờ đặt cọc",
  DEPOSIT_PAID: "Đã đặt cọc",
  ALLOCATED: "Đã phân bổ",
  DELIVERED: "Đã giao xe",
  CANCELLED: "Đã hủy",
};

async function newRoleContext(browser, viewport, token, user) {
  const context = await browser.newContext({ viewport, locale: "vi-VN" });
  const seed = storageSeed(token, user);
  await context.addInitScript((values) => {
    try {
      for (const [key, value] of Object.entries(values)) {
        globalThis.localStorage.setItem(key, value);
      }
    } catch {
      // Storage unavailable on about:blank / opaque origins.
    }
  }, seed.values);
  return context;
}

function setupPage(context) {
  return context.newPage().then((page) => {
    page.setDefaultTimeout(UI_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(UI_TIMEOUT_MS);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    return { page, errors };
  });
}

async function waitVisible(locator, timeout = UI_TIMEOUT_MS) {
  try {
    await locator.first().waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
}

async function pickAntdOption(page, ariaLabel, optionText) {
  const labelled = page.locator(`[aria-label="${ariaLabel}"]`).first();
  await labelled.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const selectRoot = page.locator(".ant-select").filter({ has: page.locator(`[aria-label="${ariaLabel}"]`) }).first();
  if ((await selectRoot.count()) > 0) await selectRoot.click();
  else await labelled.click();
  const option = page
    .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option")
    .filter({ hasText: optionText })
    .first();
  await option.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await option.click();
  await sleep(250);
}

async function checkInsightPage(page, errors, item, label) {
  const before = errors.length;
  let res = null;
  try {
    res = await page.goto(`${WEB}${item.path}`, { waitUntil: "domcontentloaded" });
  } catch (err) {
    check(label, false, `navigation failed: ${err?.message ?? err}`);
    return false;
  }
  const headingOk = await waitVisible(page.getByRole("heading", { name: item.heading }));
  const aiOk = item.ai ? await waitVisible(page.getByRole("heading", { name: item.ai })) : true;
  await sleep(800);
  const svgCount = await page.locator("svg").count();
  const body = await page.locator("body").innerText().catch(() => "");
  const routeErrors = errors.slice(before);
  const ok =
    res?.status() === 200 &&
    headingOk &&
    aiOk &&
    svgCount > 0 &&
    routeErrors.length === 0 &&
    body.trim().length > 80 &&
    !ERROR_BOUNDARY.test(body.slice(0, 3000));
  check(
    label,
    ok,
    `status=${res?.status()} heading=${headingOk} ai=${aiOk} svg=${svgCount} errors=${routeErrors.join(" | ").slice(0, 160)}`,
  );
  return ok;
}

async function checkMobileOverflow(page, errors, path, label) {
  const before = errors.length;
  let res = null;
  try {
    res = await page.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" });
  } catch (err) {
    check(label, false, `navigation failed: ${err?.message ?? err}`);
    return;
  }
  const headingOk = await waitVisible(page.locator("h1, h2").first(), 60_000);
  await sleep(900);
  const metrics = await page
    .evaluate(() => ({
      scrollWidth: globalThis.document.documentElement.scrollWidth,
      bodyScrollWidth: globalThis.document.body?.scrollWidth ?? 0,
      innerWidth: globalThis.window.innerWidth,
    }))
    .catch(() => ({ scrollWidth: NaN, bodyScrollWidth: NaN, innerWidth: NaN }));
  const routeErrors = errors.slice(before);
  // documentElement.scrollWidth is the browser's horizontal-scroll extent.
  // Body scrollWidth can include clipped descendants (sr-only tables,
  // scrollable table wrappers) that never create a page scrollbar.
  const widest = metrics.scrollWidth;
  const ok =
    res?.status() === 200 &&
    headingOk &&
    !hasHorizontalOverflow(widest, metrics.innerWidth, MOBILE_TOLERANCE_PX) &&
    routeErrors.length === 0;
  check(
    label,
    ok,
    `status=${res?.status()} heading=${headingOk} scrollWidth=${metrics.scrollWidth}/${metrics.bodyScrollWidth} innerWidth=${metrics.innerWidth} errors=${routeErrors.join(" | ").slice(0, 120)}`,
  );
}

async function main() {
  const health = await api("/health");
  check("API health returns ok", health.status === 200 && health.json?.status === "ok", snippet(health.json));

  const admin = await loginRequired("admin@autonova.local", "Admin123!", "admin");
  const seller = await loginRequired("seller@autonova.local", "Seller123!", "seller");
  const customerRequired = await loginRequired("customer@autonova.local", "Customer123!", "customer");
  const manager = await loginOptional("manager@autonova.local", "Manager123!", "dealer manager");
  const synthetic = await loginOptional(
    process.env.E2E_DETAIL_CUSTOMER_EMAIL ?? "seed.detail.01@demo.lacviet.local",
    process.env.E2E_DETAIL_CUSTOMER_PASSWORD ?? "SeedDemo123!",
    "synthetic detail customer",
  );
  if (!admin || !seller || !customerRequired) {
    throw new Error("required demo accounts failed to log in");
  }

  const flagsRes = await api("/feature-flags");
  const flags = Object.fromEntries(
    (Array.isArray(flagsRes.json) ? flagsRes.json : [])
      .filter((row) => row && typeof row.key === "string")
      .map((row) => [row.key, row.enabled]),
  );
  console.log(
    `INFO  flags: RAG_ROLE_CONSULT_ENABLED=${String(flags.RAG_ROLE_CONSULT_ENABLED)} RAG_ADMIN_ASSISTANT_ENABLED=${String(flags.RAG_ADMIN_ASSISTANT_ENABLED)}`,
  );

  // Fixtures read before browser work; no mutations.
  const adminOrdersRes = await api("/admin/orders?take=200", { token: admin.token });
  const adminOrders = Array.isArray(adminOrdersRes.json) ? adminOrdersRes.json : [];
  const adminSummaryRes = await api("/admin/orders/summary", { token: admin.token });
  const adminSummaryTotal = Number.isInteger(adminSummaryRes.json?.total) ? adminSummaryRes.json.total : adminOrders.length;
  check(
    "admin fixture orders are available",
    adminOrdersRes.status === 200 && adminOrders.length > 0,
    `status=${adminOrdersRes.status} rows=${adminOrders.length}`,
  );
  const targetOrder = adminOrders[0] ?? null;
  const targetOrderId = targetOrder?.id ?? null;
  const targetStatusSummary = targetOrder
    ? await api(`/admin/orders/summary?status=${encodeURIComponent(targetOrder.status)}`, { token: admin.token })
    : null;
  const refundsRes = await api("/admin/refunds?status=REQUESTED&limit=10", { token: admin.token });
  const requestedOrderId =
    Array.isArray(refundsRes.json?.data) && refundsRes.json.data[0]?.orderId
      ? refundsRes.json.data[0].orderId
      : null;
  const nonRequestedOrderId =
    adminOrders.find((order) => !(order.refunds ?? []).some((refund) => refund.status === "REQUESTED"))?.id ?? null;

  const sellerOrdersRes = await api("/selling/orders", { token: seller.token });
  const sellerOrders = Array.isArray(sellerOrdersRes.json) ? sellerOrdersRes.json : [];
  const sellerOrderId = sellerOrders[0]?.id ?? null;

  // Pick the customer demo account with the richest order history.
  let customerAccount = { token: customerRequired.token, user: customerRequired.user, orders: [], label: "customer" };
  const customerOwnOrders = await api("/orders", { token: customerRequired.token });
  customerAccount.orders = Array.isArray(customerOwnOrders.json) ? customerOwnOrders.json : [];
  if (synthetic) {
    const syntheticOrdersRes = await api("/orders", { token: synthetic.token });
    const syntheticOrders = Array.isArray(syntheticOrdersRes.json) ? syntheticOrdersRes.json : [];
    if (syntheticOrders.length > 0) {
      customerAccount = { token: synthetic.token, user: synthetic.user, orders: syntheticOrders, label: "synthetic detail customer" };
    }
  }
  const customerOrders = customerAccount.orders;

  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    check("browser executable found", false, "set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH");
    throw new Error("browser executable not found");
  }
  console.log("INFO  browser executable found");
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });

  const contexts = [];
  try {
    // ---------------- Admin desktop checks ------------------------------------
    const adminViewport = { width: 1440, height: 900 };
    const adminContext = await newRoleContext(browser, adminViewport, admin.token, admin.user);
    contexts.push(adminContext);
    const { page: adminPage, errors: adminErrors } = await setupPage(adminContext);

    const adminHomeRes = await adminPage.goto(`${WEB}/admin`, { waitUntil: "domcontentloaded" });
    const adminHomeHeading = await waitVisible(
      adminPage.getByRole("heading", { name: /Trung tâm Điều hành & Chỉ số Bán hàng|Bảng điều hành Quản trị/ }),
    );
    const adminHomeAi = await waitVisible(adminPage.getByRole("heading", { name: /Phân tích bằng AI/ }));
    await sleep(700);
    const adminHomeBody = await adminPage.locator("body").innerText().catch(() => "");
    const adminHomeSvgs = await adminPage.locator("svg").count();
    check(
      "admin /admin loads cockpit, charts, AI panel and no runtime error",
      adminHomeRes?.status() === 200 &&
        adminHomeHeading &&
        adminHomeAi &&
        adminHomeSvgs > 0 &&
        adminErrors.length === 0 &&
        !ERROR_BOUNDARY.test(adminHomeBody.slice(0, 3000)),
      `status=${adminHomeRes?.status()} heading=${adminHomeHeading} ai=${adminHomeAi} svg=${adminHomeSvgs} errors=${adminErrors.join(" | ").slice(0, 160)}`,
    );

    const searchInput = adminPage.locator('[aria-label="Tìm kiếm đơn hàng"]').first();
    const ordersUiReady = await waitVisible(searchInput, 60_000);
    const summaryRegion = adminPage.locator('[aria-label="Thống kê đơn hàng theo bộ lọc"]').first();
    const summaryLoaded = ordersUiReady
      ? await waitUntil(async () => {
          const text = (await summaryRegion.innerText().catch(() => "")).toLowerCase();
          return text.includes("đơn khớp bộ lọc") && /\d/.test(text);
        }, 60_000)
      : false;
    check(
      "admin /admin order filters and filtered summary render",
      ordersUiReady &&
        summaryLoaded &&
        (await adminPage.locator('[aria-label="Lọc đơn hàng theo trạng thái"]').first().isVisible().catch(() => false)) &&
        (await adminPage.locator('[aria-label="Lọc đơn hàng theo đại lý"]').first().isVisible().catch(() => false)) &&
        (await adminPage.locator('[aria-label="Lọc đơn hàng từ ngày"]').first().isVisible().catch(() => false)) &&
        (await adminPage.locator('[aria-label="Lọc đơn hàng đến ngày"]').first().isVisible().catch(() => false)) &&
        (await adminPage.locator('[aria-label="Sắp xếp đơn hàng"]').first().isVisible().catch(() => false)),
      `uiReady=${ordersUiReady} summaryLoaded=${summaryLoaded}`,
    );

    const tableRows = adminPage.locator("#admin-orders .ant-table-tbody tr.ant-table-row");
    const rowsReady = await waitVisible(tableRows.first(), 60_000);
    if (targetOrderId && rowsReady) {
      const targetShort = targetOrderId.slice(-8);

      // Free-text search (q) filters the server-side list + summary.
      await searchInput.fill(targetOrderId);
      const searchFound = await waitUntil(async () => {
        const count = await tableRows.count();
        if (count !== 1) return false;
        const rowText = await tableRows.first().innerText().catch(() => "");
        return rowText.includes(targetShort);
      }, 30_000);
      check("admin order search filters table to the matching order", searchFound);
      await searchInput.fill("");
      const restored = await waitUntil(
        async () => (await tableRows.count()) === Math.min(Math.max(adminSummaryTotal, 1), 10),
        30_000,
      );
      check("admin order search clear restores the unfiltered table page", restored, `rows=${await tableRows.count()}`);

      // Status filter via the real antd Select.
      const statusLabel = ORDER_STATUS_LABELS[targetOrder.status];
      let statusFilterOk = false;
      if (statusLabel) {
        try {
          await pickAntdOption(adminPage, "Lọc đơn hàng theo trạng thái", statusLabel);
          const expectedTotal = Number(targetStatusSummary?.json?.total ?? 0);
          statusFilterOk = await waitUntil(async () => {
            const count = await tableRows.count();
            const expectedRows = Math.min(Math.max(expectedTotal, 1), 10);
            const summaryText = (await summaryRegion.innerText().catch(() => "")).toLowerCase();
            return count === expectedRows && count > 0 && summaryText.includes("đơn khớp bộ lọc") && /\d/.test(summaryText);
          }, 30_000);
        } catch (err) {
          console.log(`INFO  status filter interaction failed: ${err?.message ?? err}`);
        }
      }
      check("admin order status filter updates the table", statusFilterOk);
      try {
        await pickAntdOption(adminPage, "Lọc đơn hàng theo trạng thái", "Tất cả trạng thái");
      } catch {
        // Reset is best-effort; the next deep-link navigation reloads the page.
      }
      await waitUntil(async () => (await tableRows.count()) > 0, 20_000).catch(() => false);

      // Pagination on the unfiltered list (only when there is a second page).
      if (adminSummaryTotal > 10 && (await tableRows.count()) === 10) {
        const firstBefore = await tableRows.first().innerText().catch(() => "");
        let paginationOk = false;
        try {
          const next = adminPage.locator(".ant-pagination-next:not(.ant-pagination-disabled)").first();
          await next.waitFor({ state: "visible", timeout: 15_000 });
          await next.click();
        } catch (err) {
          console.log(`INFO  pagination interaction failed: ${err?.message ?? err}`);
        }
        paginationOk = await waitUntil(async () => {
          const firstAfter = await tableRows.first().innerText().catch(() => "");
          const active = await adminPage.locator(".ant-pagination-item-active").first().innerText().catch(() => "");
          return firstAfter !== firstBefore && active.trim() === "2";
        }, 20_000);
        check("admin order table paginates to page 2", paginationOk);
        try {
          await adminPage.locator(".ant-pagination-prev:not(.ant-pagination-disabled)").first().click();
          await waitUntil(async () => (await adminPage.locator(".ant-pagination-item-active").first().innerText().catch(() => "")).trim() === "1", 15_000);
        } catch {
          // Non-fatal; drawer check re-searches the target row.
        }
      } else {
        skip("admin order table pagination", "fewer than 11 orders or first page not 10 rows");
      }

      // Row click -> detail drawer, toolbar/print/copy/AI visibility.
      await searchInput.fill(targetOrderId);
      const singleRowReady = await waitUntil(async () => {
        const count = await tableRows.count();
        if (count !== 1) return false;
        return (await tableRows.first().innerText().catch(() => "")).includes(targetShort);
      }, 30_000);
      let rowOpenedDrawer = false;
      if (singleRowReady) {
        await tableRows.first().locator("td").nth(2).click();
        const closeBtn = adminPage.locator('[aria-label="Đóng chi tiết đơn"]').first();
        rowOpenedDrawer = await waitVisible(closeBtn, 45_000);
        const drawer = adminPage.locator(".admin-order-detail-root .ant-drawer-section").first();
        const detailLoaded = rowOpenedDrawer
          ? await waitUntil(async () => {
              const text = (await drawer.innerText().catch(() => "")).toLowerCase();
              return text.includes("tổng quan đơn") && text.includes(targetShort.toLowerCase());
            }, 30_000)
          : false;
        const urlOrder = new URL(adminPage.url()).searchParams.get("order");
        const toolbarPrint = await waitVisible(drawer.getByRole("button", { name: /In đơn/ }).first(), 20_000);
        const toolbarCopy = await waitVisible(drawer.getByRole("button", { name: /Sao chép mã đơn/ }).first(), 20_000);
        const drawerAi = await waitVisible(drawer.getByRole("heading", { name: /Phân tích AI đơn hàng/ }).first(), 20_000);
        check(
          "admin row click opens order drawer with print/copy buttons and order AI panel",
          rowOpenedDrawer && detailLoaded && toolbarPrint && toolbarCopy && drawerAi && urlOrder === targetOrderId,
          `drawer=${rowOpenedDrawer} loaded=${detailLoaded} print=${toolbarPrint} copy=${toolbarCopy} ai=${drawerAi} urlOrder=${urlOrder}`,
        );
        if (rowOpenedDrawer) {
          await closeBtn.click();
          const closed = await waitUntil(async () => !(await closeBtn.isVisible().catch(() => false)), 15_000);
          const urlCleared = !new URL(adminPage.url()).searchParams.has("order");
          check("admin order drawer closes and clears ?order=", closed && urlCleared, `closed=${closed} urlCleared=${urlCleared}`);
        }
      } else {
        check("admin row click opens order drawer with print/copy buttons and order AI panel", false, "target row not single");
      }

      // Deep link ?order=<id> opens the drawer directly.
      try {
        const deepRes = await adminPage.goto(`${WEB}/admin?order=${encodeURIComponent(targetOrderId)}`, {
          waitUntil: "domcontentloaded",
        });
        const deepClose = adminPage.locator('[aria-label="Đóng chi tiết đơn"]').first();
        const deepOpen = await waitVisible(deepClose, 60_000);
        const drawer = adminPage.locator(".admin-order-detail-root .ant-drawer-section").first();
        const deepLoaded = deepOpen
          ? await waitUntil(
              async () => (await drawer.innerText().catch(() => "")).toLowerCase().includes(targetShort.toLowerCase()),
              30_000,
            )
          : false;
        const deepUrlOk = new URL(adminPage.url()).searchParams.get("order") === targetOrderId;
        const deepToolbarOk =
          deepOpen &&
          (await waitVisible(drawer.getByRole("button", { name: /In đơn/ }).first(), 15_000)) &&
          (await waitVisible(drawer.getByRole("button", { name: /Sao chép mã đơn/ }).first(), 15_000));
        check(
          "admin /admin?order=<id> deep link opens the drawer",
          deepRes?.status() === 200 && deepOpen && deepLoaded && deepUrlOk && deepToolbarOk,
          `status=${deepRes?.status()} open=${deepOpen} loaded=${deepLoaded} url=${deepUrlOk} toolbar=${deepToolbarOk}`,
        );
        if (deepOpen) {
          await deepClose.click();
          await waitUntil(async () => !(await deepClose.isVisible().catch(() => false)), 15_000).catch(() => false);
        }
      } catch (err) {
        check("admin /admin?order=<id> deep link opens the drawer", false, `error: ${err?.message ?? err}`);
      }

      // Refund action buttons appear only for REQUESTED refunds (never clicked).
      if (requestedOrderId) {
        try {
          await adminPage.goto(`${WEB}/admin?order=${encodeURIComponent(requestedOrderId)}`, { waitUntil: "domcontentloaded" });
          const closeBtn = adminPage.locator('[aria-label="Đóng chi tiết đơn"]').first();
          const opened = await waitVisible(closeBtn, 60_000);
          const drawer = adminPage.locator(".admin-order-detail-root .ant-drawer-section").first();
          const loaded = opened
            ? await waitUntil(async () => (await drawer.innerText().catch(() => "")).toLowerCase().includes("tổng quan đơn"), 30_000)
            : false;
          const approveVisible = loaded
            ? await waitVisible(drawer.getByRole("button", { name: "Duyệt hoàn tiền" }).first(), 20_000)
            : false;
          const rejectVisible = loaded
            ? await waitVisible(drawer.getByRole("button", { name: "Từ chối", exact: true }).first(), 20_000)
            : false;
          check(
            "admin requested refund shows approve/reject actions (not clicked)",
            opened && loaded && approveVisible && rejectVisible,
            `opened=${opened} loaded=${loaded} approve=${approveVisible} reject=${rejectVisible}`,
          );
          if (opened) {
            await closeBtn.click().catch(() => {});
            await waitUntil(async () => !(await closeBtn.isVisible().catch(() => false)), 15_000).catch(() => false);
          }
          if (nonRequestedOrderId && nonRequestedOrderId !== requestedOrderId) {
            await adminPage.goto(`${WEB}/admin?order=${encodeURIComponent(nonRequestedOrderId)}`, {
              waitUntil: "domcontentloaded",
            });
            const close2 = adminPage.locator('[aria-label="Đóng chi tiết đơn"]').first();
            const opened2 = await waitVisible(close2, 60_000);
            const drawer2 = adminPage.locator(".admin-order-detail-root .ant-drawer-section").first();
            const loaded2 = opened2
              ? await waitUntil(async () => (await drawer2.innerText().catch(() => "")).toLowerCase().includes("tổng quan đơn"), 30_000)
              : false;
            await sleep(500);
            const approveHidden =
              loaded2 && (await drawer2.getByRole("button", { name: "Duyệt hoàn tiền" }).count()) === 0;
            check(
              "admin order without requested refund hides refund actions",
              opened2 && loaded2 && approveHidden,
              `opened=${opened2} loaded=${loaded2} approveHidden=${approveHidden}`,
            );
            if (opened2) {
              await close2.click().catch(() => {});
              await waitUntil(async () => !(await close2.isVisible().catch(() => false)), 15_000).catch(() => false);
            }
          }
        } catch (err) {
          check("admin requested refund shows approve/reject actions (not clicked)", false, `error: ${err?.message ?? err}`);
        }
      } else {
        skip("admin refund action visibility", "no REQUESTED refund in the admin queue");
      }
    } else {
      skip("admin order table interactions", "no orders loaded in the browser table");
    }

    // Admin deep-insight pages: heading, AI panel, SVG charts, no page errors.
    const adminInsightPages = [
      { path: "/admin/analytics", heading: /Thống kê dữ liệu/, ai: /Phân tích bằng AI · Thống kê dữ liệu/ },
      { path: "/admin/finance", heading: /Tài chính & Thanh toán/, ai: /Phân tích bằng AI · Tài chính & Thanh toán/ },
      {
        path: "/admin/finance/owner",
        heading: /Tài chính chủ doanh nghiệp/,
        ai: /Phân tích bằng AI · Tài chính chủ doanh nghiệp/,
      },
      { path: "/admin/customers", heading: /Khách hàng & giữ chân/, ai: /Phân tích bằng AI · Khách hàng & giữ chân/ },
      {
        path: "/admin/promotion-analytics",
        heading: /Hiệu quả khuyến mãi & phễu báo giá/,
        ai: /Phân tích bằng AI · Khuyến mãi & phễu báo giá/,
      },
      {
        path: "/admin/marketing-pacing",
        heading: /Nhịp ngân sách tiếp thị/,
        ai: /Phân tích bằng AI · Nhịp ngân sách tiếp thị/,
      },
      {
        path: "/admin/reviews",
        heading: /Đánh giá & tâm lý khách hàng/,
        ai: /Phân tích bằng AI · Đánh giá & tâm lý khách hàng/,
      },
      { path: "/admin/inventory", heading: /Sức khỏe kho xe/, ai: /Phân tích bằng AI · Sức khỏe kho xe/ },
      {
        path: "/admin/dealer-scorecard",
        heading: /Bảng điểm hiệu suất đại lý/,
        ai: /Phân tích bằng AI · Hiệu suất đại lý/,
      },
      { path: "/admin/test-drives", heading: /Vận hành lái thử/, ai: /Phân tích bằng AI · Vận hành lái thử/ },
      { path: "/admin/service", heading: /Vận hành hậu mãi/, ai: /Phân tích bằng AI · Vận hành hậu mãi/ },
      {
        path: "/admin/sales-strategy",
        heading: /Chiến lược doanh số/,
        ai: /Phân tích bằng AI · Chiến lược doanh số/,
      },
      { path: "/admin/emails", heading: /Email & khuyến mãi/, ai: /Phân tích bằng AI · Email & khuyến mãi/ },
      { path: "/admin/audit", heading: /Nhật ký quản trị/, ai: /Phân tích bằng AI · Nhật ký quản trị/ },
      {
        path: "/admin/opportunities",
        heading: /Cơ hội chuyển đổi/,
        ai: /Phân tích bằng AI · Cơ hội chuyển đổi/,
      },
      { path: "/admin/chat-leads", heading: /Lead tư vấn/, ai: /Phân tích bằng AI · Lead tư vấn/ },
      {
        path: "/admin/loyalty",
        heading: /Khách hàng thân thiết/,
        ai: /Phân tích bằng AI · Khách hàng thân thiết/,
      },
      {
        path: "/admin/referrals",
        heading: /Giới thiệu & thưởng/,
        ai: /Phân tích bằng AI · Giới thiệu & thưởng/,
      },
      {
        path: "/admin/waitlist",
        heading: /Đăng ký nhận thông báo/,
        ai: /Phân tích bằng AI · Đăng ký nhận thông báo/,
      },
      { path: "/admin/marketing", heading: /Vận hành tiếp thị/, ai: /Phân tích bằng AI · Vận hành tiếp thị/ },
    ];
    for (const item of adminInsightPages) {
      await checkInsightPage(
        adminPage,
        adminErrors,
        item,
        `admin page ${item.path} renders heading, AI panel and charts without runtime error`,
      );
    }
    {
      const before = adminErrors.length;
      const assistantRes = await adminPage.goto(`${WEB}/admin/assistant`, { waitUntil: "domcontentloaded" });
      const assistantHeading = await waitVisible(adminPage.getByText("Trợ lý AI quản trị").first());
      const historyHeading = await waitVisible(adminPage.getByText("Lịch sử tư vấn").first());
      const exportBtn = await waitVisible(
        adminPage.getByRole("button", { name: "Xuất lịch sử tư vấn ra CSV" }).first(),
      );
      const body = await adminPage.locator("body").innerText().catch(() => "");
      check(
        "admin /admin/assistant renders history search/export controls without runtime error",
        assistantRes?.status() === 200 &&
          assistantHeading &&
          historyHeading &&
          exportBtn &&
          adminErrors.slice(before).length === 0 &&
          !ERROR_BOUNDARY.test(body.slice(0, 3000)),
        `status=${assistantRes?.status()} heading=${assistantHeading} history=${historyHeading} export=${exportBtn} errors=${adminErrors.slice(before).join(" | ").slice(0, 160)}`,
      );
    }
    check("admin browser session produced no uncaught page errors", adminErrors.length === 0, adminErrors.join(" | ").slice(0, 300));

    // Admin mobile overflow on representative pages.
    const adminMobileContext = await newRoleContext(browser, { width: 390, height: 844 }, admin.token, admin.user);
    contexts.push(adminMobileContext);
    const { page: adminMobilePage, errors: adminMobileErrors } = await setupPage(adminMobileContext);
    for (const path of ["/admin", "/admin/analytics", "/admin/customers"]) {
      await checkMobileOverflow(
        adminMobilePage,
        adminMobileErrors,
        path,
        `admin mobile 390 ${path} has no horizontal document overflow`,
      );
    }
    await adminMobileContext.close();

    // ---------------- Seller checks ------------------------------------------
    const sellerContext = await newRoleContext(browser, adminViewport, seller.token, seller.user);
    contexts.push(sellerContext);
    const { page: sellerPage, errors: sellerErrors } = await setupPage(sellerContext);
    const sellerPages = [
      { path: "/seller", heading: /Trung tâm Chỉ số Bán hàng Showroom/, ai: /Tư vấn showroom/ },
      { path: "/seller/stats", heading: /Doanh thu & Hiệu suất bán hàng/, ai: /Phân tích AI hiệu suất bán hàng/ },
      { path: "/seller/payouts", heading: /Thanh toán & Đối soát hoa hồng/, ai: /Phân tích AI chi trả & đối soát/ },
      { path: "/seller/inventory", heading: /Tồn kho & VIN theo đại lý/, ai: /Phân tích AI tồn kho & VIN/ },
      { path: "/seller/service", heading: /Lịch bảo dưỡng & dịch vụ xưởng/, ai: /Phân tích AI lịch bảo dưỡng/ },
      { path: "/seller/trade-in", heading: /Thu cũ đổi mới/, ai: /Phân tích AI thu cũ đổi mới/ },
    ];
    for (const item of sellerPages) {
      await checkInsightPage(
        sellerPage,
        sellerErrors,
        item,
        `seller page ${item.path} renders heading, AI panel and charts without runtime error`,
      );
    }

    {
      const before = sellerErrors.length;
      const ordersRes = await sellerPage.goto(`${WEB}/seller/orders`, { waitUntil: "domcontentloaded" });
      const ordersHeading = await waitVisible(sellerPage.getByRole("heading", { name: /Đơn hàng & Doanh số chi tiết/ }));
      await sleep(800);
      const rows = sellerPage.locator(".ant-table-tbody tr.ant-table-row");
      const rowsReady = await waitVisible(rows.first(), 30_000);
      let drawerOk = true;
      if (sellerOrderId && rowsReady) {
        const beforeOpenErrors = sellerErrors.length;
        await rows.first().getByRole("button", { name: "Xem chi tiết", exact: true }).first().click();
        const openDrawer = sellerPage.locator(".ant-drawer-section").first();
        const drawerVisible = await waitVisible(openDrawer, 45_000);
        const printOk = await waitVisible(openDrawer.getByRole("button", { name: /In đơn/ }).first(), 30_000);
        const detailLoaded = printOk
          ? await waitUntil(
              async () => (await openDrawer.innerText().catch(() => "")).toLowerCase().includes("mã đơn hàng"),
              30_000,
            )
          : false;
        const copyOk = await waitVisible(openDrawer.getByRole("button", { name: /Sao chép mã đơn/ }).first(), 15_000);
        const aiOk = await waitVisible(openDrawer.getByRole("heading", { name: /Phân tích AI đơn hàng/ }).first(), 20_000);
        drawerOk =
          drawerVisible &&
          detailLoaded &&
          printOk &&
          copyOk &&
          aiOk &&
          sellerErrors.length === beforeOpenErrors;
        check(
          "seller /seller/orders opens order detail drawer with print/copy and AI panel",
          drawerOk,
          `drawer=${drawerVisible} loaded=${detailLoaded} print=${printOk} copy=${copyOk} ai=${aiOk}`,
        );
        if (drawerVisible) {
          const closeCandidates = [
            openDrawer.locator(".ant-drawer-close").first(),
            openDrawer.getByRole("button", { name: /^Đóng$/ }).first(),
          ];
          for (const close of closeCandidates) {
            if (await close.isVisible().catch(() => false)) {
              await close.click().catch(() => {});
              await sleep(350);
              break;
            }
          }
        }
      } else {
        skip("seller /seller/orders drawer", "seller has no order rows in the table");
      }
      const afterBody = await sellerPage.locator("body").innerText().catch(() => "");
      check(
        "seller /seller/orders renders heading and table without runtime error",
        ordersRes?.status() === 200 &&
          ordersHeading &&
          !ERROR_BOUNDARY.test(afterBody.slice(0, 3000)) &&
          sellerErrors.slice(before).length === 0,
        `status=${ordersRes?.status()} heading=${ordersHeading} errors=${sellerErrors.slice(before).join(" | ").slice(0, 160)}`,
      );
    }
    check("seller browser session produced no uncaught page errors", sellerErrors.length === 0, sellerErrors.join(" | ").slice(0, 300));

    const sellerMobileContext = await newRoleContext(browser, { width: 390, height: 844 }, seller.token, seller.user);
    contexts.push(sellerMobileContext);
    const { page: sellerMobilePage, errors: sellerMobileErrors } = await setupPage(sellerMobileContext);
    for (const path of ["/seller", "/seller/stats"]) {
      await checkMobileOverflow(
        sellerMobilePage,
        sellerMobileErrors,
        path,
        `seller mobile 390 ${path} has no horizontal document overflow`,
      );
    }
    await sellerMobileContext.close();

    // ---------------- Customer checks ----------------------------------------
    const customerContext = await newRoleContext(browser, adminViewport, customerAccount.token, customerAccount.user);
    contexts.push(customerContext);
    const { page: customerPage, errors: customerErrors } = await setupPage(customerContext);
    try {
      const meRes = await customerPage.goto(`${WEB}/me`, { waitUntil: "domcontentloaded" });
      const meAiOk = await waitVisible(customerPage.getByRole("heading", { name: /Tư vấn đơn của tôi/ }));
      await sleep(700);
      const meBody = await customerPage.locator("body").innerText().catch(() => "");
      const statsLink = customerPage.locator('a[href="/me/stats"]').first();
      const statsLinkVisible = await waitVisible(statsLink, 30_000);
      check(
        "customer /me loads AI consult panel and /me/stats link without runtime error",
        meRes?.status() === 200 &&
          meAiOk &&
          statsLinkVisible &&
          customerErrors.length === 0 &&
          !ERROR_BOUNDARY.test(meBody.slice(0, 3000)),
        `status=${meRes?.status()} ai=${meAiOk} statsLink=${statsLinkVisible} errors=${customerErrors.join(" | ").slice(0, 160)}`,
      );

      if (customerOrders.length > 0) {
        const before = customerErrors.length;
        const detailButton = customerPage.getByRole("button", { name: "Xem chi tiết", exact: true }).first();
        const detailButtonVisible = await waitVisible(detailButton, 30_000);
        if (detailButtonVisible) {
          await detailButton.click();
          const dialog = customerPage.getByRole("dialog").first();
          const dialogVisible = await waitVisible(dialog, 30_000);
          const printOk = dialogVisible
            ? await waitVisible(dialog.getByRole("button", { name: /In đơn/ }).first(), 30_000)
            : false;
          const loaded = printOk
            ? await waitUntil(
                async () => (await dialog.innerText().catch(() => "")).toLowerCase().includes("mã đơn hàng"),
                30_000,
              )
            : false;
          const copyOk = loaded
            ? await waitVisible(dialog.getByRole("button", { name: /Sao chép mã đơn/ }).first(), 15_000)
            : false;
          const aiOk = loaded
            ? await waitVisible(dialog.getByRole("heading", { name: /Phân tích AI đơn hàng/ }).first(), 20_000)
            : false;
          check(
            "customer order dialog opens with print/copy and order AI panel",
            dialogVisible && loaded && printOk && copyOk && aiOk && customerErrors.length === before,
            `dialog=${dialogVisible} loaded=${loaded} print=${printOk} copy=${copyOk} ai=${aiOk}`,
          );
          if (dialogVisible) {
            await dialog.getByRole("button", { name: "Đóng chi tiết đơn hàng" }).click();
            const closed = await waitUntil(async () => !(await customerPage.getByRole("dialog").first().isVisible().catch(() => false)), 15_000);
            check("customer order dialog closes", closed);
          }
        } else {
          check("customer order dialog opens with print/copy and order AI panel", false, "Xem chi tiết button not visible");
        }
      } else {
        skip("customer order dialog", `account ${customerAccount.label} has no orders`);
      }

      if (statsLinkVisible) {
        const before = customerErrors.length;
        await statsLink.click();
        const navigated = await waitUntil(() => new URL(customerPage.url()).pathname === "/me/stats", 30_000);
        const statsHeading = await waitVisible(customerPage.getByRole("heading", { name: /Thống kê của tôi/ }), 60_000);
        const aiOk = await waitVisible(customerPage.getByRole("heading", { name: /Phân tích chi tiêu bằng AI/ }), 60_000);
        await sleep(800);
        const svgCount = await customerPage.locator("svg").count();
        const body = await customerPage.locator("body").innerText().catch(() => "");
        check(
          "customer /me link navigates to /me/stats with charts and AI panel",
          navigated &&
            statsHeading &&
            aiOk &&
            svgCount > 0 &&
            customerErrors.slice(before).length === 0 &&
            !ERROR_BOUNDARY.test(body.slice(0, 3000)),
          `navigated=${navigated} heading=${statsHeading} ai=${aiOk} svg=${svgCount} errors=${customerErrors.slice(before).join(" | ").slice(0, 160)}`,
        );
      } else {
        check(
          "customer /me link navigates to /me/stats with charts and AI panel",
          false,
          "/me/stats link not visible on /me",
        );
      }
    } catch (err) {
      check("customer deep-insight browser checks", false, `error: ${err?.message ?? err}`);
    }
    check(
      "customer browser session produced no uncaught page errors",
      customerErrors.length === 0,
      customerErrors.join(" | ").slice(0, 300),
    );

    const customerMobileContext = await newRoleContext(
      browser,
      { width: 390, height: 844 },
      customerAccount.token,
      customerAccount.user,
    );
    contexts.push(customerMobileContext);
    const { page: customerMobilePage, errors: customerMobileErrors } = await setupPage(customerMobileContext);
    for (const path of ["/me", "/me/stats"]) {
      await checkMobileOverflow(
        customerMobilePage,
        customerMobileErrors,
        path,
        `customer mobile 390 ${path} has no horizontal document overflow`,
      );
    }
    await customerMobileContext.close();

    if (manager) {
      skip("dealer manager browser checks", "admin API script covers manager scope; browser is ADMIN-only");
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close().catch(() => {})));
    await browser.close().catch(() => {});
  }
}

try {
  await main();
} catch (err) {
  fail++;
  console.error(`FATAL ${err?.message ?? String(err)}`);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed, ${skipCount} skipped`);
process.exit(fail === 0 ? 0 : 1);
