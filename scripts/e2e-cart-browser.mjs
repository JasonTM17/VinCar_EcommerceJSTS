// Browser acceptance check for the guest localStorage cart -> recommendations
// -> login merge flow. Requires seeded API + web (defaults 4000/3000).
import fs from "node:fs";
import { chromium } from "playwright-core";

const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const WEB = (process.env.WEB_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

function isLoopback(url) {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}
if (process.env.ALLOW_NON_LOCAL_E2E !== "1" && (!isLoopback(API) || !isLoopback(WEB))) {
  console.error("Refusing to run destructive cart browser E2E against non-local API_URL/WEB_URL. Set ALLOW_NON_LOCAL_E2E=1 only on a dedicated test environment.");
  process.exit(2);
}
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
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(fn, timeoutMs = UI_TIMEOUT_MS, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await fn()) return true;
    } catch (error) {
      lastError = error;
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
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

const health = await api("/health");
check("API healthy", health.status === 200 && health.json?.status === "ok");

const customerLogin = await api("/auth/login", {
  method: "POST",
  body: { email: "customer@autonova.local", password: "Customer123!" },
});
const customerToken = customerLogin.json?.token;
check("customer API login", [200, 201].includes(customerLogin.status) && !!customerToken);

const catalogue = await api("/vehicles?limit=50");
const vehicles = catalogue.json?.data ?? [];
const target = vehicles.find((vehicle) => (vehicle.trims?.length ?? 0) > 0);
const trimId = target?.trims?.[0]?.id;
const modelSlug = target?.slug;
const modelName = target?.name;
check("catalogue fixture available", !!trimId && !!modelSlug && !!modelName, JSON.stringify({ trimId, modelSlug }));

const executablePath = findBrowserExecutable();
if (!executablePath) throw new Error("No system Chrome/Edge executable found for browser E2E");
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "vi-VN" });
const page = await context.newPage();
page.setDefaultTimeout(UI_TIMEOUT_MS);
page.setDefaultNavigationTimeout(UI_TIMEOUT_MS);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("dialog", async (dialog) => {
  pageErrors.push(`unexpected native dialog: ${dialog.type()}`);
  await dialog.dismiss().catch(() => undefined);
});

try {
  // Clean target from the demo account only after browser launch succeeds, so a
  // launch failure can never wipe shared demo cart state.
  await api(`/me/cart/${encodeURIComponent(trimId)}`, { method: "DELETE", token: customerToken });
  for (const vehicle of vehicles) {
    for (const trim of vehicle.trims ?? []) {
      await api(`/me/cart/${encodeURIComponent(trim.id)}`, { method: "DELETE", token: customerToken }).catch(() => undefined);
    }
  }

  // 1. Logged-out visitor adds the current trim on the PDP without logging in.
  await page.goto(`${WEB}/vehicles/${encodeURIComponent(modelSlug)}`, { waitUntil: "domcontentloaded" });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const addButton = page.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).first();
  await addButton.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  // next dev can serve the SSR HTML before hydration; retry the click until the
  // client handler persists to localStorage (same pattern as e2e-browser.mjs).
  let guestIds = [];
  for (let attempt = 1; attempt <= 6; attempt++) {
    await page.waitForLoadState("networkidle").catch(() => undefined);
    if (await addButton.isVisible().catch(() => false)) await addButton.click().catch(() => undefined);
    const added = await waitUntil(
      async () =>
        await page.evaluate(() => {
          try {
            return JSON.parse(globalThis.localStorage.getItem("lacviet_guest_cart") || "[]").length > 0;
          } catch {
            return false;
          }
        }),
      3_000,
    );
    if (added) {
      guestIds = await page.evaluate(() => {
        try {
          return JSON.parse(globalThis.localStorage.getItem("lacviet_guest_cart") || "[]");
        } catch {
          return [];
        }
      });
      break;
    }
    await sleep(500);
  }
  const markedInCart = await waitUntil(async () => {
    const text = await page.locator("body").innerText();
    const inCartButton = await page.getByRole("button", { name: "Đã trong giỏ", exact: true }).count();
    const cartLink = await page.locator('a[href="/cart"]').filter({ hasText: "Xem giỏ hàng" }).count();
    return text.includes("Xem giỏ hàng") && inCartButton > 0 && cartLink > 0;
  }, 10_000);
  check("guest PDP click adds to cart without login", markedInCart && guestIds.length > 0, JSON.stringify(guestIds));
  check("guest cart persisted in localStorage", Array.isArray(guestIds) && guestIds.includes(trimId), JSON.stringify(guestIds));

  // 2. Guest cart page resolves live price, suggestions and add-recommendation.
  await page.goto(`${WEB}/cart`, { waitUntil: "domcontentloaded" });
  const guestHeading = await waitUntil(async () => (await page.locator("body").innerText()).includes("Giỏ hàng tạm của bạn"), 30_000);
  check("guest cart page renders guest heading and sync CTA", guestHeading);
  const cartLoaded = await waitUntil(async () => {
    const text = await page.locator("body").innerText();
    return text.includes(modelName) && text.includes("Tạm tính") && text.includes("Gợi ý xe tiếp theo");
  }, 30_000);
  const guestCartText = await page.locator("body").innerText();
  check("guest cart shows the added model and live discount total", cartLoaded && guestCartText.includes(modelName) && guestCartText.includes("Tạm tính"), guestCartText.slice(0, 500).replace(/\n+/g, " | "));
  check("guest cart shows next-vehicle suggestions", cartLoaded && guestCartText.includes("Gợi ý xe tiếp theo") && guestCartText.includes("Thêm vào giỏ"));
  check("guest email section explains login requirement", guestCartText.includes("Muốn nhận email khi xe trong giỏ giảm giá?"), guestCartText.slice(0, 500).replace(/\n+/g, " | "));

  const recAdd = page.getByRole("button", { name: "Thêm vào giỏ", exact: true }).first();
  if (await recAdd.isVisible().catch(() => false)) {
    await recAdd.click();
    const addedRec = await waitUntil(
      async () =>
        await page.evaluate(() => {
          try {
            return JSON.parse(globalThis.localStorage.getItem("lacviet_guest_cart") || "[]").length === 2;
          } catch {
            return false;
          }
        }),
      20_000,
    );
    check("guest can add a recommended vehicle to the temporary cart", addedRec);
  } else {
    check("guest can add a recommended vehicle to the temporary cart", false, "recommendation add button not visible");
  }

  // 3. Login from the guest cart CTA merges localStorage cart into account.
  await page.getByRole("link", { name: "Đăng nhập để đồng bộ" }).click();
  await page.waitForURL((url) => url.pathname === "/login", { timeout: UI_TIMEOUT_MS });
  await page.locator("#login-email").fill("customer@autonova.local");
  await page.locator("#login-password").fill("Customer123!");
  const loginSubmit = page.getByRole("button", { name: "Đăng nhập ngay" }).first();
  await loginSubmit.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await loginSubmit.click();
  await waitUntil(async () => new URL(page.url()).pathname === "/cart", 30_000);
  check("login redirect returns to /cart", new URL(page.url()).pathname === "/cart", page.url());
  const synced = await waitUntil(async () => (await page.locator("body").innerText()).includes("Giỏ hàng của bạn"), 30_000);
  check("signed-in cart heading appears after login", synced);
  const syncedLoaded = await waitUntil(async () => {
    const text = await page.locator("body").innerText();
    return text.includes(modelName) && text.includes("Nhận email khi xe trong giỏ hàng đang được giảm giá");
  }, 30_000);
  const syncedText = await page.locator("body").innerText();
  check("signed-in cart shows merged vehicle", syncedLoaded && syncedText.includes(modelName), syncedText.slice(0, 500).replace(/\n+/g, " | "));
  check("signed-in cart offers email opt-in switch", syncedLoaded && syncedText.includes("Nhận email khi xe trong giỏ hàng đang được giảm giá"));
  const remainingGuest = await page.evaluate(() => globalThis.localStorage.getItem("lacviet_guest_cart"));
  check("guest localStorage cart cleared after successful merge", remainingGuest === null, String(remainingGuest));
  const apiCart = await api("/me/cart", { token: customerToken });
  const mergedIds = (apiCart.json?.items ?? []).map((item) => item.trimId);
  check("merged trims exist in server cart", mergedIds.includes(trimId) && mergedIds.length >= 2, JSON.stringify(mergedIds));
  const apiRecs = await api("/me/cart/recommendations", { token: customerToken });
  check("server returns recommendations for the merged cart", apiRecs.status === 200 && apiRecs.json?.recommendations?.length > 0);

  // 4. Removing from the signed-in cart persists on the server.
  const removeButton = page.getByRole("button", { name: /Bỏ khỏi giỏ/ }).first();
  await removeButton.click();
  const confirmRemoveButton = page.getByRole("button", { name: "Xác nhận bỏ", exact: true }).first();
  await confirmRemoveButton.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await confirmRemoveButton.click();
  const removed = await waitUntil(async () => {
    const res = await api("/me/cart", { token: customerToken });
    return (res.json?.items ?? []).length < 2;
  }, 20_000);
  check("remove from signed-in cart updates server cart", removed);

  check("browser journey produced no uncaught page errors", pageErrors.length === 0, pageErrors.join(" | ").slice(0, 300));
} finally {
  for (const vehicle of vehicles) {
    for (const trim of vehicle.trims ?? []) {
      await api(`/me/cart/${encodeURIComponent(trim.id)}`, { method: "DELETE", token: customerToken }).catch(() => undefined);
    }
  }
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

