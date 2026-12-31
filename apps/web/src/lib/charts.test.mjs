import assert from "node:assert/strict";
import test from "node:test";

const {
  axisTicks,
  averageOf,
  compactCount,
  compactVnd,
  donutArcPath,
  donutFractions,
  formatDeltaPct,
  formatPctVi,
  labelIndexes,
  niceCeiling,
  normalizeSeries,
  percentOf,
  sumValues,
} = await import("./charts.ts");

test("compactVnd and compactCount use vi-VN units and fail closed on invalid input", () => {
  assert.equal(compactVnd(1_250_000_000), "1,25 tỷ");
  assert.equal(compactVnd(450_000_000), "450 triệu");
  assert.equal(compactVnd(999_000), "999.000");
  assert.equal(compactVnd(Number.NaN), "0");
  assert.equal(compactCount(2_500_000), "2,5 Tr");
  assert.equal(compactCount(15_000), "15 N");
  assert.equal(compactCount(1_234), "1.234");
});

test("niceCeiling rounds up to 1/2/2.5/5/10 steps and never returns 0", () => {
  assert.equal(niceCeiling(0), 1);
  assert.equal(niceCeiling(-5), 1);
  assert.equal(niceCeiling(1), 1);
  assert.equal(niceCeiling(1.1), 2);
  assert.equal(niceCeiling(2.2), 2.5);
  assert.equal(niceCeiling(4.9), 5);
  assert.equal(niceCeiling(6), 10);
  assert.equal(niceCeiling(123), 200);
});

test("labelIndexes stays evenly spaced, unique and includes first/last", () => {
  assert.deepEqual(labelIndexes(0), []);
  assert.deepEqual(labelIndexes(1, 8), [0]);
  assert.deepEqual(labelIndexes(3, 8), [0, 1, 2]);
  const labels = labelIndexes(24, 8);
  assert.equal(labels[0], 0);
  assert.equal(labels[labels.length - 1], 23);
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.length <= 8);
});

test("percentOf, averageOf and normalizeSeries report missing data as null/zero honestly", () => {
  assert.equal(percentOf(25, 100), 25);
  assert.equal(percentOf(1, 0), null);
  assert.equal(percentOf(1, Number.NaN), null);
  assert.equal(averageOf([]), null);
  assert.equal(averageOf([10, 20]), 15);
  assert.equal(averageOf([10, Number.NaN, 20]), 15);
  assert.deepEqual(normalizeSeries([1, null, "x", Infinity, 4]), [1, 0, 0, 0, 4]);
  assert.equal(sumValues([5, 6, 7]), 18);
});

test("donutFractions normalizes positives and returns empty for zero totals", () => {
  assert.deepEqual(donutFractions([1, 3]), [0.25, 0.75]);
  assert.deepEqual(donutFractions([0, 0]), []);
  assert.deepEqual(donutFractions([]), []);
  assert.deepEqual(donutFractions([-1, 2]), [0, 1]);
});

test("donutArcPath produces a bounded arc for nonzero slices and empty for zero sweep", () => {
  assert.equal(donutArcPath(90, 90, 80, 54, 0, 0), "");
  const arc = donutArcPath(90, 90, 80, 54, 0, 90);
  assert.ok(arc.startsWith("M "));
  assert.ok(arc.includes(" A 80 80 0 0 1 "));
  assert.ok(arc.endsWith("Z"));
});

test("formatPctVi/formatDeltaPct use vi-VN commas and dash for null", () => {
  assert.equal(formatPctVi(null), "—");
  assert.equal(formatPctVi(12.345), "12,35%");
  assert.equal(formatDeltaPct(null), "—");
  assert.equal(formatDeltaPct(0), "0%");
  assert.equal(formatDeltaPct(12.5), "+12,5%");
  assert.equal(formatDeltaPct(-3.2), "-3,2%");
});

test("axisTicks stays inside the requested domain and handles inverted zero range", () => {
  assert.deepEqual(axisTicks(0, 10, 3), [0, 5, 10]);
  assert.deepEqual(axisTicks(0, 0, 3), [0, 0.5, 1]);
  assert.deepEqual(axisTicks(0, 10, 0), []);
});
