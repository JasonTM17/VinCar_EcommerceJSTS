import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const helpers = await import("./role-stats-ai.ts");

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const panelSource = read("../components/consult/RoleStatsAiPanel.tsx");
const gateSource = read("../components/consult/RoleStatsAiGate.tsx");
const sellerStatsSource = read("../app/seller/stats/page.tsx");
const customerStatsPageSource = read("../app/(storefront)/me/stats/page.tsx");
const mePageSource = read("../app/(storefront)/me/page.tsx");

test("normalizeStatsAiAnswer returns safe answer, mode and internal-only citations", () => {
  assert.deepEqual(helpers.normalizeStatsAiAnswer(null), { answer: "", mode: null, citations: [] });
  assert.deepEqual(helpers.normalizeStatsAiAnswer("not-an-object"), { answer: "", mode: null, citations: [] });
  assert.deepEqual(helpers.normalizeStatsAiAnswer({ answer: 42, mode: "llm" }), {
    answer: "",
    mode: "llm",
    citations: [],
  });

  const normalized = helpers.normalizeStatsAiAnswer({
    answer: "  Xin chào\n**kết quả**  ",
    mode: "llm",
    citations: [
      { title: " Giá xe ", href: "/vehicles/lv-7#reviews" },
      { title: "Tài liệu ngoài", href: "https://evil.example/x" },
      { title: "Protocol-relative", href: "//evil.example/x" },
      { title: "Backslash", href: "/\\evil" },
      { title: "Javascript", href: "javascript:alert(1)" },
      { title: "   ", href: "/ignored-empty-title" },
      { title: "Trong tài liệu" },
      "bad-entry",
    ],
  });
  assert.equal(normalized.answer, "Xin chào\n**kết quả**");
  assert.equal(normalized.mode, "llm");
  assert.equal(normalized.citations.length, 6);
  assert.deepEqual(normalized.citations[0], { title: "Giá xe", href: "/vehicles/lv-7#reviews" });
  for (const entry of normalized.citations.slice(1)) {
    assert.equal(entry.href, null, entry.title);
  }
  assert.deepEqual(normalized.citations[5], { title: "Trong tài liệu", href: null });
});

test("normalizeStatsAiAnswer never invents a mode and caps citations", () => {
  assert.equal(helpers.normalizeStatsAiAnswer({ answer: "A", mode: "extractive" }).mode, "extractive");
  assert.equal(helpers.normalizeStatsAiAnswer({ answer: "A", mode: "model" }).mode, null);
  assert.equal(helpers.normalizeStatsAiAnswer({ answer: "A", mode: "LLM" }).mode, null);
  const many = Array.from({ length: 15 }, (_, index) => ({
    title: `Nguồn ${index}`,
    href: `/nguon/${index}`,
  }));
  const capped = helpers.normalizeStatsAiAnswer({ answer: "A", mode: "llm", citations: many }).citations;
  assert.equal(capped.length, 8);
  assert.equal(helpers.statsAiModeLabel("llm"), "LLM");
  assert.equal(helpers.statsAiModeLabel("extractive"), "Extractive");
  assert.equal(helpers.statsAiModeLabel(null), "");
});

test("buildRoleConsultPath supports seller dealer scope and rejects unknown endpoints", () => {
  assert.equal(helpers.buildRoleConsultPath("/consult/seller"), "/consult/seller");
  assert.equal(helpers.buildRoleConsultPath("/consult/seller", null), "/consult/seller");
  assert.equal(helpers.buildRoleConsultPath("/consult/seller", "   "), "/consult/seller");
  assert.equal(
    helpers.buildRoleConsultPath("/consult/seller", "dealer a/b"),
    "/consult/seller?dealerId=dealer%20a%2Fb",
  );
  assert.equal(helpers.buildRoleConsultPath("/consult/buyer"), "/consult/buyer");
  assert.equal(helpers.buildRoleConsultPath("/consult/buyer", "ignored-by-panel"), "/consult/buyer?dealerId=ignored-by-panel");
  assert.equal(helpers.isRoleConsultEndpoint("/consult/seller"), true);
  assert.equal(helpers.isRoleConsultEndpoint("/consult/buyer"), true);
  assert.equal(helpers.isRoleConsultEndpoint("/admin/assistant/consult"), false);
  assert.throws(() => helpers.buildRoleConsultPath("/admin/assistant/consult"), RangeError);
});

test("seller prompts are period-aware; buyer prompts cover spending, deposits/refunds, coupons, loyalty and next steps", () => {
  const six = helpers.sellerStatsPrompts(6);
  assert.ok(six.includes("Phân tích doanh thu và biên lợi nhuận 6 tháng gần đây"));
  assert.ok(six.includes("Đơn nào đang chờ xử lý cần ưu tiên?"));
  assert.ok(six.includes("Mô hình nào đóng góp doanh thu cao nhất và tồn kho ra sao?"));
  assert.equal(new Set(six).size, six.length);

  const twelve = helpers.sellerStatsPrompts(12);
  assert.ok(twelve[0].includes("12 tháng"));
  assert.ok(!twelve[0].includes("6 tháng"));
  assert.equal(helpers.sellerStatsPrompts(99)[0], six[0]);
  assert.equal(helpers.normalizeSellerStatsMonths("3"), 3);
  assert.equal(helpers.normalizeSellerStatsMonths(undefined), 6);

  const buyer = helpers.buyerStatsPrompts();
  assert.ok(buyer.length >= 5);
  assert.equal(new Set(buyer).size, buyer.length);
  assert.ok(buyer.some((prompt) => /chi tiêu/i.test(prompt)), "spending trend prompt");
  assert.ok(buyer.some((prompt) => /cọc/i.test(prompt) && /hoàn cọc/i.test(prompt)), "deposit/refund prompt");
  assert.ok(buyer.some((prompt) => /coupon/i.test(prompt)), "coupon savings prompt");
  assert.ok(buyer.some((prompt) => /voucher/i.test(prompt) && /điểm/i.test(prompt)), "loyalty/voucher prompt");
  assert.ok(buyer.some((prompt) => /Bước tiếp theo/i.test(prompt)), "next steps prompt");
  for (const prompt of [...six, ...twelve, ...buyer]) {
    assert.ok(prompt.length > 0 && prompt.length <= 800, `prompt within API limit: ${prompt}`);
  }
});

test("normalizeConsultQuestion trims control chars, collapses whitespace and caps at 800 chars", () => {
  assert.equal(helpers.normalizeConsultQuestion(null), "");
  assert.equal(helpers.normalizeConsultQuestion(123), "");
  assert.equal(helpers.normalizeConsultQuestion("  Xin   chào\n\tbạn  "), "Xin chào bạn");
  assert.equal(helpers.normalizeConsultQuestion("a".repeat(900)).length, 800);
});

test("panel posts the question with the user's token, loading lock, retry and formatted answer/citations", () => {
  assert.match(panelSource, /^"use client";/);
  assert.match(panelSource, /import \{ FormattedAnswer \} from "@\/components\/common\/FormattedAnswer";/);
  assert.match(panelSource, /import \{ useAuth \} from "@\/hooks\/useAuth";/);
  assert.match(panelSource, /if \(authLoading \|\| !token\) return null;/);
  assert.match(panelSource, /const dealerScope = endpoint === "\/consult\/seller" \? dealerId : null;/);
  assert.match(panelSource, /const path = buildRoleConsultPath\(endpoint, dealerScope\);/);
  assert.match(panelSource, /apiFetch<unknown>\(path, \{/);
  assert.match(panelSource, /method: "POST",/);
  assert.match(panelSource, /token: requestToken,/);
  assert.match(panelSource, /timeoutMs: 30_000,/);
  assert.match(panelSource, /body: JSON\.stringify\(\{ question: trimmed \}\),/);
  assert.match(panelSource, /normalizeStatsAiAnswer\(raw\)/);
  assert.match(panelSource, /apiErrorMessageVi\(err\)/);
  assert.doesNotMatch(panelSource, /err\.message/);

  // Loading state, status announcements, error/retry and disabled lock.
  assert.match(panelSource, /setPending\(true\)/);
  assert.match(panelSource, /setStatusMessage\("Đang phân tích số liệu…"\)/);
  assert.match(panelSource, /aria-busy=\{pending\}/);
  assert.match(panelSource, /role="status"/);
  assert.match(panelSource, /aria-live="polite"/);
  assert.match(panelSource, /const disabled = pending \|\| cooldownSeconds > 0;/);
  assert.match(panelSource, /disabled=\{disabled\}/);
  assert.match(panelSource, /disabled=\{disabled \|\| question\.trim\(\)\.length === 0\}/);
  assert.match(panelSource, /role="alert"/);
  assert.match(panelSource, /onClick=\{\(\) => void ask\(lastAsked\)\}/);
  assert.match(panelSource, /Thử lại/);

  // Mode badge, structured answer and safe citation links.
  assert.match(panelSource, /result\.mode \?/);
  assert.match(panelSource, /statsAiModeLabel\(result\.mode\)/);
  assert.match(panelSource, /<FormattedAnswer text=\{result\.answer\} \/>/);
  assert.match(panelSource, /<ul aria-label="Nguồn tham chiếu"/);
  assert.match(panelSource, /citation\.href \?/);
  assert.match(panelSource, /href=\{citation\.href\}/);

  // Stale responses cannot cross token/dealer scope changes and nothing is persisted.
  assert.match(panelSource, /\}, \[token, dealerId, endpoint\]\);/);
  assert.match(panelSource, /tokenRef\.current === requestToken/);
  assert.match(panelSource, /mountedRef\.current && tokenRef\.current === requestToken && requestRef\.current === requestId/);
  assert.match(panelSource, /requestRef\.current \+= 1;/);
  assert.doesNotMatch(panelSource, /localStorage\.setItem/);
  assert.doesNotMatch(panelSource, /@autonova\.local/);
});

test("panel controls keep 44px targets and visible focus rings", () => {
  assert.match(panelSource, /min-h-11/);
  assert.match(panelSource, /focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  const interactiveChunks = panelSource.match(/<(?:button|Link|input)[\s\S]*?<\/(?:button|Link)>|<input[\s\S]*?\/>/g) ?? [];
  assert.ok(interactiveChunks.length >= 4);
  for (const chunk of interactiveChunks) {
    assert.match(chunk, /min-h-11/, chunk);
    assert.match(chunk, /FOCUS_RING/, chunk);
  }
});

test("stats AI gate hides the panel only when RAG_ROLE_CONSULT_ENABLED is explicitly false", () => {
  assert.match(gateSource, /useFeatureFlag\("RAG_ROLE_CONSULT_ENABLED"\)/);
  assert.match(gateSource, /if \(enabled === false\) return null;/);
  assert.match(gateSource, /<RoleStatsAiPanel \{\.\.\.props\} \/>/);
  assert.doesNotMatch(gateSource, /enabled !== true/);
});

test("seller stats page renders the dealer-scoped seller AI gate with period-aware prompts", () => {
  assert.match(sellerStatsSource, /import \{ RoleStatsAiGate \} from "@\/components\/consult\/RoleStatsAiGate";/);
  assert.match(sellerStatsSource, /import \{ sellerStatsPrompts \} from "@\/lib\/role-stats-ai";/);
  assert.match(sellerStatsSource, /<RoleStatsAiGate/);
  assert.match(sellerStatsSource, /endpoint="\/consult\/seller"/);
  assert.match(sellerStatsSource, /dealerId=\{scopeDealerId\}/);
  assert.match(sellerStatsSource, /prompts=\{sellerStatsPrompts\(months\)\}/);
  assert.match(sellerStatsSource, /\{scope\.ready && \(/);
});

test("customer stats page keeps the dashboard and appends the buyer AI gate", () => {
  assert.match(customerStatsPageSource, /import \{ CustomerStatsDashboard \} from "@\/components\/customer\/CustomerStatsDashboard";/);
  assert.match(customerStatsPageSource, /<CustomerStatsDashboard \/>/);
  assert.match(customerStatsPageSource, /import \{ RoleStatsAiGate \} from "@\/components\/consult\/RoleStatsAiGate";/);
  assert.match(customerStatsPageSource, /import \{ buyerStatsPrompts \} from "@\/lib\/role-stats-ai";/);
  assert.match(customerStatsPageSource, /<RoleStatsAiGate/);
  assert.match(customerStatsPageSource, /endpoint="\/consult\/buyer"/);
  assert.match(customerStatsPageSource, /prompts=\{buyerStatsPrompts\(\)\}/);
});

test("/me exposes a discoverable 44px focus-ring link to /me/stats and keeps existing AI consult", () => {
  const linkMatch = mePageSource.match(/<Link[^>]*href="\/me\/stats"[\s\S]*?<\/Link>/);
  assert.ok(linkMatch, "/me must link to /me/stats");
  assert.match(linkMatch[0], /min-h-11/);
  assert.match(linkMatch[0], /FOCUS_RING/);
  assert.match(mePageSource, /import \{ RoleConsultGate \} from "@\/components\/consult\/RoleConsultGate";/);
  assert.match(mePageSource, /<RoleConsultGate/);
});
