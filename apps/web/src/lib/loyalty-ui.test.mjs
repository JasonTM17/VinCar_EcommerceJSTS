import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const adminSource = readFileSync(new URL("../app/admin/loyalty/page.tsx", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../components/customer/LoyaltyPanel.tsx", import.meta.url), "utf8");
const meSource = readFileSync(new URL("../app/(storefront)/me/page.tsx", import.meta.url), "utf8");

test("admin loyalty page uses bearer token, paginated query params and filters", () => {
  assert.match(adminSource, /localStorage\.getItem\(STORAGE_KEYS\.token\)/);
  assert.match(adminSource, /const params = new URLSearchParams\(\{ page: String\(page\), limit: String\(PAGE_SIZE\) \}\);/);
  assert.match(adminSource, /if \(appliedTier\) params\.set\("tier", appliedTier\);/);
  assert.match(adminSource, /if \(appliedQ\) params\.set\("q", appliedQ\);/);
  assert.match(adminSource, /apiFetch<LoyaltyListResponse>\(`\/admin\/loyalty\?\$\{params\.toString\(\)\}`, \{ token: token\(\) \}\)/);
  assert.match(adminSource, /const PAGE_SIZE = 10;/);
  assert.match(adminSource, /function applyFilters\(\)/);
  assert.match(adminSource, /setAppliedQ\(draftQ\.trim\(\)\);/);
  assert.match(adminSource, /setAppliedTier\(draftTier\);/);
  assert.match(adminSource, /setPage\(1\);/);
  assert.match(adminSource, /function resetFilters\(\)/);
  assert.match(adminSource, /setDraftQ\(""\);/);
  assert.match(adminSource, /setAppliedQ\(""\);/);
});

test("admin loyalty filters and search have accessible labels and submit/reset controls", () => {
  assert.match(adminSource, /aria-label="Tìm khách hàng theo tên hoặc email"/);
  assert.match(adminSource, /aria-label="Lọc theo hạng thành viên"/);
  assert.match(adminSource, /onPressEnter=\{applyFilters\}/);
  assert.match(adminSource, /onClick=\{applyFilters\}/);
  assert.match(adminSource, /onClick=\{resetFilters\}/);
  assert.match(adminSource, />\s*Lọc\s*</);
  assert.match(adminSource, />\s*Đặt lại\s*</);
});

test("admin loyalty shows KPI cards, tier distribution and vi-VN formatted table fields", () => {
  assert.match(adminSource, /title="Khách hàng thân thiết"/);
  assert.match(adminSource, /title="Tổng điểm thưởng"/);
  assert.match(adminSource, /formatCount\(summary\.customers\)/);
  assert.match(adminSource, /formatCount\(summary\.totalPoints\)/);
  assert.match(adminSource, /aria-label="Phân bố hạng thành viên"/);
  assert.match(adminSource, /const TIER_ORDER: readonly LoyaltyTier\[\] = \["BRONZE", "SILVER", "GOLD", "PLATINUM"\];/);
  assert.match(adminSource, /tierLabelOf\(tier, found\?\.label\)/);
  assert.match(adminSource, /formatVnd\(value\)/);
  assert.match(adminSource, /title: "Khách hàng"/);
  assert.match(adminSource, /row\.name/);
  assert.match(adminSource, /row\.maskedEmail/);
  assert.match(adminSource, /title: "Hạng"/);
  assert.match(adminSource, /title: "Điểm"/);
  assert.match(adminSource, /title: "Tổng chi tiêu"/);
  assert.match(adminSource, /title: "Đơn hàng"/);
  assert.match(adminSource, /title: "Đánh giá"/);
  assert.match(adminSource, /title: "Giới thiệu"/);
  assert.match(adminSource, /title: "Thưởng giới thiệu"/);
});

test("admin loyalty handles pagination, loading, error/retry, empty and truncated states", () => {
  assert.match(adminSource, /current: data\.meta\.page/);
  assert.match(adminSource, /pageSize: data\.meta\.limit/);
  assert.match(adminSource, /total: data\.meta\.total/);
  assert.match(adminSource, /onChange: \(nextPage\) => setPage\(nextPage\)/);
  assert.match(adminSource, /!loaded \?/);
  assert.match(adminSource, /<Skeleton/);
  assert.match(adminSource, /loading=\{loading && loaded\}/);
  assert.match(adminSource, /type="error"/);
  assert.match(adminSource, /title=\{error\}/);
  assert.match(adminSource, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(adminSource, /Thử lại/);
  assert.match(adminSource, /setData\(null\);/);
  assert.match(adminSource, /setError\(apiErrorMessageVi\(e\)\);/);
  assert.match(adminSource, /TableEmpty/);
  assert.match(adminSource, /Không có khách hàng phù hợp/);
  assert.match(adminSource, /Chưa có khách hàng thân thiết/);
  assert.match(adminSource, /Không tải được dữ liệu khách hàng thân thiết/);
  assert.match(adminSource, /data\.truncated/);
  assert.match(adminSource, /type="warning"/);
  assert.match(adminSource, /Danh sách đã được rút gọn/);
});

test("admin loyalty renders top referrers from the response without fake data or native prompts", () => {
  assert.match(adminSource, /summary\?\.topReferrers/);
  assert.match(adminSource, /title="Top người giới thiệu"/);
  assert.match(adminSource, /aria-label="Danh sách người giới thiệu hàng đầu"/);
  assert.match(adminSource, /item\.qualified/);
  assert.match(adminSource, /item\.rewarded/);
  assert.match(adminSource, /item\.rewardVndTotal/);
  assert.match(adminSource, /formatVnd\(item\.rewardVndTotal\)/);
  assert.match(adminSource, /Chưa có người giới thiệu/);
  assert.doesNotMatch(adminSource, /window\.prompt/);
  assert.doesNotMatch(adminSource, /window\.confirm/);
  assert.doesNotMatch(adminSource, /@autonova\.local/);
  assert.doesNotMatch(adminSource, /customer@|admin@/);
});

test("customer loyalty panel fetches /me/loyalty with the token only after auth and shows loading state", () => {
  assert.match(panelSource, /export function LoyaltyPanel\(\{ token \}: \{ token: string \| null \}\)/);
  assert.match(panelSource, /if \(!token\) \{[\s\S]*?setLoading\(false\);[\s\S]*?return;[\s\S]*?\}/);
  assert.match(panelSource, /apiFetch<CustomerLoyalty>\("\/me\/loyalty", \{ token \}\)/);
  assert.match(panelSource, /setLoading\(true\)/);
  assert.match(panelSource, /setLoading\(false\)/);
  assert.match(panelSource, /if \(loading\)/);
  assert.match(panelSource, /aria-busy="true"/);
  assert.match(panelSource, /aria-label="Đang tải hạng thành viên"/);
  assert.match(panelSource, /if \(!token\) return null;/);
  const guardIndex = panelSource.indexOf("if (!token) {");
  const fetchIndex = panelSource.indexOf('apiFetch<CustomerLoyalty>("/me/loyalty"');
  assert.ok(guardIndex > -1 && fetchIndex > guardIndex, "token guard precedes the /me/loyalty fetch");
});

test("customer loyalty panel surfaces non-blocking error with retry instead of empty data", () => {
  assert.match(panelSource, /setError\(apiErrorMessageVi\(err\)\)/);
  assert.match(panelSource, /if \(error\)/);
  assert.match(panelSource, /role="alert"/);
  assert.match(panelSource, /Không tải được thông tin hạng thành viên\./);
  assert.match(panelSource, /setLoyalty\(null\)/);
  assert.match(panelSource, /const retry = useCallback\(\(\) => \{/);
  assert.match(panelSource, /setReloadKey\(\(key\) => key \+ 1\)/);
  assert.match(panelSource, /onClick=\{retry\}/);
  assert.match(panelSource, /Thử lại/);
  assert.match(panelSource, /\}, \[token, reloadKey\]\);/);
  assert.match(panelSource, /if \(!loyalty\) return null;/);
});

test("customer loyalty panel renders tier, next-tier progressbar, stats, benefits and referral code", () => {
  assert.match(panelSource, /export type LoyaltyTier = "BRONZE" \| "SILVER" \| "GOLD" \| "PLATINUM";/);
  assert.match(panelSource, /tierLabelOf\(loyalty\.tier, loyalty\.tierLabel\)/);
  assert.match(panelSource, /tierLabelOf\(nextTier\.tier, nextTier\.tierLabel\)/);
  assert.match(panelSource, /loyaltyProgressPercent\(points, requiredPoints\)/);
  assert.match(panelSource, /nextTier\?\.requiredPoints/);
  assert.match(panelSource, /nextTier\.remainingPoints/);
  assert.match(panelSource, /role="progressbar"/);
  assert.match(panelSource, /aria-valuemin=\{0\}/);
  assert.match(panelSource, /aria-valuemax=\{100\}/);
  assert.match(panelSource, /aria-valuenow=\{progressPercent\}/);
  assert.match(panelSource, /aria-valuetext=/);
  assert.match(panelSource, /Đã đạt hạng cao nhất/);
  assert.match(panelSource, /formatVND\(loyalty\.spendVnd\)/);
  assert.match(panelSource, /stats\.orders/);
  assert.match(panelSource, /stats\.reviews/);
  assert.match(panelSource, /stats\.referrals/);
  assert.match(panelSource, /stats\.referralRewardsVnd/);
  assert.match(panelSource, /Chi tiêu tích lũy/);
  assert.match(panelSource, /Lượt giới thiệu/);
  assert.match(panelSource, /Thưởng giới thiệu/);
  assert.match(panelSource, /Đặc quyền của bạn/);
  assert.match(panelSource, /benefits\.map/);
  assert.match(panelSource, /loyalty\.referralCode/);
  assert.match(panelSource, /href="\/me\?tab=referral"/);
  assert.match(panelSource, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(panelSource, /min-h-11/);
});

test("/me integrates LoyaltyPanel with token and preserves existing tabs, loaders and features", () => {
  assert.match(meSource, /import \{ LoyaltyPanel \} from "@\/components\/customer\/LoyaltyPanel";/);
  assert.match(meSource, /<LoyaltyPanel token=\{token\} \/>/);
  const mainIndex = meSource.indexOf("<main");
  const panelIndex = meSource.indexOf("<LoyaltyPanel token={token} />");
  const tabContentIndex = meSource.indexOf("{loading ? (");
  assert.ok(mainIndex > -1 && panelIndex > mainIndex && panelIndex < tabContentIndex, "panel sits in the overview above tab content");

  assert.match(meSource, /type CustomerTab = "orders" \| "testdrives" \| "service" \| "tradein" \| "referral" \| "reviews" \| "notifications" \| "club";/);
  for (const tab of ["orders", "testdrives", "service", "tradein", "referral", "reviews", "notifications", "club"]) {
    assert.match(meSource, new RegExp(`id="me-tab-${tab}"`), `tab ${tab} preserved`);
    assert.match(meSource, new RegExp(`aria-controls="me-panel-${tab}"`), `tab panel ${tab} preserved`);
  }
  assert.match(meSource, /role="tablist" aria-label="Mục tài khoản"/);
  assert.match(meSource, /aria-selected=\{activeTab === "orders"\}/);
  assert.match(meSource, /onTabKeyDown/);
  assert.match(meSource, /function loadAll\(\)/);
  assert.match(meSource, /apiFetch<OrderItem\[\]>\("\/orders", \{ token \}\)/);
  assert.match(meSource, /apiFetch<FinanceSummary>\("\/me\/finance", \{ token \}\)/);
  assert.match(meSource, /apiFetch<ReferralSummary>\("\/me\/referral", \{ token \}\)/);
  assert.match(meSource, /\/me\/notifications\?page=\$\{notificationsPage\}&limit=\$\{NOTIFICATIONS_PAGE_SIZE\}/);
  assert.match(meSource, /<SavedVehicles token=\{token\} \/>/);
  assert.match(meSource, /<RoleConsultGate/);
  assert.match(meSource, /<FinanceSummaryCard finance=\{finance\} \/>/);
  assert.match(meSource, /<TabParamSync onTab=\{setActiveTab\} \/>/);
  assert.match(meSource, /id=\{`me-panel-\$\{activeTab\}`\}/);
  assert.match(meSource, /Đặc quyền Thành viên/);
  assert.match(meSource, /activeTab === "club"/);
});
