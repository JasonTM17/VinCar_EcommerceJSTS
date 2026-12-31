import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const component = readFileSync(
  new URL("../components/admin/AdminAiInsightPanel.tsx", import.meta.url),
  "utf8",
);
const page = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
const analyticsPage = readFileSync(
  new URL("../app/admin/analytics/page.tsx", import.meta.url),
  "utf8",
);
const financePage = readFileSync(
  new URL("../app/admin/finance/page.tsx", import.meta.url),
  "utf8",
);
const ownerFinancePage = readFileSync(
  new URL("../app/admin/finance/owner/page.tsx", import.meta.url),
  "utf8",
);

test("AI insight panel uses existing admin assistant endpoints with the stored auth token", () => {
  assert.match(component, /apiFetch<Snapshot>\("\/admin\/assistant\/snapshot", \{ token: token\(\) \}\)/);
  assert.match(component, /apiFetch<ConsultResult>\("\/admin\/assistant\/consult", \{/);
  assert.match(component, /method: "POST",/);
  assert.match(component, /token: token\(\),/);
  assert.match(component, /timeoutMs: 30_000,/);
  assert.match(component, /body: JSON\.stringify\(\{ question: trimmed \}\)/);
  assert.match(component, /const token = \(\) => localStorage\.getItem\(STORAGE_KEYS\.token\);/);
  assert.match(component, /import \{ STORAGE_KEYS \} from "@\/lib\/storage-keys";/);
  // The embedded panel stays self-contained; admin/page.tsx must not duplicate calls.
  assert.doesNotMatch(page, /\/admin\/assistant\/consult|\/admin\/assistant\/snapshot/);
  assert.doesNotMatch(component, /\/admin\/assistant\/consults/);
});

test("feature flag is read fail-closed but unknown still lets the API enforce", () => {
  assert.match(component, /useFeatureFlag\("RAG_ADMIN_ASSISTANT_ENABLED"\)/);
  assert.match(component, /import \{ useFeatureFlag \} from "@\/lib\/feature-flags";/);
  assert.match(component, /if \(assistantEnabled === false\) \{\s*setSnapshot\(null\);/);
  // Only explicit false short-circuits; null/unknown keeps rendering and fetching.
  assert.doesNotMatch(component, /assistantEnabled !== true/);
  assert.match(component, /const showDisabled = assistantEnabled === false \|\| disabledByError;/);
  assert.match(component, /RAG_ADMIN_ASSISTANT_ENABLED trong mục Cờ tính năng để sử dụng trợ lý\./);
  assert.match(
    component,
    /const disabledByError = isAssistantDisabled\(snapshotError\) \|\| isAssistantDisabled\(consultError\);/,
  );
});

test("consult response normalization handles mode, answer, citations and snapshot safely", () => {
  assert.match(component, /function normalizeCitations\(value: unknown\): Citation\[\]/);
  assert.match(component, /if \(!Array\.isArray\(value\)\) return \[\];/);
  assert.match(component, /function normalizeConsultResult\(raw: ConsultResult \| null \| undefined\): ConsultResult/);
  assert.match(component, /mode: source\.mode === "llm" \? "llm" : "extractive"/);
  assert.match(component, /citations: normalizeCitations\(source\.citations\)/);
  assert.match(component, /snapshot: normalizeSnapshot\(source\.snapshot\) \?\? \{ windowDays: 30 \}/);
  assert.match(component, /function normalizeSnapshot\(raw: Snapshot \| null \| undefined\): Snapshot \| null/);
  assert.match(
    component,
    /windowDays: typeof raw\.windowDays === "number" && raw\.windowDays > 0 \? raw\.windowDays : 30,/,
  );
  assert.match(component, /revenueOpportunities: opportunities,/);
  assert.match(component, /riskAlerts: risks,/);
  // Citation links only render safe root-relative internal paths.
  assert.match(component, /entry\.href\.startsWith\("\/"\) && isSafeInternalPath\(entry\.href\)/);
  assert.match(component, /import \{ isSafeInternalPath \} from "@\/lib\/formatters";/);
  assert.match(component, /const normalized = normalizeConsultResult\(response\);/);
  assert.match(component, /setSnapshot\(normalized\.snapshot\)/);
});

test("panel surfaces top revenue opportunities and risk indicators from the snapshot", () => {
  assert.match(component, /function buildTopInsights\(snapshot: Snapshot \| null\): InsightItem\[\]/);
  assert.match(component, /\(snapshot\.revenueOpportunities \?\? \[\]\)\.slice\(0, 3\)/);
  assert.match(component, /const riskLimit = Math\.min\(3, 4 - opportunities\.length\);/);
  assert.match(component, /\(snapshot\.riskAlerts \?\? \[\]\)\.slice\(0, Math\.max\(0, riskLimit\)\)/);
  assert.match(component, /impactVnd: entry\.impactVnd/);
  assert.match(component, /vnd\(entry\.impactVnd\)/);
  assert.match(component, /BigInt\(value\)\.toLocaleString\("vi-VN"\)/);
  assert.match(component, /entry\.kind === "risk" \? `Rủi ro · \$\{ui\.label\}` : ui\.label/);
  assert.match(component, /const insights = useMemo\(\(\) => buildTopInsights\(snapshot\), \[snapshot\]\);/);
});

test("suggested admin prompts cover revenue, opportunity, inventory, refund, marketing and risk", () => {
  for (const prompt of [
    "Doanh thu 30 ngày qua thay đổi thế nào?",
    "Cơ hội tăng doanh thu nào nên làm trước?",
    "Dòng xe nào đang thiếu tồn kho?",
    "Tình hình hoàn cọc cần xử lý ra sao?",
    "Chiến dịch marketing nào đang hiệu quả?",
    "Khách hàng nào có rủi ro hủy đơn?",
  ]) {
    assert.ok(component.includes(`"${prompt}"`), `missing suggested prompt: ${prompt}`);
  }
  assert.match(component, /SUGGESTED_PROMPTS\.map\(\(prompt\) => \(/);
  assert.match(component, /onClick=\{\(\) => void ask\(prompt\)\}/);
});

test("answer rendering reuses FormattedAnswer with mode badge, citations and retry flow", () => {
  assert.match(component, /import \{ FormattedAnswer \} from "@\/components\/common\/FormattedAnswer";/);
  assert.match(component, /<FormattedAnswer text=\{result\.answer\} \/>/);
  assert.match(component, /function ModeBadge\(\{ mode \}: \{ mode: ConsultResult\["mode"\] \}\)/);
  assert.match(component, /isLlm \? "Mô hình ngôn ngữ \(LLM\)" : "Trích xuất"/);
  assert.match(component, /<ModeBadge mode=\{result\.mode\} \/>/);
  assert.match(component, /function CitationList\(\{ citations \}: \{ citations: Citation\[\] \}\)/);
  assert.match(component, /role="list" aria-label="Nguồn tham chiếu"/);
  assert.match(component, /<CitationList citations=\{result\.citations \?\? \[\]\} \/>/);
  assert.match(component, /setConsultError\(apiErrorMessageVi\(e\)\)/);
  assert.match(component, /onClick=\{\(\) => void ask\(lastQuestion\)\}/);
  assert.match(component, /onClick=\{\(\) => void loadSnapshot\(\)\}/);
  assert.match(component, /onClick=\{\(\) => void ask\(lastQuestion\)\}/);
  assert.match(component, /title="Không phân tích được câu hỏi"/);
  assert.match(component, /title="Không tải được tín hiệu AI"/);
  // Deep-consult link points at the dedicated assistant page.
  assert.match(component, /href="\/admin\/assistant"/);
  assert.match(component, /Tư vấn chuyên sâu &amp; lịch sử/);
});

test("panel is accessible: landmarks, live regions, focus rings and 44px targets", () => {
  assert.match(component, /aria-labelledby="admin-ai-insight-heading"/);
  assert.match(component, /id="admin-ai-insight-heading"/);
  assert.match(component, /aria-busy=\{busy \|\| \(snapshotLoading && !snapshot\)\}/);
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /role="status" aria-live="polite"/);
  assert.match(component, /role="listitem"/);
  assert.ok((component.match(/min-h-11/g) ?? []).length >= 5, "touch targets use min-h-11");
  assert.match(component, /focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
  assert.match(component, /focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
  assert.match(component, /<label htmlFor="admin-ai-insight-question" className="sr-only">/);
  assert.match(component, /id="admin-ai-insight-question"/);
  assert.match(component, /aria-label="Câu hỏi phân tích cho AI"/);
  // Prompts and submit button are disabled while a consult is in flight.
  assert.match(component, /disabled=\{busy\}/);
  assert.match(component, /disabled=\{busy \|\| question\.trim\(\)\.length === 0\}/);
  assert.match(component, /loading=\{busy\}/);
  // No browser blocking dialogs or nested interactive anchors.
  assert.doesNotMatch(component, /window\.(alert|confirm|prompt)\(/);
  assert.match(component, /<button[\s\S]*?type="button"[\s\S]*?onClick=\{\(\) => void ask\(prompt\)\}/);
});

test("panel is admin-only and wired into the admin dashboard after KPI cards without touching order loading", () => {
  assert.match(component, /if \(role && role !== "ADMIN"\) return null;/);
  assert.match(page, /import \{ AdminAiInsightPanel \} from "@\/components\/admin\/AdminAiInsightPanel";/);
  assert.match(page, /<AdminAiInsightPanel role=\{role\} \/>/);
  const adminStart = page.indexOf('{/* ADMIN executive cockpit */}');
  const managerStart = page.indexOf('{/* DEALER_MANAGER regional cockpit */}');
  const panelIndex = page.indexOf("<AdminAiInsightPanel role={role} />");
  const analyticsIndex = page.indexOf('aria-label="Chỉ số vận hành toàn sàn (mọi thời điểm)"');
  assert.ok(adminStart >= 0 && managerStart > adminStart);
  assert.ok(analyticsIndex > adminStart && analyticsIndex < panelIndex, "panel sits after KPI cards");
  assert.ok(panelIndex < managerStart, "panel stays inside the ADMIN cockpit block");
  // Existing order-loading behavior is untouched by this feature.
  assert.match(page, /const loadSeqAtStart = loadSeqRef\.current;/);
  assert.match(page, /const requestSeq = \+\+loadMoreReqRef\.current;/);
  assert.match(page, /\/admin\/orders\?skip=\$\{offset\}&take=100/);
});

test("panel supports tailored title, context, notes, prompts, placeholder and compact layout without changing defaults", () => {
  assert.match(component, /export type AdminAiInsightPanelProps = \{/);
  for (const prop of ["role", "title", "subtitle", "context", "contextNote", "prompts", "placeholder", "compact"]) {
    assert.match(component, new RegExp(`\\b${prop}\\?:`), `panel props include ${prop}`);
  }
  assert.match(component, /const DEFAULT_TITLE = "Phân tích bằng AI";/);
  assert.match(component, /const DEFAULT_SUBTITLE = "Quản trị viên · số liệu toàn hệ thống, không chứa dữ liệu khách hàng";/);
  assert.match(component, /className=\{compact \? "admin-glass-card rounded-xl p-4" : "admin-glass-card rounded-xl p-5"\}/);
  assert.match(component, /\{title\}/);
  assert.match(component, /\{subtitle\}/);
  assert.match(component, /\{context\}/);
  assert.match(component, /\{contextNote\}/);
  assert.match(component, /placeholder=\{placeholder\}/);
  assert.match(component, /const activePrompts = prompts && prompts\.length > 0 \? prompts : null;/);
  assert.match(component, /activePrompts === null/);
  assert.match(component, /<PromptButton key=\{prompt\} prompt=\{prompt\} busy=\{busy\} ask=\{ask\} \/>/);
  assert.match(component, /function PromptButton\(/);
  assert.match(component, /onClick=\{\(\) => void ask\(prompt\)\}/);
  // Admin dashboard keeps using defaults with no extra required props.
  assert.match(page, /<AdminAiInsightPanel role=\{role\} \/>/);
});

test("analytics stats page embeds one tailored AI panel with selected window context and no duplicate assistant fetch", () => {
  assert.match(analyticsPage, /import \{AdminAiInsightPanel\} from "@\/components\/admin\/AdminAiInsightPanel";/);
  const panelMatches = analyticsPage.match(/<AdminAiInsightPanel\b/g) ?? [];
  assert.equal(panelMatches.length, 1, "analytics renders exactly one AI panel");
  assert.match(analyticsPage, /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/);
  assert.match(analyticsPage, /const aiContext = `Kỳ đang xem: \$\{days\} ngày`;/);
  assert.match(analyticsPage, /Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/);
  assert.match(analyticsPage, /cửa sổ 30 ngày gần nhất; kỳ đang xem chỉ là ngữ cảnh cho câu hỏi/);
  for (const topic of [
    "Phễu lái thử",
    "Doanh thu và tiền cọc",
    "Chiến dịch marketing",
    "Mẫu xe",
    "Thí nghiệm",
    "Nguồn truy cập",
  ]) {
    assert.ok(analyticsPage.includes(topic), `analytics prompts cover ${topic}`);
  }
  // Panel sits after the page heading and before the journey/experiment blocks.
  const titleIndex = analyticsPage.indexOf("Thống kê dữ liệu");
  const panelIndex = analyticsPage.indexOf("<AdminAiInsightPanel");
  const journeyIndex = analyticsPage.indexOf("<JourneyDashboard/>");
  assert.ok(titleIndex >= 0 && panelIndex > titleIndex && panelIndex < journeyIndex);
  // No page-level duplicate snapshot/consult calls.
  assert.doesNotMatch(analyticsPage, /\/admin\/assistant\/(?:consult|snapshot)/);
});

test("finance stats page embeds one tailored AI panel with report-window context and no duplicate assistant fetch", () => {
  assert.match(financePage, /import \{ AdminAiInsightPanel \} from "@\/components\/admin\/AdminAiInsightPanel";/);
  const panelMatches = financePage.match(/<AdminAiInsightPanel\b/g) ?? [];
  assert.equal(panelMatches.length, 1, "finance renders exactly one AI panel");
  assert.match(financePage, /<AdminAiInsightPanel[\s\S]*?role=\{isAdmin \? "ADMIN" : "NON_ADMIN"\}[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/);
  assert.match(financePage, /const aiContext = isReportWindowValid\(from, to\)/);
  assert.match(financePage, /`Kỳ báo cáo: \$\{from\} → \$\{to\}`/);
  assert.match(financePage, /Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/);
  assert.match(financePage, /kỳ báo cáo đang chọn chỉ là ngữ cảnh cho câu hỏi/);
  for (const topic of [
    "Doanh thu, GMV và hoa hồng",
    "Hoa hồng tích lũy",
    "Hoàn tiền",
    "Đại lý",
    "Mẫu xe",
    "Kênh thanh toán",
  ]) {
    assert.ok(financePage.includes(topic), `finance prompts cover ${topic}`);
  }
  // Panel sits after the report-period filters and before financial stats.
  const periodCardIndex = financePage.indexOf('<Card title="Kỳ báo cáo">');
  const panelIndex = financePage.indexOf("<AdminAiInsightPanel");
  const statsCardIndex = financePage.indexOf('title="Thống kê tài chính"');
  assert.ok(periodCardIndex >= 0 && panelIndex > periodCardIndex && panelIndex < statsCardIndex);
  assert.doesNotMatch(financePage, /\/admin\/assistant\/(?:consult|snapshot)/);
});

test("owner finance page embeds one tailored AI panel for P&L, cash flow, budget, concentration, alerts and scenarios", () => {
  assert.match(ownerFinancePage, /import \{ AdminAiInsightPanel \} from "@\/components\/admin\/AdminAiInsightPanel";/);
  const panelMatches = ownerFinancePage.match(/<AdminAiInsightPanel\b/g) ?? [];
  assert.equal(panelMatches.length, 1, "owner finance renders exactly one AI panel");
  assert.match(ownerFinancePage, /<AdminAiInsightPanel[\s\S]*?role="ADMIN"[\s\S]*?context=\{aiContext\}[\s\S]*?contextNote=\{aiContextNote\}[\s\S]*?prompts=\{aiPrompts\}/);
  assert.match(ownerFinancePage, /const aiContext = isReportWindowValid\(from, to\)/);
  assert.match(ownerFinancePage, /`Kỳ báo cáo: \$\{from\} → \$\{to\} · \$\{granularity === "DAILY" \? "theo ngày" : "theo tháng"\}`/);
  assert.match(ownerFinancePage, /Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất/);
  assert.match(ownerFinancePage, /kỳ báo cáo đang chọn chỉ là ngữ cảnh cho câu hỏi/);
  for (const topic of [
    "Lợi nhuận vận hành",
    "Dòng tiền thuần",
    "vượt ngân sách",
    "tập trung doanh thu",
    "Cảnh báo điều hành",
    "Kịch bản tăng trưởng",
  ]) {
    assert.ok(ownerFinancePage.includes(topic), `owner finance prompts cover ${topic}`);
  }
  // Panel sits after period selection / errors and before the loaded report body.
  const periodCardIndex = ownerFinancePage.indexOf('<Card title="Kỳ báo cáo">');
  const panelIndex = ownerFinancePage.indexOf("<AdminAiInsightPanel");
  const pnlIndex = ownerFinancePage.indexOf("Báo cáo lãi lỗ");
  assert.ok(periodCardIndex >= 0 && panelIndex > periodCardIndex && panelIndex < pnlIndex);
  assert.doesNotMatch(ownerFinancePage, /\/admin\/assistant\/(?:consult|snapshot)/);
});

test("panel copy stays accessible and honest across pages with focus rings and live regions", () => {
  for (const source of [analyticsPage, financePage, ownerFinancePage, component]) {
    assert.doesNotMatch(source, /window\.(alert|confirm|prompt)\(/);
  }
  // Context is plain text in React (never raw HTML).
  assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  assert.match(component, /aria-labelledby="admin-ai-insight-heading"/);
  assert.match(component, /role="status" aria-live="polite"/);
  assert.match(component, /<div aria-live="polite" aria-atomic="false">/);
  assert.match(component, /min-h-11/);
  assert.match(component, /focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
});
