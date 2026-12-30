const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";

// Per-request timeout so a hung API fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: ${method} ${API}${path} (timeout ${REQUEST_TIMEOUT_MS}ms): ${reason}`);
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

const runId = Date.now();

// The marketing flow rides the same dealer the seeded seller is bound to
// (seller@autonova.local -> dealer-hcm), so the seller portal sees exactly
// this dealer's economics. Assertions are delta-based against a baseline so
// prior e2e runs never break them.
const DEALER = "dealer-hcm";

// 1. health + logins
const health = await call("/health");
check("health returns ok", health.status === 200 && health.json.status === "ok", JSON.stringify(health.json));

const adminLogin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const admin = adminLogin.json.token;
check("admin login", [200, 201].includes(adminLogin.status) && !!admin);

const login = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
check("seeded customer login", [200, 201].includes(login.status) && !!login.json.token);

// Fresh buyer per run so coupon per-user limits are exercised deterministically.
const register = await call("/auth/register", { method: "POST", body: { email: `e2e-buyer-${runId}@autonova.local`, password: "Customer123!", name: "E2E Buyer" } });
check("fresh buyer registered", [200, 201].includes(register.status) && !!register.json.token, JSON.stringify(register.json).slice(0, 200));
const token = register.json.token;

const sellerLogin = await call("/auth/login", { method: "POST", body: { email: "seller@autonova.local", password: "Seller123!" } });
const sellerToken = sellerLogin.json.token;
check("seller login", [200, 201].includes(sellerLogin.status) && !!sellerToken, JSON.stringify(sellerLogin.json).slice(0, 200));

// 2. public marketing surface
const banners = await call("/marketing/banners?placement=HOME_STRIP");
check("banners list is public", banners.status === 200 && Array.isArray(banners.json), String(banners.status));
check("seeded strip banner present", Array.isArray(banners.json) && banners.json.some((b) => b.title?.includes("Lái thử")), JSON.stringify(banners.json).slice(0, 200));

const newsEmail = `e2e-news-${runId}@autonova.local`;
const subscribe = await call("/marketing/newsletter/subscribe", { method: "POST", body: { email: newsEmail } });
check("newsletter subscribe", subscribe.status === 201 || subscribe.status === 200, JSON.stringify(subscribe.json).slice(0, 200));
const subscribeAgain = await call("/marketing/newsletter/subscribe", { method: "POST", body: { email: newsEmail } });
check("newsletter subscribe is idempotent", subscribeAgain.status === 200 || subscribeAgain.status === 201, String(subscribeAgain.status));
const unsubscribe = await call("/marketing/newsletter/unsubscribe", { method: "POST", body: { email: newsEmail } });
check("newsletter unsubscribe succeeds", unsubscribe.status === 200 || unsubscribe.status === 201, JSON.stringify(unsubscribe.json).slice(0, 200));
const resubscribe = await call("/marketing/newsletter/subscribe", { method: "POST", body: { email: newsEmail, campaignCode: "tet-2026" } });
check("newsletter resubscribe accepts a lowercase campaign code", (resubscribe.status === 200 || resubscribe.status === 201) && resubscribe.json.status === "SUBSCRIBED", JSON.stringify(resubscribe.json).slice(0, 200));

const track = await call("/marketing/track", { method: "POST", body: { campaignCode: "TET-2026", type: "OPENED" } });
check("campaign track records an open", track.status === 201 || track.status === 200, JSON.stringify(track.json).slice(0, 200));
const trackLower = await call("/marketing/track", { method: "POST", body: { campaignCode: "tet-2026", type: "CLICKED" } });
check("campaign track accepts a lowercase campaign code", trackLower.status === 201 || trackLower.status === 200, JSON.stringify(trackLower.json).slice(0, 200));
const trackUnknown = await call("/marketing/track", { method: "POST", body: { campaignCode: "NOPE", type: "OPENED" } });
check("tracking an unknown campaign is rejected", trackUnknown.status === 400, String(trackUnknown.status));

// 3. admin marketing management
const overview = await call("/admin/marketing/overview", { token: admin });
check("marketing overview is admin-only data", overview.status === 200 && !!overview.json?.coupons, JSON.stringify(overview.json).slice(0, 200));

const couponCode = `E2E${String(runId).slice(-6)}`;
const createCoupon = await call("/admin/coupons", { method: "POST", token: admin, body: { code: couponCode, name: "E2E coupon", discountType: "FIXED", discountValue: "1000000", minOrderVnd: "100000000", startsAt: new Date(Date.now() - 86_400_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString() } });
check("admin creates a coupon", [200, 201].includes(createCoupon.status), JSON.stringify(createCoupon.json).slice(0, 200));
const disableCoupon = await call(`/admin/coupons/${createCoupon.json.id}/status`, { method: "PATCH", token: admin, body: { status: "DISABLED" } });
check("admin disables the coupon", [200, 201].includes(disableCoupon.status) && disableCoupon.json.status === "DISABLED", JSON.stringify(disableCoupon.json).slice(0, 200));

const campaignCode = `E2ECAMP${String(runId).slice(-6)}`;
const createCampaign = await call("/admin/campaigns", { method: "POST", token: admin, body: { code: campaignCode, name: "E2E campaign", channel: "EMAIL", objective: "SALES", budgetVnd: "10000000", startsAt: new Date(Date.now() - 86_400_000).toISOString(), endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString() } });
check("admin creates a campaign", [200, 201].includes(createCampaign.status), JSON.stringify(createCampaign.json).slice(0, 200));
const campaignsList = await call("/admin/campaigns", { token: admin });
check("campaign list includes the new campaign", campaignsList.status === 200 && campaignsList.json.some((c) => c.code === campaignCode), String(campaignsList.status));

// 4. quote + coupon preview
const catalog = await call("/vehicles?limit=100");
const vehicle = catalog.json.data.find((v) => v.slug === "lv-sedan-s8");
const trim = vehicle.trims[0];
const quote = await call("/quotes", { method: "POST", token, body: { trimId: trim.id, province: "Ho Chi Minh" } });
check("quote created", [200, 201].includes(quote.status) && quote.json.totalVnd === "1040500000", JSON.stringify(quote.json).slice(0, 300));

const preview = await call("/marketing/coupons/validate", { method: "POST", token, body: { code: "WELCOME500", quoteId: quote.json.id } });
check("coupon preview computes the discount", [200, 201].includes(preview.status) && preview.json.discountVnd === "5000000" && preview.json.netAmountVnd === "1035500000", JSON.stringify(preview.json).slice(0, 300));
const previewExpired = await call("/marketing/coupons/validate", { method: "POST", token, body: { code: "EXPIREDCOUPON", quoteId: quote.json.id } });
check("expired coupon is rejected", previewExpired.status === 400, String(previewExpired.status));

// 5. baseline seller economics (delta assertions stay valid across repeated runs)
const baseline = await call("/selling/overview", { token: sellerToken });
check("seller overview loads (baseline)", baseline.status === 200, JSON.stringify(baseline.json).slice(0, 200));
const big = (v) => BigInt(v ?? "0");
const baseMoney = baseline.json?.money ?? {};
const delta = (after, before) => (big(after) - big(before)).toString();

// 6. order with coupon + attribution; deposit follows the discounted amount
const orderA = await call("/orders", { method: "POST", token, body: { quoteId: quote.json.id, dealerId: DEALER, idempotencyKey: `e2e-mkt-a-${runId}`, couponCode: "WELCOME500", campaignCode: "TET-2026" } });
check("order created with coupon", [200, 201].includes(orderA.status) && orderA.json.discountVnd === "5000000", JSON.stringify(orderA.json).slice(0, 300));
check("deposit is 10% of the net amount", orderA.json.depositVnd === "103550000", orderA.json.depositVnd);
check("campaign attribution stored", orderA.json.campaignCode === "TET-2026", orderA.json.campaignCode);

// 7. pay -> commission accrual. The dealer-specific ALL rule (250bps) beats the
// global SUV rule for this dealer: 1,035,500,000 x 250bps = 25,887,500.
const payA = await call(`/payments/${orderA.json.payments[0].id}/mock-pay`, { method: "POST", token });
check("mock payment completes", [200, 201].includes(payA.status) && payA.json.orderStatus === "DEPOSIT_PAID", JSON.stringify(payA.json).slice(0, 200));

const myOrders = await call("/orders", { token });
const paidOrder = myOrders.json.find((o) => o.id === orderA.json.id);
check("commission snapshot on order", paidOrder?.commissionVnd === "25887500" && paidOrder?.commissionRateBps === 250, JSON.stringify({ c: paidOrder?.commissionVnd, b: paidOrder?.commissionRateBps }));

const ledgerA = await call(`/admin/ledger?dealerId=${DEALER}&limit=200`, { token: admin });
const ledgerRowsA = Array.isArray(ledgerA.json?.data) ? ledgerA.json.data : [];
const accrual = ledgerRowsA.find((e) => e.type === "COMMISSION_ACCRUAL" && e.orderId === orderA.json.id);
check("ledger credits the dealer earning", !!accrual && accrual.amountVnd === "1009612500" && accrual.direction === "CREDIT", JSON.stringify(accrual).slice(0, 200));
check(
  "ledger reports its real total instead of stopping at a silent cap",
  typeof ledgerA.json?.meta?.total === "number" && ledgerA.json.meta.limit === 200 && ledgerA.json.meta.total >= ledgerRowsA.length,
  JSON.stringify(ledgerA.json?.meta),
);

// 8. seller portal sees exactly this dealer's economics (deltas vs baseline)
const sellingOverview = await call("/selling/overview", { token: sellerToken });
const money = sellingOverview.json?.money ?? {};
check("seller money deltas match the coupon order", delta(money.gmvVnd, baseMoney.gmvVnd) === "1040500000" && delta(money.netRevenueVnd, baseMoney.netRevenueVnd) === "1035500000" && delta(money.commissionVnd, baseMoney.commissionVnd) === "25887500" && delta(money.balanceVnd, baseMoney.balanceVnd) === "1009612500", JSON.stringify(money).slice(0, 300));
const sellerOrders = await call("/selling/orders", { token: sellerToken });
check("seller sees their dealer order", sellerOrders.status === 200 && sellerOrders.json.some((o) => o.id === orderA.json.id), String(sellerOrders.status));
const sellerRevenue = await call("/selling/revenue?months=6", { token: sellerToken });
check("seller revenue series loads", sellerRevenue.status === 200 && Array.isArray(sellerRevenue.json), String(sellerRevenue.status));
const sellingForbidden = await call("/selling/overview", { token });
check("customers cannot use the seller portal", sellingForbidden.status === 403, String(sellingForbidden.status));

// 9. per-user coupon limit
const quote2 = await call("/quotes", { method: "POST", token, body: { trimId: trim.id, province: "Ho Chi Minh" } });
const reuse = await call("/orders", { method: "POST", token, body: { quoteId: quote2.json.id, dealerId: DEALER, idempotencyKey: `e2e-mkt-reuse-${runId}`, couponCode: "WELCOME500" } });
check("per-user coupon limit enforced", reuse.status === 400, `${reuse.status} ${JSON.stringify(reuse.json).slice(0, 120)}`);

// 10. pay-then-cancel reverses the accrual (250bps on 1,040,500,000 => earning 1,014,487,500)
const orderB = await call("/orders", { method: "POST", token, body: { quoteId: quote2.json.id, dealerId: DEALER, idempotencyKey: `e2e-mkt-b-${runId}` } });
const payB = await call(`/payments/${orderB.json.payments[0].id}/mock-pay`, { method: "POST", token });
check("second order paid", [200, 201].includes(payB.status) && payB.json.orderStatus === "DEPOSIT_PAID", JSON.stringify(payB.json).slice(0, 200));
const cancelB = await call(`/orders/${orderB.json.id}/cancel`, { method: "POST", token, body: { reason: "e2e marketing reversal" } });
check("paid order cancelled", [200, 201].includes(cancelB.status) && cancelB.json.status === "CANCELLED", JSON.stringify(cancelB.json).slice(0, 200));
const ledgerB = await call(`/admin/ledger?dealerId=${DEALER}&limit=200`, { token: admin });
const reversal = (Array.isArray(ledgerB.json?.data) ? ledgerB.json.data : []).find((e) => e.type === "ADJUSTMENT" && e.orderId === orderB.json.id && e.direction === "DEBIT");
check("cancellation reverses the dealer accrual", !!reversal && reversal.amountVnd === "1014487500", JSON.stringify(reversal).slice(0, 200));
const overviewAfterReversal = await call("/selling/overview", { token: sellerToken });
check("seller balance delta unchanged by the cancelled order", delta(overviewAfterReversal.json?.money?.balanceVnd, baseMoney.balanceVnd) === "1009612500", JSON.stringify(overviewAfterReversal.json?.money).slice(0, 120));

// 11. payout lifecycle drains the available balance exactly once.
// Available = ledger balance minus payouts still PENDING/APPROVED (both fields
// come from the same overview snapshot, so they are consistent by construction).
const overviewMoney = overviewAfterReversal.json?.money;
const availableBalance =
  overviewMoney && typeof overviewMoney.balanceVnd === "string" && typeof overviewMoney.pendingPayoutsVnd === "string"
    ? (BigInt(overviewMoney.balanceVnd) - BigInt(overviewMoney.pendingPayoutsVnd)).toString()
    : undefined;
const payout = await call("/admin/payouts", { method: "POST", token: admin, body: { dealerId: DEALER, periodStart: new Date(Date.now() - 30 * 86_400_000).toISOString(), periodEnd: new Date().toISOString(), note: "e2e payout" } });
// The amount settles the declared period's unsettled earnings, capped by what
// the ledger can still pay: min(available balance, period earnings - PAID).
const expectedPayoutVnd =
  typeof availableBalance === "string" && typeof payout.json?.periodRemainingVnd === "string"
    ? (BigInt(availableBalance) < BigInt(payout.json.periodRemainingVnd) ? BigInt(availableBalance) : BigInt(payout.json.periodRemainingVnd)).toString()
    : undefined;
check(
  "payout settles the period's unsettled earnings within the available balance",
  [200, 201].includes(payout.status) &&
    typeof expectedPayoutVnd === "string" &&
    payout.json.amountVnd === expectedPayoutVnd &&
    typeof payout.json.periodCommittedVnd === "string",
  `${payout.json?.amountVnd} vs ${expectedPayoutVnd} (available ${availableBalance}, earnings ${payout.json?.periodEarningsVnd}, committed ${payout.json?.periodCommittedVnd})`,
);
const paidVnd = payout.json.amountVnd;
const approve = await call(`/admin/payouts/${payout.json.id}/approve`, { method: "POST", token: admin });
check("payout approved", [200, 201].includes(approve.status) && approve.json.status === "APPROVED", JSON.stringify(approve.json).slice(0, 200));
const pay = await call(`/admin/payouts/${payout.json.id}/pay`, { method: "POST", token: admin });
check("payout paid", [200, 201].includes(pay.status) && pay.json.status === "PAID", JSON.stringify(pay.json).slice(0, 200));
const ledgerC = await call(`/admin/ledger?dealerId=${DEALER}&limit=200`, { token: admin });
const payoutEntry = (Array.isArray(ledgerC.json?.data) ? ledgerC.json.data : []).find((e) => e.type === "PAYOUT" && e.payoutId === payout.json.id);
check("payout debits the ledger by the paid amount", !!payoutEntry && payoutEntry.amountVnd === paidVnd && payoutEntry.direction === "DEBIT", JSON.stringify(payoutEntry).slice(0, 200));
const balanceAfter = await call("/selling/overview", { token: sellerToken });
// A PAID payout only debits the ledger; the still-pending seed payout stays reserved.
const remainingBalanceVnd = (BigInt(overviewMoney.balanceVnd) - BigInt(paidVnd)).toString();
check(
  "seller balance drops by exactly the paid amount",
  balanceAfter.json?.money?.balanceVnd === remainingBalanceVnd,
  `${balanceAfter.json?.money?.balanceVnd} vs expected ${remainingBalanceVnd}`,
);
const payoutAgain = await call("/admin/payouts", { method: "POST", token: admin, body: { dealerId: DEALER, periodStart: new Date(Date.now() - 30 * 86_400_000).toISOString(), periodEnd: new Date().toISOString() } });
check("second payout is refused without balance", payoutAgain.status === 400, `${payoutAgain.status} ${JSON.stringify(payoutAgain.json).slice(0, 120)}`);

// 11. revenue report + commission rules + seller management
const revenue = await call("/admin/settlement/revenue", { token: admin });
check("revenue report loads", revenue.status === 200 && !!revenue.json?.gmvVnd, JSON.stringify(revenue.json).slice(0, 200));
const rules = await call("/admin/commission-rules", { token: admin });
check("commission rules listed", rules.status === 200 && Array.isArray(rules.json) && rules.json.length > 0, String(rules.status));
const sellersList = await call("/admin/sellers", { token: admin });
check("seller list includes the seeded seller", sellersList.status === 200 && sellersList.json.some((s) => s.email === "seller@autonova.local"), String(sellersList.status));
const newSeller = await call("/admin/sellers", { method: "POST", token: admin, body: { email: `e2e-seller-${runId}@autonova.local`, password: "Seller123!", name: "E2E Seller", dealerId: DEALER } });
check("admin creates a seller", [200, 201].includes(newSeller.status) && newSeller.json.role === "SELLER", JSON.stringify(newSeller.json).slice(0, 200));
const duplicateSeller = await call("/admin/sellers", { method: "POST", token: admin, body: { email: `e2e-seller-${runId}@autonova.local`, password: "Seller123!", name: "E2E Seller", dealerId: DEALER } });
check("duplicate seller email is rejected", duplicateSeller.status === 409, String(duplicateSeller.status));

// 12. financial statistics tools
const statsFrom = new Date(Date.now() - 30 * 86_400_000).toISOString();
const statsTo = new Date().toISOString();
const statsDaily = await call(`/admin/settlement/stats?from=${encodeURIComponent(statsFrom)}&to=${encodeURIComponent(statsTo)}&granularity=DAILY`, { token: admin });
check("daily stats load", statsDaily.status === 200 && statsDaily.json?.granularity === "DAILY", JSON.stringify(statsDaily.json).slice(0, 200));
check("daily series is zero-filled over the window", Array.isArray(statsDaily.json?.series) && statsDaily.json.series.length === 31, String(statsDaily.json?.series?.length));
check("stats totals and derived ratios present", statsDaily.json?.totals && typeof statsDaily.json.totals.takeRateBps === "number" && typeof statsDaily.json.totals.avgOrderValueVnd === "string" && !!statsDaily.json.totals.cancelRateBps, JSON.stringify(statsDaily.json?.totals).slice(0, 300));
check("stats comparison block present", statsDaily.json?.previous && typeof statsDaily.json.deltas?.gmvPct !== "undefined", JSON.stringify(statsDaily.json?.deltas).slice(0, 200));
check("stats funnel emits all four states", statsDaily.json?.funnel && ["pendingValueVnd", "depositPaidValueVnd", "deliveredValueVnd", "cancelledValueVnd"].every((k) => typeof statsDaily.json.funnel[k] === "string"), JSON.stringify(statsDaily.json?.funnel));
check("stats dealer leaderboard present", Array.isArray(statsDaily.json?.dealers) && statsDaily.json.dealers.some((d) => d.dealerId === DEALER), JSON.stringify(statsDaily.json?.dealers).slice(0, 200));

const statsMonthly = await call(`/admin/settlement/stats?from=${encodeURIComponent(statsFrom)}&to=${encodeURIComponent(statsTo)}&granularity=MONTHLY`, { token: admin });
check("monthly stats load with month buckets", statsMonthly.status === 200 && statsMonthly.json.series.length >= 1 && /^\d{4}-\d{2}$/.test(statsMonthly.json.series[0].bucket), JSON.stringify(statsMonthly.json?.series).slice(0, 200));

const statsTooLong = await call(`/admin/settlement/stats?from=${encodeURIComponent(new Date(Date.now() - 200 * 86_400_000).toISOString())}&to=${encodeURIComponent(statsTo)}&granularity=DAILY`, { token: admin });
check("daily stats refuse windows over 92 days", statsTooLong.status === 400, String(statsTooLong.status));

const financeCsv = await fetch(`${API}/admin/reports/finance.csv?from=${encodeURIComponent(statsFrom)}&to=${encodeURIComponent(statsTo)}`, { headers: { Authorization: `Bearer ${admin}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
const csvText = await financeCsv.text();
check("finance csv export returns header and rows", financeCsv.status === 200 && csvText.startsWith("month,orders,gmv_vnd") && csvText.split("\n").length >= 2, csvText.slice(0, 80));

const sellerStats = await call("/selling/stats?months=6", { token: sellerToken });
check("seller stats load with zero-filled series", sellerStats.status === 200 && sellerStats.json?.series?.length === 6 && !!sellerStats.json.totals && Array.isArray(sellerStats.json.topModels), JSON.stringify(sellerStats.json).slice(0, 300));
check("seller stats balance reflects the drained ledger", sellerStats.json?.totals?.balanceVnd === remainingBalanceVnd, `${sellerStats.json?.totals?.balanceVnd} vs expected ${remainingBalanceVnd}`);
const sellerStatsForbidden = await call("/selling/stats?months=6", { token });
check("seller stats require the seller role", sellerStatsForbidden.status === 403, String(sellerStatsForbidden.status));

// 12b. customer-facing financial summary (fresh buyer of this run: order A paid with coupon, order B paid then cancelled)
const myFinance = await call("/me/finance", { token });
check("customer finance summary loads", myFinance.status === 200 && !!myFinance.json?.totals && Array.isArray(myFinance.json.recentPayments), JSON.stringify(myFinance.json).slice(0, 200));
check("customer finance totals match this run's economics", myFinance.json?.totals?.totalOrderValueVnd === "1040500000" && myFinance.json.totals.couponSavingsVnd === "5000000" && myFinance.json.totals.totalDepositsPaidVnd === "103550000" && myFinance.json.totals.pendingRefundsVnd === "104050000", JSON.stringify(myFinance.json?.totals).slice(0, 300));
check("customer finance status split is exact", myFinance.json?.totals?.orders === 2 && myFinance.json.totals.cancelledOrders === 1 && myFinance.json.totals.activeOrders === 1, JSON.stringify(myFinance.json?.totals).slice(0, 300));
check("customer finance recent payments include order status", myFinance.json.recentPayments.length === 2 && myFinance.json.recentPayments.every((p) => typeof p.orderStatus === "string"), JSON.stringify(myFinance.json?.recentPayments).slice(0, 200));

// 12c. refund lifecycle: the cancelled paid order's REQUESTED refund is reviewed by staff
const refundQueue = await call("/admin/refunds?status=REQUESTED&limit=200", { token: admin });
const bRefund = Array.isArray(refundQueue.json?.data) && refundQueue.json.data.find((r) => r.orderId === orderB.json.id);
check("refund queue lists the cancelled order's deposit", !!bRefund && bRefund.amountVnd === "104050000", JSON.stringify(refundQueue.json).slice(0, 300));
check(
  "refund queue reports its real total instead of truncating silently",
  typeof refundQueue.json?.meta?.total === "number" && refundQueue.json.meta.total >= 1 && refundQueue.json.meta.limit === 200,
  JSON.stringify(refundQueue.json?.meta),
);
const refundApprove = await call(`/admin/refunds/${bRefund.id}/approve`, { method: "POST", token: admin, body: { note: "e2e refund approval" } });
check("refund approval marks it PROCESSED", [200, 201].includes(refundApprove.status) && refundApprove.json.status === "PROCESSED", JSON.stringify(refundApprove.json).slice(0, 200));
const refundApproveAgain = await call(`/admin/refunds/${bRefund.id}/approve`, { method: "POST", token: admin, body: {} });
check("refund approval is single-shot", refundApproveAgain.status === 400, String(refundApproveAgain.status));
const myFinanceAfterRefund = await call("/me/finance", { token });
check("customer pending refunds drain to zero after processing", myFinanceAfterRefund.json?.totals?.pendingRefundsVnd === "0", myFinanceAfterRefund.json?.totals?.pendingRefundsVnd);

// 13. guards
const overviewNoAdmin = await call("/admin/marketing/overview", { token });
check("marketing overview requires admin", overviewNoAdmin.status === 403, String(overviewNoAdmin.status));
const revenueNoAdmin = await call("/admin/settlement/revenue", { token });
check("revenue report requires admin", revenueNoAdmin.status === 403, String(revenueNoAdmin.status));

console.log(`\ne2e-marketing: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
