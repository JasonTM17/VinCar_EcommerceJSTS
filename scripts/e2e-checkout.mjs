import { createHmac } from "node:crypto";

const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";

// Per-request timeout so a hung API fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);
const SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? "mock-secret";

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

async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: ${method} ${API}${path} (timeout ${REQUEST_TIMEOUT_MS}ms): ${reason}`);
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

// 1. health
const health = await call("/health");
check("health returns ok", health.status === 200 && health.json.status === "ok", JSON.stringify(health.json));

// 2. login customer
const login = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
check("customer login", [200, 201].includes(login.status) && !!login.json.token, JSON.stringify(login.json));
const token = login.json.token;

// Drain any outbox backlog left by earlier runs so the notification assertions below
// measure only this run's events.
const bootstrapAdmin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
await call("/admin/outbox/dispatch", { method: "POST", token: bootstrapAdmin.json.token });

// 3. bad login rejected
const badLogin = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "wrong-password" } });
check("wrong password rejected", badLogin.status === 401, String(badLogin.status));

// 4. catalog list
const loginProbe = await fetch(`${API}/auth/login`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'customer@autonova.local', password: 'Customer123!' }) });
const rateLimitHeader = loginProbe.headers.get('x-ratelimit-limit');
check('auth exposes a rate-limit policy', rateLimitHeader !== null && /^[0-9]+$/.test(rateLimitHeader), String(rateLimitHeader));

const catalog = await call("/vehicles?limit=100");
check("catalog list returns data", catalog.status === 200 && Array.isArray(catalog.json.data) && catalog.json.data.length > 0, JSON.stringify(catalog.json).slice(0, 200));
const vehicle = catalog.json.data.find((v) => v.slug === "lv-sedan-s8");
check("seeded LV-Sedan S8 present", !!vehicle);
const trim = vehicle?.trims?.[0];
check("trim present", !!trim?.id);

// 5. catalog filter
const filtered = await call("/vehicles?category=SUV");
check("category filter works", filtered.status === 200 && filtered.json.data.every((v) => v.category === "SUV"));

// 6. quote
const quote = await call("/quotes", { method: "POST", token, body: { trimId: trim.id, province: "Ho Chi Minh" } });
check("quote created", [200, 201].includes(quote.status) && quote.json.totalVnd === "1040500000", JSON.stringify(quote.json).slice(0, 300));
const quoteId = quote.json.id;

// 7. quote requires auth
const quoteNoAuth = await call("/quotes", { method: "POST", body: { trimId: trim.id, province: "Ho Chi Minh" } });
check("quote requires auth", quoteNoAuth.status === 401, String(quoteNoAuth.status));

// 8. dealers
const dealers = await call("/dealers");
check("dealers list", dealers.status === 200 && dealers.json.length > 0);
const dealer = dealers.json[0];

// 9. order create (idempotency)
const idem = `e2e-${Date.now()}`;
const order1 = await call("/orders", { method: "POST", token, body: { quoteId, dealerId: dealer.id, idempotencyKey: idem } });
check("order created", [200, 201].includes(order1.status) && order1.json.status === "PENDING_DEPOSIT", JSON.stringify(order1.json).slice(0, 300));
const order2 = await call("/orders", { method: "POST", token, body: { quoteId, dealerId: dealer.id, idempotencyKey: idem } });
check("duplicate idempotency key returns same order", [200, 201].includes(order2.status) && order2.json.id === order1.json.id, JSON.stringify(order2.json).slice(0, 200));
const order = order1.json;
check("deposit is 10%", order.depositVnd === "104050000", order.depositVnd);

// 10. webhook with bad signature rejected
const evtBad = { id: `evt-${Date.now()}`, type: "payment.succeeded", paymentId: order.payments[0].id, amountVnd: order.depositVnd };
const badSig = await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": "deadbeef" }, body: JSON.stringify(evtBad) });
check("webhook bad signature rejected", badSig.status === 401, String(badSig.status));

// 11. signed webhook succeeds
const evt = { id: `evt-${Date.now()}`, type: "payment.succeeded", paymentId: order.payments[0].id, amountVnd: order.depositVnd };
const raw = JSON.stringify(evt);
const sig = createHmac("sha256", SECRET).update(raw).digest("hex");
const hook1 = await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": sig }, body: raw });
const hook1Json = await hook1.json();
check("signed webhook accepted", [200, 201].includes(hook1.status) && hook1Json.ok === true, JSON.stringify(hook1Json));

// 12. duplicate webhook is idempotent
const hook2 = await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": sig }, body: raw });
const hook2Json = await hook2.json();
check("duplicate webhook deduped", [200, 201].includes(hook2.status) && hook2Json.duplicate === true, JSON.stringify(hook2Json));

// 13. order status updated
const orders = await call("/orders", { token });
const updated = orders.json.find((o) => o.id === order.id);
check("order DEPOSIT_PAID after webhook", updated?.status === "DEPOSIT_PAID", updated?.status);
check("payment SUCCEEDED after webhook", updated?.payments?.[0]?.status === "SUCCEEDED", JSON.stringify(updated?.payments));

// 14. amount mismatch rejected
const evtMismatch = { id: `evt-mismatch-${Date.now()}`, type: "payment.succeeded", paymentId: order.payments[0].id, amountVnd: "1" };
const rawMismatch = JSON.stringify(evtMismatch);
const sigMismatch = createHmac("sha256", SECRET).update(rawMismatch).digest("hex");
const hookMismatch = await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": sigMismatch }, body: rawMismatch });
check("webhook amount mismatch rejected", hookMismatch.status === 400, String(hookMismatch.status));

// 15. RBAC: customer cannot access admin
const adminAsCustomer = await call("/admin/orders", { token });
check("customer forbidden from admin", adminAsCustomer.status === 403, String(adminAsCustomer.status));

// 16. admin can access admin
const adminLogin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const adminOrders = await call("/admin/orders", { token: adminLogin.json.token });
check("admin can list orders", adminOrders.status === 200 && Array.isArray(adminOrders.json), String(adminOrders.status));

// 17. auth guard: no token
const noToken = await call("/orders");
check("orders requires auth", noToken.status === 401, String(noToken.status));

// 18. current user profile
const me = await call("/me", { token });
check("me returns profile", me.status === 200 && me.json.email === "customer@autonova.local" && me.json.role === "CUSTOMER", JSON.stringify(me.json));

// 19. cancelling a paid order must produce a refund, never silently drop the money
const idem2 = `e2e-cancel-${Date.now()}`;
const order3 = await call("/orders", { method: "POST", token, body: { quoteId, dealerId: dealer.id, idempotencyKey: idem2 } });
const evt2 = { id: `evt-${Date.now()}-cancel`, type: "payment.succeeded", paymentId: order3.json.payments[0].id, amountVnd: order3.json.depositVnd };
const raw2 = JSON.stringify(evt2);
const sig2 = createHmac("sha256", SECRET).update(raw2).digest("hex");
await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": sig2 }, body: raw2 });

const cancelledOrder = await call(`/orders/${order3.json.id}/cancel`, { method: "POST", token, body: { reason: "Changed mind" } });
check("paid order cancelled", [200, 201].includes(cancelledOrder.status) && cancelledOrder.json.status === "CANCELLED", JSON.stringify(cancelledOrder.json).slice(0, 300));
check("refund requested for paid deposit", cancelledOrder.json?.refunds?.length === 1 && cancelledOrder.json.refunds[0].status === "REQUESTED", JSON.stringify(cancelledOrder.json?.refunds));
check("payment marked refund pending", cancelledOrder.json?.payments?.[0]?.status === "REFUND_PENDING", JSON.stringify(cancelledOrder.json?.payments));

const cancelAgain = await call(`/orders/${order3.json.id}/cancel`, { method: "POST", token, body: {} });
check("double cancel rejected", cancelAgain.status === 400, String(cancelAgain.status));

const other = await call("/auth/register", { method: "POST", body: { email: `other-${Date.now()}@example.com`, password: "Password123!", name: "Other" } });
const forbiddenCancel = await call(`/orders/${order3.json.id}/cancel`, { method: "POST", token: other.json.token, body: {} });
check("cross-user cancel forbidden", forbiddenCancel.status === 403, String(forbiddenCancel.status));

// 20b. browser checkout uses the authenticated sandbox endpoint, not the public HMAC webhook
const browserOrder = await call("/orders", { method: "POST", token, body: { quoteId, dealerId: dealer.id, idempotencyKey: `e2e-browser-${Date.now()}` } });
check("browser checkout order created", [200, 201].includes(browserOrder.status) && browserOrder.json.status === "PENDING_DEPOSIT", JSON.stringify(browserOrder.json).slice(0, 240));
const browserPaymentId = browserOrder.json?.payments?.[0]?.id;
const mockNoAuth = await call(`/payments/${browserPaymentId}/mock-pay`, { method: "POST" });
check("mock checkout requires auth", mockNoAuth.status === 401, String(mockNoAuth.status));
const mockForeign = await call(`/payments/${browserPaymentId}/mock-pay`, { method: "POST", token: other.json.token });
check("mock checkout rejects non-owner", mockForeign.status === 403, String(mockForeign.status));
const mockPaid = await call(`/payments/${browserPaymentId}/mock-pay`, { method: "POST", token });
check("mock checkout completes owner payment", [200, 201].includes(mockPaid.status) && mockPaid.json.orderStatus === "DEPOSIT_PAID", JSON.stringify(mockPaid.json));
const mockRepeat = await call(`/payments/${browserPaymentId}/mock-pay`, { method: "POST", token });
check("mock checkout repeat is idempotent", [200, 201].includes(mockRepeat.status) && mockRepeat.json.alreadyPaid === true, JSON.stringify(mockRepeat.json));

// 21. transactional outbox -> notifications
// GET /me/notifications is paginated: { data, unreadCount, meta }.
const notificationsBefore = await call("/me/notifications?limit=50", { token });
const beforeRows = notificationsBefore.json?.data ?? notificationsBefore.json;
const dispatch = await call("/admin/outbox/dispatch", { method: "POST", token: adminLogin.json.token });
check("outbox dispatch processes events", [200, 201].includes(dispatch.status) && dispatch.json.processed >= 1, JSON.stringify(dispatch.json));

const notificationsAfter = await call("/me/notifications?limit=50", { token });
const afterRows = notificationsAfter.json?.data ?? notificationsAfter.json;
// The list is capped, so compare the newest entry's timestamp rather than the length.
const beforeLatest = beforeRows[0]?.createdAt ?? "";
const afterLatest = afterRows[0]?.createdAt ?? "";
check("notifications created from outbox", afterLatest > beforeLatest, `${beforeLatest} -> ${afterLatest}`);
// The inbox row for a paid deposit is ORDER_DEPOSIT_PAID (PAYMENT_SUCCEEDED is the email/audit event type).
check("payment notification present", afterRows.some((n) => n.type === "ORDER_DEPOSIT_PAID"), JSON.stringify(afterRows.map((r) => r.type)).slice(0, 200));
check("order notification present", afterRows.some((n) => n.type === "ORDER_CREATED"));

const readOne = await call(`/me/notifications/${afterRows[0].id}/read`, { method: "POST", token });
check("notification marked read", [200, 201].includes(readOne.status) && Boolean(readOne.json.readAt), JSON.stringify(readOne.json));

const dispatchAgain = await call("/admin/outbox/dispatch", { method: "POST", token: adminLogin.json.token });
check("outbox dispatch is idempotent", dispatchAgain.json.processed === 0, JSON.stringify(dispatchAgain.json));

// 22. inventory: reservation on order, allocation to a paid order, expiry safety
const unit = await call("/admin/inventory/vehicle-units", { method: "POST", token: adminLogin.json.token, body: { dealerId: dealer.id, modelId: vehicle.id, trimId: trim.id, status: "IN_STOCK" } });
check("admin created vehicle unit", [200, 201].includes(unit.status) && !!unit.json.id, JSON.stringify(unit.json));

const resIdem = `e2e-res-${Date.now()}`;
const order4 = await call("/orders", { method: "POST", token, body: { quoteId, dealerId: dealer.id, idempotencyKey: resIdem } });
const reservations = await call("/admin/inventory/reservations", { token: adminLogin.json.token });
check("order created a held reservation", reservations.json.some((r) => r.orderId === order4.json.id && r.status === "HELD"), JSON.stringify(reservations.json).slice(0, 300));

const allocateUnpaid = await call(`/admin/orders/${order4.json.id}/allocate`, { method: "POST", token: adminLogin.json.token, body: { vehicleUnitId: unit.json.id } });
check("cannot allocate stock to an unpaid order", allocateUnpaid.status === 400, String(allocateUnpaid.status));

const evt3 = { id: `evt-${Date.now()}-alloc`, type: "payment.succeeded", paymentId: order4.json.payments[0].id, amountVnd: order4.json.depositVnd };
const raw3 = JSON.stringify(evt3);
const sig3 = createHmac("sha256", SECRET).update(raw3).digest("hex");
await fetch(`${API}/webhooks/payments/mock`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), method: "POST", headers: { "Content-Type": "application/json", "x-signature": sig3 }, body: raw3 });

const allocated = await call(`/admin/orders/${order4.json.id}/allocate`, { method: "POST", token: adminLogin.json.token, body: { vehicleUnitId: unit.json.id } });
check("unit allocated to a paid order", [200, 201].includes(allocated.status) && allocated.json.status === "ALLOCATED", JSON.stringify(allocated.json).slice(0, 300));
check("reservation converted to the allocated unit", allocated.json?.reservation?.status === "CONVERTED", JSON.stringify(allocated.json?.reservation));

const unitsAfter = await call("/admin/inventory", { token: adminLogin.json.token });
const allocatedUnit = unitsAfter.json.find((u) => u.id === unit.json.id);
check("unit status is ALLOCATED", allocatedUnit?.status === "ALLOCATED", JSON.stringify(allocatedUnit));

const allocatedCancel = await call(`/orders/${order4.json.id}/cancel`, { method: "POST", token, body: { reason: "Inventory release regression" } });
check("allocated order can be cancelled before delivery", [200, 201].includes(allocatedCancel.status) && allocatedCancel.json.status === "CANCELLED", JSON.stringify(allocatedCancel.json).slice(0, 240));
check("cancellation releases converted reservation", allocatedCancel.json?.reservation?.status === "RELEASED", JSON.stringify(allocatedCancel.json?.reservation));
const unitsAfterCancel = await call("/admin/inventory", { token: adminLogin.json.token });
const releasedUnit = unitsAfterCancel.json.find((u) => u.id === unit.json.id);
check("cancellation returns allocated unit to stock", releasedUnit?.status === "IN_STOCK", JSON.stringify(releasedUnit));

const release = await call("/admin/inventory/release-expired", { method: "POST", token: adminLogin.json.token });
check("release-expired is safe to run (seeded demo holds may drain)", [200, 201].includes(release.status) && typeof release.json.released === "number", JSON.stringify(release.json));
const releaseAgain = await call("/admin/inventory/release-expired", { method: "POST", token: adminLogin.json.token });
check("release-expired is idempotent when nothing is left expired", [200, 201].includes(releaseAgain.status) && releaseAgain.json.released === 0, JSON.stringify(releaseAgain.json));

// 22b. inventory health / aging control tower
const inventoryHealth = await call("/admin/inventory/health", { token: adminLogin.json.token });
check(
  "inventory health returns aging buckets, breakdowns and alerts",
  inventoryHealth.status === 200 &&
    typeof inventoryHealth.json?.summary?.inStock === "number" &&
    typeof inventoryHealth.json?.summary?.inStockValueVnd === "string" &&
    inventoryHealth.json?.summary?.aging?.buckets?.length === 4 &&
    Array.isArray(inventoryHealth.json?.byDealer) &&
    Array.isArray(inventoryHealth.json?.byModel) &&
    Array.isArray(inventoryHealth.json?.agingUnits) &&
    Array.isArray(inventoryHealth.json?.alerts) &&
    Array.isArray(inventoryHealth.json?.heldReservations),
  JSON.stringify(inventoryHealth.json).slice(0, 300),
);
const inventoryHealthScoped = await call("/admin/inventory/health?dealerId=dealer-hcm&staleDays=60", {
  token: adminLogin.json.token,
});
check(
  "inventory health honors dealer and staleDays filters",
  inventoryHealthScoped.status === 200 &&
    inventoryHealthScoped.json?.staleDays === 60 &&
    inventoryHealthScoped.json?.byDealer?.every((row) => row.dealerId === "dealer-hcm"),
  JSON.stringify(inventoryHealthScoped.json).slice(0, 300),
);
const inventoryHealthBad = await call("/admin/inventory/health?staleDays=5", { token: adminLogin.json.token });
check("inventory health rejects invalid staleDays", inventoryHealthBad.status === 400, String(inventoryHealthBad.status));
const inventoryHealthForbidden = await call("/admin/inventory/health", { token });
check("inventory health is admin-only", inventoryHealthForbidden.status === 403, String(inventoryHealthForbidden.status));

// 23. audit trail for the changes made above
const audit = await call("/admin/audit-logs?page=1&limit=100", { token: adminLogin.json.token });
check(
  "audit log returns recent rows with pagination metadata and facets",
  audit.status === 200 &&
    Array.isArray(audit.json?.data) &&
    audit.json.data.length > 0 &&
    audit.json?.meta?.page === 1 &&
    audit.json?.meta?.limit === 100 &&
    audit.json?.meta?.total >= audit.json.data.length &&
    Array.isArray(audit.json?.facets?.actions),
  JSON.stringify(audit.json).slice(0, 300),
);
const auditCreated = await call(`/admin/audit-logs?action=ORDER_CREATED&q=${encodeURIComponent(order1.json.id)}`, {
  token: adminLogin.json.token,
});
check(
  "audit log records order creation and searches by resource id",
  auditCreated.status === 200 &&
    auditCreated.json?.data?.some((a) => a.action === "ORDER_CREATED" && a.resource === "Order" && a.resourceId === order1.json.id),
  JSON.stringify(auditCreated.json).slice(0, 300),
);
const auditPayment = await call("/admin/audit-logs?action=PAYMENT_SUCCEEDED&limit=10", { token: adminLogin.json.token });
check(
  "audit log records payment success",
  auditPayment.status === 200 && auditPayment.json?.data?.some((a) => a.action === "PAYMENT_SUCCEEDED" && a.resource === "Payment"),
);
const auditCancel = await call("/admin/audit-logs?action=ORDER_CANCELLED&limit=10", { token: adminLogin.json.token });
check(
  "audit log records cancellation",
  auditCancel.status === 200 && auditCancel.json?.data?.some((a) => a.action === "ORDER_CANCELLED"),
);
check(
  "audit log returns pagination metadata and facets",
  audit.json?.meta?.page === 1 &&
    audit.json?.meta?.limit === 100 &&
    audit.json?.meta?.total >= audit.json?.data?.length &&
    Array.isArray(audit.json?.facets?.actions) &&
    audit.json.facets.actions.some((facet) => facet.value === "ORDER_CANCELLED"),
  JSON.stringify(audit.json?.meta),
);
const auditFiltered = await call("/admin/audit-logs?action=ORDER_CANCELLED&limit=10", { token: adminLogin.json.token });
check(
  "audit log filters by action server-side",
  auditFiltered.status === 200 &&
    auditFiltered.json?.data?.length > 0 &&
    auditFiltered.json.data.every((row) => row.action === "ORDER_CANCELLED") &&
    auditFiltered.json?.meta?.limit === 10,
  JSON.stringify(auditFiltered.json).slice(0, 200),
);
const auditKeyword = await call("/admin/audit-logs?q=payment_succeeded&limit=5", { token: adminLogin.json.token });
check(
  "audit log keyword search matches action case-insensitively",
  auditKeyword.status === 200 &&
    auditKeyword.json?.data?.some((row) => row.action === "PAYMENT_SUCCEEDED") &&
    auditKeyword.json.data.every(
      (row) =>
        row.action.toLowerCase().includes("payment_succeeded") ||
        row.resource.toLowerCase().includes("payment_succeeded") ||
        (row.resourceId ?? "").toLowerCase().includes("payment_succeeded") ||
        (row.actorId ?? "").toLowerCase().includes("payment_succeeded"),
    ),
  JSON.stringify(auditKeyword.json).slice(0, 200),
);
const auditBadFilter = await call("/admin/audit-logs?page=0", { token: adminLogin.json.token });
check("audit log rejects invalid page filter", auditBadFilter.status === 400, String(auditBadFilter.status));
const auditForbidden = await call("/admin/audit-logs?limit=5", { token });
check("audit log requires admin", auditForbidden.status === 403, String(auditForbidden.status));
const auditCsv = await fetch(`${API}/admin/audit-logs/export.csv?action=ORDER_CANCELLED`, {
  headers: { Authorization: `Bearer ${adminLogin.json.token}` },
  signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
});
const auditCsvText = await auditCsv.text();
check(
  "audit CSV export returns header and filtered rows",
  auditCsv.status === 200 &&
    auditCsvText.startsWith("created_at,actor_id,action,resource,resource_id,meta\n") &&
    auditCsvText.includes("ORDER_CANCELLED"),
  auditCsvText.slice(0, 160),
);
const auditCsvForbidden = await fetch(`${API}/admin/audit-logs/export.csv`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
});
check("audit CSV export is admin-only", auditCsvForbidden.status === 403, String(auditCsvForbidden.status));
// 24. analytics and authorized export
const analytics = await call("/admin/analytics", { token: adminLogin.json.token });
const kpiOk = analytics.status === 200
  && typeof analytics.json.orders.total === "number"
  && typeof analytics.json.orders.conversionRate === "number";
check("analytics dashboard returns KPIs", kpiOk, JSON.stringify(analytics.json).slice(0, 300));

const rate = analytics.json?.orders?.conversionRate;
check("analytics conversion rate is bounded", typeof rate === "number" && rate >= 0 && rate <= 100, String(rate));

const csv = await fetch(`${API}/admin/reports/orders.csv`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Authorization: `Bearer ${adminLogin.json.token}` } });
const csvText = await csv.text();
const csvOk = csv.status === 200 && csvText.indexOf("order_id,status,amount_vnd") === 0;
check("csv export returns header and rows", csvOk, csvText.slice(0, 120));

const csvForbidden = await fetch(`${API}/admin/reports/orders.csv`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Authorization: `Bearer ${token}` } });
check("csv export forbidden for customer", csvForbidden.status === 403, String(csvForbidden.status));

const csvBadFilter = await call("/admin/reports/orders.csv?status=bad;drop", { token: adminLogin.json.token });
check("csv export rejects invalid filter", csvBadFilter.status === 400, String(csvBadFilter.status));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
