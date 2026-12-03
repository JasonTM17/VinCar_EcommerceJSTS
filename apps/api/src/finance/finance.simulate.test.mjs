import assert from "node:assert/strict";
import test from "node:test";
import { calculateFinance } from "@autonova/pricing";
import { simulateFinance } from "./finance-simulate.ts";

test("simulate returns the pricing schedule payment for the same inputs", () => {
  const input = {
    principalVnd: "479000000",
    annualRateBps: 750,
    termMonths: 36,
    method: "EQUAL_PAYMENT",
  };
  const result = simulateFinance(input);
  const priced = calculateFinance({
    principal: BigInt(input.principalVnd),
    annualRateBps: input.annualRateBps,
    termMonths: input.termMonths,
    method: input.method,
  });

  assert.equal(result.monthlyPaymentVnd, priced.schedule[0].payment.toString());
  assert.match(result.monthlyPaymentVnd, /^\d+$/);
  assert.equal(result.totalInterestVnd, priced.totalInterest.toString());
  assert.equal(result.totalPaymentVnd, priced.totalPayment.toString());
});
