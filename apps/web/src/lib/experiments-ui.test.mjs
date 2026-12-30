import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const panel = readSource("../components/admin/ExperimentPanel.tsx");
const page = readSource("../app/admin/analytics/page.tsx");

test("admin analytics page wires ExperimentPanel without removing JourneyDashboard", () => {
  assert.match(page, /import \{ExperimentPanel\} from "@\/components\/admin\/ExperimentPanel"/);
  assert.match(page, /<JourneyDashboard\/>/);
  assert.match(page, /<ExperimentPanel\/>/);
  assert.ok(page.indexOf("<JourneyDashboard/>") < page.indexOf("<ExperimentPanel/>"));
});

test("experiment panel fetches the admin endpoint with the auth token and funnelDashboard gate", () => {
  assert.match(panel, /"\/admin\/feature-flags"/);
  assert.match(panel, /flag\.key === "funnelDashboard" && flag\.enabled/);
  assert.match(panel, /\/admin\/analytics\/experiments\?\$\{params\.toString\(\)\}/);
  assert.match(panel, /token: localStorage\.getItem\(STORAGE_KEYS\.token\)/);
  assert.match(panel, /STORAGE_KEYS\.token/);
  assert.match(panel, /new AbortController\(\)/);
  assert.match(panel, /signal: controller\.signal/);
  assert.match(panel, /controller\.abort\(\)/);
  assert.match(panel, /mdeRelative: String\(applied\.mdePercent \/ 100\)/);
  assert.doesNotMatch(
    panel,
    /new URLSearchParams\(\{\s*baselineRate:/,
    "baselineRate must be conditional so auto mode can omit it",
  );
});

test("experiment panel has labelled, touch-sized controls with visible focus rings and defaults 5%/10%", () => {
  assert.match(panel, /START_BASELINE_PERCENT = 5/);
  assert.match(panel, /START_MDE_PERCENT = 10/);
  assert.match(panel, /htmlFor="experiment-baseline"/);
  assert.match(panel, /id="experiment-baseline"/);
  assert.match(panel, /Tỷ lệ cơ sở giả định \(%\)/);
  assert.match(panel, /htmlFor="experiment-mde"/);
  assert.match(panel, /id="experiment-mde"/);
  assert.match(panel, /Mức cải thiện tương đối tối thiểu \(%\)/);
  assert.match(panel, /focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(panel, /min-h-11/);
  assert.match(panel, /htmlType="submit"/);
  assert.match(panel, /Cập nhật/);
  assert.match(panel, /grid gap-3 sm:grid-cols-2/);
});

test("auto baseline mode is an accessible opt-in toggle that is off by default", () => {
  assert.match(panel, /const \[draftAutoBaseline, setDraftAutoBaseline\] = useState\(false\)/);
  assert.match(panel, /baselinePercent: START_BASELINE_PERCENT,\s*mdePercent: START_MDE_PERCENT,\s*autoBaseline: false,/);
  assert.match(panel, /htmlFor="experiment-auto-baseline"/);
  assert.match(panel, /id="experiment-auto-baseline"/);
  assert.match(panel, /name="autoBaseline"/);
  assert.match(panel, /type="checkbox"/);
  assert.match(panel, /checked=\{draftAutoBaseline\}/);
  assert.match(panel, /onChange=\{\(event\) => setDraftAutoBaseline\(event\.target\.checked\)\}/);
  assert.match(panel, /Tự động dùng tỷ lệ nhóm đối chứng/);
  assert.match(panel, /aria-describedby=\{draftAutoBaseline \? "experiment-auto-baseline-hint" : undefined\}/);
  assert.match(panel, /className="flex min-h-11 cursor-pointer items-center gap-2/);
  assert.match(panel, /className=\{`h-5 w-5 accent-\[#0066CC\] \$\{FOCUS\}`\}/);
});

test("auto mode omits baselineRate from the request and explains the server assumption", () => {
  // Query is built with mdeRelative only; baselineRate is set only in manual mode.
  assert.match(
    panel,
    /const params = new URLSearchParams\(\{\s*mdeRelative: String\(applied\.mdePercent \/ 100\),\s*\}\);\s*if \(!applied\.autoBaseline\) \{\s*params\.set\("baselineRate", String\(applied\.baselinePercent \/ 100\)\);\s*\}/,
  );
  assert.match(panel, /params\.set\("baselineRate"/);
  // Applied state carries the toggle so the query key/effect refetches when it flips.
  assert.match(panel, /setApplied\(\{ baselinePercent, mdePercent, autoBaseline: draftAutoBaseline \}\);/);
  assert.match(panel, /\}, \[enabled, applied, experiment, reloadKey\]\);/);
  // Manual baseline input is disabled while auto is checked and manual validation is skipped.
  assert.match(panel, /disabled=\{draftAutoBaseline\}/);
  assert.match(panel, /let baselinePercent = START_BASELINE_PERCENT;\s*if \(!draftAutoBaseline\) \{/);
  assert.match(panel, /if \(!draftAutoBaseline && baselinePercent \* \(1 \+ mdePercent \/ 100\) >= 100\)/);
  // The checked mode explains where the server baseline comes from and the fallback.
  assert.match(panel, /id="experiment-auto-baseline-hint"/);
  assert.match(
    panel,
    /Tỷ lệ cơ sở do máy chủ tự lấy từ nhóm đối chứng quan sát được, hoặc dùng giả định 5% nếu chưa có dữ liệu\./,
  );
});

test("experiment panel has an accessible three-experiment selector and sends the experiment param", () => {
  assert.match(panel, /type ExperimentName = "home_resume" \| "pdp_cta" \| "voucher_offer"/);
  assert.match(panel, /type Group = "control" \| "personal" \| "variant"/);
  assert.match(panel, /htmlFor="experiment-name"/);
  assert.match(panel, /id="experiment-name"/);
  assert.match(panel, /name="experiment"/);
  assert.match(panel, /<select/);
  assert.match(panel, /EXPERIMENT_OPTIONS\.map\(\(option\) =>/);
  assert.match(panel, /Tiếp tục hành trình \(home_resume\)/);
  assert.match(panel, /CTA trang chi tiết xe \(pdp_cta\)/);
  assert.match(panel, /Ưu đãi mã giảm giá \(voucher_offer\)/);
  assert.match(panel, /params\.set\("experiment", experiment\)/);
  assert.match(panel, /className=\{`min-h-11 w-full max-w-md rounded border border-slate-300/);
  assert.match(panel, /variant: "Nhóm biến thể \(variant\)"/);
  // Changing the experiment refetches; auto-baseline and no local winner logic stay intact.
  assert.match(panel, /useState<ExperimentName>\("home_resume"\)/);
  assert.match(panel, /const \[experiment, setExperiment\]/);
  assert.doesNotMatch(panel, /evaluation\.pValue\s*[<>]/);
});

test("experiment panel shows loading, error and retry states", () => {
  assert.match(panel, /role="status"/);
  assert.match(panel, /Đang tải thí nghiệm…/);
  assert.match(panel, /<Alert type="error" showIcon title=\{failed\} \/>/);
  assert.match(panel, /apiErrorMessageVi\(error\)/);
  assert.match(panel, /Thử lại/);
  assert.match(panel, /setReloadKey\(\(value\) => value \+ 1\)/);
  assert.match(panel, /aria-live="polite"/);
});

test("experiment panel renders the sample-size plan, observed arms and honest metrics", () => {
  assert.match(panel, /Cần \{data\.requiredPerArm\.toLocaleString\("vi-VN"\)\} phiên mỗi nhánh/);
  assert.match(panel, /Tổng \{data\.totalRequired\.toLocaleString\("vi-VN"\)\} phiên/);
  assert.match(panel, /ARM_LABELS/);
  assert.match(panel, /data\.arms\.map/);
  assert.match(panel, /Phiên/);
  assert.match(panel, /Chuyển đổi/);
  assert.match(panel, /p-value \(hai phía\)/);
  assert.match(panel, /Khoảng tin cậy 95% cho chênh lệch/);
  assert.match(panel, /điểm phần trăm/);
  assert.match(panel, /Còn thiếu \{evaluation\.sampleRemaining\.toLocaleString\("vi-VN"\)\} phiên/);
  assert.match(panel, /Tương quan, không chứng minh nhân quả|tương quan, không chứng minh nhân quả/);
  assert.match(panel, /Không dừng thí nghiệm sớm chỉ vì p-value nhỏ/);
});

test("all five honest status labels are mapped from the server evaluation status", () => {
  assert.match(panel, /invalid_srm: \{ label: "Phát hiện lệch phân bổ \(SRM\)"/);
  assert.match(panel, /collect_more: \{ label: "Chưa đủ mẫu"/);
  assert.match(panel, /ship: \{ label: "Có thể triển khai"/);
  assert.match(panel, /stop: \{ label: "Dừng biến thể"/);
  assert.match(panel, /no_winner: \{ label: "Chưa có khác biệt"/);
  assert.match(panel, /STATUS_COPY\[evaluation\.status\]/);
  // Unknown/missing status falls back to "collect more", never to a winner.
  assert.match(panel, /STATUS_COPY\[evaluation\.status\] \?\? STATUS_COPY\.collect_more/);
});

test("the UI never derives a winner from p-value or lift on its own", () => {
  assert.doesNotMatch(panel, /evaluation\.pValue\s*[<>]/);
  assert.doesNotMatch(panel, /evaluation\.absoluteLift\s*>\s*0/);
  assert.doesNotMatch(panel, /evaluation\.significant\s*\?/);
  assert.doesNotMatch(panel, /["']Có thể triển khai["']\s*:/g, "status label should be defined only in STATUS_COPY");
  const shipOccurrences = panel.match(/Có thể triển khai/g) ?? [];
  assert.equal(shipOccurrences.length, 1, "winner copy appears only in the status map");
});
