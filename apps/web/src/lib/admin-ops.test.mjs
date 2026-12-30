import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

test("admin orders load-more tracks raw server offset and handles duplicate pages without false exhaustion", () => {
  const source = sourceOf("../app/admin/page.tsx");

  // Offset is raw rows fetched, seeded from the initial unfiltered page length.
  assert.match(source, /const orderOffsetRef = useRef\(0\);/);
  assert.ok((source.match(/orderOffsetRef\.current = rawOrders\.length;/g) ?? []).length >= 2);
  assert.ok((source.match(/setOrderOffset\(rawOrders\.length\);/g) ?? []).length >= 2);
  assert.match(source, /\/admin\/orders\?skip=\$\{offset\}&take=100/);
  assert.doesNotMatch(source, /\/admin\/orders\?skip=\$\{orders\.length\}/);

  // Stale pagination responses from a previous load/period are ignored.
  assert.match(source, /const loadSeqAtStart = loadSeqRef\.current;/);
  assert.match(source, /const requestSeq = \+\+loadMoreReqRef\.current;/);
  assert.match(
    source,
    /if \(loadSeqAtStart !== loadSeqRef\.current \|\| requestSeq !== loadMoreReqRef\.current\) return;/,
  );
  assert.match(source, /loadMoreReqRef\.current \+= 1;\s*setLoadingMoreOrders\(false\);/);

  // Only a raw empty page ends history and updates the total to loaded rows.
  assert.match(
    source,
    /if \(items\.length === 0\) \{\s*setOrdersExhausted\(true\);\s*setOrderListShifted\(false\);\s*setOrderTotal\(orders\.length\);/,
  );
  // Raw rows advance the cursor by items.length before deduplication.
  assert.match(source, /const nextOffset = offset \+ items\.length;/);
  assert.match(source, /orderOffsetRef\.current = nextOffset;\s*setOrderOffset\(nextOffset\);/);
  // A duplicate-only page advances offset, keeps the button visible and warns;
  // it must never claim exhaustion or shrink the total to visible rows.
  assert.match(source, /const fresh = items\.filter\(\(order\) => !seen\.has\(order\.id\)\);/);
  assert.match(
    source,
    /if \(fresh\.length === 0\) \{[\s\S]*?setOrderListShifted\(true\);\s*void message\.warning\("Có đơn hàng mới ở đầu danh sách; tải lại để đồng bộ\."\);\s*return;/,
  );
  assert.doesNotMatch(source, /if \(fresh\.length === 0\) \{\s*setOrderTotal\(orders\.length\)/);
  assert.match(source, /loaded && !ordersExhausted && \(orderOffset < orderTotal \|\| orderListShifted\)/);
  assert.doesNotMatch(source, /20_000/);
});

test("admin dashboard funnel counts and money come from the same settlement period", () => {
  const source = sourceOf("../app/admin/page.tsx");

  assert.match(source, /const settlementFunnel = settlementStats\?\.funnel;/);
  assert.match(source, /const funnelTotalOrders = settlementFunnel\?\.totalCount \?\? 0;/);
  assert.match(source, /const funnelPending = settlementFunnel\?\.pendingCount \?\? 0;/);
  assert.match(source, /const funnelCancelled = settlementFunnel\?\.cancelledCount \?\? 0;/);
  assert.match(source, /const funnelDelivered = settlementFunnel\?\.deliveredCount \?\? 0;/);
  assert.match(source, /const funnelAllocated = settlementFunnel\?\.allocatedCount \?\? 0;/);
  assert.match(source, /const funnelPaid = settlementFunnel\?\.paidCumulativeCount \?\? 0;/);
  // The old funnel mixed all-time analytics counts with period money.
  assert.doesNotMatch(source, /const funnelTotalOrders = analytics\?/);
  assert.doesNotMatch(source, /analytics\?\.orders\.byStatus/);
  assert.match(source, /settlementFunnel\?\.paidCumulativeValueVnd \?\? settlementFunnel\?\.depositPaidValueVnd/);
  assert.match(source, /title="Phễu chuyển đổi theo kỳ"/);
  assert.match(source, /Kỳ \{selectedPeriodLabel\}/);
  // All-time analytics cards stay visibly separated as "Toàn sàn".
  assert.ok((source.match(/meta="Toàn sàn"/g) ?? []).length >= 4);
  assert.match(source, /aria-label="Chỉ số vận hành toàn sàn \(mọi thời điểm\)"/);
  // Changing the period reloads the loaders that feed both counts and money.
  assert.match(source, /const range = computePeriodRange\(periodKey\);/);
  assert.match(source, /\}, \[periodKey\]\);/);
});

test("finance loaders use per-loader request sequences and ignore stale responses/errors/loaded flags", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");
  const loaders = [
    ["revenue", "revenueSeq", "setRevenueLoaded"],
    ["stats", "statsSeq", "setStatsLoaded"],
    ["insights", "insightsSeq", "setInsightsLoaded"],
    ["rules", "rulesSeq", "setRulesLoaded"],
    ["payouts", "payoutsSeq", "setPayoutsLoaded"],
    ["ledger", "ledgerSeq", "setLedgerLoaded"],
    ["dealers", "dealersSeq", null],
    ["refunds", "refundsSeq", "setRefundsLoaded"],
  ];

  for (const [name, seqRef, loaderFlag] of loaders) {
    assert.match(source, new RegExp(`const ${seqRef} = useRef\\(0\\);`), `${name} has its own sequence ref`);
    const start = source.indexOf(`const load${name.charAt(0).toUpperCase()}${name.slice(1)} = useCallback`);
    assert.ok(start >= 0, `${name} loader exists`);
    const nextLoader = source.indexOf("const load", start + 10);
    const block = source.slice(start, nextLoader === -1 ? undefined : nextLoader);
    assert.match(block, new RegExp(`const seq = \\+\\+${seqRef}\\.current;`), `${name} captures a sequence`);
    const staleGuards = block.match(new RegExp(`if \\(seq !== ${seqRef}\\.current\\) return;`, "g")) ?? [];
    assert.ok(staleGuards.length >= 2, `${name} ignores stale success/error responses`);
    if (loaderFlag) {
      assert.match(block, new RegExp(`if \\(seq === ${seqRef}\\.current\\) ${loaderFlag}\\(true\\);`), `${name} guards its loaded flag`);
    }
  }
});

test("finance loader failures stay isolated per section and unrelated loaders cannot clear them", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");

  assert.match(source, /const \[sectionErrors, setSectionErrors\] = useState<Partial<Record<FinanceSectionKey, string>>>\(\{\}\);/);
  assert.match(source, /const clearSectionError = useCallback\(/);
  for (const key of ["revenue", "stats", "rules", "payouts", "ledger", "dealers"]) {
    assert.match(source, new RegExp(`clearSectionError\\("${key}"\\)`), `clear only the ${key} section error`);
  }
  // Loader bodies must not write the shared action/error banner state.
  for (const name of ["Revenue", "Stats", "Insights", "Rules", "Payouts", "Ledger", "Dealers", "Refunds"]) {
    const start = source.indexOf(`const load${name} = useCallback`);
    const nextLoader = source.indexOf("const load", start + 10);
    const retryMarker = source.indexOf("function retrySection", start + 10);
    const end = nextLoader === -1 || (retryMarker !== -1 && retryMarker < nextLoader) ? retryMarker : nextLoader;
    const block = source.slice(start, end === -1 ? undefined : end);
    assert.doesNotMatch(block, /\bsetError\(/, `${name} loader must not touch the shared error state`);
  }
  // Existing per-section errors stay on their own states.
  assert.match(source, /setInsightsError\(apiErrorMessageVi\(e\)\)/);
  assert.match(source, /setRefundsError\(apiErrorMessageVi\(e\)\)/);
  assert.match(source, /SECTION_ERROR_TITLES|FINANCE_SECTION_ERROR_TITLES/);
});

test("finance clears stale action error on report-window/granularity changes and any section retry", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");

  assert.match(source, /useEffect\(\(\) => \{\s*setError\(""\);\s*\}, \[from, to, granularity\]\);/);
  assert.match(source, /function retrySection\(key: FinanceSectionKey\) \{\s*setError\(""\);/);
  assert.match(source, /onRetry=\{\(\) => \{\s*setError\(""\);\s*void loadInsights\(\);\s*\}\}/);
  assert.match(source, /onClick=\{\(\) => \{\s*setError\(""\);\s*void loadRefunds\(\);\s*\}\}/);
});

test("finance dialogs clear stale unrelated errors whenever they open", () => {
  const source = sourceOf("../app/admin/finance/page.tsx");

  // Rule, payout and adjust modals clear the action error before opening.
  assert.match(source, /onClick=\{\(\) => \{ setError\(""\); setShowRuleForm\(true\); \}\}/);
  assert.match(source, /onClick=\{\(\) => \{ setError\(""\); setShowPayoutForm\(true\); \}\}/);
  assert.match(source, /onClick=\{\(\) => \{ setError\(""\); setShowAdjustForm\(true\); \}\}/);
  // Refund reject modal.
  assert.match(
    source,
    /onClick=\{\(\) => \{\s*setError\(""\);\s*setRejectRefundItem\(rf\);\s*setRefundNote\(""\);/,
  );
  // Payout reject inline form.
  assert.match(
    source,
    /onConfirm=\{\(\) => \{\s*setError\(""\);\s*setRejectingId\(p\.id\);\s*setRejectNote\(""\);/,
  );
  // Every modal still renders its error inside the dialog body.
  const modals = source.match(/<Modal\b/g)?.length ?? 0;
  const guarded = source.match(/<ModalFormError/g)?.length ?? 0;
  assert.ok(modals >= 4, "finance still has its dialogs");
  assert.equal(guarded, modals, "one ModalFormError per <Modal>");
});
