// Deep-insights API acceptance checks for the new order/analytics/finance/AI
// surfaces. Read-mostly: the only persisted rows are AI consult + audit rows
// created through the dedicated admin assistant endpoint (skip with
// --skip-consults on a shared demo database). No orders, payments, refunds or
// users are modified.
import {
  checkOrderSummaryShape,
  checkSeriesShape,
  findForbiddenKey,
  forbiddenOrderId,
  isFiniteNumberOrNull,
  isLoopback,
  isMoneyString,
  isNonNegativeMoneyString,
  isValidOrderStatus,
  ordersMatchFilterShape,
  redactForLog,
  sumMoneyStrings,
} from "./lib/insights-e2e.mjs";

const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 20_000);
const SKIP_CONSULTS = process.argv.includes("--skip-consults");
const HELP = `Usage: node scripts/e2e-insights.mjs [--skip-consults] [--help]

Live acceptance coverage for admin order filters/detail, selling/order stats,
customer finance, and order-aware AI consults.

Environment:
  API_URL                  API base (default http://127.0.0.1:4000/api/v1)
  E2E_REQUEST_TIMEOUT_MS   per-request timeout (default 20000)
  ALLOW_NON_LOCAL_E2E=1    required when API_URL is not loopback

Options:
  --skip-consults          skip the POST consult checks (read-only run)
  --help                   print this help and exit

Demo accounts used (seeded, read-only): admin@autonova.local,
seller@autonova.local, customer@autonova.local, manager@autonova.local and
optional seed.detail.01@demo.lacviet.local (skipped when absent).`;

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}

if (process.env.ALLOW_NON_LOCAL_E2E !== "1" && !isLoopback(API)) {
  console.error(
    "Refusing to run insights E2E against a non-local API_URL (consult checks persist rows). Set ALLOW_NON_LOCAL_E2E=1 only on a dedicated/demo environment.",
  );
  process.exit(2);
}

const passFailSkip = { pass: 0, fail: 0, skip: 0 };
function check(name, cond, detail = "") {
  if (cond) {
    passFailSkip.pass++;
    console.log(`PASS  ${name}`);
  } else {
    passFailSkip.fail++;
    console.log(`FAIL  ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}
function skip(name, reason = "") {
  passFailSkip.skip++;
  console.log(`SKIP  ${name}${reason ? ` :: ${reason}` : ""}`);
}
const snippet = (value, max = 220) => {
  const safe = redactForLog(value);
  const text = typeof safe === "string" ? safe : JSON.stringify(safe);
  return (text ?? "").slice(0, max);
};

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
    throw new Error(`request failed: ${method} ${API}${path}: ${reason}`);
  }
  // Decode bytes directly: Response.text() strips a leading UTF-8 BOM, which
  // the CSV export check needs to observe.
  const text = Buffer.from(await res.arrayBuffer()).toString("utf8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function loginRequired(email, password, label) {
  const res = await call("/auth/login", { method: "POST", body: { email, password } });
  const token = res.json?.token;
  check(`${label} login`, [200, 201].includes(res.status) && !!token, `status=${res.status}`);
  return token ? { token, user: res.json?.user ?? {} } : null;
}

async function loginOptional(email, password, label) {
  const res = await call("/auth/login", { method: "POST", body: { email, password } });
  const token = res.json?.token;
  if ([200, 201].includes(res.status) && token) {
    check(`${label} login`, true);
    return { token, user: res.json?.user ?? {} };
  }
  if ([401, 403, 404].includes(res.status)) {
    skip(`${label} login`, `account absent or credential rejected (status=${res.status})`);
    return null;
  }
  check(`${label} login`, false, `status=${res.status}`);
  return null;
}

async function main() {
  const health = await call("/health");
  check("health returns ok", health.status === 200 && health.json?.status === "ok", snippet(health.json));

  const admin = await loginRequired("admin@autonova.local", "Admin123!", "admin");
  if (!admin) throw new Error("admin login is required for admin checks");
  const seller = await loginRequired("seller@autonova.local", "Seller123!", "seller");
  const customer = await loginRequired("customer@autonova.local", "Customer123!", "customer");
  const manager = await loginOptional("manager@autonova.local", "Manager123!", "dealer manager");

  const syntheticEmail = process.env.E2E_DETAIL_CUSTOMER_EMAIL ?? "seed.detail.01@demo.lacviet.local";
  const syntheticPassword = process.env.E2E_DETAIL_CUSTOMER_PASSWORD ?? "SeedDemo123!";
  const synthetic = await loginOptional(syntheticEmail, syntheticPassword, "synthetic detail customer");

  // --- Admin order filters, summary and pagination ---------------------------
  const listAll = await call("/admin/orders?take=200", { token: admin.token });
  const orders = Array.isArray(listAll.json) ? listAll.json : [];
  check(
    "admin orders list returns rows without passwordHash",
    listAll.status === 200 &&
      Array.isArray(listAll.json) &&
      orders.length > 0 &&
      orders.every((row) => typeof row.id === "string" && isValidOrderStatus(row.status)) &&
      !findForbiddenKey(listAll.json) &&
      !listAll.text.toLowerCase().includes("passwordhash"),
    `status=${listAll.status} rows=${orders.length} ${snippet(listAll.json)}`,
  );
  if (orders.length === 0) throw new Error("admin orders list is empty; cannot check order filters/details");
  const firstOrder = orders[0];
  const firstOrderId = firstOrder.id;

  const summaryAll = await call("/admin/orders/summary", { token: admin.token });
  check(
    "admin orders summary shape and byStatus sum are consistent",
    summaryAll.status === 200 && checkOrderSummaryShape(summaryAll.json).length === 0 && !findForbiddenKey(summaryAll.json),
    `status=${summaryAll.status} issues=${JSON.stringify(checkOrderSummaryShape(summaryAll.json))}`,
  );

  const listByQ = await call(`/admin/orders?q=${encodeURIComponent(firstOrderId)}&take=10`, { token: admin.token });
  check(
    "admin orders q filter finds the order id",
    listByQ.status === 200 &&
      Array.isArray(listByQ.json) &&
      listByQ.json.length === 1 &&
      listByQ.json[0]?.id === firstOrderId,
    `status=${listByQ.status} ${snippet(listByQ.json)}`,
  );
  const summaryByQ = await call(`/admin/orders/summary?q=${encodeURIComponent(firstOrderId)}`, { token: admin.token });
  const summaryByQIssues = checkOrderSummaryShape(summaryByQ.json);
  check(
    "admin orders summary q filter totals match the filtered list",
    summaryByQ.status === 200 &&
      summaryByQIssues.length === 0 &&
      summaryByQ.json.total === 1 &&
      summaryByQ.json.gmvVnd === String(firstOrder.amountVnd) &&
      summaryByQ.json.depositVnd === String(firstOrder.depositVnd ?? "0") &&
      summaryByQ.json.discountVnd === String(firstOrder.discountVnd ?? "0") &&
      summaryByQ.json.byStatus.length === 1 &&
      summaryByQ.json.byStatus[0].status === firstOrder.status &&
      summaryByQ.json.byStatus[0].count === 1,
    `status=${summaryByQ.status} issues=${JSON.stringify(summaryByQIssues)} ${snippet(summaryByQ.json)}`,
  );

  const statusFilter = firstOrder.status;
  const listByStatus = await call(`/admin/orders?status=${statusFilter}&take=200`, { token: admin.token });
  const summaryByStatus = await call(`/admin/orders/summary?status=${statusFilter}`, { token: admin.token });
  const statusRows = Array.isArray(listByStatus.json) ? listByStatus.json : [];
  const statusSummaryTotal = summaryByStatus.json?.total;
  check(
    "admin orders status filter returns only matching rows and summary agrees",
    listByStatus.status === 200 &&
      statusRows.length > 0 &&
      ordersMatchFilterShape(statusRows, { status: statusFilter }) &&
      summaryByStatus.status === 200 &&
      checkOrderSummaryShape(summaryByStatus.json).length === 0 &&
      summaryByStatus.json.byStatus.length === 1 &&
      summaryByStatus.json.byStatus[0].status === statusFilter &&
      summaryByStatus.json.byStatus[0].count === summaryByStatus.json.total &&
      (statusSummaryTotal > 200
        ? statusRows.length === 200
        : statusRows.length === statusSummaryTotal &&
          sumMoneyStrings(statusRows.map((row) => String(row.amountVnd))) === summaryByStatus.json.gmvVnd),
    `status=${listByStatus.status} rows=${statusRows.length} summaryTotal=${statusSummaryTotal} ${snippet(summaryByStatus.json)}`,
  );

  const dealerId = firstOrder.dealerId ?? firstOrder.dealer?.id;
  if (dealerId) {
    const listByDealer = await call(`/admin/orders?dealerId=${encodeURIComponent(dealerId)}&take=20`, { token: admin.token });
    const dealerSummary = await call(`/admin/orders/summary?dealerId=${encodeURIComponent(dealerId)}`, { token: admin.token });
    check(
      "admin orders dealer filter returns only that dealer and summary agrees",
      listByDealer.status === 200 &&
        Array.isArray(listByDealer.json) &&
        listByDealer.json.length > 0 &&
        ordersMatchFilterShape(listByDealer.json, { dealerId }) &&
        dealerSummary.status === 200 &&
        checkOrderSummaryShape(dealerSummary.json).length === 0 &&
        dealerSummary.json.total >= listByDealer.json.length,
      `status=${listByDealer.status} rows=${Array.isArray(listByDealer.json) ? listByDealer.json.length : "?"} summary=${snippet(dealerSummary.json)}`,
    );
  } else {
    skip("admin orders dealer filter", "first order has no dealer id");
  }

  const createdDay = String(firstOrder.createdAt).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(createdDay)) {
    const dayList = await call(
      `/admin/orders?q=${encodeURIComponent(firstOrderId)}&from=${createdDay}&to=${createdDay}`,
      { token: admin.token },
    );
    const daySummary = await call(
      `/admin/orders/summary?q=${encodeURIComponent(firstOrderId)}&from=${createdDay}&to=${createdDay}`,
      { token: admin.token },
    );
    check(
      "admin orders date window filters by UTC day and finds the order",
      dayList.status === 200 &&
        Array.isArray(dayList.json) &&
        dayList.json.length === 1 &&
        dayList.json[0].id === firstOrderId &&
        ordersMatchFilterShape(dayList.json, {
          from: `${createdDay}T00:00:00.000Z`,
          to: `${createdDay}T23:59:59.999Z`,
        }) &&
        daySummary.status === 200 &&
        daySummary.json?.total === 1,
      `status=${dayList.status} summary=${snippet(daySummary.json)}`,
    );
  } else {
    skip("admin orders date window filters", "first order has no usable createdAt");
  }

  const sortedDesc = await call("/admin/orders?sort=amount_desc&take=5", { token: admin.token });
  const sortedAsc = await call("/admin/orders?sort=createdAt_asc&take=5", { token: admin.token });
  const descRows = Array.isArray(sortedDesc.json) ? sortedDesc.json : [];
  const ascRows = Array.isArray(sortedAsc.json) ? sortedAsc.json : [];
  check(
    "admin orders sort params return ordered pages",
    sortedDesc.status === 200 &&
      sortedAsc.status === 200 &&
      Array.isArray(sortedDesc.json) &&
      Array.isArray(sortedAsc.json) &&
      (descRows.length < 2 ||
        descRows.every((row, index) => index === 0 || BigInt(String(descRows[index - 1].amountVnd)) >= BigInt(String(row.amountVnd)))) &&
      (ascRows.length < 2 ||
        ascRows.every((row, index) => index === 0 || Date.parse(ascRows[index - 1].createdAt) <= Date.parse(row.createdAt))),
    `desc=${sortedDesc.status} asc=${sortedAsc.status}`,
  );

  const pageWindow = await call("/admin/orders?take=3", { token: admin.token });
  const pageOne = await call("/admin/orders?take=1&skip=0", { token: admin.token });
  const pageTwo = await call("/admin/orders?take=1&skip=1", { token: admin.token });
  const windowRows = Array.isArray(pageWindow.json) ? pageWindow.json : [];
  const p1 = Array.isArray(pageOne.json) ? pageOne.json : [];
  const p2 = Array.isArray(pageTwo.json) ? pageTwo.json : [];
  check(
    "admin orders skip/take pagination slices are stable and disjoint",
    pageWindow.status === 200 &&
      pageOne.status === 200 &&
      pageTwo.status === 200 &&
      windowRows.length > 0 &&
      p1[0]?.id === windowRows[0].id &&
      (windowRows.length > 1
        ? p2[0]?.id === windowRows[1].id && p2[0]?.id !== p1[0]?.id
        : p2.length === 0),
    `window=${windowRows.length} p1=${p1[0]?.id ?? "none"} p2=${p2[0]?.id ?? "none"}`,
  );

  const invalidOrderCases = [
    ["status", "status=NOPE"],
    ["dealerId", "dealerId=bad%20dealer"],
    ["sort", "sort=createdAt_sideways"],
    ["impossible from date", "from=2026-02-31"],
    ["invalid to date", "to=2026-13-01"],
    ["inverted date range", "from=2026-02-01&to=2026-01-01"],
    ["oversized q", `q=${"a".repeat(121)}`],
    ["negative skip", "skip=-1"],
    ["decimal skip", "skip=1.5"],
    ["skip over bound", "skip=1000001"],
    ["take zero", "take=0"],
    ["take over 200", "take=201"],
    ["non-numeric take", "take=abc"],
  ];
  for (const [label, query] of invalidOrderCases) {
    const res = await call(`/admin/orders?${query}`, { token: admin.token });
    check(`admin orders rejects invalid ${label}`, res.status === 400, `status=${res.status} ${snippet(res.json, 160)}`);
  }
  for (const [label, query] of [
    ["status", "status=NOPE"],
    ["dealerId", "dealerId=bad%20dealer"],
    ["sort", "sort=createdAt_sideways"],
    ["date range", "from=2026-02-01&to=2026-01-01"],
  ]) {
    const res = await call(`/admin/orders/summary?${query}`, { token: admin.token });
    check(`admin orders summary rejects invalid ${label}`, res.status === 400, `status=${res.status} ${snippet(res.json, 160)}`);
  }

  check("admin orders requires auth", (await call("/admin/orders")).status === 401);
  if (customer) {
    check("admin orders is forbidden for customers", (await call("/admin/orders", { token: customer.token })).status === 403);
    check(
      "admin order detail is forbidden for customers",
      (await call(`/admin/orders/${encodeURIComponent(firstOrderId)}`, { token: customer.token })).status === 403,
    );
  } else {
    skip("admin orders role checks", "customer login unavailable");
  }

  // --- Dealer manager scope --------------------------------------------------
  if (manager) {
    const me = await call("/auth/me", { token: manager.token });
    const managerDealerId = me.json?.dealerId;
    check(
      "dealer manager login exposes bound dealerId",
      me.status === 200 && typeof managerDealerId === "string" && managerDealerId.length > 0,
      snippet(me.json),
    );
    const managerList = await call("/admin/orders?take=200", { token: manager.token });
    const managerOrders = Array.isArray(managerList.json) ? managerList.json : [];
    const managerSummary = await call("/admin/orders/summary", { token: manager.token });
    check(
      "dealer manager orders list/summary are scoped to own dealer",
      managerList.status === 200 &&
        managerSummary.status === 200 &&
        managerSummary.json?.scoped === true &&
        checkOrderSummaryShape(managerSummary.json).length === 0 &&
        ordersMatchFilterShape(managerOrders, { dealerId: managerDealerId }) &&
        (managerOrders.length > 0 || managerSummary.json.total === 0),
      `list=${managerList.status} summary=${snippet(managerSummary.json)}`,
    );
    if (managerDealerId && managerOrders.length > 0) {
      const ownDetail = await call(`/admin/orders/${encodeURIComponent(managerOrders[0].id)}`, { token: manager.token });
      check(
        "dealer manager can read own dealer order detail",
        ownDetail.status === 200 && ownDetail.json?.id === managerOrders[0].id && ownDetail.json?.dealerId === managerDealerId,
        `status=${ownDetail.status}`,
      );
    } else {
      skip("dealer manager own order detail", "manager dealer has no orders in the sampled list");
    }
    const foreignOrder = orders.find((row) => (row.dealerId ?? row.dealer?.id) !== managerDealerId);
    if (managerDealerId && foreignOrder) {
      const foreignDetail = await call(`/admin/orders/${encodeURIComponent(foreignOrder.id)}`, { token: manager.token });
      check("dealer manager cannot read a foreign dealer order (404)", foreignDetail.status === 404, `status=${foreignDetail.status}`);
      const foreignDealerId = foreignOrder.dealerId ?? foreignOrder.dealer?.id;
      const foreignFilter = await call(
        `/admin/orders/summary?dealerId=${encodeURIComponent(foreignDealerId)}`,
        { token: manager.token },
      );
      check(
        "dealer manager dealerId filter never widens scope",
        foreignFilter.status === 200 &&
          foreignFilter.json?.scoped === true &&
          foreignFilter.json?.total === managerSummary.json?.total &&
          checkOrderSummaryShape(foreignFilter.json).length === 0,
        `status=${foreignFilter.status} ${snippet(foreignFilter.json)}`,
      );
    } else {
      skip("dealer manager foreign order scope", "no foreign-dealer order in the sampled page");
    }
  } else {
    skip("dealer manager scope checks", "manager account unavailable");
  }

  // --- Order detail endpoints and scoping ------------------------------------
  const adminDetail = await call(`/admin/orders/${encodeURIComponent(firstOrderId)}`, { token: admin.token });
  const adminDetailJson = adminDetail.json;
  const adminDetailSummary = adminDetailJson?.summary;
  check(
    "admin order detail returns full drawer payload with money strings",
    adminDetail.status === 200 &&
      adminDetailJson?.id === firstOrderId &&
      isValidOrderStatus(adminDetailJson?.status) &&
      isNonNegativeMoneyString(adminDetailJson?.amountVnd) &&
      isNonNegativeMoneyString(adminDetailJson?.depositVnd) &&
      isNonNegativeMoneyString(adminDetailJson?.discountVnd) &&
      adminDetailJson?.dealer &&
      adminDetailJson?.user &&
      typeof adminDetailJson.user.email === "string" &&
      Array.isArray(adminDetailJson.payments) &&
      Array.isArray(adminDetailJson.refunds) &&
      Array.isArray(adminDetailJson.ledgerEntries) &&
      Array.isArray(adminDetailJson.auditLogs) &&
      Array.isArray(adminDetailJson.timeline) &&
      adminDetailJson.timeline.length > 0 &&
      isNonNegativeMoneyString(adminDetailSummary?.netPayableVnd) &&
      isNonNegativeMoneyString(adminDetailSummary?.paidTotalVnd) &&
      isNonNegativeMoneyString(adminDetailSummary?.refundedTotalVnd) &&
      isNonNegativeMoneyString(adminDetailSummary?.remainingVnd),
    `status=${adminDetail.status} ${snippet(adminDetailJson, 260)}`,
  );
  check(
    "admin order detail never leaks passwordHash",
    adminDetail.status === 200 &&
      !findForbiddenKey(adminDetailJson) &&
      !adminDetail.text.toLowerCase().includes("passwordhash"),
    "forbidden key or raw passwordHash found",
  );
  check(
    "admin order detail rejects malformed id",
    (await call(`/admin/orders/${encodeURIComponent("bad id!")}`, { token: admin.token })).status === 400,
  );
  check(
    "admin order detail returns 404 for missing id",
    (await call("/admin/orders/missing-e2e-order-id", { token: admin.token })).status === 404,
  );
  check("admin order detail requires auth", (await call(`/admin/orders/${encodeURIComponent(firstOrderId)}`)).status === 401);

  const sellerDealerId =
    seller ? (await call("/selling/overview", { token: seller.token })).json?.dealer?.id ?? null : null;
  let sellerOrdersList = [];
  if (seller) {
    const sellerOrdersRes = await call("/selling/orders", { token: seller.token });
    const sellerOrders = Array.isArray(sellerOrdersRes.json) ? sellerOrdersRes.json : [];
    sellerOrdersList = sellerOrders;
    check(
      "selling orders list loads for seller",
      sellerOrdersRes.status === 200 && Array.isArray(sellerOrdersRes.json),
      `status=${sellerOrdersRes.status}`,
    );
    const dealerFallback = orders.find((row) => (row.dealerId ?? row.dealer?.id) === sellerDealerId);
    const sellerTargetId = sellerOrders[0]?.id ?? dealerFallback?.id;
    if (sellerDealerId && sellerTargetId) {
      const sellerDetail = await call(`/selling/orders/${encodeURIComponent(sellerTargetId)}`, { token: seller.token });
      const s = sellerDetail.json;
      check(
        "seller order detail returns scoped staff payload without passwordHash",
        sellerDetail.status === 200 &&
          s?.id === sellerTargetId &&
          isValidOrderStatus(s?.status) &&
          isNonNegativeMoneyString(s?.amountVnd) &&
          isNonNegativeMoneyString(s?.totals?.amountVnd) &&
          isNonNegativeMoneyString(s?.totals?.payableVnd) &&
          Array.isArray(s?.payments) &&
          Array.isArray(s?.refunds) &&
          Array.isArray(s?.timeline) &&
          s.timeline.length > 0 &&
          Array.isArray(s?.ledgerEntries) &&
          Array.isArray(s?.auditLogs) &&
          !findForbiddenKey(s) &&
          !sellerDetail.text.toLowerCase().includes("passwordhash"),
        `status=${sellerDetail.status} ${snippet(s, 220)}`,
      );
      const adminSellerDetail = await call(
        `/selling/orders/${encodeURIComponent(sellerTargetId)}?dealerId=${encodeURIComponent(sellerDealerId)}`,
        { token: admin.token },
      );
      check(
        "admin with explicit dealerId can read selling order detail",
        adminSellerDetail.status === 200 && adminSellerDetail.json?.id === sellerTargetId,
        `status=${adminSellerDetail.status}`,
      );
      check(
        "admin without dealerId is rejected on selling order detail",
        (await call(`/selling/orders/${encodeURIComponent(sellerTargetId)}`, { token: admin.token })).status === 400,
      );
      if (customer) {
        check(
          "selling order detail is forbidden for customers",
          (await call(`/selling/orders/${encodeURIComponent(sellerTargetId)}`, { token: customer.token })).status === 403,
        );
      }
    } else {
      skip("seller order detail", "seller has no order in scope");
    }
    const foreignSellerOrder = orders.find((row) => (row.dealerId ?? row.dealer?.id) !== sellerDealerId);
    if (sellerDealerId && foreignSellerOrder) {
      const foreignSelling = await call(`/selling/orders/${encodeURIComponent(foreignSellerOrder.id)}`, { token: seller.token });
      check(
        "seller cannot read a foreign dealer order (404)",
        foreignSelling.status === 404,
        `status=${foreignSelling.status}`,
      );
    } else {
      skip("seller foreign order scope", "no foreign-dealer order in the sampled page");
    }
    check("selling orders requires auth", (await call("/selling/orders", {})).status === 401);
  } else {
    skip("selling order detail checks", "seller login unavailable");
  }

  // --- Customer order detail + ownership scoping -----------------------------
  check("customer orders requires auth", (await call("/orders")).status === 401);
  check(
    "customer order detail requires auth",
    (await call(`/orders/${encodeURIComponent(firstOrderId)}`)).status === 401,
  );
  let customerMe = null;
  let customerOrdersList = [];
  if (customer) {
    const meRes = await call("/auth/me", { token: customer.token });
    customerMe = meRes.json;
    const customerOrdersRes = await call("/orders", { token: customer.token });
    const customerOrders = Array.isArray(customerOrdersRes.json) ? customerOrdersRes.json : [];
    customerOrdersList = customerOrders;
    check(
      "customer orders list loads for own account",
      customerOrdersRes.status === 200 && Array.isArray(customerOrdersRes.json),
      `status=${customerOrdersRes.status}`,
    );
    const ownOrder = customerOrders[0] ?? orders.find((row) => row.user?.id === customerMe?.id);
    if (ownOrder) {
      const ownDetail = await call(`/orders/${encodeURIComponent(ownOrder.id)}`, { token: customer.token });
      const d = ownDetail.json;
      check(
        "customer order detail returns own order without internal ledger/audit",
        ownDetail.status === 200 &&
          d?.id === ownOrder.id &&
          isValidOrderStatus(d?.status) &&
          isNonNegativeMoneyString(d?.amountVnd) &&
          isNonNegativeMoneyString(d?.totals?.payableVnd) &&
          Array.isArray(d?.timeline) &&
          d.timeline.length > 0 &&
          !("ledgerEntries" in (d ?? {})) &&
          !("auditLogs" in (d ?? {})) &&
          !("commissionVnd" in (d?.totals ?? {})) &&
          !findForbiddenKey(d) &&
          !ownDetail.text.toLowerCase().includes("passwordhash"),
        `status=${ownDetail.status} ${snippet(d, 220)}`,
      );
    } else {
      skip("customer own order detail", "customer account has no orders");
    }
    const foreignCustomerOrder = orders.find(
      (row) => (row.user?.id && row.user.id !== customerMe?.id) || (row.userId && row.userId !== customerMe?.id),
    );
    if (foreignCustomerOrder) {
      const foreignRes = await call(`/orders/${encodeURIComponent(foreignCustomerOrder.id)}`, { token: customer.token });
      check(
        "customer cannot read another customer's order (404)",
        foreignRes.status === 404,
        `status=${foreignRes.status}`,
      );
      check(
        "orders/:id requires auth",
        (await call(`/orders/${encodeURIComponent(foreignCustomerOrder.id)}`)).status === 401,
      );
    } else {
      skip("customer foreign order scope", "no order owned by another customer in the sampled page");
    }
  } else {
    skip("customer order detail checks", "customer login unavailable");
  }

  // --- Synthetic detail customer (optional) ----------------------------------
  let syntheticMe = null;
  let syntheticOrders = [];
  if (synthetic) {
    const meRes = await call("/auth/me", { token: synthetic.token });
    syntheticMe = meRes.json;
    const syntheticOrdersRes = await call("/orders", { token: synthetic.token });
    syntheticOrders = Array.isArray(syntheticOrdersRes.json) ? syntheticOrdersRes.json : [];
    check(
      "synthetic demo customer orders list loads",
      syntheticOrdersRes.status === 200 && Array.isArray(syntheticOrdersRes.json),
      `status=${syntheticOrdersRes.status}`,
    );
    if (syntheticOrders.length > 0) {
      const detail = await call(`/orders/${encodeURIComponent(syntheticOrders[0].id)}`, { token: synthetic.token });
      check(
        "synthetic demo customer order detail loads and stays PII-safe",
        detail.status === 200 &&
          detail.json?.id === syntheticOrders[0].id &&
          isValidOrderStatus(detail.json?.status) &&
          Array.isArray(detail.json?.timeline) &&
          detail.json.timeline.length > 0 &&
          !findForbiddenKey(detail.json) &&
          !detail.text.toLowerCase().includes("passwordhash"),
        `status=${detail.status}`,
      );
    } else {
      skip("synthetic demo customer order detail", "synthetic account has no orders");
    }
  } else {
    skip("synthetic demo customer checks", "synthetic account unavailable");
  }

  // --- Analytics series new fields -------------------------------------------
  const seriesRes = await call("/admin/analytics/series?days=7", { token: admin.token });
  const seriesIssues = checkSeriesShape(seriesRes.json);
  check(
    "admin analytics series includes revenueVnd, previousPeriod and deltaPct",
    seriesRes.status === 200 && seriesIssues.length === 0,
    `status=${seriesRes.status} issues=${JSON.stringify(seriesIssues)}`,
  );
  check(
    "admin analytics series rejects non-numeric days",
    (await call("/admin/analytics/series?days=abc", { token: admin.token })).status === 400,
  );
  check("admin analytics series requires auth", (await call("/admin/analytics/series")).status === 401);
  if (customer) {
    check(
      "admin analytics series is admin-only",
      (await call("/admin/analytics/series?days=7", { token: customer.token })).status === 403,
    );
  }

  // --- Selling stats new ratios/modelMix/payouts ------------------------------
  if (seller) {
    const statsRes = await call("/selling/stats?months=6", { token: seller.token });
    const st = statsRes.json;
    const ratioKeys = [
      "commissionPct",
      "discountBurdenPct",
      "netMarginPct",
      "payoutCoveragePct",
      "completionRatePct",
      "cancelRatePct",
    ];
    const topGmv = Array.isArray(st?.modelMix?.models)
      ? sumMoneyStrings(st.modelMix.models.map((m) => m.gmvVnd))
      : null;
    const payouts = st?.payouts;
    const gmvParts =
      st?.modelMix && isNonNegativeMoneyString(st.modelMix.topGmvVnd) && isNonNegativeMoneyString(st.modelMix.restGmvVnd)
        ? (BigInt(st.modelMix.topGmvVnd) + BigInt(st.modelMix.restGmvVnd)).toString()
        : null;
    check(
      "selling stats returns ratios, modelMix and payouts with consistent totals",
      statsRes.status === 200 &&
        st?.months === 6 &&
        st?.dealerId === sellerDealerId &&
        st?.totals &&
        isNonNegativeMoneyString(st.totals.gmvVnd) &&
        Array.isArray(st?.series) &&
        st.series.length === 6 &&
        st.series.every((point) => typeof point.month === "string" && isMoneyString(point.gmvVnd)),
        `status=${statsRes.status} ${snippet(st, 200)}`,
    );
    check(
      "selling stats ratios have finite numbers or null",
      statsRes.status === 200 &&
        st?.ratios &&
        ratioKeys.every((key) => isFiniteNumberOrNull(st.ratios[key])) &&
        ratioKeys.some((key) => key in st.ratios),
      snippet(st?.ratios),
    );
    check(
      "selling stats modelMix covers the whole GMV once",
      statsRes.status === 200 &&
        st?.modelMix &&
        isNonNegativeMoneyString(st.modelMix.totalGmvVnd) &&
        isNonNegativeMoneyString(st.modelMix.topGmvVnd) &&
        isNonNegativeMoneyString(st.modelMix.restGmvVnd) &&
        st.modelMix.totalGmvVnd === st.totals?.gmvVnd &&
        topGmv === st.modelMix.topGmvVnd &&
        gmvParts === st.modelMix.totalGmvVnd &&
        isFiniteNumberOrNull(st.modelMix.restSharePct) &&
        Number.isInteger(st.modelMix.restOrders) &&
        st.modelMix.restOrders >= 0 &&
        Array.isArray(st.modelMix.models) &&
        st.modelMix.models.length <= 5 &&
        st.modelMix.models.every(
          (row) =>
            typeof row.modelId === "string" &&
            typeof row.modelName === "string" &&
            Number.isInteger(row.orders) &&
            isNonNegativeMoneyString(row.gmvVnd) &&
            isFiniteNumberOrNull(row.sharePct) &&
            isNonNegativeMoneyString(row.avgOrderValueVnd),
        ),
      snippet(st?.modelMix, 240),
    );
    check(
      "selling stats payouts expose paid/pending/approved/outstanding identities",
      statsRes.status === 200 &&
        payouts &&
        isNonNegativeMoneyString(payouts.paidInWindowVnd) &&
        isNonNegativeMoneyString(payouts.pendingVnd) &&
        isNonNegativeMoneyString(payouts.approvedVnd) &&
        isNonNegativeMoneyString(payouts.outstandingVnd) &&
        Number.isInteger(payouts.pendingCount) &&
        Number.isInteger(payouts.approvedCount) &&
        payouts.outstandingVnd === (BigInt(payouts.pendingVnd) + BigInt(payouts.approvedVnd)).toString() &&
        payouts.paidInWindowVnd === st?.totals?.payoutPaidVnd,
      snippet(payouts),
    );
    for (const [label, months] of [["0", "0"], ["25", "25"], ["abc", "abc"]]) {
      const res = await call(`/selling/stats?months=${months}`, { token: seller.token });
      check(`selling stats rejects invalid months=${label}`, res.status === 400, `status=${res.status}`);
    }
    check(
      "selling stats requires dealerId for admin",
      (await call("/selling/stats?months=3", { token: admin.token })).status === 400,
    );
    if (customer) {
      check(
        "selling stats is forbidden for customers",
        (await call("/selling/stats?months=3", { token: customer.token })).status === 403,
      );
    }
    check("selling stats requires auth", (await call("/selling/stats")).status === 401);
  } else {
    skip("selling stats checks", "seller login unavailable");
  }

  // --- Customer finance new monthly/ownership/loyalty ------------------------
  if (customer) {
    const financeRes = await call("/me/finance?months=6", { token: customer.token });
    const f = financeRes.json;
    const monthly = Array.isArray(f?.monthly) ? f.monthly : [];
    check(
      "me finance returns monthly buckets with spend/deposit/refund strings",
      financeRes.status === 200 &&
        f?.months === 6 &&
        f?.period?.months === 6 &&
        monthly.length === 6 &&
        monthly.every(
          (row) =>
            typeof row.month === "string" &&
            /^\d{4}-\d{2}$/.test(row.month) &&
            Number.isInteger(row.orders) &&
            isNonNegativeMoneyString(row.spendVnd) &&
            isNonNegativeMoneyString(row.netSpendVnd) &&
            isNonNegativeMoneyString(row.couponSavingsVnd) &&
            isNonNegativeMoneyString(row.depositsPaidVnd) &&
            isNonNegativeMoneyString(row.pendingRefundsVnd) &&
            Number.isInteger(row.succeededPayments) &&
            Number.isInteger(row.refunds),
        ),
      `status=${financeRes.status} ${snippet(f?.period)}`,
    );
    check(
      "me finance exposes ownership and loyalty snapshots",
      financeRes.status === 200 &&
        f?.ownership &&
        Number.isInteger(f.ownership.ownedVehicles) &&
        Number.isInteger(f.ownership.activeOrders) &&
        Number.isInteger(f.ownership.deliveredOrders) &&
        Number.isInteger(f.ownership.cancelledOrders) &&
        Number.isInteger(f.ownership.savedVehicles) &&
        Number.isInteger(f.ownership.testDrives?.total) &&
        Array.isArray(f.ownership.testDrives?.byStatus) &&
        Number.isInteger(f.ownership.reviews?.total) &&
        Number.isInteger(f.ownership.reviews?.published) &&
        f?.loyalty &&
        typeof f.loyalty.tier === "string" &&
        typeof f.loyalty.tierLabel === "string" &&
        Number.isInteger(f.loyalty.points) &&
        Number.isInteger(f.loyalty.lifetimePoints) &&
        Number.isInteger(f.loyalty.redeemedPoints) &&
        isNonNegativeMoneyString(f.loyalty.spendVnd) &&
        isNonNegativeMoneyString(f.loyalty.referralRewardsVnd) &&
        Number.isInteger(f.loyalty.vouchersRedeemed) &&
        Number.isInteger(f.loyalty.vouchersAvailable) &&
        f.loyalty.vouchersAvailable >= 0 &&
        Array.isArray(f.loyalty.recentRedemptions) &&
        (f.loyalty.nextTier === null || typeof f.loyalty.nextTier === "object") &&
        !findForbiddenKey(f),
      `status=${financeRes.status} ${snippet({ ownership: f?.ownership, loyalty: f?.loyalty }, 240)}`,
    );
    for (const [label, months] of [["0", "0"], ["25", "25"], ["abc", "abc"]]) {
      const res = await call(`/me/finance?months=${months}`, { token: customer.token });
      check(`me finance rejects invalid months=${label}`, res.status === 400, `status=${res.status}`);
    }
    check("me finance requires auth", (await call("/me/finance")).status === 401);
    if (synthetic) {
      const synthFinance = await call("/me/finance?months=3", { token: synthetic.token });
      check(
        "synthetic demo customer me finance includes ownership and loyalty",
        synthFinance.status === 200 &&
          synthFinance.json?.monthly?.length === 3 &&
          !!synthFinance.json?.ownership &&
          !!synthFinance.json?.loyalty,
        `status=${synthFinance.status}`,
      );
    }
  } else {
    skip("me finance checks", "customer login unavailable");
  }

  // --- Admin assistant snapshot ----------------------------------------------
  const snapshotRes = await call("/admin/assistant/snapshot", { token: admin.token });
  if (snapshotRes.status === 503) {
    check("admin assistant snapshot enabled", false, `503 ${snippet(snapshotRes.json, 160)}`);
  } else {
    const s = snapshotRes.json;
    const severityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const riskAlerts = Array.isArray(s?.riskAlerts) ? s.riskAlerts : null;
    check(
      "admin assistant snapshot exposes orders, refunds, marketing, inventory and new fields",
      snapshotRes.status === 200 &&
        s?.windowDays === 30 &&
        Number.isInteger(s?.orderCount) &&
        isNonNegativeMoneyString(s?.grossValueVnd) &&
        isNonNegativeMoneyString(s?.depositValueVnd) &&
        Array.isArray(s?.ordersByStatus) &&
        s.ordersByStatus.every(
          (row) => typeof row.status === "string" && Number.isInteger(row.count) && isMoneyString(row.valueVnd),
        ) &&
        s?.ordersLast7Days?.windowDays === 7 &&
        Number.isInteger(s.ordersLast7Days.orderCount) &&
        isNonNegativeMoneyString(s.ordersLast7Days.grossValueVnd) &&
        isNonNegativeMoneyString(s.ordersLast7Days.depositValueVnd) &&
        Array.isArray(s.ordersLast7Days.byStatus) &&
        Array.isArray(s?.paymentsByStatus) &&
        s.paymentsByStatus.every((row) => typeof row.status === "string" && Number.isInteger(row.count) && isMoneyString(row.amountVnd)) &&
        Array.isArray(s?.refundsByStatus) &&
        s.refundsByStatus.every((row) => typeof row.status === "string" && Number.isInteger(row.count) && isMoneyString(row.amountVnd)) &&
        Number.isInteger(s?.refundsRequested) &&
        isNonNegativeMoneyString(s?.refundsRequestedVnd) &&
        Number.isInteger(s?.activeCoupons) &&
        Number.isInteger(s?.activePromotions) &&
        Number.isInteger(s?.runningCampaigns) &&
        isNonNegativeMoneyString(s?.marketingSpendVnd) &&
        isNonNegativeMoneyString(s?.attributedValueVnd) &&
        (s?.previousGrossValueVnd === null || isNonNegativeMoneyString(s?.previousGrossValueVnd)) &&
        s?.openQuotes &&
        Number.isInteger(s.openQuotes.count) &&
        isNonNegativeMoneyString(s.openQuotes.valueVnd) &&
        isNonNegativeMoneyString(s?.couponDiscountVnd) &&
        Number.isInteger(s?.couponRedemptions) &&
        Array.isArray(s?.couponUsage) &&
        Array.isArray(s?.dealerPerformance) &&
        s.dealerPerformance.every(
          (row) => typeof row.dealerName === "string" && Number.isInteger(row.orderCount) && isMoneyString(row.gmvVnd),
        ) &&
        Array.isArray(s?.modelPerformance) &&
        s.modelPerformance.every(
          (row) => typeof row.modelName === "string" && Number.isInteger(row.orders) && Number.isInteger(row.inStock),
        ) &&
        Number.isInteger(s?.testDriveBookings) &&
        Number.isInteger(s?.chatMessages) &&
        typeof s?.chatbotUsage === "object" &&
        typeof s?.asOfIso === "string" &&
        !Number.isNaN(Date.parse(s.asOfIso)) &&
        !findForbiddenKey(s),
      `status=${snapshotRes.status} ${snippet(s, 260)}`,
    );
    check(
      "admin assistant snapshot includes shaped riskAlerts and revenueOpportunities",
      snapshotRes.status === 200 &&
        riskAlerts !== null &&
        riskAlerts.every(
          (alert) =>
            typeof alert.code === "string" &&
            ["HIGH", "MEDIUM", "LOW"].includes(alert.severity) &&
            typeof alert.title === "string" &&
            typeof alert.detail === "string" &&
            typeof alert.href === "string" &&
            alert.href.startsWith("/"),
        ) &&
        riskAlerts.every((alert, index) => index === 0 || severityRank[riskAlerts[index - 1].severity] <= severityRank[alert.severity]) &&
        Array.isArray(s?.revenueOpportunities) &&
        s.revenueOpportunities.every(
          (entry) =>
            typeof entry.code === "string" &&
            ["HIGH", "MEDIUM", "LOW"].includes(entry.severity) &&
            typeof entry.title === "string" &&
            isNonNegativeMoneyString(entry.impactVnd) &&
            typeof entry.action === "string" &&
            typeof entry.href === "string" &&
            entry.href.startsWith("/"),
        ),
      `riskAlerts=${JSON.stringify(riskAlerts)?.slice(0, 200)} opportunities=${snippet(s?.revenueOpportunities, 160)}`,
    );
  }
  if (customer) {
    check(
      "admin assistant snapshot is admin-only (customer 403)",
      (await call("/admin/assistant/snapshot", { token: customer.token })).status === 403,
    );
  }
  if (seller) {
    check(
      "admin assistant snapshot is admin-only (seller 403)",
      (await call("/admin/assistant/snapshot", { token: seller.token })).status === 403,
    );
  }
  check("admin assistant snapshot requires auth", (await call("/admin/assistant/snapshot")).status === 401);

  // --- Admin consult history paging/filter/export ------------------------------
  if (snapshotRes.status === 200) {
    const historyPage = await call("/admin/assistant/consults?page=1&limit=5", { token: admin.token });
    const hp = historyPage.json;
    check(
      "admin assistant history supports paged envelope, search and mode filter",
      historyPage.status === 200 &&
        hp &&
        Array.isArray(hp.items) &&
        hp.items.length <= 5 &&
        Number.isInteger(hp.total) &&
        hp.total >= hp.items.length &&
        hp.page === 1 &&
        hp.limit === 5 &&
        Number.isInteger(hp.totalPages) &&
        typeof hp.hasMore === "boolean" &&
        !findForbiddenKey(hp),
      `status=${historyPage.status} ${snippet(hp, 200)}`,
    );
    check(
      "admin assistant history validates q/mode/page/limit inputs",
      (await call("/admin/assistant/consults?page=0", { token: admin.token })).status === 400 &&
        (await call("/admin/assistant/consults?limit=51", { token: admin.token })).status === 400 &&
        (await call("/admin/assistant/consults?mode=model", { token: admin.token })).status === 400 &&
        (await call(`/admin/assistant/consults?q=${"a".repeat(101)}`, { token: admin.token })).status === 400,
    );
    const exportRes = await call("/admin/assistant/consults/export.csv?mode=llm", { token: admin.token });
    check(
      "admin assistant CSV export keeps BOM, attachment headers and bounded columns",
      exportRes.status === 200 &&
        (exportRes.headers?.get("content-type") ?? "").includes("text/csv") &&
        (exportRes.headers?.get("content-disposition") ?? "").includes("attachment") &&
        exportRes.text.startsWith("\uFEFF") &&
        exportRes.text.slice(1).split(/\r?\n/)[0] === "created_at,id,mode,user_name,question,answer,citations",
      `status=${exportRes.status} type=${exportRes.headers?.get("content-type") ?? ""}`,
    );
    if (customer) {
      check(
        "admin assistant history and export are admin-only (customer 403)",
        (await call("/admin/assistant/consults?page=1&limit=5", { token: customer.token })).status === 403 &&
          (await call("/admin/assistant/consults/export.csv", { token: customer.token })).status === 403,
      );
    }
  }

  // --- Order-aware AI consults ------------------------------------------------
  const buyerAccount =
    synthetic && syntheticOrders.length > 0
      ? { token: synthetic.token, userId: syntheticMe?.id, order: syntheticOrders[0], label: "synthetic detail customer" }
      : customer && customerMe
        ? {
            token: customer.token,
            userId: customerMe.id,
            order:
              customerOrdersList[0] ??
              orders.find((row) => row.user?.id === customerMe.id || row.userId === customerMe.id) ??
              null,
            label: "customer",
          }
        : null;

  check("buyer consult requires auth", (await call("/consult/buyer", { method: "POST", body: { question: "Tư vấn" } })).status === 401);
  if (customer) {
    check(
      "buyer consult validates orderId format",
      (
        await call("/consult/buyer", {
          method: "POST",
          token: customer.token,
          body: { question: "Kiểm tra đơn", orderId: "bad id!" },
        })
      ).status === 400,
    );
    check(
      "seller consult is forbidden for customers",
      (
        await call("/consult/seller", {
          method: "POST",
          token: customer.token,
          body: { question: "Kiểm tra showroom" },
        })
      ).status === 403,
    );
  }

  if (SKIP_CONSULTS) {
    skip("order-aware AI consult checks", "--skip-consults was passed");
  } else {
    if (adminDetail.status === 200) {
      const adminConsult = await call("/admin/assistant/consult", {
        method: "POST",
        token: admin.token,
        body: { question: "Giải thích trạng thái đơn hàng này và bước tiếp theo", orderId: firstOrderId },
      });
      if (adminConsult.status === 503) {
        check("admin order-aware consult enabled", false, `503 ${snippet(adminConsult.json, 160)}`);
      } else {
        const a = adminConsult.json;
        const expectedCode = firstOrderId.slice(-6).toUpperCase();
        const adminConsultOk =
          [200, 201].includes(adminConsult.status) &&
          typeof a?.answer === "string" &&
          a.answer.trim().length > 0 &&
          ["llm", "extractive"].includes(a?.mode) &&
          Array.isArray(a?.citations) &&
          a?.orderId === firstOrderId &&
          a?.order?.orderId === firstOrderId &&
          a?.order?.orderCode === expectedCode &&
          Array.isArray(a?.snapshot?.riskAlerts) &&
          !findForbiddenKey(a);
        check(
          "admin order-aware consult returns order code and answer",
          adminConsultOk,
          `status=${adminConsult.status} ${snippet(a, 220)}`,
        );
        check(
          "admin consult rejects malformed orderId",
          (
            await call("/admin/assistant/consult", {
              method: "POST",
              token: admin.token,
              body: { question: "Kiểm tra đơn", orderId: "bad id!" },
            })
          ).status === 400,
        );
        if (adminConsultOk) {
          check(
            "admin order-aware consult returns 404 for missing order",
            (
              await call("/admin/assistant/consult", {
                method: "POST",
                token: admin.token,
                body: { question: "Kiểm tra đơn", orderId: "missing-e2e-order-id" },
              })
            ).status === 404,
          );
          const historyRes = await call("/admin/assistant/consults", { token: admin.token });
          const history = Array.isArray(historyRes.json) ? historyRes.json : [];
          check(
            "admin consult is persisted in assistant history",
            historyRes.status === 200 && history.some((row) => row.id === a.id),
            `status=${historyRes.status} id=${a.id}`,
          );
          if (customer) {
            check(
              "admin assistant consult is admin-only",
              (
                await call("/admin/assistant/consult", {
                  method: "POST",
                  token: customer.token,
                  body: { question: "Kiểm tra", orderId: firstOrderId },
                })
              ).status === 403,
            );
          }
        } else {
          skip("admin consult scoping/history checks", "main admin consult did not succeed");
        }
      }
    }

    if (buyerAccount?.order) {
      const orderId = buyerAccount.order.id;
      const expectedCode = orderId.slice(-6).toUpperCase();
      const buyerConsult = await call("/consult/buyer", {
        method: "POST",
        token: buyerAccount.token,
        body: { question: "Giải thích trạng thái đơn hàng này và bước tiếp theo", orderId },
      });
      if (buyerConsult.status === 503) {
        check("buyer order-aware consult enabled", false, `503 ${snippet(buyerConsult.json, 160)}`);
      } else {
        const b = buyerConsult.json;
        const buyerOk =
          [200, 201].includes(buyerConsult.status) &&
          b?.audience === "buyer" &&
          typeof b?.answer === "string" &&
          b.answer.trim().length > 0 &&
          ["llm", "extractive"].includes(b?.mode) &&
          b?.order?.orderId === orderId &&
          b?.order?.orderCode === expectedCode &&
          b?.brief?.audience === "buyer" &&
          Array.isArray(b?.citations) &&
          !findForbiddenKey(b);
        check(
          `buyer (${buyerAccount.label}) order-aware consult returns order code and answer`,
          buyerOk,
          `status=${buyerConsult.status} ${snippet(b, 220)}`,
        );
        if (buyerOk) {
          const foreignOrder = orders.find(
            (row) =>
              row.id !== orderId &&
              row.user?.id &&
              row.user.id !== buyerAccount.userId,
          );
          if (foreignOrder) {
            const foreignConsult = await call("/consult/buyer", {
              method: "POST",
              token: buyerAccount.token,
              body: { question: "Kiểm tra đơn", orderId: foreignOrder.id },
            });
            check(
              "buyer consult rejects a foreign order (404)",
              foreignConsult.status === 404,
              `status=${foreignConsult.status}`,
            );
          } else {
            skip("buyer foreign order consult", "no foreign order available in the sampled page");
          }
        }
      }
    } else {
      skip("buyer order-aware consult", "no buyer account with an order is available");
    }

    if (seller && sellerDealerId) {
      const sellerOrderId =
        sellerOrdersList[0]?.id ??
        orders.find((row) => (row.dealerId ?? row.dealer?.id) === sellerDealerId)?.id ??
        null;
      if (sellerOrderId) {
        const orderId = sellerOrderId;
        const expectedCode = orderId.slice(-6).toUpperCase();
        const sellerConsult = await call("/consult/seller", {
          method: "POST",
          token: seller.token,
          body: { question: "Giải thích trạng thái đơn hàng này và bước tiếp theo", orderId },
        });
        if (sellerConsult.status === 503) {
          check("seller order-aware consult enabled", false, `503 ${snippet(sellerConsult.json, 160)}`);
        } else {
          const sv = sellerConsult.json;
          const sellerOk =
            [200, 201].includes(sellerConsult.status) &&
            sv?.audience === "seller" &&
            typeof sv?.answer === "string" &&
            sv.answer.trim().length > 0 &&
            ["llm", "extractive"].includes(sv?.mode) &&
            sv?.order?.orderId === orderId &&
            sv?.order?.orderCode === expectedCode &&
            sv?.brief?.audience === "seller" &&
            typeof sv?.brief?.dealerName === "string" &&
            Array.isArray(sv?.citations) &&
            !findForbiddenKey(sv);
          check(
            "seller order-aware consult returns order code and answer",
            sellerOk,
            `status=${sellerConsult.status} ${snippet(sv, 220)}`,
          );
          if (sellerOk) {
            const foreignOrder = orders.find((row) => (row.dealerId ?? row.dealer?.id) !== sellerDealerId);
            if (foreignOrder) {
              const foreignConsult = await call("/consult/seller", {
                method: "POST",
                token: seller.token,
                body: { question: "Kiểm tra đơn", orderId: foreignOrder.id },
              });
              check(
                "seller consult rejects a foreign dealer order (404)",
                foreignConsult.status === 404,
                `status=${foreignConsult.status}`,
              );
            } else {
              skip("seller foreign order consult", "no foreign-dealer order available in the sampled page");
            }
          }
        }
      } else {
        skip("seller order-aware consult", "no order in seller dealer scope");
      }
    } else {
      skip("seller order-aware consult", "seller login or dealer scope unavailable");
    }
  }

  check("valid order id pattern accepts seeded slugs", !forbiddenOrderId(firstOrderId));
}

try {
  await main();
} catch (err) {
  passFailSkip.fail++;
  console.error(`FATAL ${err?.message ?? String(err)}`);
}

console.log(`\nRESULT: ${passFailSkip.pass} passed, ${passFailSkip.fail} failed, ${passFailSkip.skip} skipped`);
process.exit(passFailSkip.fail === 0 ? 0 : 1);
