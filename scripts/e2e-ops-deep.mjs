const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);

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
    res = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: ${method} ${API}${path}: ${reason}`);
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function callText(path, token) {
  const res = await fetch(`${API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: res.status, text: await res.text() };
}

const isMoney = (value) => typeof value === "string" && /^\d+$/.test(value);

const health = await call("/health");
check("health returns ok", health.status === 200 && health.json.status === "ok", JSON.stringify(health.json));

const adminLogin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const admin = adminLogin.json?.token;
check("admin login", [200, 201].includes(adminLogin.status) && !!admin, JSON.stringify(adminLogin.json));

const customerLogin = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
const customer = customerLogin.json?.token;
check("customer login", [200, 201].includes(customerLogin.status) && !!customer, JSON.stringify(customerLogin.json));

const to = new Date();
const from = new Date(to.getTime() - 30 * 86_400_000);
const fromDay = from.toISOString().slice(0, 10);
const toDay = to.toISOString().slice(0, 10);
const windowQuery = `from=${fromDay}&to=${toDay}`;

// --- Promotion & quote funnel analytics ---
const promoForbidden = await call(`/admin/promotion-performance?${windowQuery}`, { token: customer });
check("promotion analytics is admin-only", promoForbidden.status === 403, String(promoForbidden.status));
const promo = await call(`/admin/promotion-performance?${windowQuery}`, { token: admin });
check(
  "promotion analytics returns funnel, promotions, coupons and definitions",
  promo.status === 200 &&
    typeof promo.json?.quoteFunnel?.totalQuotes === "number" &&
    isMoney(promo.json?.quoteFunnel?.totalQuoteValueVnd) &&
    isMoney(promo.json?.quoteFunnel?.avgQuoteValueVnd) &&
    isMoney(promo.json?.quoteFunnel?.orderedGmvVnd) &&
    typeof promo.json?.quoteFunnel?.conversionRateBps === "number" &&
    typeof promo.json?.window?.fromIso === "string" &&
    typeof promo.json?.window?.toIso === "string" &&
    Array.isArray(promo.json?.promotions) &&
    promo.json.promotions.every((row) => typeof row.code === "string" && isMoney(row.discountVnd) && isMoney(row.gmvVnd)) &&
    Array.isArray(promo.json?.coupons) &&
    promo.json.coupons.every((row) => typeof row.code === "string" && isMoney(row.discountVnd) && isMoney(row.orderGmvVnd)) &&
    Array.isArray(promo.json?.alerts) &&
    typeof promo.json?.definitions === "object" &&
    typeof promo.json?.truncated === "boolean",
  JSON.stringify(promo.json).slice(0, 300),
);
const promoInverted = await call("/admin/promotion-performance?from=2026-02-01&to=2026-01-01", { token: admin });
check("promotion analytics rejects inverted window", promoInverted.status === 400, String(promoInverted.status));
const promoBadDate = await call("/admin/promotion-performance?from=not-a-date", { token: admin });
check("promotion analytics rejects invalid date", promoBadDate.status === 400, String(promoBadDate.status));
const promoTooLong = await call("/admin/promotion-performance?from=2025-01-01&to=2026-12-31", { token: admin });
check("promotion analytics rejects overlong window", promoTooLong.status === 400, String(promoTooLong.status));
const promoCsv = await callText(`/admin/reports/promotion-performance.csv?${windowQuery}`, admin);
check(
  "promotion analytics CSV returns sectioned header",
  promoCsv.status === 200 && promoCsv.text.startsWith("section,key,label,quotes,converted,orders,rate_bps,discount_vnd,gmv_vnd,extra\n"),
  promoCsv.text.slice(0, 160),
);
const promoCsvForbidden = await callText("/admin/reports/promotion-performance.csv", customer);
check("promotion analytics CSV is admin-only", promoCsvForbidden.status === 403, String(promoCsvForbidden.status));

// --- After-sales service operations ---
const serviceForbidden = await call("/admin/service/overview?days=30", { token: customer });
check("service ops overview is admin-only", serviceForbidden.status === 403, String(serviceForbidden.status));
const service = await call("/admin/service/overview?days=30", { token: admin });
check(
  "service ops overview returns summary, zero-filled buckets, capacity and agendas",
  service.status === 200 &&
    typeof service.json?.summary?.totalAppointments === "number" &&
    ["BOOKED", "CONFIRMED", "IN_SERVICE", "COMPLETED", "CANCELLED"].every((key) => typeof service.json?.summary?.byStatus?.[key] === "number") &&
    ["MAINTENANCE", "BATTERY_CHECK", "SOFTWARE_UPDATE", "REPAIR_INSPECTION"].every((key) => typeof service.json?.summary?.byServiceType?.[key] === "number") &&
    typeof service.json?.summary?.slotCapacity?.capacity === "number" &&
    typeof service.json?.summary?.slotCapacity?.utilizationBps === "number" &&
    Array.isArray(service.json?.byDealer) &&
    Array.isArray(service.json?.byModel) &&
    Array.isArray(service.json?.overdue) &&
    Array.isArray(service.json?.upcoming) &&
    Array.isArray(service.json?.alerts),
  JSON.stringify(service.json).slice(0, 300),
);
const serviceDealer = await call("/admin/service/overview?days=30&dealerId=dealer-hcm", { token: admin });
check(
  "service ops honors dealer filter",
  serviceDealer.status === 200 &&
    serviceDealer.json?.dealerId === "dealer-hcm" &&
    serviceDealer.json?.byDealer?.every((row) => row.dealerId === "dealer-hcm"),
  JSON.stringify(serviceDealer.json).slice(0, 200),
);
const serviceBadDays = await call("/admin/service/overview?days=0", { token: admin });
check("service ops rejects invalid days", serviceBadDays.status === 400, String(serviceBadDays.status));
const serviceBadDaysHigh = await call("/admin/service/overview?days=181", { token: admin });
check("service ops rejects days above 180", serviceBadDaysHigh.status === 400, String(serviceBadDaysHigh.status));
const serviceBadDealer = await call(`/admin/service/overview?dealerId=${"x".repeat(65)}`, { token: admin });
check("service ops rejects oversized dealerId", serviceBadDealer.status === 400, String(serviceBadDealer.status));
const serviceBookingsForbidden = await call("/admin/service/bookings?limit=5", { token: customer });
check("service bookings list is admin-only", serviceBookingsForbidden.status === 403, String(serviceBookingsForbidden.status));
const serviceBookings = await call("/admin/service/bookings?page=1&limit=5", { token: admin });
check(
  "service bookings list is paginated with allowed actions",
  serviceBookings.status === 200 &&
    Array.isArray(serviceBookings.json?.data) &&
    serviceBookings.json?.meta?.page === 1 &&
    serviceBookings.json?.meta?.limit === 5 &&
    typeof serviceBookings.json?.meta?.total === "number" &&
    serviceBookings.json.data.every(
      (row) =>
        Array.isArray(row.allowedActions) &&
        ((row.status === "BOOKED" && row.allowedActions.includes("confirm")) ||
          (row.status === "CONFIRMED" && row.allowedActions.includes("start")) ||
          (row.status === "IN_SERVICE" && row.allowedActions.includes("complete")) ||
          row.allowedActions.length === 0),
    ),
  JSON.stringify(serviceBookings.json).slice(0, 240),
);
const serviceBookingsBadStatus = await call("/admin/service/bookings?status=NOPE", { token: admin });
check("service bookings rejects invalid status", serviceBookingsBadStatus.status === 400, String(serviceBookingsBadStatus.status));
const serviceBookingsBadPage = await call("/admin/service/bookings?page=0", { token: admin });
check("service bookings rejects invalid page", serviceBookingsBadPage.status === 400, String(serviceBookingsBadPage.status));
const serviceTransitionMissing = await call("/admin/service-bookings/missing-e2e-booking/confirm", { method: "PATCH", token: admin });
check("service transition returns 404 for missing booking", serviceTransitionMissing.status === 404, String(serviceTransitionMissing.status));
const serviceTransitionForbidden = await call("/admin/service-bookings/missing-e2e-booking/confirm", { method: "PATCH", token: customer });
check("service transition is admin-only", serviceTransitionForbidden.status === 403, String(serviceTransitionForbidden.status));

// --- Dealer performance scorecard ---
const scorecardForbidden = await call(`/admin/dealer-scorecard?${windowQuery}`, { token: customer });
check("dealer scorecard is admin-only", scorecardForbidden.status === 403, String(scorecardForbidden.status));
const scorecard = await call(`/admin/dealer-scorecard?${windowQuery}&staleDays=90`, { token: admin });
check(
  "dealer scorecard returns ranked dealers with transparent scores and metrics",
  scorecard.status === 200 &&
    typeof scorecard.json?.window?.fromIso === "string" &&
    typeof scorecard.json?.weights?.salesScore === "number" &&
    typeof scorecard.json?.definitions === "object" &&
    typeof scorecard.json?.summary?.dealerCount === "number" &&
    typeof scorecard.json?.summary?.avgScore === "number" &&
    isMoney(scorecard.json?.summary?.totalGmvVnd) &&
    Array.isArray(scorecard.json?.dealers) &&
    scorecard.json.dealers.length === scorecard.json.summary.dealerCount &&
    ["A", "B", "C", "D"].every((band) => typeof scorecard.json?.summary?.bandCounts?.[band] === "number") &&
    scorecard.json.dealers.every(
      (row) =>
        typeof row.id === "string" &&
        isMoney(row.metrics?.sales?.gmvVnd) &&
        isMoney(row.metrics?.inventory?.inStockValueVnd) &&
        row.scores?.totalScore >= 0 &&
        row.scores?.totalScore <= 100 &&
        ["A", "B", "C", "D"].includes(row.scores?.band) &&
        row.scores?.rank >= 1 &&
        Array.isArray(row.alerts),
    ) &&
    scorecard.json.dealers.every((row, index, list) => index === 0 || list[index - 1].scores.rank <= row.scores.rank),
  JSON.stringify(scorecard.json).slice(0, 300),
);
const scorecardDealer = await call(`/admin/dealer-scorecard?${windowQuery}&dealerId=dealer-hcm`, { token: admin });
check(
  "dealer scorecard honors dealer filter",
  scorecardDealer.status === 200 &&
    scorecardDealer.json?.dealers?.length === 1 &&
    scorecardDealer.json.dealers[0].id === "dealer-hcm",
  JSON.stringify(scorecardDealer.json).slice(0, 200),
);
const scorecardBadStale = await call(`/admin/dealer-scorecard?${windowQuery}&staleDays=20`, { token: admin });
check("dealer scorecard rejects invalid staleDays", scorecardBadStale.status === 400, String(scorecardBadStale.status));
const scorecardInverted = await call("/admin/dealer-scorecard?from=2026-02-01&to=2026-01-01", { token: admin });
check("dealer scorecard rejects inverted window", scorecardInverted.status === 400, String(scorecardInverted.status));
const scorecardCsv = await callText(`/admin/reports/dealer-scorecard.csv?${windowQuery}`, admin);
check(
  "dealer scorecard CSV returns ranked header",
  scorecardCsv.status === 200 && scorecardCsv.text.startsWith("rank,dealer_id,dealer_name,province,score,band,gmv_vnd,orders,cancelled,test_drives,service_total,service_overdue,in_stock,stale_stock,alerts\n"),
  scorecardCsv.text.slice(0, 180),
);
const scorecardCsvForbidden = await callText("/admin/reports/dealer-scorecard.csv", customer);
check("dealer scorecard CSV is admin-only", scorecardCsvForbidden.status === 403, String(scorecardCsvForbidden.status));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
