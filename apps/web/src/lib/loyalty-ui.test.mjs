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
  assert.match(panelSource, /loyaltyProgressPercent\(lifetimePoints, requiredPoints\)/);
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

test("customer loyalty panel displays available points and tracks tier progress by lifetime points", () => {
  assert.match(panelSource, /lifetimePoints\?: number;/);
  assert.match(panelSource, /redeemedPoints\?: number;/);
  assert.match(panelSource, /rewards\?: LoyaltyReward\[\] \| null;/);
  assert.match(panelSource, /redemptions\?: LoyaltyRedemption\[\] \| null;/);
  assert.match(
    panelSource,
    /export interface LoyaltyReward \{[\s\S]*?key: string;[\s\S]*?label: string;[\s\S]*?description: string;[\s\S]*?pointsCost: number;[\s\S]*?discountVnd: string;[\s\S]*?expiresInDays: number;[\s\S]*?canRedeem: boolean;[\s\S]*?\}/,
  );
  assert.match(
    panelSource,
    /export interface LoyaltyRedemption \{[\s\S]*?id: string;[\s\S]*?rewardKey: string;[\s\S]*?rewardLabel: string;[\s\S]*?pointsCost: number;[\s\S]*?discountVnd: string;[\s\S]*?couponCode: string \| null;[\s\S]*?expiresAt: string \| null;[\s\S]*?status: LoyaltyRedemptionStatus;[\s\S]*?createdAt: string;[\s\S]*?\}/,
  );
  assert.match(panelSource, /export type LoyaltyRedemptionStatus = "AVAILABLE" \| "USED" \| "EXPIRED";/);
  assert.match(panelSource, /export interface LoyaltyRedeemResponse \{[\s\S]*?redemption: LoyaltyRedemption;[\s\S]*?loyalty: CustomerLoyalty;[\s\S]*?\}/);
  assert.match(panelSource, /const points = safeCount\(loyalty\.points\);/);
  assert.match(panelSource, /const lifetimePoints = safeCount\(loyalty\.lifetimePoints \?\? loyalty\.points\);/);
  assert.match(panelSource, /const redeemedPoints = safeCount\(loyalty\.redeemedPoints\);/);
  assert.match(panelSource, /Điểm khả dụng/);
  assert.match(panelSource, /loyaltyProgressPercent\(lifetimePoints, requiredPoints\)/);
  assert.match(panelSource, /\{lifetimePoints\.toLocaleString\("vi-VN"\)\} \/ \{requiredPoints\.toLocaleString\("vi-VN"\)\} điểm/);
  assert.match(panelSource, /const remainingPoints = Math\.max\([\s\S]*?requiredPoints - lifetimePoints/);
  assert.match(panelSource, /lifetimePoints > 0/);
  assert.match(panelSource, /redeemedPoints > 0/);
  assert.match(panelSource, /Tổng điểm tích lũy/);
  assert.match(panelSource, /Điểm đã dùng/);
});

test("customer loyalty panel lists rewards with disabled handling and renders optional sections defensively", () => {
  assert.match(panelSource, /const rewards = Array\.isArray\(loyalty\.rewards\)/);
  assert.match(panelSource, /const redemptions = Array\.isArray\(loyalty\.redemptions\)/);
  assert.match(panelSource, /Đổi voucher bằng điểm/);
  assert.match(panelSource, /reward\.label/);
  assert.match(panelSource, /reward\.description/);
  assert.match(panelSource, /formatVND\(reward\.discountVnd\)/);
  assert.match(panelSource, /reward\.pointsCost/);
  assert.match(panelSource, /const rewardCanRedeem = reward\.canRedeem === true;/);
  assert.match(panelSource, /const rewardDisabled = !rewardCanRedeem \|\| points < rewardPointsCost \|\| redeemBusy;/);
  assert.match(panelSource, /disabled=\{rewardDisabled\}/);
  assert.match(panelSource, /onClick=\{\(\) => openRedeemDialog\(reward\)\}/);
  assert.match(panelSource, /Đổi voucher/);
  assert.match(panelSource, /Hiện chưa có voucher để đổi\./);
  assert.match(panelSource, /\{rewards \? \(/);
  assert.match(panelSource, /\{redemptions \? \(/);
});

test("redeem dialog is accessible, shows remaining points and honest voucher terms without native dialogs", () => {
  assert.match(panelSource, /function RedeemConfirmDialog\(/);
  assert.match(panelSource, /role="dialog"/);
  assert.match(panelSource, /aria-modal="true"/);
  assert.match(panelSource, /aria-labelledby=\{titleId\}/);
  assert.match(panelSource, /aria-describedby=\{descriptionId\}/);
  assert.match(panelSource, /tabIndex=\{-1\}/);
  assert.match(panelSource, /event\.key === "Escape" && !busy/);
  assert.match(panelSource, /document\.addEventListener\("keydown", onEscape\)/);
  assert.match(panelSource, /document\.removeEventListener\("keydown", onEscape\)/);
  assert.match(panelSource, /triggerRef\.current = document\.activeElement/);
  assert.match(panelSource, /if \(trigger && trigger\.isConnected\) trigger\.focus\(\)/);
  assert.match(panelSource, /data-autofocus/);
  assert.match(panelSource, /event\.key !== "Tab"/);
  assert.match(panelSource, /DIALOG_FOCUSABLE_SELECTOR/);
  assert.match(panelSource, /event\.target === event\.currentTarget && !busy/);
  assert.match(panelSource, /const remainingAfter = Math\.max\(0, availablePoints - rewardCost\);/);
  assert.match(panelSource, /Điểm còn lại sau khi đổi/);
  assert.match(panelSource, /Điểm khả dụng/);
  assert.match(panelSource, /Voucher dùng một lần, gắn với tài khoản này và có hạn sử dụng/);
  assert.match(panelSource, /Xác nhận đổi voucher/);
  assert.match(panelSource, /Hủy/);
  assert.match(panelSource, /Xác nhận đổi/);
  assert.match(panelSource, /aria-disabled=\{busy\}/);
  assert.match(panelSource, /aria-busy=\{busy\}/);
  assert.match(panelSource, /Đang đổi\.\.\./);
  assert.doesNotMatch(panelSource, /(?<!aria-)disabled=\{busy\}/);
  assert.doesNotMatch(panelSource, /window\.(confirm|prompt|alert)/);
  assert.doesNotMatch(panelSource, /\b(?:window\.)?confirm\(/);
});

test("redeem dialog stacks above chat widgets and traps focus at document level while busy", () => {
  const zIndexMatch = panelSource.match(/fixed inset-0 z-\[(\d+)\]/);
  assert.ok(zIndexMatch, "redeem backdrop has an explicit high z-index");
  assert.ok(Number(zIndexMatch[1]) > 70, "redeem backdrop sits above z-[70] chat widgets");
  assert.match(panelSource, /fixed inset-0 z-\[80\]/);
  assert.match(panelSource, /relative z-10 w-full max-w-md/);
  assert.doesNotMatch(panelSource, /fixed inset-0 z-50/);

  assert.match(panelSource, /function onTabTrap\(event: KeyboardEvent\)/);
  assert.match(panelSource, /document\.addEventListener\("keydown", onTabTrap\)/);
  assert.match(panelSource, /document\.removeEventListener\("keydown", onTabTrap\)/);
  assert.match(panelSource, /if \(!panel\.contains\(active\) \|\| active === panel\)/);
  assert.match(panelSource, /\(event\.shiftKey \? last : first\)\.focus\(\)/);
  assert.match(panelSource, /if \(!event\.shiftKey && active === last\)/);

  assert.match(panelSource, /onClick=\{\(\) => \{\s*if \(busy\) return;\s*onConfirm\(\);\s*\}\}/);
  assert.match(panelSource, /onClick=\{\(\) => \{\s*if \(busy\) return;\s*onClose\(\);\s*\}\}/);
  assert.match(panelSource, /if \(error\) errorRef\.current\?\.focus\(\);/);
  assert.match(panelSource, /ref=\{errorRef\}\s*role="alert"\s*tabIndex=\{-1\}/);
});

test("redeem dialog restores focus to the success card or a focusable fallback instead of a disabled trigger", () => {
  assert.match(panelSource, /function isFocusableTrigger\(/);
  assert.match(panelSource, /element\.hasAttribute\("disabled"\)/);
  assert.match(panelSource, /element\.getAttribute\("aria-disabled"\) === "true"/);
  assert.match(panelSource, /if \(trigger && isFocusableTrigger\(trigger\)\) \{\s*trigger\.focus\(\);/);
  assert.match(panelSource, /const successTarget = successFocusRef\?\.current;/);
  assert.match(panelSource, /if \(successTarget && successTarget\.isConnected\) \{\s*successTarget\.focus\(\);/);
  assert.match(panelSource, /const sectionTarget = sectionFocusRef\?\.current;/);
  assert.match(panelSource, /if \(sectionTarget && sectionTarget\.isConnected\) \{\s*sectionTarget\.focus\(\);/);
  assert.match(panelSource, /ref=\{successFocusRef\}\s*role="status"\s*tabIndex=\{-1\}/);
  assert.match(panelSource, /ref=\{redemptionsSectionRef\}\s*tabIndex=\{-1\}/);
  assert.match(panelSource, /successFocusRef=\{successFocusRef\}/);
  assert.match(panelSource, /sectionFocusRef=\{redemptionsSectionRef\}/);
});

test("redeem requests are guarded against stale token, unmount and newer reload generations", () => {
  assert.match(panelSource, /const tokenRef = useRef\(token\);/);
  assert.match(panelSource, /tokenRef\.current = token;/);
  assert.match(panelSource, /const mountedRef = useRef\(true\);/);
  assert.match(panelSource, /const redeemGenerationRef = useRef\(0\);/);
  assert.match(panelSource, /const requestToken = token;/);
  assert.match(panelSource, /const requestGeneration = \+\+redeemGenerationRef\.current;/);
  assert.match(
    panelSource,
    /const isCurrent = \(\) =>\s*mountedRef\.current &&\s*tokenRef\.current === requestToken &&\s*redeemGenerationRef\.current === requestGeneration;/,
  );
  assert.match(panelSource, /token: requestToken,/);
  assert.match(panelSource, /if \(!isCurrent\(\)\) return;/);
  assert.match(panelSource, /catch \(err\) \{\s*if \(!isCurrent\(\)\) return;\s*setRedeemError\(apiErrorMessageVi\(err\)\);\s*\}/);
  assert.match(panelSource, /finally \{\s*if \(isCurrent\(\)\) setRedeemBusy\(false\);\s*\}/);
  assert.match(panelSource, /mountedRef\.current = false;\s*redeemGenerationRef\.current \+= 1;/);
  assert.match(
    panelSource,
    /useEffect\(\(\) => \{\s*tokenRef\.current = token;\s*redeemGenerationRef\.current \+= 1;\s*setSelectedReward\(null\);\s*setRedeemBusy\(false\);\s*setRedeemError\(""\);\s*setRedeemSuccess\(null\);/,
  );
  assert.match(panelSource, /useEffect\(\(\) => \{\s*redeemGenerationRef\.current \+= 1;\s*setSelectedReward\(null\);\s*setRedeemBusy\(false\);\s*setRedeemError\(""\);[\s\S]*?\}, \[token, reloadKey\]\);/);
  const generationBumps = panelSource.match(/redeemGenerationRef\.current \+= 1;/g) ?? [];
  assert.ok(generationBumps.length >= 3, "invalidate redeem on unmount, token change and reload");
});

test("redeem POST uses bearer token and { rewardKey } body, updates loyalty from the response and shows coupon success", () => {
  assert.match(
    panelSource,
    /apiFetch<LoyaltyRedeemResponse>\("\/me\/loyalty\/redeem", \{\s*method: "POST",\s*token: requestToken,\s*body: JSON\.stringify\(\{ rewardKey: target\.key \}\),\s*\}\)/,
  );
  assert.match(panelSource, /setRedeemBusy\(true\)/);
  assert.match(panelSource, /setRedeemBusy\(false\)/);
  assert.match(panelSource, /if \(res && typeof res === "object" && res\.loyalty && typeof res\.loyalty === "object"\)/);
  assert.match(panelSource, /setLoyalty\(res\.loyalty\)/);
  assert.match(panelSource, /setReloadKey\(\(key\) => key \+ 1\)/);
  assert.match(panelSource, /const redemption = res && typeof res === "object" \? res\.redemption : null;/);
  assert.match(panelSource, /setRedeemSuccess\(/);
  assert.match(panelSource, /couponCode:/);
  assert.match(panelSource, /expiresAt:/);
  assert.match(panelSource, /setSelectedReward\(null\)/);
  assert.match(panelSource, /\{redeemSuccess \? \(/);
  assert.match(panelSource, /role="status"/);
  assert.match(panelSource, /Đã đổi voucher/);
  assert.match(panelSource, /Mã voucher/);
  assert.match(panelSource, /Hạn sử dụng: \{formatDateVi\(redeemSuccess\.expiresAt\)\}/);
});

test("redeem errors map through apiErrorMessageVi in an inline alert and clear stale errors", () => {
  assert.match(panelSource, /catch \(err\) \{\s*if \(!isCurrent\(\)\) return;\s*setRedeemError\(apiErrorMessageVi\(err\)\);\s*\}/);
  assert.match(panelSource, /role="alert"/);
  assert.match(panelSource, /\{error \? \(/);
  assert.match(panelSource, /setRedeemError\(""\)/);
  assert.match(panelSource, /setRedeemError\(apiErrorMessageVi\(err\)\)/);
  assert.match(panelSource, /openRedeemDialog/);
  assert.doesNotMatch(panelSource, /err\.message/);
});

test("redemption history copy button guards clipboard access and reports honest feedback", () => {
  assert.match(panelSource, /async function copyCoupon\(id: string, code: string\)/);
  assert.match(
    panelSource,
    /async function copyCoupon[\s\S]*?try \{[\s\S]*?typeof navigator === "undefined" \|\| !navigator\.clipboard\?\.writeText[\s\S]*?await navigator\.clipboard\.writeText\(code\);[\s\S]*?\} catch \{/,
  );
  assert.match(panelSource, /setCopyFeedback\(\{ id, ok: true \}\)/);
  assert.match(panelSource, /setCopyFeedback\(\{ id, ok: false \}\)/);
  assert.match(panelSource, /onClick=\{\(\) => void copyCoupon\(item\.id, couponCode\)\}/);
  assert.match(panelSource, /Đã sao chép/);
  assert.match(panelSource, /Không thể sao chép\. Vui lòng sao chép thủ công\./);
  assert.match(panelSource, /aria-label=\{`Sao chép mã voucher \$\{item\.rewardLabel\}`\}/);
});

test("redemption history renders newest-first with vi-VN statuses, dates, safe wrapping and honest empty state", () => {
  assert.match(panelSource, /\.sort\(\(a, b\) => \{/);
  assert.match(panelSource, /new Date\(a\.createdAt\)\.getTime\(\)/);
  assert.match(panelSource, /new Date\(b\.createdAt\)\.getTime\(\)/);
  assert.match(panelSource, /AVAILABLE: \{[\s\S]*?label: "Có thể dùng"/);
  assert.match(panelSource, /USED: \{[\s\S]*?label: "Đã sử dụng"/);
  assert.match(panelSource, /EXPIRED: \{[\s\S]*?label: "Hết hạn"/);
  assert.match(panelSource, /Bạn chưa đổi voucher nào\./);
  assert.match(panelSource, /function formatDateVi\(/);
  assert.match(panelSource, /date\.toLocaleDateString\("vi-VN"\)/);
  assert.match(panelSource, /formatVND\(item\.discountVnd\)/);
  assert.match(panelSource, /item\.rewardLabel/);
  assert.match(panelSource, /Hạn sử dụng: \{expiresLabel\}/);
  assert.match(panelSource, /break-all/);
  assert.match(panelSource, /Lịch sử đổi voucher/);
});
