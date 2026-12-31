import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  ORDER_AI_DEFAULT_QUESTION,
  adminRefundReviewApiPath,
  buildAdminRefundReviewBody,
  buildOrderAiConsultPath,
  buildOrderAiRequestBody,
  buildSellerDeliverBody,
  canReviewOrderRefunds,
  canSellerDeliverOrder,
  copyTextToClipboard,
  isRequestedRefundStatus,
  normalizeOrderAiAnswer,
  orderAiFeatureFlag,
  orderAiModeLabel,
  pendingRefundRequests,
  printOrderDetail,
} = await import("../components/orders/OrderDetailActions.ts");

const toolbarSrc = readFileSync(
  new URL("../components/orders/OrderDetailToolbar.tsx", import.meta.url),
  "utf8",
);
const actionsSrc = readFileSync(
  new URL("../components/orders/OrderDetailActions.ts", import.meta.url),
  "utf8",
);
const printCss = readFileSync(new URL("../components/orders/order-print.css", import.meta.url), "utf8");
const bodySrc = readFileSync(new URL("../components/orders/OrderDetailBody.tsx", import.meta.url), "utf8");
const dialogSrc = readFileSync(new URL("../components/orders/OrderDetailDialog.tsx", import.meta.url), "utf8");
const sellerDrawerSrc = readFileSync(
  new URL("../components/orders/SellerOrderDetailDrawer.tsx", import.meta.url),
  "utf8",
);
const adminDrawerSrc = readFileSync(
  new URL("../components/admin/OrderDetailDrawer.tsx", import.meta.url),
  "utf8",
);
const aiPanelSrc = readFileSync(new URL("../components/orders/OrderAiPanel.tsx", import.meta.url), "utf8");

test("refund review controls are role-gated and only target REQUESTED refunds", () => {
  assert.equal(canReviewOrderRefunds(undefined), true, "omitted role defaults to allowed in the staff drawer");
  assert.equal(canReviewOrderRefunds(null), true);
  assert.equal(canReviewOrderRefunds(""), true);
  assert.equal(canReviewOrderRefunds("ADMIN"), true);
  assert.equal(canReviewOrderRefunds("dealer_manager"), true);
  assert.equal(canReviewOrderRefunds("SELLER"), false);
  assert.equal(canReviewOrderRefunds("CUSTOMER"), false);

  assert.equal(isRequestedRefundStatus("REQUESTED"), true);
  assert.equal(isRequestedRefundStatus(" requested "), true);
  assert.equal(isRequestedRefundStatus("PROCESSED"), false);
  assert.equal(isRequestedRefundStatus("REJECTED"), false);
  assert.equal(isRequestedRefundStatus(null), false);

  const pending = pendingRefundRequests([
    { id: "r1", status: "REQUESTED" },
    { id: "r2", status: "PROCESSED" },
    { id: "r3", status: "requested" },
    { id: "r4", status: "REJECTED" },
  ]);
  assert.deepEqual(pending.map((refund) => refund.id), ["r1", "r3"]);
});

test("refund review paths encode ids and bodies omit an empty note", () => {
  assert.equal(adminRefundReviewApiPath("ref-1", "approve"), "/admin/refunds/ref-1/approve");
  assert.equal(adminRefundReviewApiPath("ref-1", "reject"), "/admin/refunds/ref-1/reject");
  assert.equal(adminRefundReviewApiPath("ref/1 ?x", "approve"), "/admin/refunds/ref%2F1%20%3Fx/approve");
  assert.throws(() => adminRefundReviewApiPath("", "approve"), RangeError);
  assert.throws(() => adminRefundReviewApiPath("ref-1", "delete"), RangeError);

  assert.deepEqual(buildAdminRefundReviewBody(), {});
  assert.deepEqual(buildAdminRefundReviewBody(null), {});
  assert.deepEqual(buildAdminRefundReviewBody("   "), {});
  assert.deepEqual(buildAdminRefundReviewBody("  đã đối soát  "), { note: "đã đối soát" });
});

test("seller delivery action is limited to ALLOCATED orders and sends an empty body", () => {
  assert.equal(canSellerDeliverOrder("ALLOCATED"), true);
  assert.equal(canSellerDeliverOrder(" allocated "), true);
  assert.equal(canSellerDeliverOrder("DELIVERED"), false);
  assert.equal(canSellerDeliverOrder("CANCELLED"), false);
  assert.equal(canSellerDeliverOrder("DEPOSIT_PAID"), false);
  assert.equal(canSellerDeliverOrder(null), false);
  assert.deepEqual(buildSellerDeliverBody(), {});
});

test("order AI consult paths, flags and request bodies follow the surface contract", () => {
  assert.equal(orderAiFeatureFlag("customer"), "RAG_ROLE_CONSULT_ENABLED");
  assert.equal(orderAiFeatureFlag("seller"), "RAG_ROLE_CONSULT_ENABLED");
  assert.equal(orderAiFeatureFlag("admin"), "RAG_ADMIN_ASSISTANT_ENABLED");

  assert.equal(buildOrderAiConsultPath("customer"), "/consult/buyer");
  assert.equal(buildOrderAiConsultPath("seller"), "/consult/seller");
  assert.equal(buildOrderAiConsultPath("seller", "dealer-9"), "/consult/seller?dealerId=dealer-9");
  assert.equal(buildOrderAiConsultPath("seller", " dealer?x "), "/consult/seller?dealerId=dealer%3Fx");
  assert.equal(buildOrderAiConsultPath("seller", null), "/consult/seller");
  assert.equal(buildOrderAiConsultPath("admin"), "/admin/assistant/consult");
  assert.throws(() => buildOrderAiConsultPath("other"), RangeError);

  assert.ok(ORDER_AI_DEFAULT_QUESTION.includes("trạng thái đơn hàng"));
  assert.deepEqual(buildOrderAiRequestBody("  Giải thích trạng thái  ", " ord-1 "), {
    question: "Giải thích trạng thái",
    orderId: "ord-1",
  });
  assert.equal(buildOrderAiRequestBody("", "ord-1"), null);
  assert.equal(buildOrderAiRequestBody("   ", "ord-1"), null);
  assert.equal(buildOrderAiRequestBody("Hỏi", ""), null);
  assert.equal(buildOrderAiRequestBody("Hỏi", null), null);
});

test("order AI answers normalize safely and tolerate missing or unexpected orderId echoes", () => {
  const full = normalizeOrderAiAnswer({
    answer: "  Đơn đang chờ giao xe.  ",
    mode: "llm",
    orderId: " ord-1 ",
    citations: [
      { title: "Đơn hàng", href: "/me?tab=orders" },
      { title: "Ngoài hệ thống", href: "https://evil.example/phish" },
      { title: "Giao thức", href: "//evil.example/x" },
      { href: "/hidden-no-title" },
    ],
  });
  assert.equal(full.answer, "Đơn đang chờ giao xe.");
  assert.equal(full.mode, "llm");
  assert.equal(full.orderId, "ord-1");
  assert.deepEqual(full.citations, [
    { title: "Đơn hàng", href: "/me?tab=orders" },
    { title: "Ngoài hệ thống", href: null },
    { title: "Giao thức", href: null },
  ]);

  const legacy = normalizeOrderAiAnswer({ answer: "Trả lời", mode: "extractive", citations: [] });
  assert.equal(legacy.orderId, null);
  assert.equal(legacy.mode, "extractive");

  const unknown = normalizeOrderAiAnswer({ answer: "Trả lời", mode: "magic", orderId: 42, citations: "bad" });
  assert.equal(unknown.mode, null);
  assert.equal(unknown.orderId, null);
  assert.deepEqual(unknown.citations, []);

  assert.deepEqual(normalizeOrderAiAnswer(null), { answer: "", mode: null, citations: [], orderId: null });
  assert.deepEqual(normalizeOrderAiAnswer([1, 2]), { answer: "", mode: null, citations: [], orderId: null });
  assert.equal(orderAiModeLabel("llm"), "LLM");
  assert.equal(orderAiModeLabel("extractive"), "Extractive");
  assert.equal(orderAiModeLabel(null), "");
});

test("clipboard helper uses the async clipboard and falls back to a temporary textarea", async () => {
  let copied = "";
  const ok = await copyTextToClipboard("ord-1", {
    navigator: { clipboard: { writeText: async (text) => { copied = text; } } },
    document: null,
  });
  assert.equal(ok, true);
  assert.equal(copied, "ord-1");

  const appended = [];
  let removed = false;
  const attrs = {};
  let selected = false;
  const fakeDoc = {
    createElement(tag) {
      assert.equal(tag, "textarea");
      return {
        value: "",
        style: {},
        setAttribute(name, value) { attrs[name] = value; },
        select() { selected = true; },
        setSelectionRange() {},
        focus() {},
        remove() { removed = true; },
      };
    },
    body: { appendChild(node) { appended.push(node); } },
    execCommand(command) {
      assert.equal(command, "copy");
      return true;
    },
  };
  const fallback = await copyTextToClipboard("ord-2", {
    navigator: { clipboard: { writeText: async () => { throw new Error("denied"); } } },
    document: fakeDoc,
  });
  assert.equal(fallback, true);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].value, "ord-2");
  assert.equal(attrs.readonly, "");
  assert.equal(selected, true);
  assert.equal(removed, true);

  const legacy = await copyTextToClipboard("ord-3", {
    navigator: null,
    document: fakeDoc,
  });
  assert.equal(legacy, true);
  assert.equal(appended.at(-1).value, "ord-3");

  const rejected = await copyTextToClipboard("ord-4", {
    navigator: null,
    document: { ...fakeDoc, execCommand: () => false },
  });
  assert.equal(rejected, false);

  assert.equal(await copyTextToClipboard("", { navigator: null, document: null }), false);
  assert.equal(await copyTextToClipboard("ord-5", { navigator: null, document: null }), false);
  assert.equal(await copyTextToClipboard("ord-6", { navigator: {}, document: null }), false);
});

test("print helper calls window.print safely and fails closed without print support", () => {
  let printed = 0;
  const fakeWindow = { print() { printed += 1; } };
  assert.equal(printOrderDetail(fakeWindow), true);
  assert.equal(printed, 1);
  assert.equal(printOrderDetail({}), false);
  assert.equal(printOrderDetail(null), false);
  assert.equal(printOrderDetail(undefined), false);
});

test("toolbar exposes print + copy controls with aria-live and accessible sizing", () => {
  assert.match(toolbarSrc, /import \{ copyTextToClipboard, printOrderDetail \} from "@\/components\/orders\/OrderDetailActions"/);
  assert.ok(toolbarSrc.includes("In đơn"));
  assert.ok(toolbarSrc.includes("Sao chép mã đơn"));
  assert.match(toolbarSrc, /aria-label="Sao chép mã đơn"/);
  assert.match(toolbarSrc, /role="status"[\s\S]*aria-live="polite"/);
  assert.ok(toolbarSrc.includes("min-h-11"));
  assert.ok(toolbarSrc.includes("focus-visible:ring-2"));
  assert.ok(toolbarSrc.includes("no-print"));
  assert.ok(toolbarSrc.includes("Đã sao chép mã đơn hàng."));
  assert.ok(toolbarSrc.includes("Không thể sao chép tự động."));
  assert.ok(actionsSrc.includes("navigator.clipboard") === false || actionsSrc.includes("clipboard.writeText"));
  assert.ok(actionsSrc.includes('execCommand("copy")'));
});

test("print stylesheet isolates the order sheet on A4 and hides controls/navigation", () => {
  assert.ok(printCss.includes("@media print"));
  assert.ok(printCss.includes("@page"));
  assert.ok(printCss.includes("size: A4 portrait"));
  assert.ok(printCss.includes(".order-print-root"));
  assert.ok(printCss.includes("html.order-printing body *"));
  assert.ok(printCss.includes("visibility: hidden !important"));
  assert.ok(printCss.includes(".no-print"));
  assert.ok(printCss.includes("display: none !important"));
  assert.ok(printCss.includes("break-inside: avoid !important"));
  assert.ok(printCss.includes("page-break-inside: avoid !important"));
  assert.ok(printCss.includes("background: #ffffff !important"));
});

test("all order detail surfaces mount the shared toolbar and AI panel without auto-calling", () => {
  assert.ok(bodySrc.includes('import "./order-print.css"'));
  assert.ok(bodySrc.includes("OrderDetailToolbar"));
  assert.ok(bodySrc.includes('className="order-print-root space-y-4"'));
  assert.ok(bodySrc.includes("<OrderDetailToolbar orderId={detail.id} />"));

  assert.ok(dialogSrc.includes("OrderAiPanel"));
  assert.ok(dialogSrc.includes('surface="customer"'));
  assert.equal(dialogSrc.includes("/selling"), false, "customer dialog never references staff endpoints");
  assert.equal(dialogSrc.includes("/admin/refunds"), false);
  assert.equal(dialogSrc.includes("Duyệt hoàn tiền"), false);
  assert.equal(dialogSrc.includes("Xác nhận giao xe"), false);

  assert.ok(sellerDrawerSrc.includes("orderDeliveryApiPath"));
  assert.ok(sellerDrawerSrc.includes("canSellerDeliverOrder"));
  assert.ok(sellerDrawerSrc.includes("buildSellerDeliverBody"));
  assert.ok(sellerDrawerSrc.includes("Popconfirm"));
  assert.ok(sellerDrawerSrc.includes("Xác nhận giao xe"));
  assert.ok(sellerDrawerSrc.includes("OrderAiPanel"));
  assert.ok(sellerDrawerSrc.includes('surface="seller"'));
  assert.ok(sellerDrawerSrc.includes("body: JSON.stringify(buildSellerDeliverBody())"));
  assert.ok(sellerDrawerSrc.includes("setReloadKey((key) => key + 1)"));
  assert.equal(/window\.(alert|confirm|prompt)\(/.test(sellerDrawerSrc), false);

  assert.ok(adminDrawerSrc.includes("canReviewOrderRefunds"));
  assert.ok(adminDrawerSrc.includes("isRequestedRefundStatus"));
  assert.ok(adminDrawerSrc.includes("adminRefundReviewApiPath"));
  assert.ok(adminDrawerSrc.includes("buildAdminRefundReviewBody"));
  assert.ok(adminDrawerSrc.includes("Popconfirm"));
  assert.ok(adminDrawerSrc.includes("Duyệt hoàn tiền"));
  assert.ok(adminDrawerSrc.includes("Từ chối"));
  assert.ok(adminDrawerSrc.includes('import "../orders/order-print.css"'));
  assert.ok(adminDrawerSrc.includes("OrderDetailToolbar"));
  assert.ok(adminDrawerSrc.includes('variant="dark"'));
  assert.ok(adminDrawerSrc.includes("OrderAiPanel"));
  assert.ok(adminDrawerSrc.includes('surface="admin"'));
  assert.ok(adminDrawerSrc.includes("order-print-root"));
  assert.ok(adminDrawerSrc.includes("await load();"));
  assert.equal(/window\.(alert|confirm|prompt)\(/.test(adminDrawerSrc), false);

  assert.ok(aiPanelSrc.includes("useFeatureFlag(orderAiFeatureFlag(surface))"));
  assert.ok(aiPanelSrc.includes("FormattedAnswer"));
  assert.ok(aiPanelSrc.includes("buildOrderAiConsultPath"));
  assert.ok(aiPanelSrc.includes("buildOrderAiRequestBody"));
  assert.ok(aiPanelSrc.includes('method: "POST"'));
  assert.ok(aiPanelSrc.includes("Thử lại"));
  assert.ok(aiPanelSrc.includes('role="alert"'));
  assert.ok(aiPanelSrc.includes("min-h-11"));
  assert.ok(aiPanelSrc.includes("focus-visible:ring-2"));
  const effects = aiPanelSrc.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g) ?? [];
  assert.ok(effects.length >= 3, "panel keeps reset + cooldown + cleanup effects");
  for (const effect of effects) {
    assert.equal(effect.includes("ask("), false, "AI request must only fire from user interaction");
  }
});
