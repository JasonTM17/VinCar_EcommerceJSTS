import assert from "node:assert/strict";
import test from "node:test";

const { computeOwnerScenario, formatOwnerBps, ownerAlertCopy, ownerChannelLabel, parseVndToBigInt } = await import(
  "./owner-finance.ts"
);

test("parseVndToBigInt keeps integer VND exact and rejects malformed input", () => {
  assert.equal(parseVndToBigInt("9007199254740993"), 9007199254740993n);
  assert.equal(parseVndToBigInt("1.250.000 ₫"), 1250000n);
  assert.equal(parseVndToBigInt(""), 0n);
  assert.equal(parseVndToBigInt("abc"), 0n);
  assert.equal(parseVndToBigInt(null), 0n);
});

test("formatOwnerBps renders basis points as Vietnamese percentages", () => {
  assert.equal(formatOwnerBps(450), "4,5%");
  assert.equal(formatOwnerBps(6666), "66,66%");
  assert.equal(formatOwnerBps(-4666), "-46,66%");
  assert.equal(formatOwnerBps(null), "—");
});

test("computeOwnerScenario projects growth and solves break-even / target profit exactly", () => {
  const result = computeOwnerScenario({
    currentGmvVnd: "1000000",
    takeRateBps: 450,
    marketingSpendVnd: "9000",
    referralCostVnd: "6000",
    growthPct: 20,
    targetProfitVnd: "20000",
    avgOrderValueVnd: "500000",
  });
  assert.equal(result.projectedGmvVnd, "1200000");
  assert.equal(result.projectedCommissionVnd, "54000");
  assert.equal(result.totalCostsVnd, "15000");
  assert.equal(result.projectedProfitVnd, "39000");
  assert.equal(result.projectedMarginBps, 7222);
  assert.equal(result.breakEvenGmvVnd, "333334");
  assert.equal(result.requiredGmvForTargetVnd, "777778");
  assert.equal(result.requiredOrdersForTarget, 2);
});

test("computeOwnerScenario handles zero take rate and full contraction without dividing by zero", () => {
  const zeroRate = computeOwnerScenario({
    currentGmvVnd: "1000000",
    takeRateBps: 0,
    marketingSpendVnd: "9000",
    referralCostVnd: "6000",
    growthPct: 10,
    targetProfitVnd: "0",
    avgOrderValueVnd: "500000",
  });
  assert.equal(zeroRate.projectedCommissionVnd, "0");
  assert.equal(zeroRate.projectedProfitVnd, "-15000");
  assert.equal(zeroRate.projectedMarginBps, 0);
  assert.equal(zeroRate.breakEvenGmvVnd, null);
  assert.equal(zeroRate.requiredGmvForTargetVnd, null);
  assert.equal(zeroRate.requiredOrdersForTarget, null);

  const contracted = computeOwnerScenario({
    currentGmvVnd: "1000000",
    takeRateBps: 500,
    marketingSpendVnd: "0",
    referralCostVnd: "0",
    growthPct: -100,
    targetProfitVnd: "0",
    avgOrderValueVnd: "0",
  });
  assert.equal(contracted.projectedGmvVnd, "0");
  assert.equal(contracted.projectedProfitVnd, "0");
  assert.equal(contracted.requiredOrdersForTarget, null);
});

test("owner alert copy covers every code in Vietnamese with formatted numbers", () => {
  const alerts = [
    { code: "NEGATIVE_OPERATING_PROFIT", severity: "critical", valueVnd: "-21000" },
    { code: "MARKETING_OVER_BUDGET", severity: "warning", count: 2, valueVnd: "5000" },
    { code: "REFUND_BACKLOG", severity: "warning", count: 3, valueVnd: "25000", ageHours: 72 },
    { code: "PAYOUT_BACKLOG", severity: "warning", count: 1, valueVnd: "40000", ageHours: 200 },
    { code: "HIGH_REFUND_RATE", severity: "warning", valueBps: 833 },
    { code: "HIGH_DISCOUNT_BURDEN", severity: "warning", valueBps: 1000 },
    { code: "HIGH_CANCEL_RATE", severity: "warning", valueBps: 2500 },
    { code: "DEALER_CONCENTRATION", severity: "warning", valueBps: 7000 },
    { code: "MARKETING_EFFICIENCY_LOW", severity: "info", valueBps: 5500 },
  ];
  for (const alert of alerts) {
    const copy = ownerAlertCopy(alert);
    assert.ok(copy.title.length > 0, alert.code);
    assert.ok(copy.detail.length > 0, alert.code);
  }
  assert.match(ownerAlertCopy(alerts[4]).detail, /8,33%/);
  assert.equal(ownerChannelLabel("email"), "Thư điện tử");
  assert.equal(ownerChannelLabel("NEW"), "NEW");
});
