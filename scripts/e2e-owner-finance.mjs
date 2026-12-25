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

const health = await call("/health");
check("health returns ok", health.status === 200 && health.json.status === "ok", JSON.stringify(health.json));

const adminLogin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const admin = adminLogin.json.token;
check("admin login", [200, 201].includes(adminLogin.status) && !!admin);

const customerLogin = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
const customer = customerLogin.json.token;
check("customer login", [200, 201].includes(customerLogin.status) && !!customer);

const to = new Date();
const from = new Date(to.getTime() - 30 * 86_400_000);
const fromIso = from.toISOString();
const toIso = to.toISOString();

const summary = await call(
  `/admin/finance/owner?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&granularity=DAILY`,
  { token: admin },
);
check(
  "owner finance cockpit loads",
  summary.status === 200 && !!summary.json?.pnl && !!summary.json?.cashFlow,
  JSON.stringify(summary.json).slice(0, 200),
);
check(
  "owner series is zero-filled daily over 30-31 buckets",
  Array.isArray(summary.json?.series) && summary.json.series.length >= 30 && summary.json.series.length <= 31,
  String(summary.json?.series?.length),
);
check(
  "owner cash flow identity holds",
  summary.json?.cashFlow &&
    BigInt(summary.json.cashFlow.netCashFlowVnd) ===
      BigInt(summary.json.cashFlow.depositsCollectedVnd) -
        BigInt(summary.json.cashFlow.refundsPaidVnd) -
        BigInt(summary.json.cashFlow.payoutsPaidVnd),
  JSON.stringify(summary.json?.cashFlow),
);
check(
  "owner P&L operating profit identity holds",
  summary.json?.pnl &&
    BigInt(summary.json.pnl.operatingProfitVnd) ===
      BigInt(summary.json.pnl.commissionRevenueVnd) -
        BigInt(summary.json.pnl.marketingSpendVnd) -
        BigInt(summary.json.pnl.referralRewardCostVnd),
  JSON.stringify(
    summary.json?.pnl && {
      p: summary.json.pnl.operatingProfitVnd,
      c: summary.json.pnl.commissionRevenueVnd,
      m: summary.json.pnl.marketingSpendVnd,
      r: summary.json.pnl.referralRewardCostVnd,
    },
  ),
);
check(
  "owner obligations snapshot present",
  !!summary.json?.obligations &&
    typeof summary.json.obligations.totalObligationsVnd === "string" &&
    typeof summary.json.obligations.dealerPayableVnd === "string",
  JSON.stringify(summary.json?.obligations).slice(0, 200),
);
check(
  "owner concentration metrics present",
  !!summary.json?.concentration &&
    Array.isArray(summary.json.concentration.topDealers) &&
    Array.isArray(summary.json.concentration.topModels) &&
    typeof summary.json.concentration.hhiDealer === "number",
  JSON.stringify(summary.json?.concentration).slice(0, 200),
);
check("owner alerts array present", Array.isArray(summary.json?.alerts), JSON.stringify(summary.json?.alerts).slice(0, 200));

const monthly = await call(
  `/admin/finance/owner?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&granularity=MONTHLY`,
  { token: admin },
);
check("owner monthly granularity loads", monthly.status === 200 && monthly.json?.granularity === "MONTHLY", String(monthly.status));

const csvRes = await fetch(
  `${API}/admin/reports/owner-finance.csv?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&granularity=DAILY`,
  { headers: { Authorization: `Bearer ${admin}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
);
const csvText = await csvRes.text();
check(
  "owner CSV export returns header and board-pack sections",
  csvRes.status === 200 &&
    csvText.startsWith("section,key,label,status,count,amount_vnd,rate_bps,extra") &&
    csvText.includes("\npnl,") &&
    csvText.includes("\ncashflow,") &&
    csvText.includes("\nseries,"),
  csvText.slice(0, 120),
);

const forbidden = await call("/admin/finance/owner", { token: customer });
check("owner finance requires ADMIN", forbidden.status === 403, String(forbidden.status));

const invalid = await call("/admin/finance/owner?from=2025-03-01&to=2025-02-01", { token: admin });
check("owner finance rejects inverted window", invalid.status === 400, String(invalid.status));

const tooWideDaily = await call(
  `/admin/finance/owner?from=${encodeURIComponent(new Date(Date.now() - 120 * 86_400_000).toISOString())}&to=${encodeURIComponent(toIso)}&granularity=DAILY`,
  { token: admin },
);
check("owner finance rejects DAILY over 92 days", tooWideDaily.status === 400, String(tooWideDaily.status));

console.log(`\ne2e-owner-finance: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
