import assert from "node:assert/strict";
import test from "node:test";

const tradeInCredit = await import("./trade-in-credit.ts");

test("checkout trade-in eligibility mirrors accepted positive unconsumed server rows", () => {
  assert.deepEqual(
    tradeInCredit.eligibleTradeInCredits([
      { id: "yes", status: "ACCEPTED", offerVnd: "150000000", appliedOrderId: null },
      { id: "offered", status: "OFFERED", offerVnd: "150000000", appliedOrderId: null },
      { id: "consumed", status: "ACCEPTED", offerVnd: "150000000", appliedOrderId: "ord-1" },
      { id: "zero", status: "ACCEPTED", offerVnd: "0", appliedOrderId: null },
      { id: "fraction", status: "ACCEPTED", offerVnd: "150000000.5", appliedOrderId: null },
      { id: "missing", status: "ACCEPTED", offerVnd: null, appliedOrderId: null },
    ]).map((row) => row.id),
    ["yes"],
  );
});

test("checkout trade-in math is exact BigInt integer VND and equality reaches zero", () => {
  const huge = 9007199254740993n;
  const exact = tradeInCredit.applyTradeInCreditVnd(huge, huge);
  assert.equal(exact.exceedsOrder, false);
  assert.equal(exact.totalAfterCreditVnd, 0n);
  assert.equal(exact.depositVnd, 0n);

  const reduced = tradeInCredit.applyTradeInCreditVnd(758750000n, 150000000n);
  assert.equal(reduced.totalAfterCreditVnd, 608750000n);
  assert.equal(reduced.depositVnd, 60875000n);
});

test("checkout trade-in rejects excess locally by flag rather than capping", () => {
  const excess = tradeInCredit.applyTradeInCreditVnd(149999999n, 150000000n);
  assert.equal(excess.exceedsOrder, true);
  assert.equal(excess.totalAfterCreditVnd, null);
  assert.equal(excess.depositVnd, null);
});

test("checkout trade-in parser accepts only positive integer decimal VND", () => {
  assert.equal(tradeInCredit.positiveVndOrNull("9007199254740993"), 9007199254740993n);
  assert.equal(tradeInCredit.positiveVndOrNull("0"), null);
  assert.equal(tradeInCredit.positiveVndOrNull("-1"), null);
  assert.equal(tradeInCredit.positiveVndOrNull("1.5"), null);
  assert.equal(tradeInCredit.positiveVndOrNull(150000000), null);
});
