import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const {
  deriveSellerRatios,
  resolveAovSeries,
  resolveModelMix,
  resolveSellerRatios,
  toVndNumber,
} = await import("./seller-stats.ts");

const TOTALS = {
  orders: 4,
  gmvVnd: "1000000",
  netRevenueVnd: "950000",
  commissionVnd: "50000",
  discountAbsorbedVnd: "50000",
  avgOrderValueVnd: "250000",
  payoutPaidVnd: "475000",
  balanceVnd: "0",
};

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");

test("toVndNumber keeps valid money strings and zeroes malformed input", () => {
  assert.equal(toVndNumber("1234567"), 1234567);
  assert.equal(toVndNumber(""), 0);
  assert.equal(toVndNumber("abc"), 0);
  assert.equal(toVndNumber(null), 0);
  assert.equal(toVndNumber(Number.NaN), 0);
});

test("deriveSellerRatios computes every ratio and nulls zero bases", () => {
  const ratios = deriveSellerRatios(TOTALS, {
    all: 5,
    nonCancelled: 4,
    cancelled: 1,
    delivered: 3,
    depositPaid: 1,
    pendingDeposit: 0,
  });
  assert.equal(ratios.commissionPct, 5);
  assert.equal(ratios.discountBurdenPct, 5);
  assert.equal(ratios.netMarginPct, 95);
  assert.equal(ratios.payoutCoveragePct, 50);
  assert.equal(ratios.completionRatePct, 75);
  assert.equal(ratios.cancelRatePct, 20);

  const zero = deriveSellerRatios({
    ...TOTALS,
    orders: 0,
    gmvVnd: "0",
    netRevenueVnd: "0",
    commissionVnd: "0",
    discountAbsorbedVnd: "0",
    payoutPaidVnd: "0",
  });
  assert.deepEqual(zero, {
    commissionPct: null,
    discountBurdenPct: null,
    netMarginPct: null,
    payoutCoveragePct: null,
    completionRatePct: null,
    cancelRatePct: null,
  });
});

test("resolveSellerRatios prefers API ratios and falls back to totals", () => {
  const apiRatios = { ...deriveSellerRatios(TOTALS), netMarginPct: 91.5 };
  assert.equal(resolveSellerRatios({ totals: TOTALS, ratios: apiRatios }).netMarginPct, 91.5);
  assert.equal(resolveSellerRatios({ totals: TOTALS }).netMarginPct, 95);
});

test("resolveModelMix derives shares/AOV from topModels when the API field is absent", () => {
  const mix = resolveModelMix({
    totals: TOTALS,
    topModels: [
      { modelId: "m1", modelName: "Alpha", orders: 2, gmvVnd: "600000" },
      { modelId: "m2", modelName: "Beta", orders: 1, gmvVnd: "300000" },
    ],
  });
  assert.equal(mix.totalGmvVnd, "1000000");
  assert.equal(mix.topGmvVnd, "900000");
  assert.equal(mix.restGmvVnd, "100000");
  assert.equal(mix.restOrders, 1);
  assert.equal(mix.restSharePct, 10);
  assert.deepEqual(mix.models[0], {
    modelId: "m1",
    modelName: "Alpha",
    orders: 2,
    gmvVnd: "600000",
    sharePct: 60,
    avgOrderValueVnd: "300000",
  });

  const fromApi = { ...mix, restGmvVnd: "42" };
  assert.equal(resolveModelMix({ totals: TOTALS, topModels: [], modelMix: fromApi }).restGmvVnd, "42");
});

test("resolveAovSeries derives monthly average order value from the series when absent", () => {
  const rows = resolveAovSeries({
    series: [
      { month: "2025-05", orders: 0, gmvVnd: "0", netRevenueVnd: "0", commissionVnd: "0", discountVnd: "0", payoutsVnd: "0" },
      { month: "2025-06", orders: 3, gmvVnd: "60000", netRevenueVnd: "60000", commissionVnd: "0", discountVnd: "0", payoutsVnd: "0" },
    ],
  });
  assert.deepEqual(rows, [
    { month: "2025-05", avgOrderValueVnd: "0" },
    { month: "2025-06", avgOrderValueVnd: "20000" },
  ]);
});

test("seller stats page wires shared charts, analytics, CSV export and the monthly table", () => {
  const statsSrc = read("../app/seller/stats/page.tsx");
  for (const component of ["KpiCard", "LineAreaChart", "BarChart", "DonutChart", "HorizontalBarList"]) {
    assert.ok(statsSrc.includes(component), `stats page must use shared ${component}`);
  }
  assert.ok(statsSrc.includes("/selling/stats"), "still calls the dealer-scoped stats endpoint");
  assert.ok(statsSrc.includes("Xuất CSV"), "CSV export stays available");
  assert.ok(statsSrc.includes("lacviet-hieu-suat-"), "CSV filename contract unchanged");
  assert.ok(statsSrc.includes("Giá trị giao dịch") && statsSrc.includes("Doanh thu thuần"));
  assert.ok(statsSrc.includes("ordersByStatus") || statsSrc.includes("statusSlices"));
  assert.ok(statsSrc.includes("resolveSellerRatios"), "derives profit margin/burden percentages");
  assert.ok(statsSrc.includes("resolveAovSeries"), "renders avg order value trend");
  assert.ok(statsSrc.includes("modelMix") || statsSrc.includes("resolveModelMix"), "renders model contribution");
  assert.ok(statsSrc.includes("payouts"), "renders payouts received vs outstanding");
  assert.ok(statsSrc.includes("sticky") && statsSrc.includes("scroll="), "monthly table is sticky/scrollable");
  assert.ok(!statsSrc.includes("TrendChart"), "old page-local trend chart is replaced");
});

test("seller overview page uses shared KpiCard/LineAreaChart and keeps its routes", () => {
  const overviewSrc = read("../app/seller/page.tsx");
  assert.ok(overviewSrc.includes("KpiCard"));
  assert.ok(overviewSrc.includes("LineAreaChart"));
  assert.ok(overviewSrc.includes("HorizontalBarList"));
  assert.ok(overviewSrc.includes("DonutChart"));
  assert.ok(overviewSrc.includes("/selling/overview"));
  assert.ok(overviewSrc.includes("/selling/stats"));
  assert.ok(overviewSrc.includes("/selling/revenue"));
  assert.ok(overviewSrc.includes("/selling/test-drives"));
  assert.ok(overviewSrc.includes("RoleConsultGate"));
  assert.ok(!overviewSrc.includes("TrendChart"), "shared LineAreaChart replaces the finance TrendChart");
});

test("chart primitives stay dependency-free, accessible and reduced-motion safe", () => {
  const files = ["KpiCard", "LineAreaChart", "BarChart", "DonutChart", "Sparkline", "HorizontalBarList", "ChartLegend"];
  for (const file of files) {
    const src = read(`../components/charts/${file}.tsx`);
    assert.ok(src.includes('"use client"'), `${file} is a client component`);
    assert.ok(!src.includes("from \"recharts\"") && !src.includes("from \"chart.js\""), `${file} adds no chart dependency`);
  }
  const line = read("../components/charts/LineAreaChart.tsx");
  assert.ok(line.includes("sr-only"), "line chart exposes a screen-reader table");
  assert.ok(line.includes("aria-label") && line.includes("tabIndex={0}") && line.includes("onKeyDown"), "line chart is keyboard accessible");
  for (const file of ["LineAreaChart", "BarChart", "DonutChart"]) {
    const src = read(`../components/charts/${file}.tsx`);
    assert.ok(src.includes("ChartEmpty") && src.includes("aria-label"), `${file} handles empty data and has aria labels`);
  }
  const kpi = read("../components/charts/KpiCard.tsx");
  assert.ok(kpi.includes("motion-safe:animate-pulse"), "skeletons respect reduced motion");
  const css = read("../app/globals.css");
  assert.ok(css.includes("prefers-reduced-motion"), "global reduced-motion contract remains");
});
