import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const helpers = await import("../components/consult/ai-consult-history.ts");

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const helperSource = read("../components/consult/ai-consult-history.ts");
const panelSource = read("../components/consult/RoleConsultPanel.tsx");
const gateSource = read("../components/consult/RoleConsultGate.tsx");
const pageSource = read("../app/admin/assistant/page.tsx");

test("search, mode, page and limit normalization stays bounded", () => {
  assert.equal(helpers.normalizeConsultHistorySearch(null), "");
  assert.equal(helpers.normalizeConsultHistorySearch(42), "");
  assert.equal(helpers.normalizeConsultHistorySearch("  Tồn   kho\n\ttháng  "), "Tồn kho tháng");
  assert.equal(helpers.normalizeConsultHistorySearch("a".repeat(200)).length, 100);
  assert.equal(helpers.normalizeConsultHistoryMode("llm"), "llm");
  assert.equal(helpers.normalizeConsultHistoryMode(" extractive "), "extractive");
  assert.equal(helpers.normalizeConsultHistoryMode("model"), "");
  assert.equal(helpers.normalizeConsultHistoryMode("LLM"), "");
  assert.equal(helpers.normalizeConsultHistoryPage(0), 1);
  assert.equal(helpers.normalizeConsultHistoryPage(999999), 1000);
  assert.equal(helpers.normalizeConsultHistoryPage("abc"), 1);
  assert.equal(helpers.normalizeConsultHistoryLimit(0), 1);
  assert.equal(helpers.normalizeConsultHistoryLimit(999), 50);
  assert.equal(helpers.normalizeConsultHistoryLimit(undefined), 10);
});

test("history and export paths encode filters and always page the list request", () => {
  const path = helpers.buildConsultHistoryPath({
    q: "  hoàn   cọc ",
    mode: "extractive",
    page: 2,
    limit: 10,
  });
  assert.equal(path, "/admin/assistant/consults?q=ho%C3%A0n+c%E1%BB%8Dc&mode=extractive&page=2&limit=10");
  assert.equal(
    helpers.buildConsultHistoryPath({ q: "", mode: "bad", page: 1, limit: 10 }),
    "/admin/assistant/consults?page=1&limit=10",
  );
  assert.equal(helpers.buildConsultHistoryExportPath(), "/admin/assistant/consults/export.csv");
  assert.equal(
    helpers.buildConsultHistoryExportPath({ q: "tồn kho", mode: "llm", page: 9, limit: 5 }),
    "/admin/assistant/consults/export.csv?q=t%E1%BB%93n+kho&mode=llm",
  );
});

test("normalizeConsultHistoryResponse accepts paged and legacy payloads safely", () => {
  assert.deepEqual(helpers.normalizeConsultHistoryResponse(null), {
    items: [],
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
    hasMore: false,
  });

  const paged = helpers.normalizeConsultHistoryResponse({
    items: [
      {
        id: " c1 ",
        question: "Doanh thu?",
        answer: "Ổn định",
        mode: "llm",
        createdAt: "2026-01-01T00:00:00.000Z",
        user: { name: "  Quản trị  " },
        citations: [
          { sourceType: "cms", sourceKey: "a", title: " Giá xe ", href: "/vehicles/lv-7" },
          { title: "Ngoài", href: "https://evil.example/x" },
          { title: "Protocol", href: "//evil.example/x" },
          { title: "Backslash", href: "/\\evil" },
          { title: "Javascript", href: "javascript:alert(1)" },
          { title: "   ", href: "/ignored" },
          "bad-entry",
        ],
      },
      { id: "", question: "bad" },
      null,
    ],
    total: 23,
    page: 3,
    limit: 10,
    totalPages: 3,
    hasMore: false,
  });
  assert.equal(paged.items.length, 1);
  assert.equal(paged.items[0].id, "c1");
  assert.equal(paged.items[0].user?.name, "Quản trị");
  assert.deepEqual(paged.items[0].citations?.[0], {
    sourceType: "cms",
    sourceKey: "a",
    title: "Giá xe",
    href: "/vehicles/lv-7",
  });
  assert.equal(paged.items[0].citations?.length, 5);
  for (const entry of paged.items[0].citations.slice(1)) {
    assert.equal(entry.href, null, entry.title);
  }
  assert.deepEqual(
    { total: paged.total, page: paged.page, limit: paged.limit, totalPages: paged.totalPages, hasMore: paged.hasMore },
    { total: 23, page: 3, limit: 10, totalPages: 3, hasMore: false },
  );

  const legacy = helpers.normalizeConsultHistoryResponse([
    { id: "c2", question: "Q", answer: "A", mode: "extractive", createdAt: "2026-01-01", user: null, citations: null },
  ]);
  assert.equal(legacy.items.length, 1);
  assert.equal(legacy.total, 1);
  assert.equal(legacy.page, 1);
  assert.equal(legacy.hasMore, false);
});

test("follow-up suggestions are contextual, unique, bounded and exclude the current question", () => {
  const lastQuestion = "Tôi còn khoản cọc nào phải thanh toán?";
  const buyer = helpers.buildRoleConsultFollowUps({
    endpoint: "/consult/buyer",
    lastQuestion,
    answer: "Bạn có khoản hoàn cọc đang chờ duyệt và lịch lái thử sắp tới.",
    brief: { audience: "buyer", orderCount: 1 },
  });
  assert.ok(buyer.length >= 2 && buyer.length <= 4);
  assert.ok(buyer.some((prompt) => /hoàn cọc/i.test(prompt)));
  assert.ok(buyer.some((prompt) => /lái thử/i.test(prompt)));
  assert.equal(new Set(buyer).size, buyer.length);
  assert.ok(!buyer.includes(lastQuestion));
  for (const prompt of buyer) assert.ok(prompt.length > 0 && prompt.length <= 800);

  const seller = helpers.buildRoleConsultFollowUps({
    endpoint: "/consult/seller",
    lastQuestion: "Tồn kho thế nào?",
    answer: "Showroom có đơn hoàn cọc chờ duyệt và tồn kho thấp.",
    brief: { audience: "seller", refundsRequested: 2, inStockUnits: 3, pendingPayoutVnd: "0" },
  });
  assert.ok(seller.length >= 2 && seller.length <= 4);
  assert.ok(seller.some((prompt) => /hoàn cọc/i.test(prompt)));
  assert.ok(seller.some((prompt) => /tồn kho/i.test(prompt)));
  assert.ok(!seller.includes("Tồn kho thế nào?"));
  assert.equal(new Set(seller).size, seller.length);

  const admin = helpers.buildAdminFollowUps({
    lastQuestion: "Doanh thu 7 ngày qua thay đổi thế nào?",
    answer: "Doanh thu tăng nhờ marketing và showroom dẫn đầu.",
    snapshot: {
      revenueOpportunities: [{ code: "STOCK_OUT_DEMAND" }],
      refundsRequested: 1,
      outOfStockModels: ["LV-5 SUV"],
    },
  });
  assert.ok(admin.length >= 2 && admin.length <= 4);
  assert.ok(admin.some((prompt) => /cơ hội tăng doanh thu/i.test(prompt)));
  assert.ok(admin.some((prompt) => /hoàn cọc/i.test(prompt)));
  assert.equal(new Set(admin).size, admin.length);
  assert.ok(!admin.includes("Doanh thu 7 ngày qua thay đổi thế nào?"));
  for (const prompt of admin) assert.ok(prompt.length > 0 && prompt.length <= 800);

  const emptyAdmin = helpers.buildAdminFollowUps({});
  assert.ok(emptyAdmin.length >= 2);
  assert.equal(new Set(emptyAdmin).size, emptyAdmin.length);
});

test("clipboard helper prefers the async API and falls back to a hidden textarea", () => {
  assert.match(helperSource, /navigator\.clipboard/);
  assert.match(helperSource, /navigator\.clipboard\.writeText/);
  assert.match(helperSource, /document\.createElement\("textarea"\)/);
  assert.match(helperSource, /document\.execCommand\("copy"\)/);
  assert.match(helperSource, /document\.body\.appendChild\(area\)/);
  assert.match(helperSource, /document\.body\.removeChild\(area\)/);
});

test("CSV download keeps the bearer token in the header and parses the filename", () => {
  assert.match(helperSource, /Authorization: `Bearer \$\{token\}`/);
  assert.match(helperSource, /res\.arrayBuffer\(\)/);
  assert.match(helperSource, /res\.headers\.get\("Content-Disposition"\)/);
  assert.match(helperSource, /URL\.createObjectURL\(blob\)/);
  assert.match(helperSource, /URL\.revokeObjectURL\(objectUrl\)/);
  assert.doesNotMatch(helperSource, /\?token=|&token=/);
});

test("RoleConsultPanel adds copy with live status and non-auto-sending follow-up chips", () => {
  assert.match(panelSource, /import \{ buildRoleConsultFollowUps, copyTextWithFallback \} from "\.\/ai-consult-history";/);
  assert.match(panelSource, /import \{ isSafeInternalPath \} from "@\/lib\/formatters";/);
  assert.match(panelSource, /copyTextWithFallback\(answer\)/);
  assert.match(panelSource, /onClick=\{\(\) => void copyAnswer\(\)\}/);
  assert.match(panelSource, /role="status"/);
  assert.match(panelSource, /aria-live="polite"/);
  assert.match(panelSource, /Đã sao chép câu trả lời\./);
  assert.match(panelSource, /Không thể sao chép tự động/);
  assert.match(panelSource, /min-h-11/);
  assert.match(panelSource, /focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);

  assert.match(panelSource, /buildRoleConsultFollowUps\(\{ endpoint, lastQuestion, answer, brief \}\)/);
  assert.match(panelSource, /Câu hỏi tiếp theo/);
  const followUpSection = panelSource.slice(panelSource.indexOf("Câu hỏi tiếp theo"));
  assert.match(followUpSection, /onClick=\{\(\) => setQuestion\(prompt\)\}/);
  // The follow-up chips only prefill the input; they never send the question automatically.
  assert.doesNotMatch(followUpSection, /void ask\(/);

  // Existing answer, mode, brief and citation rendering stays intact.
  assert.match(panelSource, /mode === "llm" \? "LLM" : "Trích xuất"/);
  assert.match(panelSource, /<BriefDetails brief=\{brief\} \/>/);
  assert.match(panelSource, /aria-label="Nguồn tham chiếu"/);
  assert.match(panelSource, /isSafeInternalPath\(citation\.href\)/);
  assert.doesNotMatch(panelSource, /dangerouslySetInnerHTML/);
});

test("RoleConsultGate feature-flag behavior is unchanged", () => {
  assert.match(gateSource, /useFeatureFlag\("RAG_ROLE_CONSULT_ENABLED"\)/);
  assert.match(gateSource, /if \(enabled === false\) return null;/);
  assert.match(gateSource, /<RoleConsultPanel \{\.\.\.props\} \/>/);
});

test("admin assistant page wires server history search, filters, pagination and CSV export", () => {
  assert.match(pageSource, /import \{[\s\S]*buildConsultHistoryPath,[\s\S]*\} from "@\/components\/consult\/ai-consult-history";/);
  assert.match(pageSource, /buildConsultHistoryPath\(\{[\s\S]*?q: params\.q,[\s\S]*?mode: params\.mode,[\s\S]*?page: params\.page,[\s\S]*?limit: CONSULT_HISTORY_PAGE_SIZE,[\s\S]*?\}\)/);
  assert.match(pageSource, /apiFetch<unknown>\(path, \{ token: token\(\) \}\)/);
  assert.match(pageSource, /normalizeConsultHistoryResponse\(raw\)/);
  assert.match(pageSource, /aria-label="Tìm trong lịch sử tư vấn"/);
  assert.match(pageSource, /aria-label="Lọc theo chế độ trả lời"/);
  assert.match(pageSource, /onPressEnter=\{applyHistoryFilters\}/);
  assert.match(pageSource, /onClick=\{applyHistoryFilters\}/);
  assert.match(pageSource, /onClick=\{resetHistoryFilters\}/);
  assert.match(pageSource, /Xóa bộ lọc/);
  assert.match(pageSource, /current: history\.page,/);
  assert.match(pageSource, /pageSize: history\.limit,/);
  assert.match(pageSource, /total: history\.total,/);
  assert.match(pageSource, /onChange: \(page\) => setHistoryPage\(normalizeConsultHistoryPage\(page\)\)/);
  assert.match(pageSource, /dataSource=\{history\.items\}/);
  assert.match(pageSource, /buildConsultHistoryExportPath\(\{ q: searchQuery, mode: modeFilter \}\)/);
  assert.match(pageSource, /downloadConsultHistoryCsv\(path, token\(\)\)/);
  assert.match(pageSource, /aria-label="Xuất lịch sử tư vấn ra CSV"/);
  assert.match(pageSource, /Xuất CSV/);
});

test("admin assistant page exposes copy, expandable citations/snapshot, follow-ups and clear selection", () => {
  assert.match(pageSource, /function CopyAnswerButton\(/);
  assert.match(pageSource, /copyTextWithFallback\(text\)/);
  assert.match(pageSource, /aria-label=\{label\}/);
  assert.match(pageSource, /role="status"/);
  assert.match(pageSource, /aria-live="polite"/);
  assert.match(pageSource, /Đã sao chép câu trả lời\./);
  assert.match(pageSource, /<CopyAnswerButton text=\{result\.answer\} \/>/);
  assert.match(pageSource, /<CopyAnswerButton text=\{row\.answer\} label="Sao chép" \/>/);
  assert.match(pageSource, /Nguồn tham chiếu \(\{result\.citations\.length\}\)/);
  assert.match(pageSource, /Số liệu đã dùng \(\{result\.snapshot\.windowDays\} ngày/);
  assert.match(pageSource, /Nguồn tham chiếu \(\{row\.citations\.length\}\)/);
  assert.match(pageSource, /buildAdminFollowUps\(\{ lastQuestion: result\.question, answer: result\.answer, snapshot \}\)/);
  assert.match(pageSource, /Câu hỏi tiếp theo/);
  assert.match(pageSource, /onClick=\{\(\) => setQuestion\(prompt\)\}/);
  assert.match(pageSource, /expandedRowKeys/);
  assert.match(pageSource, /onExpandedRowsChange: \(keys\) => setExpandedRowKeys\(keys\.map\(String\)\)/);
  assert.match(pageSource, /Bỏ chọn dòng/);
  assert.match(pageSource, /onClick=\{\(\) => setExpandedRowKeys\(\[\]\)\}/);
});

test("admin assistant page keeps accessible controls and safe rendering", () => {
  assert.ok((pageSource.match(/min-h-11/g) ?? []).length >= 8, "new controls use 44px targets");
  assert.ok((pageSource.match(/focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/g) ?? []).length >= 8);
  assert.match(pageSource, /isSafeInternalPath\(citation\.href\)/);
  assert.match(pageSource, /\{assistantEnabled !== false \? \(/);
  assert.match(pageSource, /historyRequestRef/);
  assert.match(pageSource, /if \(requestId !== historyRequestRef\.current\) return;/);
  assert.doesNotMatch(pageSource, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(pageSource, /window\.(alert|confirm|prompt)\(/);
});
