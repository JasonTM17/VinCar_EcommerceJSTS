import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

/** Money/account pages whose dialogs submit through one page-level error state. */
const MONEY_PAGES = ["marketing", "fees", "finance", "sellers"];

test("every modal on a money page renders its save error inside the dialog", () => {
  // The page-level Alert sits behind the open Modal's mask, so a rejected save
  // reads as a dead button. Each <Modal> body must carry a ModalFormError.
  for (const page of MONEY_PAGES) {
    const source = sourceOf(`../app/admin/${page}/page.tsx`);
    const modals = source.match(/<Modal\b/g)?.length ?? 0;
    const guarded = source.match(/<ModalFormError/g)?.length ?? 0;
    assert.ok(modals > 0, `${page} still has its dialogs`);
    assert.equal(guarded, modals, `${page}: one ModalFormError per <Modal> (${guarded}/${modals})`);
  }
});

test("the refund queue reads a paged response and shows the whole-queue total", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");

  // Server-side paging: the request carries page+limit and the screen renders
  // meta.total instead of the length of one page.
  assert.match(source, /limit: String\(REFUND_PAGE_SIZE\)/);
  assert.match(source, /page: String\(refundPage\)/);
  assert.match(source, /queue\?\.meta\?\.total/);
  assert.match(source, /const REFUND_PAGE_SIZE = \d+/);
  assert.match(source, /\$\{refundTotal\.toLocaleString\("vi-VN"\)\} yêu cầu hoàn tiền/);
  assert.match(source, /onChange: \(nextPage\) => setRefundPage\(nextPage\)/);
  // A filter change must restart at page 1 or the operator lands on an empty page.
  assert.match(source, /setRefundFilter\(value as string\);\s*\n?\s*setRefundPage\(1\);/);
});

test("the ledger reads a paged response and shows the whole-ledger total", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");

  // The ledger used to arrive as `take: 200` with no total, so the cap was
  // invisible and older postings were unreachable. The screen must page
  // server-side and render meta.total.
  assert.match(source, /const LEDGER_PAGE_SIZE = \d+/);
  assert.match(source, /limit: String\(LEDGER_PAGE_SIZE\)/);
  assert.match(source, /page: String\(ledgerPage\)/);
  assert.match(source, /ledgerTotal\.toLocaleString\("vi-VN"\)\} bút toán/);
  assert.match(source, /onChange: \(nextPage\) => setLedgerPage\(nextPage\)/);
  // A dealer filter change must restart at page 1.
  assert.match(source, /setLedgerDealerId\(value\);\s*\n?\s*setLedgerPage\(1\);/);
  // Tolerance for an older API build that still answers with a bare array.
  assert.match(source, /Array\.isArray\(queue\) \? queue : Array\.isArray\(queue\?\.data\)/);
});

test("unmatched admin URLs render the admin-scoped 404 instead of the shopper one", () => {
  const catchAll = sourceOf("../app/admin/[...missing]/page.tsx");

  assert.match(catchAll, /notFound\(\)/);
  assert.ok(sourceOf("../app/admin/not-found.tsx").includes("Không có trang quản trị này"));
  assert.ok(sourceOf("../app/admin/error.tsx").includes("retry"));
});
