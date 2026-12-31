// API acceptance check for the cart, cart-seeded recommendations and cart
// discount email opt-in flow. Requires a running seeded API (default :4000).
// The script cleans the demo customer's cart and restores the fixture
// promotion to DISABLED in `finally`.
const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
// Unique per run so the deterministic cart-deal outbox id is genuinely new
// even when the seeded demo database already processed an earlier fixture set.
const FIXTURE_CODE = `CART-E2E-${Date.now()}`;

function isLoopback(url) {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}
if (process.env.ALLOW_NON_LOCAL_E2E !== "1" && !isLoopback(API)) {
  console.error("Refusing to run destructive cart E2E against a non-local API_URL. Set ALLOW_NON_LOCAL_E2E=1 only on a dedicated test environment.");
  process.exit(2);
}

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

function amount(value) {
  try {
    return BigInt(String(value));
  } catch {
    return null;
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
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

const health = await call("/health");
check("health ok", health.status === 200 && health.json?.status === "ok", JSON.stringify(health.json));
check("cart requires auth", (await call("/me/cart")).status === 401);

const customerLogin = await call("/auth/login", {
  method: "POST",
  body: { email: "customer@autonova.local", password: "Customer123!" },
});
const customer = customerLogin.json?.token;
check("customer login", [200, 201].includes(customerLogin.status) && !!customer);

const adminLogin = await call("/auth/login", {
  method: "POST",
  body: { email: "admin@autonova.local", password: "Admin123!" },
});
const admin = adminLogin.json?.token;
check("admin login", [200, 201].includes(adminLogin.status) && !!admin);

const catalogue = await call("/vehicles?limit=50");
const vehicles = catalogue.json?.data ?? [];
check("catalogue has multiple published models", vehicles.length >= 2, `count=${vehicles.length}`);
const target = vehicles.find((v) => v.trims?.length) ?? vehicles[0];
const trim = target?.trims?.[0];
const trimId = trim?.id;
const modelId = target?.id;
check("target has priced trim", !!trimId && Number(trim?.basePriceVnd) > 0);

// Public guest preview (localStorage cart) needs no auth and persists nothing.
const guestPreview = await call("/cart/preview", {
  method: "POST",
  body: { trimIds: [trimId, "missing-trim-id"] },
});
check(
  "guest preview resolves live price, suggestions and stale ids without auth",
  guestPreview.status === 200 &&
    guestPreview.json?.items?.[0]?.trimId === trimId &&
    guestPreview.json?.items?.[0]?.basePriceVnd === trim?.basePriceVnd &&
    guestPreview.json?.recommendations?.length > 0 &&
    guestPreview.json?.emailOptIn === false &&
    guestPreview.json?.unavailableIds?.includes("missing-trim-id"),
  `${guestPreview.status} ${JSON.stringify(guestPreview.json)}`,
);
const previewItem = guestPreview.json?.items?.[0];
const previewTotals = guestPreview.json?.totals;
const previewBase = amount(previewItem?.basePriceVnd);
const previewDiscount = amount(previewItem?.discountVnd);
const previewFinal = amount(previewItem?.finalPriceVnd);
check(
  "guest preview totals match the resolved item and exclude unavailable ids",
  guestPreview.status === 200 &&
    previewBase !== null &&
    previewDiscount !== null &&
    previewFinal !== null &&
    previewBase - previewDiscount === previewFinal &&
    amount(previewTotals?.baseTotalVnd) === previewBase &&
    amount(previewTotals?.discountTotalVnd) === previewDiscount &&
    amount(previewTotals?.finalTotalVnd) === previewFinal &&
    guestPreview.json?.count === guestPreview.json?.items?.length &&
    !(guestPreview.json?.items ?? []).some((row) => row.trimId === "missing-trim-id"),
  `${guestPreview.status} ${JSON.stringify(guestPreview.json)}`,
);

const emptyPreview = await call("/cart/preview", { method: "POST", body: { trimIds: [] } });
check(
  "empty guest preview is an empty no-op",
  emptyPreview.status === 200 && emptyPreview.json?.items?.length === 0 && emptyPreview.json?.count === 0,
);
check(
  "guest preview validates malformed ids",
  (await call("/cart/preview", { method: "POST", body: { trimIds: ["bad id"] } })).status === 400 &&
    (await call("/cart/preview", {
      method: "POST",
      body: { trimIds: Array.from({ length: 51 }, (_, index) => `t_${index}`) },
    })).status === 400,
);

const badPreference = await call("/me/cart/preferences", {
  method: "PUT",
  token: customer,
  body: { cartDealEmail: "true" },
});
check("preference rejects non-boolean", badPreference.status === 400, String(badPreference.status));

await call(`/me/cart/${encodeURIComponent(trimId)}`, { method: "DELETE", token: customer }).catch(() => undefined);
await call("/me/cart/preferences", { method: "PUT", token: customer, body: { cartDealEmail: false } });

const add = await call("/me/cart", { method: "POST", token: customer, body: { trimId } });
check("POST /me/cart adds trim", [200, 201].includes(add.status) && add.json?.trimId === trimId, `${add.status}`);
const again = await call("/me/cart", { method: "POST", token: customer, body: { trimId } });
check("POST /me/cart is idempotent", again.json?.already === true);

const list = await call("/me/cart", { token: customer });
const item = list.json?.items?.find((row) => row.trimId === trimId);
check("GET /me/cart returns live price", item?.basePriceVnd === trim.basePriceVnd);
const recs = list.json?.recommendations ?? [];
check("GET /me/cart includes next-vehicle suggestions", recs.length > 0 && recs.every((r) => r.modelId !== modelId));
const dedicated = await call("/me/cart/recommendations", { token: customer });
check(
  "GET /me/cart/recommendations matches cart suggestions",
  dedicated.status === 200 && dedicated.json?.basedOnItems === 1 && dedicated.json?.recommendations?.[0]?.trimId === recs[0]?.trimId,
  JSON.stringify(dedicated.json),
);
check("unknown trim is rejected", (await call("/me/cart", { method: "POST", token: customer, body: { trimId: "missing" } })).status === 404);

const now = new Date();
const fixtureBody = {
  code: FIXTURE_CODE,
  name: "Cart E2E fixture",
  description: "Temporary cart discount verification fixture",
  discountType: "FIXED",
  discountValue: 10_000_000,
  minVehiclePriceVnd: 0,
  startsAt: new Date(now.getTime() - 3_600_000).toISOString(),
  endsAt: new Date(now.getTime() + 3_600_000).toISOString(),
  stacking: "STACKABLE",
  modelIds: [modelId],
  excludedTrimIds: [],
};
const promo = await call("/admin/promotions", { method: "POST", token: admin, body: fixtureBody });
check("fixture promotion active", [200, 201].includes(promo.status), `${promo.status} ${JSON.stringify(promo.json)}`);
const promotionId = promo.json?.id;

try {
  const optIn = await call("/me/cart/preferences", { method: "PUT", token: customer, body: { cartDealEmail: true } });
  check("opt-in saved", optIn.status === 200 && optIn.json?.cartDealEmail === true);
  const discounted = await call("/me/cart", { token: customer });
  const row = discounted.json?.items?.find((entry) => entry.trimId === trimId);
  check("cart applies active discount", Number(row?.discountVnd) > 0 && Number(row?.finalPriceVnd) < Number(trim.basePriceVnd));
  const outbox = await call("/admin/outbox", { token: admin });
  const queued = (outbox.json ?? []).find((event) => event.type === "CART_DISCOUNT_ALERT" && event.status === "PENDING");
  check("opt-in queues CART_DISCOUNT_ALERT email event", !!queued);
  const optOut = await call("/me/cart/preferences", { method: "PUT", token: customer, body: { cartDealEmail: false } });
  check("opt-out saved", optOut.status === 200 && optOut.json?.cartDealEmail === false);
  const removed = await call(`/me/cart/${encodeURIComponent(trimId)}`, { method: "DELETE", token: customer });
  check("DELETE removes cart item", removed.status === 200 && removed.json?.removed === true);
  const after = await call("/me/cart", { token: customer });
  check("removed item absent", !(after.json?.items ?? []).some((entry) => entry.trimId === trimId));
} finally {
  await call("/me/cart/preferences", { method: "PUT", token: customer, body: { cartDealEmail: false } }).catch(() => undefined);
  for (const vehicle of vehicles) {
    for (const t of vehicle.trims ?? []) {
      await call(`/me/cart/${encodeURIComponent(t.id)}`, { method: "DELETE", token: customer }).catch(() => undefined);
    }
  }
  if (promotionId) {
    await call(`/admin/promotions/${encodeURIComponent(promotionId)}`, {
      method: "PATCH",
      token: admin,
      body: { status: "DISABLED" },
    }).catch(() => undefined);
  }
}

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail > 0) process.exit(1);
