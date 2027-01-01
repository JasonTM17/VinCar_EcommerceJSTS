import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  CHART_COLORS,
  bucketLabel,
  chartColor,
  formatPercentVi,
  hasChartSignal,
  labelIndexesFor,
  safePercent,
  seriesHasSignal,
  toChartNumber,
  truncateLabel,
} = await import("../components/admin/AdminStatChartCore.ts");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const emailsSource = read("../app/admin/emails/page.tsx");
const auditSource = read("../app/admin/audit/page.tsx");
const opportunitiesSource = read("../app/admin/opportunities/page.tsx");
const chatLeadsSource = read("../app/admin/chat-leads/page.tsx");

const pages = {
  emails: emailsSource,
  audit: auditSource,
  opportunities: opportunitiesSource,
  chatLeads: chatLeadsSource,
};

test("pure chart helpers keep outbox, audit, opportunity and lead chart data honest", () => {
  // Outbox status donut: zero-filled summaries are treated as empty, never fake slices.
  assert.equal(hasChartSignal([0, 0, 0, 0]), false);
  assert.equal(hasChartSignal([0, 1, 0, 0]), true);
  assert.equal(safePercent(80, 100, 1), 80);
  assert.equal(safePercent(1, 0, 1), null);
  assert.equal(formatPercentVi(safePercent(3, 7, 1)), "42,9%");
  assert.equal(formatPercentVi(safePercent(0, 0, 1)), "—");

  // Email delivery/open/click series all-zero responses show the empty state.
  assert.equal(
    seriesHasSignal([
      { label: "Đã gửi", color: CHART_COLORS.blue, values: [0, 0] },
      { label: "Đã mở (duy nhất)", color: CHART_COLORS.green, values: [0, 0] },
    ]),
    false,
  );
  assert.equal(
    seriesHasSignal([
      { label: "Đã gửi", color: CHART_COLORS.blue, values: [10, 0] },
      { label: "Đã mở (duy nhất)", color: CHART_COLORS.green, values: [4, 0] },
    ]),
    true,
  );

  // Opportunity values arrive as BigInt-safe VND strings and convert to finite chart coordinates.
  assert.equal(toChartNumber("2500000000"), 2_500_000_000);
  assert.equal(toChartNumber("9007199254740993"), 9007199254740992);
  assert.equal(toChartNumber(null), 0);
  assert.equal(toChartNumber("not-a-number"), 0);

  // Audit day buckets and ranking labels stay compact for the SVG charts.
  assert.equal(bucketLabel("2026-12-31"), "31/12");
  const indexes = labelIndexesFor(25, 8);
  assert.ok(indexes.length <= 8);
  assert.equal(indexes[0], 0);
  assert.equal(indexes[indexes.length - 1], 24);
  const truncated = truncateLabel("Khuyến mãi dịp đặc biệt", 16);
  assert.equal(truncated.length, 16);
  assert.ok(truncated.endsWith("…"));
  assert.equal(chartColor(0), CHART_COLORS.blue);
  assert.equal(chartColor(-1), CHART_COLORS.blue);
});

test("all four ops pages reuse AdminStatCharts and one tailored AdminAiInsightPanel", () => {
  for (const [name, source] of Object.entries(pages)) {
    assert.match(
      source,
      /import \{ AdminAiInsightPanel \} from "@\/components\/admin\/AdminAiInsightPanel";/,
      `${name} imports AdminAiInsightPanel`,
    );
    assert.match(
      source,
      /import \{[\s\S]*?\} from "@\/components\/admin\/AdminStatCharts";/,
      `${name} imports AdminStatCharts`,
    );
    const panels = source.match(/<AdminAiInsightPanel\b/g) ?? [];
    assert.equal(panels.length, 1, `${name} renders exactly one AI panel`);
    assert.match(
      source,
      /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/,
      `${name} wires tailored AI panel`,
    );
    assert.match(source, /const aiContext =/, `${name} builds AI context`);
    assert.match(source, /const aiContextNote =/, `${name} builds AI context note`);
    assert.match(source, /const aiPrompts = \[/, `${name} builds tailored AI prompts`);
    assert.match(
      source,
      /Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/,
      `${name} states the AI snapshot window honestly`,
    );
    assert.doesNotMatch(source, /\/admin\/assistant\/(?:consult|snapshot)/, `${name} must not duplicate assistant fetch`);
    assert.doesNotMatch(source, /Math\.random/, `${name} has no random chart data`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${name} renders plain text only`);
    assert.doesNotMatch(source, /window\.(?:alert|confirm|prompt)\(/, `${name} has no native dialogs`);
    assert.doesNotMatch(
      source,
      /from\s+["'](?:recharts|chart\.js|d3|victory|@nivo|apexcharts|highcharts|plotly)/i,
      `${name} uses built-in chart components only`,
    );
    assert.doesNotMatch(source, /CockpitKpiCard as KpiCard/, `${name} uses AdminStatCharts KpiCard`);
    assert.match(source, /\bKpiCard\b/, `${name} renders KPI cards`);
    assert.match(source, /min-h-11/, `${name} keeps 44px touch targets`);
    assert.match(source, /focus-visible:ring-2/, `${name} keeps visible focus rings`);
    assert.match(source, /aria-label=/, `${name} keeps accessible labels`);
  }
});

test("emails page adds open/click and outbox visuals while preserving analytics, retry, preview and test-send flows", () => {
  assert.match(emailsSource, /\/admin\/emails\/analytics\?days=\$\{analyticsDays\}/);
  assert.match(emailsSource, /\/admin\/emails\/templates/);
  assert.match(emailsSource, /\/admin\/emails\/preview/);
  assert.match(emailsSource, /\/admin\/emails\/test-send/);
  assert.match(emailsSource, /\/admin\/emails\/outbox\?\$\{params\.toString\(\)\}/);
  assert.match(emailsSource, /\/admin\/emails\/outbox\/\$\{encodeURIComponent\(id\)\}\/retry/);
  assert.match(emailsSource, /\/admin\/emails\/outbox\/retry-failed/);
  assert.match(emailsSource, /aria-hidden=\{analyticsLoading\}/);
  assert.match(emailsSource, /<iframe[\s\S]*sandbox=""/);
  assert.match(emailsSource, /srcDoc=\{preview\.html\}/);
  assert.match(emailsSource, /EMAIL_PATTERN/);
  for (const component of ["KpiCard", "DonutChart", "GroupedBarChart", "RankingBar", "ChartError"]) {
    assert.match(emailsSource, new RegExp(`\\b${component}\\b`), `${component} used on emails`);
  }
  assert.match(emailsSource, /OUTBOX_STATUSES = \["PENDING", "PROCESSING", "PROCESSED", "FAILED"\] as const/);
  assert.match(emailsSource, /outboxStatusDonut/);
  assert.match(emailsSource, /sentByTypeDonut/);
  assert.match(emailsSource, /typePerformanceSeries/);
  assert.match(emailsSource, /openRateRanking/);
  assert.match(emailsSource, /clickRateRanking/);
  assert.match(emailsSource, /Theo loại email đang lọc · không phụ thuộc bộ lọc trạng thái/);
  assert.match(emailsSource, /Xóa bộ lọc/);
  assert.match(emailsSource, /aria-label=\{`Gửi lại sự kiện \$\{eventLabel\(row\.type\)\}`\}/);
  assert.match(emailsSource, /aria-live="polite"/);
});

test("audit page adds page-scoped and facet charts, honest labels, better filter/CSV UX and expandable detail", () => {
  assert.match(auditSource, /\/admin\/audit-logs\?\$\{params\.toString\(\)\}/);
  assert.match(auditSource, /\/admin\/audit-logs\/export\.csv/);
  assert.match(auditSource, /<CsvDownloadButton path=\{csvPath\} label="Tải CSV" \/>/);
  assert.match(auditSource, /ORDER_DELIVERED: "Bàn giao xe"/);
  assert.match(auditSource, /aria-label="Lọc theo hành động"/);
  assert.match(auditSource, /aria-label="Lọc theo đối tượng"/);
  assert.match(auditSource, /aria-label="Từ ngày"/);
  assert.match(auditSource, /aria-label="Đến ngày"/);
  assert.match(auditSource, /CSV tối đa 5\.000 dòng theo bộ lọc/);
  assert.match(auditSource, /Đang áp dụng: \{activeFilterSummary\}/);
  assert.match(auditSource, /meta\.total > 5000/);
  assert.match(auditSource, /expandable=\{\{/);
  assert.match(auditSource, /rowExpandable: \(row\) => row\.meta !== null && row\.meta !== undefined/);
  assert.match(auditSource, /expandedRowRender:/);
  assert.match(auditSource, /function formatMetaJson\(/);
  assert.match(auditSource, /function formatMetaValue\(/);
  for (const component of ["KpiCard", "DonutChart", "TrendLineChart", "RankingBar", "ChartError"]) {
    assert.match(auditSource, new RegExp(`\\b${component}\\b`), `${component} used on audit`);
  }
  assert.match(auditSource, /pageActionDonut/);
  assert.match(auditSource, /facetActionRanking/);
  assert.match(auditSource, /facetResourceRanking/);
  assert.match(auditSource, /Chỉ tính trên \{formatCount\(rows\.length\)\} sự kiện/);
  assert.match(auditSource, /API chưa cung cấp chuỗi thời gian toàn hệ thống/);
  assert.match(auditSource, /Facets theo từ khóa và khoảng ngày đang áp dụng/);
  assert.match(auditSource, /Cơ cấu hành động trên trang hiện tại/);
  assert.match(auditSource, /Sự kiện theo ngày \(trang hiện tại\)/);
});

test("opportunities page adds type, value, RFM and coupon-suggestion visuals while preserving offer modal", () => {
  assert.match(opportunitiesSource, /apiFetch<OpportunitiesResponse>\(`\/admin\/crm\/opportunities\?\$\{params\.toString\(\)\}`,/);
  assert.match(opportunitiesSource, /apiFetch<CouponsResponse>\("\/admin\/crm\/coupons",\s*\{\s*token: token\(\)\s*\}\)/);
  assert.match(opportunitiesSource, /\/admin\/crm\/opportunities\/\$\{encodeURIComponent\(target\.customerId\)\}\/offer/);
  assert.match(opportunitiesSource, /htmlFor="offer-coupon"/);
  assert.match(opportunitiesSource, /htmlFor="offer-message"/);
  assert.match(opportunitiesSource, /const NO_COUPON = "__NO_COUPON__";/);
  assert.match(opportunitiesSource, /aria-label="Lọc loại cơ hội"/);
  assert.match(opportunitiesSource, /aria-label="Khoảng thời gian \(ngày\)"/);
  assert.match(opportunitiesSource, /Gợi ý theo RFM:/);
  assert.equal((opportunitiesSource.match(/setCouponCode\(NO_COUPON\)/g) ?? []).length, 1);
  for (const title of ["Tổng cơ hội", "Báo giá sắp hết hạn", "Lái thử chưa chốt", "Khách quay lại", "Giá trị cơ hội", "Có mã gợi ý"]) {
    assert.ok(opportunitiesSource.includes(`title="${title}"`), `KPI card ${title}`);
  }
  for (const component of ["KpiCard", "DonutChart", "RankingBar"]) {
    assert.match(opportunitiesSource, new RegExp(`\\b${component}\\b`), `${component} used on opportunities`);
  }
  assert.match(opportunitiesSource, /sumVndStrings/);
  assert.match(opportunitiesSource, /toChartNumber/);
  assert.match(opportunitiesSource, /TYPE_COLORS/);
  assert.match(opportunitiesSource, /RFM_COLORS/);
  assert.match(opportunitiesSource, /typeDonut/);
  assert.match(opportunitiesSource, /typeValueRanking/);
  assert.match(opportunitiesSource, /rfmDonut/);
  assert.match(opportunitiesSource, /couponRanking/);
  assert.match(opportunitiesSource, /Tối đa 100 cơ hội ưu tiên nhất/);
  assert.match(opportunitiesSource, /Cơ cấu cơ hội theo loại/);
  assert.match(opportunitiesSource, /Phân khúc RFM của khách có cơ hội/);
  assert.match(opportunitiesSource, /Mã giảm giá được gợi ý nhiều nhất/);
});

test("chat-leads page adds funnel, status, model and dealer visuals while preserving search, update and notes flows", () => {
  assert.match(chatLeadsSource, /apiFetch<ChatLeadsResponse>\(`\/admin\/chat-leads\?\$\{params\.toString\(\)\}`, \{ token: token\(\) \}\)/);
  assert.match(chatLeadsSource, /apiFetch<ChatLeadRow>\(`\/admin\/chat-leads\/\$\{encodeURIComponent\(row\.id\)\}`, \{/);
  assert.match(chatLeadsSource, /apiFetch<ChatLeadRow>\(`\/admin\/chat-leads\/\$\{encodeURIComponent\(editRow\.id\)\}`, \{/);
  assert.match(chatLeadsSource, /onSubmit=\{applyFilters\}/);
  assert.match(chatLeadsSource, /aria-label="Tìm theo tên, số điện thoại hoặc email"/);
  assert.match(chatLeadsSource, /aria-label="Lọc theo trạng thái yêu cầu tư vấn"/);
  assert.match(chatLeadsSource, /aria-label="Ghi chú nội bộ"/);
  assert.match(chatLeadsSource, /aria-label="Showroom phụ trách"/);
  assert.match(chatLeadsSource, /href=\{telHref\(row\.phone\)\}/);
  assert.match(chatLeadsSource, /statusLabelVi\(value\)/);
  for (const title of ["Tổng yêu cầu", "Mới", "Đã liên hệ", "Đủ điều kiện", "Đã đóng"]) {
    assert.ok(chatLeadsSource.includes(`title="${title}"`), `KPI title ${title}`);
  }
  for (const field of ["summary.total", "summary.new", "summary.contacted", "summary.qualified", "summary.closed"]) {
    assert.ok(chatLeadsSource.includes(field), `KPI field ${field}`);
  }
  for (const component of ["KpiCard", "GroupedBarChart", "DonutChart", "RankingBar"]) {
    assert.match(chatLeadsSource, new RegExp(`\\b${component}\\b`), `${component} used on chat leads`);
  }
  assert.match(chatLeadsSource, /statusDonut/);
  assert.match(chatLeadsSource, /funnelBuckets/);
  assert.match(chatLeadsSource, /funnelSeries/);
  assert.match(chatLeadsSource, /modelRanking/);
  assert.match(chatLeadsSource, /dealerRanking/);
  assert.match(chatLeadsSource, /Phễu trạng thái lead tư vấn/);
  assert.match(chatLeadsSource, /Cơ cấu trạng thái lead tư vấn/);
  assert.match(chatLeadsSource, /Mẫu xe khách quan tâm \(trang hiện tại\)/);
  assert.match(chatLeadsSource, /Showroom phụ trách \(trang hiện tại\)/);
  assert.match(chatLeadsSource, /API chưa trả về thống kê mẫu/);
  assert.match(chatLeadsSource, /Chỉ tính trên \{formatCount\(rows\.length\)\} yêu cầu/);
});
