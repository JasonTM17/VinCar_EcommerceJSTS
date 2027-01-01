import test from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_SORTS,
  ORDER_STATUSES,
  checkOrderSummaryShape,
  checkSeriesShape,
  findForbiddenKey,
  forbiddenOrderId,
  hasHorizontalOverflow,
  isFiniteNumberOrNull,
  isLoopback,
  isMoneyString,
  isNonNegativeMoneyString,
  isValidOrderSort,
  isValidOrderStatus,
  ordersMatchFilterShape,
  parseFlagMap,
  redactForLog,
  statusCount,
  storageSeed,
  sumMoneyStrings,
  sumStatusCounts,
} from "./insights-e2e.mjs";

test("loopback detection accepts local hosts and rejects remote URLs", () => {
  assert.equal(isLoopback("http://127.0.0.1:4000/api/v1"), true);
  assert.equal(isLoopback("http://localhost:3000"), true);
  assert.equal(isLoopback("http://[::1]:4000"), true);
  assert.equal(isLoopback("https://lacviet-ev-api.onrender.com/api/v1"), false);
  assert.equal(isLoopback("not a url"), false);
});

test("money helpers distinguish decimal strings from numbers and junk", () => {
  assert.equal(isMoneyString("0"), true);
  assert.equal(isMoneyString("-1500"), true);
  assert.equal(isMoneyString("12.5"), false);
  assert.equal(isMoneyString(1500), false);
  assert.equal(isNonNegativeMoneyString("-1"), false);
  assert.equal(isNonNegativeMoneyString("100"), true);
  assert.equal(isFiniteNumberOrNull(null), true);
  assert.equal(isFiniteNumberOrNull(12.5), true);
  assert.equal(isFiniteNumberOrNull(NaN), false);
  assert.equal(isFiniteNumberOrNull("12"), false);
});

test("status/sort validators mirror the API allowlists", () => {
  for (const status of ORDER_STATUSES) assert.equal(isValidOrderStatus(status), true);
  assert.equal(isValidOrderStatus("deposit_paid"), false);
  assert.equal(isValidOrderStatus("NOPE"), false);
  for (const sort of ORDER_SORTS) assert.equal(isValidOrderSort(sort), true);
  assert.equal(isValidOrderSort("amount_sideways"), false);
  assert.equal(forbiddenOrderId("order-1"), false);
  assert.equal(forbiddenOrderId("bad id!"), true);
  assert.equal(forbiddenOrderId("a".repeat(81)), true);
});

test("sumMoneyStrings computes exact BigInt totals and rejects malformed values", () => {
  assert.equal(sumMoneyStrings(["100", "250", "0"]), "350");
  assert.equal(sumMoneyStrings(["-100", "250"]), "150");
  assert.equal(sumMoneyStrings([]), "0");
  assert.equal(sumMoneyStrings(["100", "abc"]), null);
});

test("order summary shape checks totals and byStatus consistency", () => {
  const valid = {
    total: 3,
    scoped: false,
    gmvVnd: "300",
    depositVnd: "30",
    discountVnd: "10",
    byStatus: [
      { status: "DEPOSIT_PAID", count: 2 },
      { status: "CANCELLED", count: 1 },
    ],
  };
  assert.deepEqual(checkOrderSummaryShape(valid), []);
  assert.equal(sumStatusCounts(valid.byStatus), 3);
  assert.equal(statusCount(valid.byStatus, "DEPOSIT_PAID"), 2);
  assert.equal(statusCount(valid.byStatus, "DELIVERED"), 0);

  const mismatch = { ...valid, total: 4 };
  assert.ok(checkOrderSummaryShape(mismatch).some((issue) => issue.includes("byStatus sum")));

  const badMoney = { ...valid, gmvVnd: 300 };
  assert.ok(checkOrderSummaryShape(badMoney).some((issue) => issue.includes("gmvVnd")));

  const badStatus = { ...valid, byStatus: [{ status: "NOPE", count: 3 }] };
  assert.ok(checkOrderSummaryShape(badStatus).some((issue) => issue.includes("byStatus.status")));

  assert.equal(sumStatusCounts(null), null);
  assert.equal(sumStatusCounts([{ status: "CANCELLED", count: -1 }]), null);
});

test("ordersMatchFilterShape checks status, dealer and date window", () => {
  const orders = [
    { id: "o1", status: "DEPOSIT_PAID", dealerId: "dealer-hcm", createdAt: "2026-01-01T10:00:00.000Z" },
    { id: "o2", status: "CANCELLED", dealerId: "dealer-hcm", createdAt: "2026-01-03T10:00:00.000Z" },
  ];
  assert.equal(ordersMatchFilterShape(orders, {}), true);
  assert.equal(ordersMatchFilterShape(orders, { status: "DEPOSIT_PAID" }), false);
  assert.equal(ordersMatchFilterShape([orders[0]], { status: "DEPOSIT_PAID" }), true);
  assert.equal(ordersMatchFilterShape([orders[0]], { dealerId: "dealer-hcm" }), true);
  assert.equal(ordersMatchFilterShape([orders[0]], { dealerId: "dealer-hn" }), false);
  assert.equal(
    ordersMatchFilterShape([orders[0]], {
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-01T23:59:59.999Z",
    }),
    true,
  );
  assert.equal(ordersMatchFilterShape([orders[0]], { from: "2026-01-02T00:00:00.000Z" }), false);
  assert.equal(ordersMatchFilterShape(null, {}), false);
});

test("series shape accepts the new revenue/previousPeriod/deltaPct fields", () => {
  const days = 2;
  const point = (date) => ({
    date,
    orders: 1,
    revenueVnd: "100",
    discountsVnd: "10",
    depositsVnd: "20",
    refundsVnd: "0",
  });
  const payload = {
    days,
    from: "2026-01-01T00:00:00.000Z",
    to: "2026-01-02T04:00:00.000Z",
    series: [point("2026-01-01"), point("2026-01-02")],
    previousPeriod: {
      from: "2025-12-30T00:00:00.000Z",
      to: "2026-01-01T00:00:00.000Z",
      orderCount: 2,
      revenueVnd: "50",
      depositsVnd: "10",
      newCustomers: 1,
    },
    deltaPct: { orderCount: null, revenueVnd: 100, depositsVnd: 100, newCustomers: 0 },
    definitions: { previousPeriod: "equal length", deltaPct: "percent change" },
  };
  assert.deepEqual(checkSeriesShape(payload), []);

  const missingDelta = { ...payload, deltaPct: { orderCount: 0 } };
  assert.ok(checkSeriesShape(missingDelta).some((issue) => issue.includes("deltaPct.revenueVnd")));

  const wrongLength = { ...payload, series: [point("2026-01-01")] };
  assert.ok(checkSeriesShape(wrongLength).some((issue) => issue.includes("series length")));

  const badWindow = {
    ...payload,
    previousPeriod: { ...payload.previousPeriod, from: "2025-12-29T00:00:00.000Z" },
  };
  assert.ok(checkSeriesShape(badWindow).some((issue) => issue.includes("equal-length")));

  const numericRevenue = { ...payload, series: [{ ...point("2026-01-01"), revenueVnd: 100 }, point("2026-01-02")] };
  assert.ok(checkSeriesShape(numericRevenue).some((issue) => issue.includes("series revenueVnd")));
});

test("findForbiddenKey recursively detects passwordHash without false positives", () => {
  assert.equal(findForbiddenKey({ id: "ok", user: { email: "a@b.c" } }), null);
  assert.equal(findForbiddenKey({ user: { passwordHash: "$2a$..." } }), "passwordHash");
  assert.equal(findForbiddenKey([{ nested: [{ passwordHash: "x" }] }]), "passwordHash");
  assert.equal(findForbiddenKey(null), null);
  assert.equal(findForbiddenKey({ providerRef: "mock-1" }, ["passwordHash", "tokenVersion"]), null);
});

test("flag map parsing ignores malformed rows and overflow helper handles tolerance", () => {
  assert.deepEqual(
    parseFlagMap([
      { key: "RAG_ROLE_CONSULT_ENABLED", enabled: true },
      { key: "RAG_ADMIN_ASSISTANT_ENABLED", enabled: false },
      { key: "bad" },
      null,
    ]),
    { RAG_ROLE_CONSULT_ENABLED: true, RAG_ADMIN_ASSISTANT_ENABLED: false },
  );
  assert.equal(parseFlagMap("nope") && Object.keys(parseFlagMap("nope")).length, 0);
  assert.equal(hasHorizontalOverflow(392, 390), false);
  assert.equal(hasHorizontalOverflow(400, 390), true);
  assert.equal(hasHorizontalOverflow(NaN, 390), true);
});

test("redactForLog removes PII keys and email addresses recursively", () => {
  const redacted = redactForLog({
    id: "order-1",
    user: { email: "buyer@example.com", name: "Nguyen Van A" },
    phone: "0901234567",
    nested: [{ email: "x@y.vn", total: 100 }],
    note: "contact buyer@example.com",
  });
  assert.equal(redacted.id, "order-1");
  assert.equal(redacted.user, "[redacted]");
  assert.equal(redacted.phone, "[redacted]");
  assert.equal(redacted.nested[0].email, "[redacted]");
  assert.equal(redacted.nested[0].total, 100);
  assert.equal(redacted.note, "contact [email]");
  assert.equal(redactForLog("hello"), "hello");
});

test("storageSeed writes the canonical localStorage keys", () => {
  const seed = storageSeed("tok", { id: "u1", role: "ADMIN" });
  assert.equal(seed.tokenKey, "lacviet_token");
  assert.equal(seed.userKey, "lacviet_user");
  assert.equal(seed.values.lacviet_token, "tok");
  assert.equal(JSON.parse(seed.values.lacviet_user).role, "ADMIN");
});
