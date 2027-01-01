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
  toChartNumber,
} = await import("../components/admin/AdminStatChartCore.ts");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const loyaltySource = read("../app/admin/loyalty/page.tsx");
const referralsSource = read("../app/admin/referrals/page.tsx");
const waitlistSource = read("../app/admin/waitlist/page.tsx");
const marketingSource = read("../app/admin/marketing/page.tsx");

const pages = {
  loyalty: loyaltySource,
  referrals: referralsSource,
  waitlist: waitlistSource,
  marketing: marketingSource,
};

test("growth pages use finite chart math for BigInt VND strings, zero-filled statuses and safe rates", () => {
  assert.equal(toChartNumber("50000000"), 50_000_000);
  assert.equal(toChartNumber("9007199254740993"), 9007199254740992);
  assert.equal(toChartNumber("not-a-number"), 0);
  assert.equal(toChartNumber(null), 0);
  assert.equal(safePercent(3, 12, 1), 25);
  assert.equal(safePercent(0, 0, 1), null);
  assert.equal(formatPercentVi(safePercent(2, 3, 1)), "66,7%");
  assert.equal(formatPercentVi(null), "—");
  assert.equal(hasChartSignal([0, 0, 0, 0]), false);
  assert.equal(hasChartSignal([0, 0, 1, 0]), true);
  assert.equal(
    seriesHasSignal([
      { label: "Đủ điều kiện", color: CHART_COLORS.blue, values: [0, 0] },
      { label: "Đã thưởng", color: CHART_COLORS.green, values: [0, 2] },
    ]),
    true,
  );
  assert.equal(seriesHasSignal([{ label: "Phễu", color: CHART_COLORS.blue, values: [0, 0, 0] }]), false);
  assert.equal(chartColor(0), CHART_COLORS.blue);
  const stacked = stackSegments(
    [
      { label: "Chi tiêu", color: CHART_COLORS.amber, values: [10, 0] },
      { label: "Giá trị", color: CHART_COLORS.blue, values: [25, 0] },
    ],
    0,
  );
  assert.equal(stacked[0].start, 0);
  assert.equal(stacked[1].end, 35);
});

test("all four growth pages reuse AdminStatCharts with one tailored AI panel and no duplicate assistant fetch", () => {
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
    const panelMatches = source.match(/<AdminAiInsightPanel\b/g) ?? [];
    assert.equal(panelMatches.length, 1, `${name} renders exactly one AI panel`);
    assert.match(
      source,
      /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/,
      `${name} wires tailored AI panel`,
    );
    assert.match(source, /const aiContext =/, `${name} builds AI context`);
    assert.match(source, /const aiContextNote =/, `${name} builds AI context note`);
    assert.match(source, /const aiPrompts = \[/, `${name} builds tailored AI prompts`);
    assert.match(source, /Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/, `${name} states honest AI window note`);
    assert.match(source, /KpiCard\b/, `${name} uses shared KPI card`);
    assert.doesNotMatch(source, /CockpitKpiCard as KpiCard/, `${name} drops legacy cockpit KPI card`);
    assert.match(source, /emptyTitle=/, `${name} provides honest chart empty titles`);
    assert.match(source, /emptyHint=/, `${name} provides honest chart empty hints`);
    assert.match(source, /aria-label=/, `${name} has accessible labels`);
    assert.doesNotMatch(source, /\/admin\/assistant\/(?:consult|snapshot)/, `${name} does not duplicate assistant fetch`);
    assert.doesNotMatch(source, /Math\.random/, `${name} has no random chart data`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${name} renders plain text only`);
    assert.doesNotMatch(source, /window\.(?:alert|confirm|prompt)\(/, `${name} has no native dialogs`);
    assert.doesNotMatch(
      source,
      /from\s+["'](?:recharts|chart\.js|d3|victory|@nivo|apexcharts|highcharts|plotly)/i,
      `${name} uses built-in chart components only`,
    );
  }
});

test("loyalty page keeps filters/table/top referrers and adds tier, points and referral visuals with retention prompts", () => {
  assert.match(loyaltySource, /\/admin\/loyalty\?\$\{params\.toString\(\)\}/);
  assert.match(loyaltySource, /if \(appliedTier\) params\.set\("tier", appliedTier\);/);
  assert.match(loyaltySource, /if \(appliedQ\) params\.set\("q", appliedQ\);/);
  assert.match(loyaltySource, /aria-label="Tìm khách hàng theo tên hoặc email"/);
  assert.match(loyaltySource, /aria-label="Lọc theo hạng thành viên"/);
  assert.match(loyaltySource, /aria-label="Phân bố hạng thành viên"/);
  assert.match(loyaltySource, /<Table<LoyaltyRow>/);
  assert.match(loyaltySource, /title="Top người giới thiệu"/);
  assert.match(loyaltySource, /title="Khách hàng thân thiết"/);
  assert.match(loyaltySource, /title="Tổng điểm thưởng"/);
  assert.match(loyaltySource, /title="Điểm trung bình mỗi khách"/);
  assert.match(loyaltySource, /title="Thưởng giới thiệu \(top\)"/);
  assert.match(loyaltySource, /title="Voucher đổi điểm"/);
  assert.match(loyaltySource, /Chưa có API thống kê đổi voucher/);
  for (const component of ["KpiCard", "DonutChart", "GroupedBarChart", "RankingBar"]) {
    assert.match(loyaltySource, new RegExp(`\\b${component}\\b`), `${component} used on loyalty`);
  }
  assert.match(loyaltySource, /Cơ cấu hạng thành viên/);
  assert.match(loyaltySource, /Xếp hạng hạng thành viên theo số khách/);
  assert.match(loyaltySource, /So sánh đủ điều kiện và đã thưởng theo người giới thiệu/);
  assert.match(loyaltySource, /Top người giới thiệu theo lượt đủ điều kiện/);
  assert.match(loyaltySource, /const tierDonut = tierCounts\.map/);
  assert.match(loyaltySource, /const referrerSeries = \[/);
  assert.match(loyaltySource, /const aiPrompts = \[[\s\S]*?Hạng thành viên nào đang chiếm tỷ trọng lớn nhất/);
  assert.match(loyaltySource, /const aiPrompts = \[[\s\S]*?Tỷ lệ giữ chân khách hàng thân thiết/);
});

test("referrals page keeps status filter/pagination/reward action and adds funnel, status and rate visuals with growth prompts", () => {
  assert.match(referralsSource, /\/admin\/referrals\?\$\{params\.toString\(\)\}/);
  assert.match(referralsSource, /if \(statusFilter !== "ALL"\) params\.set\("status", statusFilter\);/);
  assert.match(referralsSource, /aria-label="Lọc trạng thái giới thiệu"/);
  assert.match(referralsSource, /apiFetch\(`\/admin\/referrals\/\$\{row\.id\}\/reward`/);
  assert.match(referralsSource, /<Table<ReferralRow>/);
  assert.match(referralsSource, /title=\{rewardRow \?/);
  assert.match(referralsSource, /current: data\.meta\.page/);
  assert.match(referralsSource, /onChange: \(nextPage\) => setPage\(nextPage\)/);
  for (const component of ["KpiCard", "DonutChart", "GroupedBarChart", "RankingBar"]) {
    assert.match(referralsSource, new RegExp(`\\b${component}\\b`), `${component} used on referrals`);
  }
  assert.match(referralsSource, /Cơ cấu trạng thái giới thiệu/);
  assert.match(referralsSource, /Phễu trạng thái giới thiệu/);
  assert.match(referralsSource, /Tỷ lệ đủ điều kiện/);
  assert.match(referralsSource, /Tỷ lệ đã thưởng/);
  assert.match(referralsSource, /Thưởng chờ chi trả \(2 phía\)/);
  assert.match(referralsSource, /Đã chi thưởng \(2 phía\)/);
  assert.match(referralsSource, /Giá trị thưởng theo trạng thái/);
  assert.match(referralsSource, /const statusDonut = \[/);
  assert.match(referralsSource, /const rateRanking = \[/);
  assert.match(referralsSource, /const funnelSeries = \[/);
  assert.match(referralsSource, /const aiPrompts = \[[\s\S]*?Tỷ lệ giới thiệu đủ điều kiện/);
  assert.match(referralsSource, /const aiPrompts = \[[\s\S]*?tăng tỷ lệ chuyển đổi từ giới thiệu/);
});

test("waitlist page keeps filters/actions/guest 409 honesty and adds status, model, dealer-empty and page trend visuals", () => {
  assert.match(waitlistSource, /\/admin\/waitlist\?\$\{params\.toString\(\)\}/);
  assert.match(waitlistSource, /if \(status && status !== "ALL"\) params\.set\("status", status\);/);
  assert.match(waitlistSource, /aria-label="Lọc theo trạng thái đăng ký"/);
  assert.match(waitlistSource, /const canNotify = row\.status === "WAITING";/);
  assert.match(waitlistSource, /const canResolve = row\.status === "WAITING" \|\| row\.status === "NOTIFIED";/);
  assert.match(waitlistSource, /\/admin\/waitlist\/\$\{row\.id\}\/notify/);
  assert.match(waitlistSource, /method: "PATCH"/);
  assert.match(waitlistSource, /409: "Không thể gửi thông báo trong Lạc Việt ID cho người đăng ký này/);
  assert.match(waitlistSource, /Bạn vẫn có thể đánh dấu Đã xử lý\./);
  assert.match(waitlistSource, /<Table<WaitlistRow>/);
  assert.match(waitlistSource, /onChange: \(next\) => setPage\(next\)/);
  for (const component of ["KpiCard", "DonutChart", "RankingBar", "TrendLineChart"]) {
    assert.match(waitlistSource, new RegExp(`\\b${component}\\b`), `${component} used on waitlist`);
  }
  assert.match(waitlistSource, /Cơ cấu trạng thái đăng ký/);
  assert.match(waitlistSource, /Nhu cầu theo mẫu xe \(trang hiện tại\)/);
  assert.match(waitlistSource, /Phân bố theo đại lý/);
  assert.match(waitlistSource, /Chưa có dữ liệu đại lý/);
  assert.match(waitlistSource, /API đăng ký chờ hiện chưa trả về thông tin đại lý/);
  assert.match(waitlistSource, /Xu hướng đăng ký theo ngày \(trang hiện tại\)/);
  assert.match(waitlistSource, /Đăng ký 7 ngày gần nhất \(trang hiện tại\)/);
  assert.match(waitlistSource, /Tỷ lệ đã xử lý/);
  assert.match(waitlistSource, /Khách vãng lai chưa có tài khoản Lạc Việt ID không có hộp thư/);
  assert.match(waitlistSource, /const statusDonut = \[/);
  assert.match(waitlistSource, /const signupTrendSeries = \[/);
  assert.match(waitlistSource, /const aiPrompts = \[[\s\S]*?Mẫu xe nào đang có nhiều người đăng ký chờ nhất/);
  assert.match(waitlistSource, /const aiPrompts = \[[\s\S]*?Khách vãng lai không có hộp thư/);
});

test("marketing page keeps campaign coupon banner newsletter functionality and adds KPI/chart overview plus ROI prompts", () => {
  for (const endpoint of [
    '"/admin/marketing/overview"',
    '"/admin/campaigns"',
    '"/admin/coupons"',
    '"/admin/newsletter/subscribers"',
    '"/admin/banners"',
  ]) {
    assert.ok(marketingSource.includes(endpoint), `keeps endpoint ${endpoint}`);
  }
  assert.match(marketingSource, /<PromotionsSection \/>/);
  assert.match(marketingSource, /\/admin\/campaigns\/\$\{editCampaign\.id\}/);
  assert.match(marketingSource, /\/admin\/campaigns\/\$\{id\}\/status/);
  assert.match(marketingSource, /\/admin\/campaigns\/\$\{id\}\/spend/);
  assert.match(marketingSource, /\/admin\/campaigns\/\$\{id\}\/events/);
  assert.match(marketingSource, /\/admin\/campaigns\/\$\{id\}\/stats/);
  assert.match(marketingSource, /\/admin\/coupons\/\$\{id\}\/status/);
  assert.match(marketingSource, /\/admin\/banners\/\$\{row\.id\}\/status/);
  assert.match(marketingSource, /title="Chiến dịch"/);
  assert.match(marketingSource, /title="Mã giảm giá"/);
  assert.match(marketingSource, /title="Bản tin"/);
  assert.match(marketingSource, /title="Biểu ngữ cửa hàng"/);
  for (const component of ["KpiCard", "DonutChart", "GroupedBarChart", "RankingBar"]) {
    assert.match(marketingSource, new RegExp(`\\b${component}\\b`), `${component} used on marketing`);
  }
  assert.match(marketingSource, /Tổng quan hiệu suất tiếp thị/);
  assert.match(marketingSource, /ROAS tổng hợp/);
  assert.match(marketingSource, /Tỷ lệ bấm \(CTR\) chiến dịch/);
  assert.match(marketingSource, /Tỷ lệ chuyển đổi chiến dịch/);
  assert.match(marketingSource, /Giảm giá mã ưu đãi/);
  assert.match(marketingSource, /Cơ cấu trạng thái chiến dịch/);
  assert.match(marketingSource, /Phễu chiến dịch tổng hợp/);
  assert.match(marketingSource, /Chi tiêu và giá trị quy về theo chiến dịch/);
  assert.match(marketingSource, /Xếp hạng chiến dịch theo giá trị quy về/);
  assert.match(marketingSource, /Hiệu lực mã giảm giá/);
  assert.match(marketingSource, /Mã giảm giá theo lượt dùng/);
  assert.match(marketingSource, /Trạng thái người đăng ký bản tin/);
  assert.match(marketingSource, /Nguồn đăng ký bản tin/);
  assert.match(marketingSource, /Trạng thái biểu ngữ/);
  assert.match(marketingSource, /Biểu ngữ theo vị trí/);
  assert.match(marketingSource, /const campaignFunnelSeries = \[/);
  assert.match(marketingSource, /const couponStateDonut = /);
  assert.match(marketingSource, /const bannerPlacementRanking = /);
  assert.match(marketingSource, /const aiPrompts = \[[\s\S]*?ROAS cao nhất nên tăng ngân sách/);
  assert.match(marketingSource, /const aiPrompts = \[[\s\S]*?chuyển đổi từ bản tin sang đơn hàng/);
});
