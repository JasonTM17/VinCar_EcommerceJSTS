import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  CHART_COLORS,
  axisTicks,
  bucketLabel,
  chartColor,
  formatCompactNumber,
  formatPercentVi,
  hasChartSignal,
  safePercent,
  seriesDomain,
  seriesHasSignal,
  toChartNumber,
} = await import("../components/admin/AdminStatChartCore.ts");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const customersSource = read("../app/admin/customers/page.tsx");
const promotionSource = read("../app/admin/promotion-analytics/page.tsx");
const pacingSource = read("../app/admin/marketing-pacing/page.tsx");
const reviewsSource = read("../app/admin/reviews/page.tsx");
const pages = [
  ["customers", customersSource],
  ["promotion-analytics", promotionSource],
  ["marketing-pacing", pacingSource],
  ["reviews", reviewsSource],
];

test("pure chart helpers handle negative/zero/missing values used by secondary stats", () => {
  assert.equal(toChartNumber("1250000"), 1250000);
  assert.equal(toChartNumber("-2000"), -2000);
  assert.equal(toChartNumber("not-a-number"), 0);
  assert.equal(toChartNumber(null), 0);
  assert.equal(toChartNumber(undefined), 0);
  assert.equal(hasChartSignal([0, 0, 0]), false);
  assert.equal(hasChartSignal([0, 100]), true);
  assert.equal(seriesHasSignal([{ label: "A", color: "#fff", values: [0, 0] }]), false);
  assert.equal(seriesHasSignal([{ label: "A", color: "#fff", values: [0, -2] }]), true);
  assert.equal(safePercent(3, 4, 1), 75);
  assert.equal(safePercent(0, 0, 1), null);
  assert.equal(formatPercentVi(12.345, 1), "12,3%");
  assert.equal(formatPercentVi(null), "—");
  assert.equal(formatCompactNumber(1500), "1,5 nghìn");
  assert.equal(bucketLabel("2026-12-31"), "31/12");
  assert.equal(chartColor(0), CHART_COLORS.blue);
  assert.deepEqual(seriesDomain([{ label: "A", color: "#fff", values: [] }]), { min: 0, max: 1 });
  assert.deepEqual(seriesDomain([{ label: "A", color: "#fff", values: [10, 20] }]), { min: 0, max: 20 });
  const ticks = axisTicks(0, 100, 4);
  assert.equal(ticks.length, 5);
  assert.ok(ticks.every((value) => Number.isFinite(value)));
});

test("all secondary admin pages reuse AdminStatCharts, one ADMIN AI panel and honest 30-day note", async () => {
  const charts = read("../components/admin/AdminStatCharts.tsx");
  assert.match(charts, /export function KpiCard\b/);
  assert.match(charts, /export function DonutChart\b/);
  assert.match(charts, /export function RankingBar\b/);
  assert.match(charts, /export function Heatmap\b/);
  assert.match(charts, /role="img"/);
  assert.match(charts, /<div className="sr-only">\s*<table>/);
  assert.match(charts, /min-h-11/);

  for (const [name, source] of pages) {
    assert.match(
      source,
      /import \{[\s\S]*?\} from "@\/components\/admin\/AdminStatCharts";/,
      `${name} imports AdminStatCharts`,
    );
    assert.match(
      source,
      /import \{ AdminAiInsightPanel \} from "@\/components\/admin\/AdminAiInsightPanel";/,
      `${name} imports AdminAiInsightPanel`,
    );
    const panels = source.match(/<AdminAiInsightPanel\b/g) ?? [];
    assert.equal(panels.length, 1, `${name} renders exactly one AI panel`);
    assert.match(source, /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=/);
    assert.match(source, /contextNote=/);
    assert.match(source, /prompts=\{aiPrompts\}/);
    assert.match(source, /const aiContextNote =\s*\n?\s*"Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/);
    assert.match(source, /const aiPrompts = \[/);
    assert.doesNotMatch(source, /\/admin\/assistant\/(?:consult|snapshot)/, `${name} must not duplicate assistant fetch`);
    assert.doesNotMatch(source, /from\s+["'](?:recharts|chart\.js|d3|victory|@nivo|apexcharts|highcharts|plotly)/i);
    assert.doesNotMatch(source, /Math\.random/);
    assert.match(source, /Thử lại/);
    assert.match(source, /KpiCard\b/);
    assert.doesNotMatch(source, /CockpitKpiCard as KpiCard/);
    assert.match(source, /emptyTitle=/);
    assert.match(source, /emptyHint=/);
    assert.match(source, /aria-label=/);
    assert.doesNotMatch(source, /window\.(?:alert|confirm|prompt)\(/);
  }
});

test("customers page keeps filters/list/CSV while adding segment, cohort, top-spend and alert charts", () => {
  assert.match(customersSource, /\/admin\/customer-insights\?\$\{params\.toString\(\)\}/);
  assert.match(customersSource, /\/admin\/customer-insights\/customers\?\$\{params\.toString\(\)\}/);
  assert.match(customersSource, /\/admin\/reports\/customer-insights\.csv\?days=/);
  assert.match(customersSource, /CsvDownloadButton/);
  assert.match(customersSource, /const DAY_OPTIONS =/);
  assert.match(customersSource, /const MONTH_OPTIONS =/);
  assert.match(customersSource, /const SORT_OPTIONS =/);
  assert.match(customersSource, /pagination=\{\{/);
  assert.match(customersSource, /showSizeChanger: true/);
  assert.match(customersSource, /segmentOptions/);
  for (const component of ["DonutChart", "RankingBar", "Heatmap", "TrendLineChart", "KpiCard"]) {
    assert.match(customersSource, new RegExp(`\\b${component}\\b`), `customers ${component}`);
  }
  assert.match(customersSource, /formatBps\(segment\.revenueShareBps\)\} doanh thu/);
  assert.match(customersSource, /showShare/);
  assert.match(customersSource, /cohortHeatRows/);
  assert.match(customersSource, /cohortHeatValues/);
  assert.match(customersSource, /formatValue=\{\(value\) => formatPercentVi\(value, 1\)\}/);
  assert.match(customersSource, /customer\.maskedEmail/);
  assert.doesNotMatch(customersSource, /@autonova\.local/);
  assert.match(customersSource, /Phân bố cảnh báo theo mức độ/);
  assert.match(customersSource, /Khách hàng chi tiêu cao nhất/);
  assert.match(customersSource, /Cửa sổ: \$\{applied\.days\} ngày · cohort \$\{applied\.months\} tháng/);
  assert.match(customersSource, /Phân khúc RFM nào đang chiếm tỷ trọng doanh thu cao nhất\?/);
  assert.match(customersSource, /min-h-11/);
});

test("promotion analytics keeps window filters/CSV/tables while adding funnel, ranking, coupon and alert charts", () => {
  assert.match(promotionSource, /\/admin\/promotion-performance\?\$\{params\.toString\(\)\}/);
  assert.match(promotionSource, /\/admin\/reports\/promotion-performance\.csv\?from=/);
  assert.match(promotionSource, /CsvDownloadButton/);
  assert.match(promotionSource, /isValidRange\(draft\.from, draft\.to\)/);
  assert.match(promotionSource, /Input[\s\S]*?type="date"/);
  assert.match(promotionSource, /statusFilter/);
  for (const component of ["DonutChart", "RankingBar", "GroupedBarChart", "KpiCard"]) {
    assert.match(promotionSource, new RegExp(`\\b${component}\\b`), `promotion ${component}`);
  }
  assert.match(promotionSource, /Các bước phễu báo giá/);
  assert.match(promotionSource, /GMV theo khuyến mãi/);
  assert.match(promotionSource, /Giảm giá theo khuyến mãi/);
  assert.match(promotionSource, /Lượt đổi theo mã/);
  assert.match(promotionSource, /Cơ cấu lượt đổi/);
  assert.match(promotionSource, /Phân bố cảnh báo khuyến mãi theo mức độ/);
  assert.match(promotionSource, /couponBarSeries/);
  assert.match(promotionSource, /Mã khác/);
  assert.match(promotionSource, /Kỳ báo cáo: \$\{applied\.from\} → \$\{applied\.to\}/);
  assert.match(promotionSource, /Mã giảm giá nào đang lãng phí lượt đổi\?/);
  assert.match(promotionSource, /min-h-11/);
});

test("marketing pacing keeps asOf filter/CSV/tables while adding budget, overrun, status, ROAS, daily and suggestion charts", () => {
  assert.match(pacingSource, /\/admin\/marketing\/pacing\$\{query\}/);
  assert.match(pacingSource, /\/admin\/reports\/marketing-pacing\.csv\$\{appliedAt \? `\?at=/);
  assert.match(pacingSource, /CsvDownloadButton/);
  assert.match(pacingSource, /type="datetime-local"/);
  assert.match(pacingSource, /applyFilters/);
  assert.match(pacingSource, /suggestionColumns/);
  assert.match(pacingSource, /campaignColumns/);
  for (const component of ["DonutChart", "RankingBar", "GroupedBarChart", "TrendLineChart", "KpiCard"]) {
    assert.match(pacingSource, new RegExp(`\\b${component}\\b`), `pacing ${component}`);
  }
  assert.match(pacingSource, /Ngân sách vs chi tiêu theo chiến dịch/);
  assert.match(pacingSource, /Tiến độ chi ngân sách/);
  assert.match(pacingSource, /Dự báo vượt ngân sách theo chiến dịch/);
  assert.match(pacingSource, /Cơ cấu trạng thái nhịp ngân sách/);
  assert.match(pacingSource, /Xếp hạng ROAS theo chiến dịch/);
  assert.match(pacingSource, /Chi tiêu và giá trị chuyển đổi theo ngày/);
  assert.match(pacingSource, /Chuyển đổi theo ngày/);
  assert.match(pacingSource, /Trực quan điều chuyển/);
  assert.match(pacingSource, /Phân bố cảnh báo nhịp ngân sách theo mức độ/);
  assert.match(pacingSource, /sparklineValues=\{dailySpendValues\}/);
  assert.match(pacingSource, /showShare/);
  assert.match(pacingSource, /Mốc đánh giá: \$\{report \? shortDateTimeVi\(report\.asOf\) : "hiện tại"\}/);
  assert.match(pacingSource, /Đề xuất điều chuyển ngân sách nào nên thực hiện trước\?/);
  assert.match(pacingSource, /min-h-11/);
});

test("reviews page keeps moderation/reply flows and adds rating, sentiment, response coverage and trend visuals", () => {
  assert.match(reviewsSource, /function ReviewPsychologyCard\(\)/);
  assert.match(reviewsSource, /apiFetch<PsychologyReport>\("\/admin\/reviews\/psychology", \{ token: token\(\) \}\)/);
  assert.match(reviewsSource, /\/admin\/reviews\?\$\{params\.toString\(\)\}/);
  assert.match(reviewsSource, /if \(status\) params\.set\("status", status\);/);
  assert.match(reviewsSource, /STATUS_FILTER_OPTIONS/);
  assert.match(reviewsSource, /Segmented\b/);
  assert.match(reviewsSource, /showSizeChanger: false/);
  assert.match(reviewsSource, /onChange: \(next\) => setPage\(next\)/);
  assert.match(reviewsSource, /await apiFetch\(`\/admin\/reviews\/\$\{row\.id\}\/\$\{action\}`, \{/);
  assert.match(reviewsSource, /onConfirm=\{\(\) => void moderate\(row, "publish"\)\}/);
  assert.match(reviewsSource, /onConfirm=\{\(\) => void removeReply\(row\)\}/);
  assert.match(reviewsSource, /<ModalFormError message=\{replyModalError\} \/>/);
  assert.match(reviewsSource, /admin-review-reply-text/);
  for (const component of [
    "DonutChart",
    "GroupedBarChart",
    "StackedBarChart",
    "RankingBar",
    "TrendLineChart",
    "KpiCard",
    "ChartError",
  ]) {
    assert.match(reviewsSource, new RegExp(`\\b${component}\\b`), `reviews ${component}`);
  }
  assert.match(reviewsSource, /Phân bố điểm đánh giá/);
  assert.match(reviewsSource, /Cơ cấu điểm đánh giá/);
  assert.match(reviewsSource, /Sắc thái theo khía cạnh/);
  assert.match(reviewsSource, /Khía cạnh được nhắc nhiều/);
  assert.match(reviewsSource, /Độ phủ phản hồi/);
  assert.match(reviewsSource, /Trạng thái đánh giá trên trang hiện tại/);
  assert.match(reviewsSource, /Xu hướng đánh giá theo ngày tạo/);
  assert.match(reviewsSource, /API chưa cung cấp chuỗi thời gian toàn hệ thống/);
  assert.match(reviewsSource, /Chỉ tính trên \{formatCount\(rows\.length\)\} đánh giá đang hiển thị ở trang này/);
  assert.match(reviewsSource, /Bộ lọc: \$\{statusLabel\}/);
  assert.match(reviewsSource, /Khía cạnh nào được nhắc nhiều nhưng có nhiều phản hồi tiêu cực\?/);
  assert.match(reviewsSource, /min-h-11/);
});
