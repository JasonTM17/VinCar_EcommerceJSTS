import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  CHART_COLORS,
  CHART_PALETTE,
  axisTicks,
  bucketLabel,
  chartColor,
  formatCompactNumber,
  formatPercentVi,
  formatViNumber,
  hasChartSignal,
  hasFiniteValues,
  labelIndexesFor,
  niceCeiling,
  niceDomain,
  safePercent,
  scaleLinear,
  seriesDomain,
  seriesHasSignal,
  smoothPath,
  stackSegments,
  sumChartNumbers,
  toChartNumber,
  truncateLabel,
} = await import("../components/admin/AdminStatChartCore.ts");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const chartsSource = read("../components/admin/AdminStatCharts.tsx");
const analyticsSource = read("../app/admin/analytics/page.tsx");
const financeSource = read("../app/admin/finance/page.tsx");
const ownerSource = read("../app/admin/finance/owner/page.tsx");

test("chart value helpers convert API strings/numbers/bigint safely and never produce NaN", () => {
  assert.equal(toChartNumber(123), 123);
  assert.equal(toChartNumber("9007199254740993"), 9007199254740992); // finite geometry approximation
  assert.equal(toChartNumber(true), 0);
  assert.equal(toChartNumber("not-a-number"), 0);
  assert.equal(toChartNumber(""), 0);
  assert.equal(toChartNumber(null), 0);
  assert.equal(toChartNumber(Number.NaN), 0);
  assert.equal(toChartNumber("  250000 "), 250000);
  assert.equal(toChartNumber(1_250_000n), 1_250_000);
  assert.equal(sumChartNumbers([1, 2, Number.NaN, null, 4]), 7);
  assert.equal(hasFiniteValues([Number.NaN, null, 3]), true);
  assert.equal(hasFiniteValues([Number.NaN, null]), false);
});

test("Vietnamese number, compact number and percent formatters are deterministic", () => {
  assert.equal(formatViNumber(1234567), "1.234.567");
  assert.equal(formatViNumber(Number.NaN), "0");
  assert.equal(formatCompactNumber(0), "0");
  assert.equal(formatCompactNumber(1500), "1,5 nghìn");
  assert.equal(formatCompactNumber(1_500_000), "1,5 triệu");
  assert.equal(formatCompactNumber(-2_000_000_000), "-2 tỷ");
  assert.equal(formatPercentVi(12.345), "12,35%");
  assert.equal(formatPercentVi(null), "—");
  assert.equal(formatPercentVi(Number.NaN), "—");
  assert.equal(safePercent(1, 4, 1), 25);
  assert.equal(safePercent(1, 3, 2), 33.33);
  assert.equal(safePercent(1, 0), null);
  assert.equal(safePercent(1, -5), null);
  assert.equal(safePercent(Number.NaN, 5), null);
});

test("chart domains, ticks, labels and smoothing stay finite for empty, zero and negative data", () => {
  assert.equal(niceCeiling(0), 1);
  assert.equal(niceCeiling(-3), 1);
  assert.equal(niceCeiling(3.2), 5);
  assert.equal(niceCeiling(18), 20);
  assert.deepEqual(niceDomain(0, 0), { min: 0, max: 1 });
  assert.deepEqual(niceDomain(-12, 35), { min: -20, max: 50 });
  assert.deepEqual(niceDomain(0, 35), { min: 0, max: 50 });

  const ticks = axisTicks(0, 100, 4);
  assert.equal(ticks.length, 5);
  assert.equal(ticks[0], 0);
  assert.equal(ticks[ticks.length - 1], 100);
  assert.ok(ticks.every((value) => Number.isFinite(value)));
  for (let index = 1; index < ticks.length; index++) assert.ok(ticks[index] >= ticks[index - 1]);
  assert.deepEqual(axisTicks(7, 7, 4), [7]);

  assert.equal(scaleLinear(50, 0, 100, 0, 200), 100);
  assert.equal(scaleLinear(5, 5, 5, 10, 20), 10);
  assert.equal(scaleLinear(Number.NaN, 0, 100, 0, 200), 0);

  assert.equal(bucketLabel("2026-12-31"), "31/12");
  assert.equal(bucketLabel("2026-12"), "12/2026");
  assert.equal(bucketLabel("2026-12-31T10:20:30.000Z"), "31/12");
  assert.equal(bucketLabel("Q4/2026"), "Q4/2026");
  assert.equal(bucketLabel(""), "");

  assert.deepEqual(labelIndexesFor(5, 8), [0, 1, 2, 3, 4]);
  const indexes = labelIndexesFor(90, 8);
  assert.equal(indexes.length, 8);
  assert.equal(indexes[0], 0);
  assert.equal(indexes[indexes.length - 1], 89);
  assert.equal(new Set(indexes).size, indexes.length);
  assert.deepEqual(labelIndexesFor(0, 8), []);

  assert.equal(smoothPath([]), "");
  assert.equal(smoothPath([{ x: 1, y: 2 }]), "M 1 2");
  const path = smoothPath([
    { x: 0, y: 10 },
    { x: 20, y: 5 },
    { x: 40, y: 15 },
  ]);
  assert.match(path, /^M 0 10 C /);
  assert.doesNotMatch(path, /NaN/);

  assert.equal(truncateLabel("Short", 10), "Short");
  assert.equal(truncateLabel("A very long dealer name", 12), "A very long…");
});

test("signal and stacking helpers treat zero-filled responses as empty and keep negatives out of stacks", () => {
  assert.equal(hasChartSignal([0, 0, Number.NaN]), false);
  assert.equal(hasChartSignal([0, -1]), true);
  assert.equal(seriesHasSignal([{ label: "A", color: "#fff", values: [0, 0] }]), false);
  assert.equal(seriesHasSignal([{ label: "A", color: "#fff", values: [0, 2] }]), true);

  const series = [
    { label: "A", color: "#111", values: [2] },
    { label: "B", color: "#222", values: [3] },
    { label: "C", color: "#333", values: [-5] },
    { label: "D", color: "#444", values: [Number.NaN] },
  ];
  const segments = stackSegments(series, 0);
  assert.equal(segments.length, 4);
  assert.equal(segments[0].start, 0);
  assert.equal(segments[0].end, 2);
  assert.equal(segments[1].start, 2);
  assert.equal(segments[1].end, 5);
  assert.equal(segments[2].value, 0);
  assert.equal(segments[3].value, 0);

  assert.deepEqual(seriesDomain([{ label: "A", color: "#111", values: [] }]), { min: 0, max: 1 });
  assert.deepEqual(seriesDomain([{ label: "A", color: "#111", values: [10] }]), { min: 0, max: 10 });
  assert.equal(chartColor(0), CHART_COLORS.blue);
  assert.equal(chartColor(CHART_PALETTE.length), CHART_COLORS.blue);
  assert.equal(chartColor(-1), CHART_COLORS.blue);
});

test("AdminStatCharts exports the reusable accessible SVG chart set with no chart dependency", () => {
  for (const name of [
    "KpiCard",
    "Sparkline",
    "ChartLegend",
    "TrendLineChart",
    "AreaChart",
    "GroupedBarChart",
    "StackedBarChart",
    "DonutChart",
    "RankingBar",
    "Heatmap",
    "WaterfallChart",
    "ChartEmpty",
    "ChartLoading",
    "ChartError",
  ]) {
    assert.match(chartsSource, new RegExp(`export function ${name}\\b`), `${name} is exported`);
  }
  assert.match(chartsSource, /role="img"/);
  assert.match(chartsSource, /aria-label=/);
  assert.match(chartsSource, /<div className="sr-only">\s*<table>/);
  assert.match(chartsSource, /<caption>/);
  assert.match(chartsSource, /scope="col"/);
  assert.match(chartsSource, /scope="row"/);
  assert.match(chartsSource, /role="alert"/);
  assert.match(chartsSource, /role="status"/);
  assert.match(chartsSource, /aria-busy="true"/);
  assert.match(chartsSource, /min-h-11/);
  assert.match(chartsSource, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(chartsSource, /seriesHasSignal/);
  assert.match(chartsSource, /hasChartSignal/);
  assert.match(chartsSource, /emptyTitle/);
  assert.match(chartsSource, /onRetry/);
  assert.equal((chartsSource.match(/loading = false/g) ?? []).length >= 8, true);
  assert.doesNotMatch(chartsSource, /from\s+["'](?:recharts|chart\.js|d3|victory|@nivo|apexcharts|highcharts|plotly)/i);
  assert.doesNotMatch(chartsSource, /Math\.random/);
  assert.doesNotMatch(analyticsSource, /Math\.random/);
  assert.doesNotMatch(financeSource, /Math\.random/);
  assert.doesNotMatch(ownerSource, /Math\.random/);
});

test("analytics page keeps journey/experiments and cached endpoints while adding honest chart sections", () => {
  assert.match(analyticsSource, /import \{JourneyDashboard\} from "@\/components\/admin\/JourneyDashboard"/);
  assert.match(analyticsSource, /import \{ExperimentPanel\} from "@\/components\/admin\/ExperimentPanel"/);
  assert.ok(analyticsSource.indexOf("<JourneyDashboard/>") < analyticsSource.indexOf("<ExperimentPanel/>"));
  assert.match(analyticsSource, /apiFetch<Dashboard>\("\/admin\/analytics"/);
  assert.match(analyticsSource, /\/admin\/analytics\/series\?days=\$\{windowDays\}/);
  assert.match(analyticsSource, /\/admin\/analytics\/journey\?days=\$\{windowDays\}/);
  assert.match(analyticsSource, /flag\.key === "funnelDashboard" && flag\.enabled/);
  assert.match(analyticsSource, /\/admin\/analytics\/journey/);
  for (const component of ["TrendLineChart", "AreaChart", "GroupedBarChart", "StackedBarChart", "DonutChart", "RankingBar", "Heatmap", "KpiCard"]) {
    assert.match(analyticsSource, new RegExp(`\\b${component}\\b`), `${component} used`);
  }
  assert.match(analyticsSource, /seriesError \? \(\s*<ChartError/);
  assert.match(analyticsSource, /min-h-11/);
  assert.match(analyticsSource, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(analyticsSource, /Thử lại/);
  assert.match(analyticsSource, /API hiện chưa trả về phân rã tổng hợp riêng/);
});

test("finance page keeps filters/loaders/CSV/modal contracts and adds chart-backed stats", () => {
  assert.match(financeSource, /\/admin\/settlement\/revenue\?from=/);
  assert.match(financeSource, /\/admin\/settlement\/stats\?from=/);
  assert.match(financeSource, /\/admin\/finance\/insights\?from=/);
  assert.match(financeSource, /\/admin\/reports\/finance\.csv\?from=/);
  assert.match(financeSource, /\/admin\/reports\/finance-insights\.csv\?from=/);
  assert.match(financeSource, /const statsSeq = useRef\(0\);/);
  assert.match(financeSource, /clearSectionError\("stats"\)/);
  assert.match(financeSource, /setStats\(null\);/);
  assert.match(financeSource, /FinanceInsightsPanel/);
  assert.match(financeSource, /CsvDownloadButton/);
  for (const component of ["TrendLineChart", "GroupedBarChart", "DonutChart", "RankingBar", "ChartError"]) {
    assert.match(financeSource, new RegExp(`\\b${component}\\b`), `${component} used`);
  }
  assert.match(financeSource, /Xếp hạng đại lý/);
  assert.match(financeSource, /Cơ cấu kênh thanh toán/);
  assert.match(financeSource, /Cơ cấu trạng thái thanh toán/);
  assert.match(financeSource, /formatPercentVi/);
  const modals = financeSource.match(/<Modal\b/g)?.length ?? 0;
  const guarded = financeSource.match(/<ModalFormError/g)?.length ?? 0;
  assert.ok(modals >= 4);
  assert.equal(guarded, modals);
});

test("owner finance page keeps scenario/CSV while adding P&L, cash-flow, expense, concentration and alert charts", () => {
  assert.match(ownerSource, /\/admin\/finance\/owner\?\$\{params\.toString\(\)\}/);
  assert.match(ownerSource, /\/admin\/reports\/owner-finance\.csv\?from=/);
  assert.match(ownerSource, /computeOwnerScenario\(/);
  assert.match(ownerSource, /Kịch bản lợi nhuận & điểm hoà vốn/);
  assert.match(ownerSource, /CsvDownloadButton/);
  for (const component of ["WaterfallChart", "DonutChart", "RankingBar", "GroupedBarChart", "TrendLineChart"]) {
    assert.match(ownerSource, new RegExp(`\\b${component}\\b`), `${component} used`);
  }
  assert.match(ownerSource, /Từ doanh thu hoa hồng đến lợi nhuận vận hành/);
  assert.match(ownerSource, /Từ tiền cọc thu đến dòng tiền thuần/);
  assert.match(ownerSource, /Cơ cấu chi phí biến động/);
  assert.match(ownerSource, /Thị phần theo đại lý/);
  assert.match(ownerSource, /Phân bố cảnh báo theo mức độ/);
  assert.match(ownerSource, /min-h-11/);
  assert.match(ownerSource, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
});
