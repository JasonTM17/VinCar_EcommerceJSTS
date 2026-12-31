import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

const page = sourceOf("../app/admin/sales-strategy/page.tsx");
const adminShell = sourceOf("../components/admin/AdminShell.tsx");

test("sales strategy page loads GET /admin/sales-strategy with stored token, day windows and stale guard", () => {
  assert.match(page, /^"use client";/m);
  assert.match(page, /import \{ STORAGE_KEYS \} from "@\/lib\/storage-keys";/);
  assert.match(page, /const token = \(\) => localStorage\.getItem\(STORAGE_KEYS\.token\);/);
  assert.doesNotMatch(page, /lacviet_token/);
  assert.doesNotMatch(page, /localStorage\.getItem\("lacviet_/);

  // Default window is 180 days with 90/180/365 options.
  assert.match(page, /const \[days, setDays\] = useState<DayWindow>\(180\);/);
  for (const [value, label] of [
    [90, "90 ngày"],
    [180, "180 ngày"],
    [365, "365 ngày"],
  ]) {
    assert.ok(page.includes(`{ value: ${value}, label: "${label}" }`), `day option ${value}`);
  }
  assert.match(page, /<Segmented[\s\S]*?aria-label="Khoảng thời gian phân tích"[\s\S]*?onChange=\{\(value\) => setDays\(Number\(value\) as DayWindow\)\}/);
  assert.match(page, /aria-label="Tải lại chiến lược doanh số"/);

  // GET carries the token; no pagination on the model table.
  assert.match(
    page,
    /apiFetch<SalesStrategyResponse>\(`\/admin\/sales-strategy\?days=\$\{days\}`, \{\s*token: token\(\),\s*\}\)/,
  );
  assert.match(page, /\/admin\/sales-strategy\?days=\$\{days\}/);
  assert.match(page, /pagination=\{false\}/);
  assert.doesNotMatch(page, /pagination=\{\{/);

  // Stale responses are ignored by a monotonic sequence ref.
  assert.match(page, /const loadSeqRef = useRef\(0\);/);
  assert.match(page, /const seq = \+\+loadSeqRef\.current;/);
  assert.ok((page.match(/if \(seq !== loadSeqRef\.current\) return;/g) ?? []).length >= 2);
  assert.match(page, /if \(seq === loadSeqRef\.current\) \{\s*setLoading\(false\);\s*setLoaded\(true\);\s*\}/);
  assert.match(page, /useEffect\(\(\) => \{\s*void loadReport\(\);\s*\}, \[loadReport\]\);/);
  assert.match(page, /\}, \[days\]\);/);
});

test("sales strategy page renders KPIs, truncation warning, honest zero-data state and brief content", () => {
  assert.ok(page.includes("Chiến lược doanh số"));
  assert.match(page, /Tổng hợp đánh giá, bán hàng và tồn kho để gợi ý ưu tiên hành động\./);

  for (const title of [
    "Điểm trung bình",
    "Tổng đánh giá",
    "Cảm xúc tích cực",
    "Doanh thu",
    "Đơn hàng / báo giá",
    "Phản hồi đánh giá",
    "Đánh giá 90 ngày",
    "Tồn kho",
  ]) {
    assert.ok(page.includes(`title="${title}"`), `KPI card ${title}`);
  }
  assert.match(page, /import \{ formatCount, formatVnd \} from "@\/lib\/admin-finance-insights";/);
  for (const field of [
    "summary?.reviews?.averageRating",
    "summary?.reviews?.total",
    "summary?.reviews?.positiveRate",
    "summary?.reviews?.negativeRate",
    "summary?.reviews?.replyCoverageRate",
    "summary?.reviews?.recent90dCount",
    "summary?.reviews?.previous90dCount",
    "summary?.sales?.revenueVnd",
    "summary?.sales?.orders",
    "summary?.sales?.quotes",
    "summary?.sales?.conversionRate",
    "summary?.inventory?.inStockUnits",
    "summary?.inventory?.allocatedUnits",
  ]) {
    assert.ok(page.includes(field), `summary field ${field}`);
  }

  // Truncated review cap warning is shown only when dataQuality.truncated.
  assert.match(page, /\{report\.dataQuality\?\.truncated \? \(/);
  assert.match(page, /Phân tích chỉ tính trên một phần đánh giá/);
  assert.match(page, /report\.dataQuality\?\.reviewCap/);
  assert.match(page, /report\.dataQuality\?\.reviewsAnalyzed/);

  // Zero-data state is explicit instead of rendering fake metrics.
  assert.match(page, /function hasReportData\(report: SalesStrategyResponse\): boolean/);
  assert.match(page, /\{!hasReportData\(report\) \? \(/);
  assert.match(page, /Chưa có dữ liệu trong khoảng thời gian này/);

  // Brief sections and honest source labels.
  assert.match(page, /title="Phân tích AI"/);
  assert.match(page, /const isLlmBrief = brief\?\.source === "llm";/);
  assert.match(page, /\{isLlmBrief \? "AI" : "Phân tích quy tắc"\}/);
  assert.match(page, /Kết quả từ quy tắc dữ liệu; chưa gọi mô hình AI\./);
  assert.match(page, /Tạo bởi AI\$\{brief\.model \? ` · \$\{brief\.model\}` : ""\}/);
  assert.match(page, /\{brief\.executiveSummary\}/);
  assert.match(page, /brief\?\.priorities \?\? \[\]/);
  assert.match(page, /\{priority\.title\}/);
  assert.match(page, /\{priority\.rationale\}/);
  assert.match(page, /\{priority\.actions\.map\(/);
  assert.match(page, /brief\?\.risks \?\? \[\]/);
  assert.match(page, /\{risks\.map\(/);
  assert.match(page, /brief\?\.next30Days \?\? \[\]/);
  assert.match(page, /\{next30Days\.map\(/);

  // Formatting helpers are defensive and locale-aware.
  assert.match(page, /function formatPercent\(value: number \| null \| undefined\): string/);
  assert.match(page, /const percent = Math\.abs\(value\) <= 1 \? value \* 100 : value;/);
  assert.match(page, /return "—";/);
  assert.match(page, /Math\.abs\(value\) <= 1/);
  assert.match(page, /function formatSignedPercent\(value: number \| null \| undefined\): string/);
  assert.match(page, /const sign = value > 0 \? "\+" : "";/);
  assert.match(page, /new Intl\.DateTimeFormat\("vi-VN"/);
});

test("AI brief action POSTs { days } with token, loading/disabled state and honest errors preserving current brief", () => {
  assert.match(
    page,
    /apiFetch<AiBriefResponse>\("\/admin\/sales-strategy\/ai-brief", \{\s*method: "POST",\s*token: token\(\),\s*body: JSON\.stringify\(\{ days: requestedDays \}\),\s*\}\)/,
  );
  assert.match(page, /const requestedDays = days;/);
  assert.match(page, /body: JSON\.stringify\(\{ days: requestedDays \}\)/);

  // Button label, busy state, disabled guard and per-request sequence.
  assert.ok(page.includes('"Phân tích sâu bằng AI"'));
  assert.ok(page.includes('"Đang phân tích…"'));
  assert.match(page, /const \[aiLoading, setAiLoading\] = useState\(false\);/);
  assert.match(page, /const \[aiError, setAiError\] = useState\(""\);/);
  assert.match(page, /const aiSeqRef = useRef\(0\);/);
  assert.match(page, /loading=\{aiLoading\}/);
  assert.match(page, /disabled=\{aiLoading \|\| loading \|\| !report\}/);
  assert.match(page, /if \(aiLoading \|\| !report\) return;/);
  assert.match(page, /onClick=\{\(\) => void runAiBrief\(\)\}/);

  // Error path only sets aiError; current report/brief stays on screen.
  const runBlock = page.slice(page.indexOf("const runAiBrief"), page.indexOf("const columns:"));
  assert.ok(runBlock.includes("setAiError(apiErrorMessageVi(e));"));
  assert.ok(runBlock.includes("if (seq !== aiSeqRef.current || requestedDays !== daysRef.current) return;"));
  assert.ok(!runBlock.includes("setReport(null)"));
  assert.ok(!runBlock.includes("setError("));
  assert.match(page, /\{aiError \? \(\s*<Alert\s*type="error"[\s\S]*?title=\{aiError\}/);

  // Success refreshes brief and source from the server response.
  const successBlock = runBlock.slice(0, runBlock.indexOf("} catch (e)"));
  assert.ok(successBlock.includes("brief: result.brief"));
  assert.ok(successBlock.includes("generatedAt: result.generatedAt ?? current.generatedAt"));
  assert.ok(successBlock.includes("window: result.window ?? current.window"));
  assert.match(page, /aiSeqRef\.current \+= 1;[\s\S]*?setAiLoading\(false\);\s*setAiError\(""\);/);

  // AI post failure never falls back to a fake LLM claim.
  assert.doesNotMatch(page, /source:\s*"llm"/);
});

test("model review table exposes distributions, sentiment, aspects, trend, reply coverage, sales and inventory", () => {
  assert.match(page, /<Table<ModelRow>/);
  assert.match(page, /scroll=\{\{ x: 1700 \}\}/);
  assert.match(page, /aria-label="Sắp xếp mẫu xe"/);
  for (const sortLabel of ["Ưu tiên cao nhất", "Điểm đánh giá", "Số đánh giá", "Doanh thu"]) {
    assert.ok(page.includes(`label: "${sortLabel}"`), `sort option ${sortLabel}`);
  }
  assert.match(page, /const \[sortBy, setSortBy\] = useState<SortKey>\("priority"\);/);
  assert.match(page, /function sortModels\(models: ModelRow\[\], sortBy: SortKey\): ModelRow\[\]/);
  assert.match(page, /if \(sortBy === "rating"\)/);
  assert.match(page, /if \(sortBy === "reviews"\)/);
  assert.match(page, /if \(sortBy === "revenue"\)/);
  assert.match(page, /return \(a\.name \|\| a\.slug \|\| ""\)\.localeCompare\(b\.name \|\| b\.slug \|\| "", "vi"\);/);

  // Model link and fields.
  assert.match(page, /href=\{`\/vehicles\/\$\{encodeURIComponent\(row\.slug\)\}`\}/);
  assert.ok(page.includes("row.review?.count"));
  assert.ok(page.includes("row.review?.averageRating"));
  assert.ok(page.includes("row.review?.distribution"));
  assert.ok(page.includes("row.review?.positiveRate"));
  assert.ok(page.includes("row.review?.negativeRate"));
  assert.ok(page.includes("row.review?.trendPct"));
  assert.ok(page.includes("row.review?.replyCoverageRate"));
  assert.ok(page.includes("row.sales?.quotes"));
  assert.ok(page.includes("row.sales?.orders"));
  assert.ok(page.includes("row.sales?.deliveredOrders"));
  assert.ok(page.includes("row.sales?.revenueVnd"));
  assert.ok(page.includes("row.sales?.conversionRate"));
  assert.ok(page.includes("row.inventory?.inStockUnits"));
  assert.ok(page.includes("row.inventory?.allocatedUnits"));
  assert.ok(page.includes("<PriorityBadge score={row.priorityScore} />"));

  // Rating distribution bars 1..5 with an accessible summary text.
  assert.match(page, /function RatingDistribution\(/);
  assert.match(page, /const rows = \[5, 4, 3, 2, 1\]/);
  assert.match(page, /role="img" aria-label=\{`Phân bố đánh giá 1-5 sao: \$\{readable\}`\}/);
  assert.match(page, /row\.star\}★/);
  assert.match(page, /style=\{\{ width: percentWidth\(row\.count, max\) \}\}/);
  assert.match(page, /function topAspects\(/);
  assert.match(page, /\.slice\(0, 3\)/);
  assert.match(page, /\+\{formatCount\(aspect\.positiveMentions\)\} \/ -\{formatCount\(aspect\.negativeMentions\)\}/);

  // Honest empty state for zero models.
  assert.match(page, /<TableEmpty[\s\S]*?title="Chưa có mẫu xe nào có dữ liệu"/);
  assert.match(page, /\{formatSignedPercent\(trend\)\}/);
});

test("topics panel and ranked recommendations render safely with internal-only action links", () => {
  // Topics: CSS sentiment bar, counts and model chips.
  assert.match(page, /title="Chủ đề khách hàng nhắc tới"/);
  assert.ok(page.includes("topic.mentions"));
  assert.ok(page.includes("topic.positiveMentions"));
  assert.ok(page.includes("topic.negativeMentions"));
  assert.ok(page.includes("topic.modelSlugs"));
  assert.match(page, /role="img"[\s\S]*?aria-label=\{`\$\{topic\.label\}: \$\{formatCount\(mentions\)\} lượt nhắc/);
  assert.match(page, /style=\{\{ width: percentWidth\(positive, mentions\) \}\}/);
  assert.match(page, /style=\{\{ width: percentWidth\(neutral, mentions\) \}\}/);
  assert.match(page, /style=\{\{ width: percentWidth\(negative, mentions\) \}\}/);
  assert.match(page, /href=\{`\/vehicles\/\$\{encodeURIComponent\(slug\)\}`\}/);
  assert.match(page, /<TableEmpty[\s\S]*?title="Chưa có chủ đề nào được nhắc tới"/);

  // Recommendations: ranked cards with badges, metrics, evidence, impact and filtered actions.
  assert.match(page, /title="Khuyến nghị chiến lược"/);
  assert.match(page, /const recommendations = \[\.\.\.\(report\?\.recommendations \?\? \[\]\)\]\.sort\(\(a, b\) => \(a\.rank \?\? 0\) - \(b\.rank \?\? 0\)\);/);
  assert.ok(page.includes("recommendation.title"));
  assert.ok(page.includes("recommendation.summary"));
  assert.ok(page.includes("recommendation.evidence"));
  assert.ok(page.includes("recommendation.metrics"));
  assert.ok(page.includes("recommendation.expectedImpact"));
  assert.ok(page.includes("SEVERITY_LABEL[recommendation.severity]"));
  assert.ok(page.includes("CONFIDENCE_LABEL[recommendation.confidence]"));
  assert.match(page, /const safeActions = \(recommendation\.actions \?\? \[\]\)/);
  assert.match(page, /safeInternalHref\(action\.href\)/);
  assert.match(page, /href=\{action\.safeHref\}/);
  assert.match(page, /<TableEmpty[\s\S]*?title="Chưa có khuyến nghị chiến lược"/);

  // Safe internal URL validation: only /admin or /vehicles, rejects protocol-relative/backslash/control.
  const safeFnStart = page.indexOf("function safeInternalHref");
  const safeFnEnd = page.indexOf("function topAspects", safeFnStart);
  const safeFn = page.slice(safeFnStart, safeFnEnd);
  assert.ok(safeFnStart > -1 && safeFnEnd > safeFnStart);
  assert.match(safeFn, /if \(!\(trimmed\.startsWith\("\/admin"\) \|\| trimmed\.startsWith\("\/vehicles"\)\)\) return null;/);
  assert.match(safeFn, /if \(trimmed\.startsWith\("\/\/"\) \|\| trimmed\.includes\("\\\\"\) \|\| \/\[\\u0000-\\u001f\\s\]\/\.test\(trimmed\)\) return null;/);
  assert.match(safeFn, /return trimmed;/);

  // Unsafe action hrefs are never rendered raw (only validated `safeHref` reaches Link).
  assert.equal((page.match(/href=\{action\.href\}/g) ?? []).length, 0);
  assert.equal((page.match(/safeInternalHref\(action\.href\)/g) ?? []).length, 1);
  assert.equal((page.match(/href=\{action\.safeHref\}/g) ?? []).length, 1);
});

test("sales strategy screen has loading skeleton, error retry, empty states, focus rings, 44px controls and no native dialogs", () => {
  // Initial loading skeleton + status.
  assert.match(page, /\{!loaded \? \(/);
  assert.match(page, /<Skeleton active/);
  assert.match(page, /aria-hidden="true"/);
  assert.match(page, /Đang tải phân tích doanh số…/);

  // Error Alert with retry and an explicit failure empty state.
  assert.match(page, /\{error \? \(\s*<Alert\s*type="error"[\s\S]*?title=\{error\}[\s\S]*?Thử lại/);
  assert.match(page, /onClick=\{\(\) => void loadReport\(\)\}/);
  assert.match(page, /<TableEmpty[\s\S]*?title="Không tải được chiến lược doanh số"/);

  // Empty collections never render blank cards.
  assert.equal((page.match(/<TableEmpty/g) ?? []).length, 4);

  // Focus rings and 44px controls on every interactive surface.
  assert.ok(page.includes('const CONTROL_CLASS = "min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]";'));
  assert.ok(page.includes('const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";'));
  assert.ok(page.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok((page.match(/minHeight: 44/g) ?? []).length >= 4);
  assert.ok((page.match(/min-h-11/g) ?? []).length >= 5);
  assert.doesNotMatch(page, /(?<!focus-visible:)\boutline-none\b/);

  // Responsive/no horizontal page overflow: root min-w-0, table scroll, wrapping content.
  assert.ok(page.includes('className="min-w-0 space-y-6"'));
  assert.ok(page.includes("scroll={{ x: 1700 }}"));
  assert.ok(page.includes("break-words"));
  assert.ok(page.includes("break-all"));

  // No blocking native dialogs.
  assert.doesNotMatch(page, /window\.(?:prompt|confirm|alert)\b/);
  assert.doesNotMatch(page, /\b(?:prompt|confirm|alert)\(/);
});

test("AdminShell adds the /admin/sales-strategy nav entry, alias and preserves shared nav wiring", () => {
  assert.ok(adminShell.includes("Lightbulb"));
  assert.match(
    adminShell,
    /href: "\/admin\/sales-strategy",\s*label: "Chiến lược doanh số",\s*icon: Lightbulb,\s*group: "Khách hàng & bán hàng",\s*roles: \["ADMIN"\],/,
  );
  assert.ok(adminShell.includes('"/admin/sales-strategy":'));
  assert.ok(adminShell.includes("sales strategy chien luoc doanh so"));

  // Existing nav entries and shared mobile/desktop wiring remain intact.
  for (const href of [
    "/admin/opportunities",
    "/admin/waitlist",
    "/admin/loyalty",
    "/admin/chat-leads",
  ]) {
    assert.ok(adminShell.includes(`href: "${href}"`), `existing nav href ${href}`);
    assert.ok(adminShell.includes(`"${href}":`), `existing search alias ${href}`);
  }
  assert.match(adminShell, /const ADMIN_CRM_NAV_ITEMS: AdminNavItem\[\] = \[/);
  assert.match(adminShell, /const NAV_ITEMS: AdminNavItem\[\] = \[\.\.\.ADMIN_NAV_ITEMS, \.\.\.ADMIN_CRM_NAV_ITEMS\];/);
  assert.match(adminShell, /const hasDeeperMatch = NAV_ITEMS\.some\(/);
  assert.match(adminShell, /\(\) => NAV_ITEMS\.filter\(\(item\) => !item\.roles/);
  assert.doesNotMatch(adminShell, /const hasDeeperMatch = ADMIN_NAV_ITEMS\.some\(/);
  assert.doesNotMatch(adminShell, /\(\) => ADMIN_NAV_ITEMS\.filter\(\(item\) => !item\.roles/);
});
