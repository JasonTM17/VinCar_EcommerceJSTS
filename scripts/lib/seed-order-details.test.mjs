import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FALLBACK_CAMPAIGN_CODE,
  ORDER_DETAIL_SLOTS,
  REFERRER_EMAIL,
  SEED_ORDER_DETAILS_PREFIX,
  assignSlotsToStock,
  buildOrderDetailPlan,
  expectedPaymentStatus,
  isOwnOrderKey,
  isSyntheticDetailCustomer,
  isValidIdempotencyKey,
  isValidReferralCode,
  orderIdempotencyKey,
  parseVnd,
  progressSteps,
  selectCampaignCode,
  selectCouponCandidates,
  summarizeOrderDetailPlan,
} from "./seed-order-details.mjs";

const NOW = Date.UTC(2026, 11, 31, 3, 0, 0);

function coupon(overrides = {}) {
  return {
    code: "SEED27A",
    status: "ACTIVE",
    assigned: false,
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2027-02-01T00:00:00.000Z",
    minOrderVnd: "200000000",
    usageLimit: 50,
    perUserLimit: 1,
    _count: { redemptions: 3 },
    ...overrides,
  };
}

function campaign(overrides = {}) {
  return {
    code: "SEED27C1",
    status: "RUNNING",
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2027-02-01T00:00:00.000Z",
    ...overrides,
  };
}

function stockPair(index, count = 2, overrides = {}) {
  return {
    dealerId: `dealer-${String(index).padStart(2, "0")}`,
    dealerName: `Showroom ${index}`,
    dealerProvince: "Ho Chi Minh",
    modelId: `model-${String(index).padStart(2, "0")}`,
    modelName: `Model ${index}`,
    trimId: `trim-${String(index).padStart(2, "0")}`,
    trimName: "Plus",
    count,
    ...overrides,
  };
}

function order(overrides = {}) {
  return {
    status: "PENDING_DEPOSIT",
    payments: [{ id: "pay-1", status: "CREATED" }],
    refunds: [],
    ...overrides,
  };
}

test("slot catalog is deterministic, namespaced and covers every lifecycle state", () => {
  assert.equal(ORDER_DETAIL_SLOTS.length, 15);
  const keys = ORDER_DETAIL_SLOTS.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const item of ORDER_DETAIL_SLOTS) {
    assert.ok(item.key.startsWith(SEED_ORDER_DETAILS_PREFIX));
    assert.ok(isValidIdempotencyKey(item.key), `${item.key} must satisfy POST /orders key rules`);
    assert.ok(isSyntheticDetailCustomer(item.customerEmail));
    assert.equal(item.key, orderIdempotencyKey(item.slug));
    assert.equal(orderIdempotencyKey(item), item.key);
    if (item.useReferral) {
      assert.notEqual(item.customerEmail, REFERRER_EMAIL);
    }
  }
  const statuses = new Set(ORDER_DETAIL_SLOTS.map((item) => item.desiredStatus));
  assert.deepEqual(
    [...statuses].sort(),
    ["ALLOCATED", "CANCELLED", "DELIVERED", "DEPOSIT_PAID", "PENDING_DEPOSIT"],
  );
  const refunds = new Set(
    ORDER_DETAIL_SLOTS.map((item) => item.refundOutcome).filter(Boolean),
  );
  assert.deepEqual([...refunds].sort(), ["PROCESSED", "REJECTED", "REQUESTED"]);
  assert.ok(ORDER_DETAIL_SLOTS.some((item) => item.useTradeIn));
  assert.ok(ORDER_DETAIL_SLOTS.some((item) => item.useCoupon && item.useCampaign));
  assert.ok(ORDER_DETAIL_SLOTS.some((item) => item.paymentPlan === "CANCEL_THEN_LATE_CAPTURE"));
  // Newest slots (created last) still cover every lifecycle state for page 1.
  const newestSix = [...ORDER_DETAIL_SLOTS].sort((a, b) => b.seq - a.seq).slice(0, 6);
  const newestStatuses = new Set(newestSix.map((item) => item.desiredStatus));
  for (const expected of ["PENDING_DEPOSIT", "DEPOSIT_PAID", "ALLOCATED", "DELIVERED", "CANCELLED"]) {
    assert.ok(newestStatuses.has(expected), `newest slots must include ${expected}`);
  }
});

test("synthetic customer guard accepts only seed.detail accounts", () => {
  assert.equal(isSyntheticDetailCustomer(REFERRER_EMAIL), true);
  assert.equal(isSyntheticDetailCustomer("seed.detail.01@demo.lacviet.local"), true);
  assert.equal(isSyntheticDetailCustomer("SEED.DETAIL.15@DEMO.LACVIET.LOCAL"), true);
  assert.equal(isSyntheticDetailCustomer("seed.detail.1@demo.lacviet.local"), false);
  assert.equal(isSyntheticDetailCustomer("real.buyer@example.com"), false);
  assert.equal(isSyntheticDetailCustomer("demo.customer001@autonova.local"), false);
  assert.equal(isSyntheticDetailCustomer("seed.customer.01@demo.lacviet.local"), false);
  assert.equal(isSyntheticDetailCustomer(""), false);
  assert.equal(isOwnOrderKey("seedorder-c01-k1"), false);
  assert.equal(isOwnOrderKey("seeddetail-01-x"), true);
  assert.equal(isValidReferralCode("LV-AB12CD"), true);
  assert.equal(isValidReferralCode("LV-bad"), false);
  assert.equal(parseVnd("1500000"), 1500000n);
  assert.equal(parseVnd(1500000), 1500000n);
  assert.equal(parseVnd("1.5"), 0n);
});

test("stock assignment is deterministic, round-robin across pairs and never oversells", () => {
  const slots = ORDER_DETAIL_SLOTS.slice(0, 5);
  const pairs = [stockPair(1, 2), stockPair(2, 2), stockPair(3, 1)];
  const first = assignSlotsToStock(slots, pairs);
  const second = assignSlotsToStock(slots, [...pairs].reverse());
  assert.deepEqual(
    first.assignments.map((entry) => [entry.slot.key, entry.pair.dealerId]),
    second.assignments.map((entry) => [entry.slot.key, entry.pair.dealerId]),
  );
  assert.equal(first.shortfall.length, 0);
  // Round-robin cycles the pairs instead of exhausting the first one.
  const assignedDealers = first.assignments.map((entry) => entry.pair.dealerId);
  assert.ok(new Set(assignedDealers).size >= 2);
  // Only 5 units exist: the 6th slot is reported as a shortfall, not oversold.
  const tooMany = assignSlotsToStock(ORDER_DETAIL_SLOTS.slice(0, 6), pairs);
  assert.equal(tooMany.assignments.length, 5);
  assert.equal(tooMany.shortfall.length, 1);
  assert.equal(tooMany.shortfall[0].seq, 6);
});

test("plan skips existing idempotency keys and assigns only missing slots", () => {
  const existing = ORDER_DETAIL_SLOTS.slice(0, 2).map((item) => item.key);
  const pairs = ORDER_DETAIL_SLOTS.map((_, index) => stockPair(index + 1, 1));
  const plan = buildOrderDetailPlan({ existingKeys: existing, stockPairs: pairs });
  assert.equal(plan.total, 15);
  assert.equal(plan.existingCount, 2);
  assert.equal(plan.missingCount, 13);
  assert.equal(plan.existingKeys.length, 2);
  assert.equal(plan.shortfall.length, 0);
  assert.deepEqual(
    plan.missing.map((entry) => entry.slot.seq),
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  );
  assert.ok(plan.missing.every((entry) => entry.pair && entry.pair.trimId && entry.pair.dealerId));
  // Foreign/non-seed keys are ignored even if supplied.
  const foreign = buildOrderDetailPlan({
    existingKeys: ["seedorder-c01-k1", "other-key"],
    stockPairs: pairs.slice(0, 15),
  });
  assert.equal(foreign.existingCount, 0);
  const summary = summarizeOrderDetailPlan(plan);
  assert.equal(summary.missing, 13);
  assert.equal(summary.statuses.PENDING_DEPOSIT >= 1, true);
  assert.equal(summary.statuses.CANCELLED >= 1, true);
  assert.ok(summary.coupons > 0);
  assert.ok(summary.referrals > 0);
  assert.equal(summary.tradeIns, 1);
});

test("coupon selection keeps only usable public active coupons and rotates deterministically", () => {
  const rows = [
    coupon({ code: "SEED27B", minOrderVnd: "300000000" }),
    coupon({ code: "SEED27A", minOrderVnd: "200000000" }),
    coupon({ code: "SEED27C", minOrderVnd: "0", usageLimit: 100, _count: { redemptions: 100 } }),
    coupon({ code: "SEED27D", assigned: true }),
    coupon({ code: "SEED27E", status: "DISABLED" }),
    coupon({ code: "SEED27F", endsAt: "2026-12-01T00:00:00.000Z" }),
    coupon({ code: "SEED27G", startsAt: "2027-01-01T00:00:00.000Z" }),
    coupon({ code: "SEED27H", minOrderVnd: "900000000" }),
    coupon({ code: "SEED27I", minOrderVnd: "0", usageLimit: null, _count: { redemptions: 999 } }),
  ];
  const candidates = selectCouponCandidates(rows, {
    grossAmountVnd: 600_000_000n,
    now: NOW,
    startIndex: 0,
  });
  assert.deepEqual(candidates, ["SEED27A", "SEED27B", "SEED27I"]);
  assert.deepEqual(
    selectCouponCandidates(rows, { grossAmountVnd: "600000000", now: NOW, startIndex: 2 }),
    ["SEED27I", "SEED27A", "SEED27B"],
  );
  assert.deepEqual(
    selectCouponCandidates(rows, { grossAmountVnd: "100000000", now: NOW }),
    ["SEED27I"],
  );
  assert.deepEqual(selectCouponCandidates([], { grossAmountVnd: "1", now: NOW }), []);
});

test("campaign selection prefers running in-window campaigns and falls back deterministically", () => {
  const rows = [
    campaign({ code: "SEED27C2" }),
    campaign({ code: "SEED27C1" }),
    campaign({ code: "SEED27C3", status: "DRAFT" }),
    campaign({ code: "SEED27C4", endsAt: "2026-12-01T00:00:00.000Z" }),
    campaign({ code: "SEED27C5", startsAt: "2027-01-01T00:00:00.000Z" }),
  ];
  assert.equal(selectCampaignCode(rows, { now: NOW, startIndex: 0 }), "SEED27C1");
  assert.equal(selectCampaignCode(rows, { now: NOW, startIndex: 1 }), "SEED27C2");
  assert.equal(selectCampaignCode([], { now: NOW }), FALLBACK_CAMPAIGN_CODE);
  assert.equal(
    selectCampaignCode([campaign({ status: "PAUSED" })], { now: NOW }),
    FALLBACK_CAMPAIGN_CODE,
  );
});

test("progressSteps plans complete flows and resumes partial orders without downgrades", () => {
  const pending = ORDER_DETAIL_SLOTS.find((item) => item.desiredStatus === "PENDING_DEPOSIT");
  const paid = ORDER_DETAIL_SLOTS.find(
    (item) => item.desiredStatus === "DEPOSIT_PAID" && item.useReferral,
  );
  const allocated = ORDER_DETAIL_SLOTS.find((item) => item.desiredStatus === "ALLOCATED");
  const delivered = ORDER_DETAIL_SLOTS.find((item) => item.desiredStatus === "DELIVERED");
  const refundRequested = ORDER_DETAIL_SLOTS.find(
    (item) => item.paymentPlan === "CANCEL_AFTER_PAY" && item.refundOutcome === "REQUESTED",
  );
  const refundProcessed = ORDER_DETAIL_SLOTS.find(
    (item) => item.paymentPlan === "CANCEL_AFTER_PAY" && item.refundOutcome === "PROCESSED",
  );
  const refundRejected = ORDER_DETAIL_SLOTS.find(
    (item) => item.paymentPlan === "CANCEL_AFTER_PAY" && item.refundOutcome === "REJECTED",
  );
  const lateCapture = ORDER_DETAIL_SLOTS.find(
    (item) => item.paymentPlan === "CANCEL_THEN_LATE_CAPTURE",
  );
  const unpaidCancel = ORDER_DETAIL_SLOTS.find(
    (item) => item.paymentPlan === "CANCEL_BEFORE_PAY",
  );

  assert.deepEqual(progressSteps(pending, null), ["CREATE"]);
  assert.deepEqual(progressSteps(paid, null), ["CREATE", "PAY"]);
  assert.deepEqual(progressSteps(allocated, null), ["CREATE", "PAY", "ALLOCATE"]);
  assert.deepEqual(progressSteps(delivered, null), ["CREATE", "PAY", "ALLOCATE", "DELIVER"]);
  assert.deepEqual(progressSteps(refundRequested, null), ["CREATE", "PAY", "CANCEL"]);
  assert.deepEqual(progressSteps(refundProcessed, null), [
    "CREATE",
    "PAY",
    "CANCEL",
    "APPROVE_REFUND",
  ]);
  assert.deepEqual(progressSteps(refundRejected, null), [
    "CREATE",
    "PAY",
    "CANCEL",
    "REJECT_REFUND",
  ]);
  assert.deepEqual(progressSteps(lateCapture, null), [
    "CREATE",
    "CANCEL",
    "LATE_PAY",
    "APPROVE_REFUND",
  ]);
  assert.deepEqual(progressSteps(unpaidCancel, null), ["CREATE", "CANCEL"]);

  // Completed orders plan nothing.
  assert.deepEqual(progressSteps(pending, order({ status: "PENDING_DEPOSIT" })), []);
  assert.deepEqual(
    progressSteps(paid, order({ status: "DEPOSIT_PAID", payments: [{ status: "SUCCEEDED" }] })),
    [],
  );
  assert.deepEqual(
    progressSteps(allocated, order({ status: "ALLOCATED", payments: [{ status: "SUCCEEDED" }] })),
    [],
  );
  assert.deepEqual(
    progressSteps(delivered, order({ status: "DELIVERED", payments: [{ status: "SUCCEEDED" }] })),
    [],
  );
  assert.deepEqual(
    progressSteps(refundRequested, order({
      status: "CANCELLED",
      payments: [{ status: "REFUND_PENDING" }],
      refunds: [{ status: "REQUESTED" }],
    })),
    [],
  );
  assert.deepEqual(
    progressSteps(refundProcessed, order({
      status: "CANCELLED",
      payments: [{ status: "REFUNDED" }],
      refunds: [{ status: "PROCESSED" }],
    })),
    [],
  );

  // Partial resume: only the unfinished transitions remain.
  assert.deepEqual(
    progressSteps(delivered, order({ status: "ALLOCATED", payments: [{ status: "SUCCEEDED" }] })),
    ["DELIVER"],
  );
  assert.deepEqual(
    progressSteps(delivered, order({ status: "DEPOSIT_PAID", payments: [{ status: "SUCCEEDED" }] })),
    ["ALLOCATE", "DELIVER"],
  );
  assert.deepEqual(
    progressSteps(delivered, order({ status: "PENDING_DEPOSIT" })),
    ["PAY", "ALLOCATE", "DELIVER"],
  );
  assert.deepEqual(
    progressSteps(refundProcessed, order({
      status: "CANCELLED",
      payments: [{ status: "REFUND_PENDING" }],
      refunds: [{ status: "REQUESTED" }],
    })),
    ["APPROVE_REFUND"],
  );
  assert.deepEqual(
    progressSteps(refundRejected, order({
      status: "CANCELLED",
      payments: [{ status: "REFUND_PENDING" }],
      refunds: [{ status: "REQUESTED" }],
    })),
    ["REJECT_REFUND"],
  );
  assert.deepEqual(
    progressSteps(lateCapture, order({ status: "CANCELLED" })),
    ["LATE_PAY", "APPROVE_REFUND"],
  );
  assert.deepEqual(
    progressSteps(lateCapture, order({
      status: "CANCELLED",
      payments: [{ status: "REFUND_PENDING" }],
      refunds: [{ status: "REQUESTED" }],
    })),
    ["APPROVE_REFUND"],
  );

  // Externally advanced states are never downgraded.
  assert.deepEqual(progressSteps(pending, order({ status: "DEPOSIT_PAID" })), []);
  assert.deepEqual(
    progressSteps(paid, order({ status: "DELIVERED", payments: [{ status: "SUCCEEDED" }] })),
    [],
  );
  assert.deepEqual(progressSteps(delivered, order({ status: "CANCELLED" })), []);
});

test("expectedPaymentStatus matches each planned flow", () => {
  const statuses = ORDER_DETAIL_SLOTS.map((item) => [item.slug, expectedPaymentStatus(item)]);
  assert.deepEqual(statuses.at(-1), ["15-pending-coupon", "CREATED"]);
  const map = new Map(statuses);
  assert.equal(map.get("01-deposit-paid-coupon-campaign"), "SUCCEEDED");
  assert.equal(map.get("02-cancelled-unpaid"), "CREATED");
  assert.equal(map.get("03-cancelled-refund-rejected"), "SUCCEEDED");
  assert.equal(map.get("06-cancelled-refund-processed"), "REFUNDED");
  assert.equal(map.get("07-cancelled-late-capture"), "REFUNDED");
  assert.equal(map.get("13-cancelled-refund-pending"), "REFUND_PENDING");
});
