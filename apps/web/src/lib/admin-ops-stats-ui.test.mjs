import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  CHART_COLORS,
  chartColor,
  formatPercentVi,
  hasChartSignal,
  safePercent,
  seriesHasSignal,
  stackSegments,
  sumChartNumbers,
  toChartNumber,
  truncateLabel,
} = await import("../components/admin/AdminStatChartCore.ts");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const inventorySource = read("../app/admin/inventory/page.tsx");
const scorecardSource = read("../app/admin/dealer-scorecard/page.tsx");
const testDriveSource = read("../app/admin/test-drives/page.tsx");
const serviceSource = read("../app/admin/service/page.tsx");
const strategySource = read("../app/admin/sales-strategy/page.tsx");

const pages = {
  inventory: inventorySource,
  scorecard: scorecardSource,
  testDrives: testDriveSource,
  service: serviceSource,
  strategy: strategySource,
};

test("ops chart data helpers stay finite and honest with BigInt VND strings and zero-filled API responses", () => {
  assert.equal(toChartNumber("9007199254740993"), 9007199254740992);
  assert.equal(toChartNumber("1250000000"), 1_250_000_000);
  assert.equal(toChartNumber(null), 0);
  assert.equal(safePercent(12, 48, 1), 25);
  assert.equal(safePercent(1, 0, 1), null);
  assert.equal(formatPercentVi(safePercent(1, 3, 1)), "33,3%");
  assert.equal(formatPercentVi(safePercent(1, 0)), "—");
  assert.equal(sumChartNumbers([1, Number.NaN, 2, null, 3]), 6);
  assert.equal(hasChartSignal([0, 0, 0]), false);
  assert.equal(hasChartSignal([0, 2, 0]), true);
  assert.equal(truncateLabel("Đại lý Nguyễn Văn A", 10), "Đại lý Ng…");
  assert.equal(chartColor(0), CHART_COLORS.blue);
});

test("dealer component score stacking and conversion rate series keep negatives out and total correctly", () => {
  const series = [
    { label: "Doanh số (GMV)", color: CHART_COLORS.blue, values: [32, 40] },
    { label: "Sức khỏe đơn", color: CHART_COLORS.green, values: [12, 15] },
    { label: "Tồn kho", color: CHART_COLORS.purple, values: [9, -1] },
  ];
  const dealerA = stackSegments(series, 0);
  assert.equal(dealerA[0].start, 0);
  assert.equal(dealerA[0].end, 32);
  assert.equal(dealerA[1].start, 32);
  assert.equal(dealerA[2].end, 53);
  const dealerB = stackSegments(series, 1);
  assert.equal(dealerB[2].value, 0);
  assert.equal(dealerB[1].end, 55);
  assert.equal(seriesHasSignal([{ label: "Tỷ lệ", color: CHART_COLORS.blue, values: [0, 0] }]), false);
  assert.equal(seriesHasSignal([{ label: "Tỷ lệ", color: CHART_COLORS.blue, values: [0, 1250] }]), true);
});

test("all five admin ops pages reuse AdminStatCharts/AI panel with tailored context and no duplicated assistant fetch", () => {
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
    assert.match(source, /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/, `${name} wires tailored AI panel`);
    assert.match(source, /const aiContext =/, `${name} builds AI context`);
    assert.match(source, /const aiContextNote =/, `${name} builds AI context note`);
    assert.match(source, /const aiPrompts = \[/, `${name} builds tailored AI prompts`);
    assert.doesNotMatch(source, /\/admin\/assistant\/(?:consult|snapshot)/, `${name} does not duplicate assistant fetch`);
    assert.doesNotMatch(source, /Math\.random/, `${name} has no random chart data`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${name} renders plain text only`);
    assert.doesNotMatch(source, /window\.(?:alert|confirm|prompt)\(/, `${name} has no native dialogs`);
    assert.doesNotMatch(source, /from\s+["'](?:recharts|chart\.js|d3|victory|@nivo|apexcharts|highcharts|plotly)/i, `${name} uses built-in chart components only`);
  }
});

test("inventory page keeps filters/tables/release action and adds aging, value, status and alert visuals", () => {
  assert.match(inventorySource, /\/admin\/inventory\/health\?\$\{params\.toString\(\)\}/);
  assert.match(inventorySource, /\/admin\/inventory\/release-expired/);
  assert.match(inventorySource, /method: "POST"/);
  assert.match(inventorySource, /<Popconfirm[\s\S]*?onConfirm=\{\(\) => releaseExpired\(\)\}/);
  assert.match(inventorySource, /aria-label="Lọc theo đại lý"/);
  assert.match(inventorySource, /aria-label="Ngưỡng tồn lâu \(ngày\)"/);
  assert.match(inventorySource, /title="Xe tồn lâu nhất"/);
  assert.match(inventorySource, /title="Giữ chỗ đang mở"/);
  assert.match(inventorySource, /<Table<AgingUnit>/);
  assert.match(inventorySource, /<Table<HeldReservation>/);
  assert.match(inventorySource, /<Table<DealerHealth>/);
  assert.match(inventorySource, /<Table<ModelHealth>/);
  for (const component of ["KpiCard", "DonutChart", "GroupedBarChart", "RankingBar"]) {
    assert.match(inventorySource, new RegExp(`\\b${component}\\b`), `${component} used on inventory`);
  }
  assert.match(inventorySource, /Cơ cấu số xe theo nhóm tuổi/);
  assert.match(inventorySource, /Số xe trong kho theo nhóm tuổi/);
  assert.match(inventorySource, /Giá trị tồn theo nhóm tuổi/);
  assert.match(inventorySource, /Xếp hạng đại lý theo giá trị tồn kho/);
  assert.match(inventorySource, /Xếp hạng dòng xe theo giá trị tồn kho/);
  assert.match(inventorySource, /Cơ cấu trạng thái xe/);
  assert.match(inventorySource, /Phân bố cảnh báo tồn kho theo mức độ/);
  assert.match(inventorySource, /Tồn kho tồn lâu ≥ \$\{staleThreshold\} ngày/);
});

test("dealer scorecard keeps filters/CSV/ranked expandable table and adds score component, band and alert visuals", () => {
  assert.match(scorecardSource, /\/admin\/dealer-scorecard\?\$\{filterParams\(values\)\.toString\(\)\}/);
  assert.match(scorecardSource, /\/admin\/reports\/dealer-scorecard\.csv\?\$\{filterParams\(applied\)\.toString\(\)\}/);
  assert.match(scorecardSource, /<CsvDownloadButton path=\{csvPath\} label="Tải CSV" \/>/);
  assert.match(scorecardSource, /<Form layout="vertical" className="flex flex-wrap gap-3" onFinish=\{applyFilters\}>/);
  assert.match(scorecardSource, /title="Bảng xếp hạng đại lý"/);
  assert.match(scorecardSource, /<Table<DealerScorecardDealer>/);
  assert.match(scorecardSource, /expandable=\{\{/);
  assert.match(scorecardSource, /expandedRowRender: \(row\) => <DealerDetail row=\{row\} definitions=\{scorecard\?\.definitions \?\? \{\}\} \/>/);
  assert.match(scorecardSource, /title="Công thức & định nghĩa"/);
  for (const component of ["KpiCard", "StackedBarChart", "DonutChart", "RankingBar"]) {
    assert.match(scorecardSource, new RegExp(`\\b${component}\\b`), `${component} used on scorecard`);
  }
  assert.match(scorecardSource, /Cấu trúc điểm thành phần theo đại lý/);
  assert.match(scorecardSource, /Phân bố hạng đại lý A\/B\/C\/D/);
  assert.match(scorecardSource, /Xếp hạng điểm tổng đại lý/);
  assert.match(scorecardSource, /Xếp hạng GMV đại lý/);
  assert.match(scorecardSource, /Cảnh báo đại lý theo loại/);
  assert.match(scorecardSource, /componentSeries/);
  assert.match(scorecardSource, /scoreRanking/);
  assert.match(scorecardSource, /bandDonut/);
  assert.match(scorecardSource, /alertRanking/);
});

test("test-drives page keeps filters/CSV/actions/pagination/agenda and adds funnel, conversion and slot visuals", () => {
  assert.match(testDriveSource, /\/admin\/test-drives\/overview\?\$\{params\.toString\(\)\}/);
  assert.match(testDriveSource, /\/admin\/test-drives\/bookings\?\$\{params\.toString\(\)\}/);
  assert.match(testDriveSource, /\/admin\/reports\/test-drive-performance\.csv\?\$\{csvParams\.toString\(\)\}/);
  assert.match(testDriveSource, /<CsvDownloadButton path=\{csvPath\} label="Xuất CSV" \/>/);
  assert.match(testDriveSource, /\/admin\/test-drives\/bookings\/\$\{row\.id\}\/\$\{action === "complete" \? "complete" : "no-show"\}/);
  assert.match(testDriveSource, /title="Đánh dấu lịch này đã hoàn tất\?"/);
  assert.match(testDriveSource, /title="Đánh dấu khách vắng mặt\?"/);
  assert.match(testDriveSource, /showSizeChanger: true/);
  assert.match(testDriveSource, /aria-label="Khoảng thời gian"/);
  assert.match(testDriveSource, /aria-label="Cửa sổ quy đổi đơn hàng"/);
  assert.match(testDriveSource, /aria-label="Lọc theo trạng thái"/);
  assert.match(testDriveSource, /title="Sắp tới 7 ngày"/);
  assert.match(testDriveSource, /title="Lịch lái thử"/);
  for (const component of ["KpiCard", "RankingBar", "DonutChart", "GroupedBarChart"]) {
    assert.match(testDriveSource, new RegExp(`\\b${component}\\b`), `${component} used on test drives`);
  }
  assert.match(testDriveSource, /title="Vắng mặt"/);
  assert.match(testDriveSource, /Phễu trạng thái lái thử/);
  assert.match(testDriveSource, /Cơ cấu trạng thái lái thử/);
  assert.match(testDriveSource, /Hiệu suất vận hành lái thử/);
  assert.match(testDriveSource, /Tỷ lệ chuyển đổi theo đại lý/);
  assert.match(testDriveSource, /Tỷ lệ chuyển đổi theo dòng xe/);
  assert.match(testDriveSource, /Lấp đầy khung giờ theo đại lý/);
  assert.match(testDriveSource, /Agenda lái thử sắp tới theo ngày/);
  assert.match(testDriveSource, /utilizationColor/);
});

test("service page keeps filters/bookings table/cancel modal/actions and adds status, type, model, dealer and slot visuals", () => {
  assert.match(serviceSource, /\/admin\/service\/overview\?\$\{params\.toString\(\)\}/);
  assert.match(serviceSource, /\/admin\/service\/bookings\?\$\{params\.toString\(\)\}/);
  assert.match(serviceSource, /\/admin\/service-bookings\/\$\{row\.id\}\/\$\{action\}/);
  assert.match(serviceSource, /\/admin\/service-bookings\/\$\{row\.id\}\/cancel/);
  assert.match(serviceSource, /<Modal[\s\S]*?title=\{cancelRow \? `Huỷ lịch bảo dưỡng · \$\{cancelRow\.vehiclePlate\}` : "Huỷ lịch bảo dưỡng"\}/);
  assert.match(serviceSource, /okButtonProps=\{\{ danger: true, disabled: cancelReason\.trim\(\)\.length < 3 \}\}/);
  assert.match(serviceSource, /aria-label="Lọc theo đại lý"/);
  assert.match(serviceSource, /aria-label="Lọc theo trạng thái"/);
  assert.match(serviceSource, /showSizeChanger: true/);
  assert.match(serviceSource, /title="Lịch quá hạn"/);
  assert.match(serviceSource, /title="Sắp tới 7 ngày"/);
  assert.match(serviceSource, /title="Lịch hẹn"/);
  for (const component of ["KpiCard", "DonutChart", "RankingBar", "StackedBarChart"]) {
    assert.match(serviceSource, new RegExp(`\\b${component}\\b`), `${component} used on service`);
  }
  assert.match(serviceSource, /Cơ cấu trạng thái lịch bảo dưỡng/);
  assert.match(serviceSource, /Cơ cấu loại dịch vụ hậu mãi/);
  assert.match(serviceSource, /Cơ cấu trạng thái lịch hẹn theo đại lý/);
  assert.match(serviceSource, /Khối lượng lịch hẹn theo đại lý/);
  assert.match(serviceSource, /Tỷ lệ hoàn tất lịch hẹn theo đại lý/);
  assert.match(serviceSource, /Khối lượng lịch hẹn theo dòng xe/);
  assert.match(serviceSource, /Tỷ lệ lấp đầy khung giờ hậu mãi theo đại lý/);
});

test("sales strategy page keeps AI brief/actions/recommendations/table and adds review, sentiment, trend, stock and sales visuals", () => {
  assert.match(strategySource, /\/admin\/sales-strategy\?days=\$\{days\}/);
  assert.match(strategySource, /\/admin\/sales-strategy\/ai-brief/);
  assert.match(strategySource, /title="Phân tích AI"/);
  assert.match(strategySource, /Phân tích sâu bằng AI/);
  assert.match(strategySource, /title="Khuyến nghị chiến lược"/);
  assert.match(strategySource, /title="Thống kê theo mẫu xe"/);
  assert.match(strategySource, /title="Chủ đề khách hàng nhắc tới"/);
  assert.match(strategySource, /safeInternalHref\(action\.href\)/);
  assert.equal((strategySource.match(/<TableEmpty/g) ?? []).length, 4);
  assert.match(strategySource, /pagination=\{false\}/);
  for (const component of ["KpiCard", "RankingBar", "DonutChart", "StackedBarChart", "GroupedBarChart"]) {
    assert.match(strategySource, new RegExp(`\\b${component}\\b`), `${component} used on sales strategy`);
  }
  assert.match(strategySource, /Phân bố đánh giá theo số sao/);
  assert.match(strategySource, /Cơ cấu cảm xúc đánh giá khách hàng/);
  assert.match(strategySource, /Cảm xúc theo chủ đề khách hàng/);
  assert.match(strategySource, /Xu hướng đánh giá 90 ngày theo mẫu xe/);
  assert.match(strategySource, /Xếp hạng doanh thu theo mẫu xe/);
  assert.match(strategySource, /Tồn kho & phân bổ theo mẫu xe/);
  assert.match(strategySource, /Xếp hạng tồn kho theo mẫu xe/);
  assert.match(strategySource, /function reviewTrendPct\(recent: number \| null \| undefined, previous: number \| null \| undefined\): number \| null/);
  assert.match(strategySource, /function toPercentPoints\(value: number \| null \| undefined\): number/);
  // Only the real previous/current 90-day counts feed the sparkline; it is omitted when both are zero.
  assert.match(strategySource, /sparklineValues=\{[\s\S]*?previous90dCount \?\? 0, report\.summary\?\.reviews\?\.recent90dCount \?\? 0[\s\S]*?\}/);
  assert.match(strategySource, /sparkColor=\{CHART_COLORS\.blue\}/);
});
