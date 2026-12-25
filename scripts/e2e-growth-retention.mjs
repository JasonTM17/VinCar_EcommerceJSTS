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

// --- Customer intelligence & retention ---
const insightsForbidden = await call("/admin/customer-insights", { token: customer });
check("customer insights is admin-only", insightsForbidden.status === 403, String(insightsForbidden.status));
const insights = await call("/admin/customer-insights?days=180&months=6", { token: admin });
const segmentKeys = ["CHAMPIONS", "LOYAL", "NEW", "AT_RISK", "HIBERNATING", "PROMISING", "NO_ORDERS"];
check(
  "customer insights returns KPIs, RFM segments, cohorts, top customers and definitions",
  insights.status === 200 &&
    typeof insights.json?.summary?.totalCustomers === "number" &&
    isMoney(insights.json?.summary?.totalRevenueVnd) &&
    isMoney(insights.json?.summary?.windowRevenueVnd) &&
    isMoney(insights.json?.summary?.avgLifetimeValueVnd) &&
    typeof insights.json?.summary?.repeatRateBps === "number" &&
    segmentKeys.every((key) => typeof insights.json?.segmentCounts?.[key] === "number") &&
    insights.json?.segments?.length === segmentKeys.length &&
    Array.isArray(insights.json?.cohorts) &&
    Array.isArray(insights.json?.monthLabels) &&
    Array.isArray(insights.json?.topCustomers) &&
    insights.json.topCustomers.every((row) => typeof row.maskedEmail === "string" && row.maskedEmail.includes("***")) &&
    Array.isArray(insights.json?.alerts) &&
    typeof insights.json?.definitions === "object" &&
    typeof insights.json?.window?.fromIso === "string" &&
    typeof insights.json?.window?.toIso === "string",
  JSON.stringify(insights.json).slice(0, 300),
);
const customerList = await call("/admin/customer-insights/customers?page=1&limit=5&sort=monetary", { token: admin });
check(
  "customer insights list returns paginated masked customer rows",
  customerList.status === 200 &&
    Array.isArray(customerList.json?.data) &&
    customerList.json.data.length <= 5 &&
    customerList.json?.meta?.page === 1 &&
    customerList.json?.meta?.limit === 5 &&
    typeof customerList.json?.meta?.total === "number" &&
    customerList.json.data.every(
      (row) =>
        typeof row.maskedEmail === "string" &&
        row.maskedEmail.includes("***") &&
        !("email" in row) &&
        typeof row.rfm === "object" &&
        typeof row.segment === "string",
    ),
  JSON.stringify(customerList.json).slice(0, 260),
);
const insightsBadDays = await call("/admin/customer-insights?days=10", { token: admin });
check("customer insights rejects invalid days", insightsBadDays.status === 400, String(insightsBadDays.status));
const insightsBadMonths = await call("/admin/customer-insights?months=13", { token: admin });
check("customer insights rejects invalid months", insightsBadMonths.status === 400, String(insightsBadMonths.status));
const customerListBadSegment = await call("/admin/customer-insights/customers?segment=NOPE", { token: admin });
check("customer list rejects invalid segment", customerListBadSegment.status === 400, String(customerListBadSegment.status));
const customerListBadLimit = await call("/admin/customer-insights/customers?limit=101", { token: admin });
check("customer list rejects invalid limit", customerListBadLimit.status === 400, String(customerListBadLimit.status));
const customerListBadSort = await call("/admin/customer-insights/customers?sort=bad", { token: admin });
check("customer list rejects invalid sort", customerListBadSort.status === 400, String(customerListBadSort.status));
const customerListForbidden = await call("/admin/customer-insights/customers?limit=5", { token: customer });
check("customer list is admin-only", customerListForbidden.status === 403, String(customerListForbidden.status));
const insightsCsv = await callText("/admin/reports/customer-insights.csv?days=180&months=6", admin);
check(
  "customer insights CSV returns aggregate header",
  insightsCsv.status === 200 &&
    insightsCsv.text.startsWith("section,key,label,count,amount_vnd,rate_bps,month_offset,cohort_size,retained,extra\n"),
  insightsCsv.text.slice(0, 170),
);
const insightsCsvForbidden = await callText("/admin/reports/customer-insights.csv", customer);
check("customer insights CSV is admin-only", insightsCsvForbidden.status === 403, String(insightsCsvForbidden.status));

// --- Test-drive operations & conversion ---
const testDriveForbidden = await call("/admin/test-drives/overview?days=30", { token: customer });
check("test drive overview is admin-only", testDriveForbidden.status === 403, String(testDriveForbidden.status));
const testDrive = await call("/admin/test-drives/overview?days=30&conversionWindowDays=30", { token: admin });
check(
  "test drive overview returns funnel, capacity, conversion attribution and alerts",
  testDrive.status === 200 &&
    typeof testDrive.json?.summary?.totalBookings === "number" &&
    ["CONFIRMED", "COMPLETED", "CANCELLED"].every((key) => typeof testDrive.json?.summary?.byStatus?.[key] === "number") &&
    ["AT_DEALER", "AT_HOME"].every((key) => typeof testDrive.json?.summary?.byDeliveryMode?.[key] === "number") &&
    typeof testDrive.json?.summary?.completionRateBps === "number" &&
    typeof testDrive.json?.summary?.cancellationRateBps === "number" &&
    typeof testDrive.json?.summary?.slotCapacity?.capacity === "number" &&
    typeof testDrive.json?.summary?.slotCapacity?.utilizationBps === "number" &&
    typeof testDrive.json?.summary?.completedBookings === "number" &&
    typeof testDrive.json?.summary?.convertedBookings === "number" &&
    typeof testDrive.json?.summary?.conversionRateBps === "number" &&
    isMoney(testDrive.json?.summary?.attributedGmvVnd) &&
    isMoney(testDrive.json?.summary?.attributedAvgOrderValueVnd) &&
    Array.isArray(testDrive.json?.byDealer) &&
    Array.isArray(testDrive.json?.byModel) &&
    Array.isArray(testDrive.json?.upcoming) &&
    Array.isArray(testDrive.json?.alerts) &&
    typeof testDrive.json?.definitions === "object" &&
    typeof testDrive.json?.truncated === "object",
  JSON.stringify(testDrive.json).slice(0, 300),
);
const testDriveDealer = await call("/admin/test-drives/overview?days=30&dealerId=dealer-hcm", { token: admin });
check(
  "test drive overview honors dealer filter",
  testDriveDealer.status === 200 &&
    testDriveDealer.json?.dealerId === "dealer-hcm" &&
    testDriveDealer.json?.byDealer?.every((row) => row.dealerId === "dealer-hcm"),
  JSON.stringify(testDriveDealer.json).slice(0, 220),
);
const testDriveBadDays = await call("/admin/test-drives/overview?days=181", { token: admin });
check("test drive overview rejects invalid days", testDriveBadDays.status === 400, String(testDriveBadDays.status));
const testDriveBadWindow = await call("/admin/test-drives/overview?conversionWindowDays=91", { token: admin });
check("test drive overview rejects invalid conversion window", testDriveBadWindow.status === 400, String(testDriveBadWindow.status));
const testDriveBadDealer = await call(`/admin/test-drives/overview?dealerId=${"x".repeat(65)}`, { token: admin });
check("test drive overview rejects oversized dealerId", testDriveBadDealer.status === 400, String(testDriveBadDealer.status));
const testDriveBookingsForbidden = await call("/admin/test-drives/bookings?limit=5", { token: customer });
check("test drive bookings is admin-only", testDriveBookingsForbidden.status === 403, String(testDriveBookingsForbidden.status));
const testDriveBookings = await call("/admin/test-drives/bookings?page=1&limit=5", { token: admin });
check(
  "test drive bookings list is paginated without raw email",
  testDriveBookings.status === 200 &&
    Array.isArray(testDriveBookings.json?.data) &&
    testDriveBookings.json.data.length <= 5 &&
    testDriveBookings.json?.meta?.page === 1 &&
    testDriveBookings.json?.meta?.limit === 5 &&
    typeof testDriveBookings.json?.meta?.total === "number" &&
    testDriveBookings.json.data.every(
      (row) => typeof row.customerName === "string" && typeof row.status === "string" && !("email" in row),
    ),
  JSON.stringify(testDriveBookings.json).slice(0, 260),
);
const testDriveBookingsBadStatus = await call("/admin/test-drives/bookings?status=NOPE", { token: admin });
check("test drive bookings rejects invalid status", testDriveBookingsBadStatus.status === 400, String(testDriveBookingsBadStatus.status));
const testDriveBookingsBadPage = await call("/admin/test-drives/bookings?page=0", { token: admin });
check("test drive bookings rejects invalid page", testDriveBookingsBadPage.status === 400, String(testDriveBookingsBadPage.status));
const testDriveCsv = await callText("/admin/reports/test-drive-performance.csv?days=30", admin);
check(
  "test drive CSV returns sectioned header",
  testDriveCsv.status === 200 &&
    testDriveCsv.text.startsWith("section,key,label,total,confirmed,completed,cancelled,rate_bps,gmv_vnd,extra\n"),
  testDriveCsv.text.slice(0, 170),
);
const testDriveCsvForbidden = await callText("/admin/reports/test-drive-performance.csv", customer);
check("test drive CSV is admin-only", testDriveCsvForbidden.status === 403, String(testDriveCsvForbidden.status));

// --- Marketing budget pacing & optimization ---
const pacingForbidden = await call("/admin/marketing/pacing", { token: customer });
check("marketing pacing is admin-only", pacingForbidden.status === 403, String(pacingForbidden.status));
const at = new Date().toISOString();
const pacing = await call(`/admin/marketing/pacing?at=${encodeURIComponent(at)}`, { token: admin });
const pacingKeys = ["OVER_BUDGET", "SCHEDULED", "ENDED", "NO_SPEND", "OVER_PACING", "UNDER_PACING", "ON_TRACK"];
check(
  "marketing pacing returns summary, campaigns, alerts, suggestions and 14-day series",
  pacing.status === 200 &&
    typeof pacing.json?.asOf === "string" &&
    typeof pacing.json?.summary?.totalCampaigns === "number" &&
    isMoney(pacing.json?.summary?.totalBudgetVnd) &&
    isMoney(pacing.json?.summary?.totalSpendVnd) &&
    isMoney(pacing.json?.summary?.totalProjectedSpendVnd) &&
    isMoney(pacing.json?.summary?.totalProjectedOverrunVnd) &&
    typeof pacing.json?.summary?.activeRunningCount === "number" &&
    typeof pacing.json?.summary?.alertCount === "number" &&
    (pacing.json?.summary?.blendedRoas === null || typeof pacing.json?.summary?.blendedRoas === "number") &&
    pacingKeys.every((key) => typeof pacing.json?.summary?.pacingCounts?.[key] === "number") &&
    Array.isArray(pacing.json?.campaigns) &&
    pacing.json.campaigns.length === pacing.json.summary.totalCampaigns &&
    pacing.json.campaigns.every(
      (row) =>
        typeof row.code === "string" &&
        isMoney(row.budgetVnd) &&
        isMoney(row.spendVnd) &&
        isMoney(row.expectedSpendVnd) &&
        isMoney(row.projectedSpendVnd) &&
        isMoney(row.projectedOverrunVnd) &&
        isMoney(row.attributedValueVnd) &&
        typeof row.pacingGapBps === "number" &&
        typeof row.pacingStatus === "string" &&
        pacingKeys.includes(row.pacingStatus),
    ) &&
    Array.isArray(pacing.json?.alerts) &&
    Array.isArray(pacing.json?.suggestions) &&
    Array.isArray(pacing.json?.dailySeries) &&
    pacing.json.dailySeries.length === 14 &&
    pacing.json.dailySeries.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && isMoney(row.spendVnd) && isMoney(row.attributedValueVnd)) &&
    typeof pacing.json?.definitions === "object",
  JSON.stringify(pacing.json).slice(0, 300),
);
const pacingBadAt = await call("/admin/marketing/pacing?at=not-a-date", { token: admin });
check("marketing pacing rejects invalid at", pacingBadAt.status === 400, String(pacingBadAt.status));
const pacingCsv = await callText(`/admin/reports/marketing-pacing.csv?at=${encodeURIComponent(at)}`, admin);
check(
  "marketing pacing CSV returns sectioned export",
  pacingCsv.status === 200 && pacingCsv.text.startsWith("section:summary\nmetric,label,value,extra\n"),
  pacingCsv.text.slice(0, 170),
);
const pacingCsvForbidden = await callText("/admin/reports/marketing-pacing.csv", customer);
check("marketing pacing CSV is admin-only", pacingCsvForbidden.status === 403, String(pacingCsvForbidden.status));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
