import { test } from "node:test";
import assert from "node:assert/strict";
import { readCost, annualDistance, costLink, DEFAULTS } from "./cost-preview.ts";
import { computeTco } from "./finance-analysis.ts";

test("energy only uses shared calculation", () => {
  const { gas, ev } = computeTco({
    ...DEFAULTS,
    evPriceVnd: 0n,
    gasPriceVnd: 0n,
    annualKm: 10_000,
    years: 1,
  });
  assert.equal(ev.energyVnd, 4_500_000n);
  assert.equal(gas.energyVnd, 17_500_000n);
  assert.equal(gas.energyVnd - ev.energyVnd, 13_000_000n);
  assert.equal(annualDistance(40, true), 14_600);
  for (const x of [-1, Infinity, 0, NaN, 1001]) assert.throws(() => annualDistance(x, true));
});

test("daily distances accept decimals and convert once to whole annual km", () => {
  assert.equal(annualDistance(10_000, false), 10_000);
  assert.equal(annualDistance(40, true), 14_600);
  assert.equal(annualDistance(40.5, true), 14_783);
  assert.equal(annualDistance(54.79, true), 19_998);
  assert.equal(annualDistance(365, true), 133_225);
  assert.throws(() => annualDistance(1001, true));
  assert.throws(() => annualDistance(365001, false));
});

test("share allowlist and numeric bounds", () => {
  const input = readCost("v=1&ev=12.34&km=-1&gas=1.123&gasPrice=1e29");
  assert.equal(input.ev, 12.34);
  assert.equal(input.annualKm, 20_000);
  assert.equal(input.gas, 7);
  assert.equal(input.gasPrice, 620_000_000);

  const href = costLink("lv-5-suv", "trim-1", { ...input, loan: 1, token: "private", evPrice: 999_000_000 });
  assert.doesNotMatch(href, /loan|token|private|evPrice/);
  assert.match(href, /gasPrice=620000000/);
  assert.deepEqual(readCost(new URL(href, "https://example.test").search), input);
});

test("malformed, missing-version and hostile share inputs fall back to defaults", () => {
  const defaults = readCost("");
  for (const query of [
    "km=30000",
    "v=2&km=30000",
    "v=1&km=0&years=-2&ev=1.123&gas=NaN&electricity=1e9&petrol=Infinity&gasPrice=1e30",
    "v=1&km=12.5&ev=12.345&model=%3Cscript%3E",
  ]) {
    assert.deepEqual(readCost(query), defaults, query);
  }
});

test("costLink drops invalid identifiers instead of emitting broken or hostile links", () => {
  const input = readCost("v=1&ev=12");
  const href = costLink("../bad slug", "<script>", input);
  assert.equal(new URL(href, "https://example.test").searchParams.has("model"), false);
  assert.equal(new URL(href, "https://example.test").searchParams.has("trimId"), false);
  assert.match(href, /#cost$/);
});
