import assert from "node:assert/strict";
import test from "node:test";
import { calculateFinance, calculateQuote } from "./index.js";

test("quote clamps discount and sums fees", () => {
  const q = calculateQuote({ basePrice: 100n, colorSurcharge: 10n, optionsTotal: 5n, discount: 999n, registrationFee: 10n, plateFee: 1n, otherFees: 2n });
  assert.equal(q.vehicleBeforeDiscount, 115n);
  assert.equal(q.discount, 115n);
  assert.equal(q.vehicleAfterDiscount, 0n);
  assert.equal(q.onRoadTotal, 13n);
});

test("finance zero interest divides principal", () => {
  const f = calculateFinance({ principal: 100_000n, annualRateBps: 0, termMonths: 4, method: "EQUAL_PAYMENT" });
  assert.equal(f.totalInterest, 0n);
  assert.equal(f.totalPayment, 100_000n);
  assert.equal(f.schedule.at(-1)?.balanceAfter, 0n);
});

test("finance rejects invalid term", () => {
  assert.throws(() => calculateFinance({ principal: 1n, annualRateBps: 500, termMonths: 0, method: "EQUAL_PRINCIPAL" }));
});

test("finance equal principal rounds final month", () => {
  const f = calculateFinance({ principal: 100_003n, annualRateBps: 1200, termMonths: 3, method: "EQUAL_PRINCIPAL" });
  assert.equal(f.schedule.at(-1)?.balanceAfter, 0n);
  assert.equal(f.schedule.reduce((s, r) => s + r.principal, 0n), 100_003n);
});

test("finance schedule sums back to principal exactly across the input table", () => {
  const principals = [10_000_000n, 999_999_999n, 1_000_000_000_000n];
  const rates = [0, 750, 1200, 20000, 50000];
  const terms = [1, 12, 36, 89, 120];
  const methods = ["EQUAL_PAYMENT", "EQUAL_PRINCIPAL"] as const;
  for (const principal of principals) {
    for (const annualRateBps of rates) {
      for (const termMonths of terms) {
        for (const method of methods) {
          const f = calculateFinance({ principal, annualRateBps, termMonths, method });
          const sumPrincipal = f.schedule.reduce((s, r) => s + r.principal, 0n);
          const sumInterest = f.schedule.reduce((s, r) => s + r.interest, 0n);
          const label = `P=${principal} bps=${annualRateBps} n=${termMonths} ${method}`;
          assert.equal(sumPrincipal, principal, `sum(principalParts) must equal principal exactly: ${label}`);
          assert.equal(f.totalInterest, sumInterest, `totalInterest must equal sum of schedule interest: ${label}`);
          assert.equal(f.totalPayment, principal + sumInterest, `totalPayment must equal principal + sum(interest): ${label}`);
          assert.equal(f.schedule.at(-1)?.balanceAfter, 0n, `final balance must be zero: ${label}`);
          for (const row of f.schedule) {
            assert.equal(row.payment, row.interest + row.principal, `payment must be interest + principal: ${label} month ${row.month}`);
            assert.ok(row.balanceAfter >= 0n, `balance must never go negative: ${label} month ${row.month}`);
          }
        }
      }
    }
  }
});

test("finance interest rounds half up in integer arithmetic", () => {
  // 10_020_000 * 3 / 120_000 = 250.5 exactly -> round half up to 251, never banker's/float rounding.
  const f = calculateFinance({ principal: 10_020_000n, annualRateBps: 3, termMonths: 12, method: "EQUAL_PRINCIPAL" });
  assert.equal(f.schedule[0]?.interest, 251n);
  // 10_000_000 * 755 / 120_000 = 62_916.666... -> 62_917.
  const g = calculateFinance({ principal: 10_000_000n, annualRateBps: 755, termMonths: 12, method: "EQUAL_PRINCIPAL" });
  assert.equal(g.schedule[0]?.interest, 62_917n);
});

test("finance equal payment annuity matches exact rational value", () => {
  // P = 10_000_000, bps = 1200 (monthly r = 1%), n = 12.
  // exact payment = P * r / (1 - (1+r)^-12); r = 0.01 -> 888_487.88... rounds half up once.
  const f = calculateFinance({ principal: 10_000_000n, annualRateBps: 1200, termMonths: 12, method: "EQUAL_PAYMENT" });
  assert.equal(f.monthlyPayment, 888_488n);
  assert.equal(f.schedule.reduce((s, r) => s + r.principal, 0n), 10_000_000n);
});

test("finance rejects non-integer rate", () => {
  assert.throws(() => calculateFinance({ principal: 10_000_000n, annualRateBps: 750.5, termMonths: 12, method: "EQUAL_PAYMENT" }));
});
