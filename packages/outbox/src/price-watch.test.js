const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_GROWTH_SWEEP_MS,
  MAX_GROWTH_SWEEP_MS,
  MIN_GROWTH_SWEEP_MS,
  clampGrowthSweepMs,
  shouldAlert,
} = require("../dist/index.js");

test("growth sweep interval defaults and clamps to 60s..24h", () => {
  assert.equal(clampGrowthSweepMs(undefined), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs(""), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("abc"), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("0"), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("1000"), MIN_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs(String(MAX_GROWTH_SWEEP_MS * 2)), MAX_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("600000"), 600_000);
});

test("only new reductions, no catch-up after pause", () => {
  const prices = [600n, 580n, 580n, 590n, 570n];
  const start = new Date(100);
  assert.deepEqual(
    prices.slice(1).map((value, index) => shouldAlert(prices[index], value, start, start)),
    [true, false, false, true],
  );
  assert.equal(shouldAlert(5n, 3n, new Date(99), start), false);
  assert.equal(shouldAlert(5n, 0n, start, start), false);
  assert.equal(shouldAlert(5n, 6n, start, start), false);
});
