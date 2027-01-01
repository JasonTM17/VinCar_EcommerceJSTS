import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const model = await import("../components/customer/CustomerOverviewModel.ts");

const pageSource = readFileSync(new URL("../app/(storefront)/me/page.tsx", import.meta.url), "utf8");
const summarySource = readFileSync(
  new URL("../components/customer/CustomerOverviewSummary.tsx", import.meta.url),
  "utf8",
);
const modelSource = readFileSync(
  new URL("../components/customer/CustomerOverviewModel.ts", import.meta.url),
  "utf8",
);

const NOW = "2027-01-01T00:00:00.000Z";

test("overview helpers keep VND exact with BigInt and tolerate malformed values", () => {
  assert.equal(model.overviewCount("3"), 3);
  assert.equal(model.overviewCount(-4), 0);
  assert.equal(model.overviewCount("abc"), 0);
  assert.equal(model.overviewCount(2.9), 2);
  assert.equal(model.overviewAmount("9007199254740993"), "9007199254740993");
  assert.equal(model.overviewAmount("001500"), "1500");
  assert.equal(model.overviewAmount("-500"), "0");
  assert.equal(model.overviewAmount("12.5"), "0");
  assert.equal(model.overviewAmount(null), "0");
  assert.equal(model.overviewAmount(1e21), "1000000000000000000000");
  assert.equal(model.sumOverviewAmounts([1e21, "1"]), "1000000000000000000001");
  assert.equal(
    model.sumOverviewAmounts(["9007199254740993", "7", "bad", null, "-1"]),
    "9007199254741000",
  );

  assert.equal(model.compactOverviewVnd(0), "0 đ");
  assert.equal(model.compactOverviewVnd(500), "500 đ");
  assert.equal(model.compactOverviewVnd(5000), "5 nghìn");
  assert.equal(model.compactOverviewVnd(1250000), "1,3 tr");
  assert.equal(model.compactOverviewVnd(5000000000), "5 tỷ");
  assert.equal(model.overviewMonthShortLabel("2025-06"), "T6/25");
  assert.equal(model.overviewMonthLongLabel("2025-06"), "Tháng 6/2025");
  assert.equal(model.overviewMonthShortLabel("bad"), "bad");
  assert.deepEqual(model.overviewLabelIndexes(6, 3), [0, 3, 5]);
  assert.deepEqual(model.overviewLabelIndexes(1, 6), [0]);
  assert.deepEqual(model.overviewLabelIndexes(0, 6), []);
  assert.equal(model.niceOverviewMax([0, "bad", null]), 0);
  assert.ok(model.niceOverviewMax(["1250000", "0"]) >= 1250000);

  assert.equal(model.overviewTierLabel("GOLD", null), "Vàng");
  assert.equal(model.overviewTierLabel("PLATINUM", "Bạch kim đặc biệt"), "Bạch kim đặc biệt");
  assert.equal(model.overviewTierLabel("UNKNOWN", ""), "UNKNOWN");
  assert.equal(model.overviewTierLabel(null, null), "Đồng");

  assert.equal(model.appointmentTimestamp("2027-01-05T09:00:00.000Z", "09:00"), Date.parse("2027-01-05T09:00:00.000Z"));
  assert.equal(model.appointmentTimestamp("2027-01-05", "bad"), Date.parse("2027-01-05"));
  assert.equal(
    model.appointmentTimestamp("2027-01-10T00:00:00.000Z", "14:00"),
    Date.parse("2027-01-10T14:00:00+07:00"),
  );
  assert.equal(
    model.appointmentTimestamp("2027-01-10", "14:00"),
    Date.parse("2027-01-10T14:00:00+07:00"),
  );
  assert.equal(model.appointmentTimestamp("", "09:00"), null);
  assert.equal(model.appointmentTimestamp("not-a-date", "09:00"), null);
});

test("overview model preserves loading and ready zero states honestly", () => {
  const loading = model.buildCustomerOverviewModel({ loading: true, now: NOW });
  assert.equal(loading.states.finance, "loading");
  assert.equal(loading.states.orders, "loading");
  assert.equal(loading.states.loyalty, "loading");
  assert.equal(loading.states.appointments, "loading");
  assert.equal(loading.hasError, false);
  assert.equal(loading.chart.hasData, false);
  assert.equal(loading.totals.orders, 0);
  assert.equal(loading.totals.totalOrderValueVnd, "0");
  assert.equal(loading.appointments.upcomingCount, 0);

  const empty = model.buildCustomerOverviewModel({
    orders: [],
    testDrives: [],
    serviceBookings: [],
    finance: null,
    loading: false,
    now: NOW,
  });
  assert.deepEqual(empty.states, {
    finance: "ready",
    orders: "ready",
    loyalty: "ready",
    appointments: "ready",
  });
  assert.equal(empty.totals.totalDepositsPaidVnd, "0");
  assert.equal(empty.totals.pendingRefundsVnd, "0");
  assert.equal(empty.loyalty.tier, "BRONZE");
  assert.equal(empty.loyalty.tierLabel, "Đồng");
  assert.equal(empty.loyalty.available, false);
  assert.equal(empty.loyalty.vouchersAvailable, 0);
  assert.equal(empty.monthly.length, 0);
  assert.equal(empty.chart.hasData, false);
  assert.equal(empty.hasError, false);
});

test("overview model normalizes /me/finance totals, loyalty and monthly chart without new fetches", () => {
  const result = model.buildCustomerOverviewModel({
    loading: false,
    now: NOW,
    orders: [],
    finance: {
      totals: {
        orders: "5",
        activeOrders: 2,
        deliveredOrders: 2.9,
        cancelledOrders: -1,
        totalOrderValueVnd: "9007199254740993",
        totalDepositsPaidVnd: 2500000,
        pendingRefundsVnd: "150000",
        couponSavingsVnd: "700",
      },
      refunds: { pendingCount: 2 },
      monthly: [
        { month: "2026-12", orders: 1, spendVnd: "4000", depositsPaidVnd: "2500000" },
        { month: "not-a-month", orders: 9, spendVnd: "9999" },
        { month: "2026-08", orders: "2", spendVnd: "4000", depositsPaidVnd: "0" },
        { month: "2026-12", orders: 3, spendVnd: "5000", depositsPaidVnd: "1500000" },
        { month: "2026-11", orders: 0, spendVnd: "bad", depositsPaidVnd: null },
      ],
      loyalty: {
        tier: "GOLD",
        tierLabel: "Vàng",
        points: 1350,
        lifetimePoints: 1650,
        redeemedPoints: 300,
        nextTier: { tier: "PLATINUM", tierLabel: "Bạch kim", requiredPoints: 3000, remainingPoints: 1350 },
        vouchersRedeemed: 3,
        vouchersAvailable: 5,
        recentRedemptions: [
          { status: "AVAILABLE" },
          { status: "USED" },
          { status: "AVAILABLE" },
          { status: "EXPIRED" },
        ],
      },
    },
  });

  assert.equal(result.states.finance, "ready");
  assert.equal(result.states.loyalty, "ready");
  assert.equal(result.totals.orders, 5);
  assert.equal(result.totals.activeOrders, 2);
  assert.equal(result.totals.deliveredOrders, 2);
  assert.equal(result.totals.cancelledOrders, 0);
  assert.equal(result.totals.totalOrderValueVnd, "9007199254740993");
  assert.equal(result.totals.totalDepositsPaidVnd, "2500000");
  assert.equal(result.totals.pendingRefundsVnd, "150000");
  assert.equal(result.totals.pendingRefundsCount, 2);
  assert.equal(result.totals.couponSavingsVnd, "700");

  assert.equal(result.loyalty.available, true);
  assert.equal(result.loyalty.tier, "GOLD");
  assert.equal(result.loyalty.tierLabel, "Vàng");
  assert.equal(result.loyalty.points, 1350);
  assert.equal(result.loyalty.lifetimePoints, 1650);
  assert.equal(result.loyalty.redeemedPoints, 300);
  assert.deepEqual(result.loyalty.nextTier, {
    tier: "PLATINUM",
    tierLabel: "Bạch kim",
    requiredPoints: 3000,
    remainingPoints: 1350,
  });
  assert.equal(result.loyalty.progressPercent, 55);
  assert.equal(result.loyalty.vouchersAvailable, 5);
  assert.equal(result.loyalty.vouchersRedeemed, 3);

  const legacyVouchers = model.buildCustomerOverviewModel({
    finance: {
      loyalty: {
        recentRedemptions: [{ status: "AVAILABLE" }, { status: "USED" }, { status: "AVAILABLE" }],
      },
    },
    now: NOW,
  });
  assert.equal(legacyVouchers.loyalty.vouchersAvailable, 2);

  assert.deepEqual(
    result.monthly.map((m) => m.month),
    ["2026-08", "2026-11", "2026-12"],
  );
  assert.equal(result.monthly[2].orders, 3);
  assert.equal(result.monthly[2].spendVnd, "5000");
  assert.equal(result.monthly[2].depositsVnd, "1500000");
  assert.equal(result.chart.bars.length, 3);
  assert.equal(result.chart.hasData, true);
  assert.ok(result.chart.maxValue >= 5000);
  assert.equal(result.chart.totalOrders, 5);
  assert.equal(result.chart.totalSpendValue, 9000);
  assert.equal(result.chart.totalDepositsValue, 1500000);
  assert.ok(result.chart.bars[2].spendRatio > 0 && result.chart.bars[2].spendRatio <= 1);
  // 12-month bound: 14 valid months collapse to the newest 12.
  const bounded = model.normalizeOverviewMonthly(
    Array.from({ length: 14 }, (_, i) => ({
      month: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
      spendVnd: String(i + 1),
    })),
  );
  assert.equal(bounded.length, 12);
  assert.equal(bounded[0].month, "2025-03");
  assert.equal(bounded[11].month, "2026-02");
});

test("overview model derives order KPIs from /orders when finance is unavailable and never fakes a zero on error", () => {
  const orders = [
    { id: "o1", status: "PENDING_DEPOSIT", depositVnd: "100", quote: { totalVnd: "1000" } },
    { id: "o2", status: "DEPOSIT_PAID", depositVnd: "200", quote: { totalVnd: "2000" } },
    {
      id: "o3",
      status: "DELIVERED",
      depositVnd: "300",
      amountVnd: "3000",
      refunds: [{ status: "REQUESTED", amountVnd: "7007199254740993" }],
    },
    {
      id: "o4",
      status: "CANCELLED",
      depositVnd: "400",
      quote: { totalVnd: "4000" },
      refunds: [
        { status: "REQUESTED", amountVnd: "50" },
        { status: "PROCESSED", amountVnd: "500" },
      ],
    },
  ];
  const derived = model.buildCustomerOverviewModel({
    orders,
    finance: null,
    loading: false,
    now: NOW,
  });
  assert.equal(derived.totals.orders, 4);
  assert.equal(derived.totals.activeOrders, 2);
  assert.equal(derived.totals.deliveredOrders, 1);
  assert.equal(derived.totals.cancelledOrders, 1);
  assert.equal(derived.totals.totalOrderValueVnd, "10000");
  assert.equal(derived.totals.totalDepositsPaidVnd, "500");
  assert.equal(derived.totals.pendingRefundsVnd, "7007199254741043");
  assert.equal(derived.totals.pendingRefundsCount, 2);

  const failed = model.buildCustomerOverviewModel({
    orders: [],
    testDrives: [],
    serviceBookings: [],
    finance: null,
    loading: false,
    errors: { finance: true, orders: true, testDrives: true, serviceBookings: true },
    now: NOW,
  });
  assert.equal(failed.states.finance, "error");
  assert.equal(failed.states.orders, "error");
  assert.equal(failed.states.loyalty, "error");
  assert.equal(failed.states.appointments, "error");
  assert.equal(failed.hasError, true);
  assert.equal(failed.chart.hasData, false);

  // A finance error with a loaded orders list still exposes derived order data.
  const partialFinance = model.buildCustomerOverviewModel({
    orders,
    finance: null,
    loading: false,
    errors: { finance: true },
    now: NOW,
  });
  assert.equal(partialFinance.states.finance, "error");
  assert.equal(partialFinance.states.orders, "ready");
  assert.equal(partialFinance.totals.activeOrders, 2);
  assert.equal(partialFinance.hasError, true);
});

test("overview model counts only future confirmed test drives and active service bookings", () => {
  const testDrives = [
    { status: "CONFIRMED", slot: { date: "2027-01-10T09:00:00.000Z", startTime: "09:00" } },
    { status: "CANCELLED", slot: { date: "2027-01-05T09:00:00.000Z", startTime: "09:00" } },
    { status: "CONFIRMED", slot: { date: "2026-12-20T09:00:00.000Z", startTime: "09:00" } },
    { status: "CONFIRMED", slot: { date: "bad", startTime: "09:00" } },
  ];
  const serviceBookings = [
    { status: "CONFIRMED", scheduledAt: "2027-01-03T08:30:00.000Z" },
    { status: "BOOKED", scheduledAt: "2027-02-01T08:30:00.000Z" },
    { status: "COMPLETED", scheduledAt: "2027-01-02T08:30:00.000Z" },
    { status: "CANCELLED", scheduledAt: "2027-01-04T08:30:00.000Z" },
  ];
  const upcoming = model.buildCustomerOverviewModel({
    testDrives,
    serviceBookings,
    finance: null,
    loading: false,
    now: NOW,
  });
  assert.equal(upcoming.states.appointments, "ready");
  assert.equal(upcoming.appointments.upcomingCount, 3);
  assert.equal(upcoming.appointments.nextKind, "service");
  assert.equal(upcoming.appointments.nextAt, "2027-01-03T08:30:00.000Z");
  assert.ok(upcoming.appointments.nextLabel);

  const partial = model.buildCustomerOverviewModel({
    testDrives,
    serviceBookings,
    finance: null,
    loading: false,
    errors: { testDrives: true },
    now: NOW,
  });
  assert.equal(partial.states.appointments, "partial");
  assert.equal(partial.appointments.upcomingCount, 2);

  const testDriveFirst = model.buildCustomerOverviewModel({
    testDrives,
    serviceBookings: [],
    finance: null,
    loading: false,
    now: NOW,
  });
  assert.equal(testDriveFirst.appointments.nextKind, "testdrive");
  assert.equal(testDriveFirst.appointments.nextAt, "2027-01-10T09:00:00.000Z");

  // Real slot payloads store the service day as UTC midnight; same-day slots
  // must stay upcoming after 00:00Z and keep their Vietnam wall-clock time.
  const sameDay = model.buildCustomerOverviewModel({
    testDrives: [
      { status: "CONFIRMED", slot: { date: "2027-01-10T00:00:00.000Z", startTime: "14:00" } },
    ],
    serviceBookings: [],
    finance: null,
    loading: false,
    now: "2027-01-10T06:00:00.000Z",
  });
  assert.equal(sameDay.appointments.upcomingCount, 1);
  assert.equal(sameDay.appointments.nextAt, "2027-01-10T07:00:00.000Z");
});

test("/me renders the overview summary from already-loaded data without duplicate fetches or broken tab behavior", () => {
  assert.match(
    pageSource,
    /import \{ CustomerOverviewSummary \} from "@\/components\/customer\/CustomerOverviewSummary";/,
  );
  const mainIndex = pageSource.indexOf("<main");
  const summaryIndex = pageSource.indexOf("<CustomerOverviewSummary");
  const savedVehiclesIndex = pageSource.indexOf("<SavedVehicles token={token} />");
  const loyaltyPanelIndex = pageSource.indexOf("<LoyaltyPanel token={token} />");
  assert.ok(mainIndex > -1 && summaryIndex > mainIndex, "overview sits inside main");
  assert.ok(savedVehiclesIndex > summaryIndex, "overview leads the account dashboard before saved vehicles");
  assert.ok(loyaltyPanelIndex > summaryIndex, "existing loyalty panel stays in place");

  const summaryTag = pageSource.slice(summaryIndex, pageSource.indexOf("/>", summaryIndex));
  for (const prop of [
    "orders={orders}",
    "testDrives={testDrives}",
    "serviceBookings={serviceBookings}",
    "finance={finance}",
    "errors={{",
    "orders: ordersError",
    "testDrives: testDrivesError",
    "serviceBookings: serviceBookingsError",
    "finance: Boolean(financeError)",
    "loading={loading}",
    "onRetry={loadAll}",
    "onOpenTab={openOverviewTab}",
  ]) {
    assert.ok(summaryTag.includes(prop), `overview summary passes ${prop}`);
  }

  // Existing data loaders and integrations remain untouched; no extra /me calls.
  assert.match(pageSource, /apiFetch<OrderItem\[\]>\("\/orders", \{ token \}\)/);
  assert.match(pageSource, /apiFetch<TestDriveBooking\[\]>\("\/me\/test-drives", \{ token \}\)/);
  assert.match(pageSource, /apiFetch<ServiceBookingItem\[\]>\("\/me\/service-bookings", \{ token \}\)/);
  assert.match(pageSource, /apiFetch<FinanceSummary>\("\/me\/finance", \{ token \}\)/);
  assert.equal((pageSource.match(/"\/me\/finance"/g) ?? []).length, 1, "no duplicate /me/finance fetch");
  assert.equal((pageSource.match(/"\/me\/loyalty"/g) ?? []).length, 0, "no duplicate /me/loyalty fetch in page");
  assert.equal((pageSource.match(/apiFetch<OrderItem\[\]>\("\/orders"/g) ?? []).length, 1);
  assert.match(pageSource, /<RoleConsultGate/);
  assert.match(pageSource, /<LoyaltyPanel token=\{token\} \/>/);
  assert.match(pageSource, /<FinanceSummaryCard finance=\{finance\} \/>/);
  assert.match(
    pageSource,
    /type CustomerTab = "orders" \| "testdrives" \| "service" \| "tradein" \| "referral" \| "reviews" \| "notifications" \| "club";/,
  );
  assert.match(pageSource, /role="tablist" aria-label="Mục tài khoản"/);
  assert.match(pageSource, /function openOverviewTab\(tab: CustomerTab\) \{\s*setActiveTab\(tab\);\s*document\.getElementById\("me-account-tabs"\)\?\.scrollIntoView/);
  assert.match(pageSource, /onTabKeyDown/);
  assert.match(pageSource, /<OrderDetailDialog/);
  assert.match(pageSource, /<ReviewEditForm/);
  assert.match(pageSource, /<EmailPreferences key=\{token\} token=\{token\} \/>/);
  assert.match(pageSource, /aria-label="Phân trang thông báo"/);

  // Every account tab button now carries a 44px target and focus ring.
  const tabChunks = pageSource.match(/<button[\s\S]*?<\/button>/g) ?? [];
  const accountTabs = tabChunks.filter((chunk) => /role="tab"/.test(chunk));
  assert.equal(accountTabs.length, 8, "all eight account tabs preserved");
  for (const tab of ["orders", "testdrives", "service", "tradein", "referral", "reviews", "notifications", "club"]) {
    assert.ok(pageSource.includes(`id="me-tab-${tab}"`), `tab ${tab} id preserved`);
    assert.ok(pageSource.includes(`aria-controls="me-panel-${tab}"`), `tab ${tab} panel preserved`);
  }
  for (const chunk of accountTabs) {
    assert.match(chunk, /min-h-11/, chunk);
    assert.match(chunk, /FOCUS_RING/, chunk);
  }
});

test("overview summary exposes KPI cards, compact SVG chart and honest loading/error/empty states", () => {
  for (const copy of [
    "Tổng chi tiêu",
    "Đơn đang xử lý",
    "Hoàn cọc đang chờ",
    "Điểm thành viên",
    "Voucher khả dụng",
    "Lịch hẹn sắp tới",
  ]) {
    assert.ok(summarySource.includes(copy), `KPI ${copy} present`);
  }
  assert.match(summarySource, /aria-label="Chỉ số tổng quan"/);
  assert.match(summarySource, /aria-labelledby="me-overview-title"/);
  assert.match(summarySource, /aria-label="Truy cập nhanh"/);
  assert.match(summarySource, /Chưa có dữ liệu chi tiêu theo tháng\./);
  assert.match(summarySource, /Không tải được dữ liệu chi tiêu theo tháng\./);
  assert.match(summarySource, /Không tải được một phần tổng quan tài khoản\./);
  assert.match(summarySource, /Không tải được/);
  assert.match(summarySource, /aria-busy=\{state === "loading" \? true : undefined\}/);
  assert.match(summarySource, /aria-busy="true"/);
  assert.match(summarySource, /role="alert"/);
  assert.match(summarySource, /onClick=\{onRetry\}/);
  assert.match(summarySource, /Thử lại/);
  assert.match(summarySource, /formatVND\(/);

  // Dependency-free SVG chart with accessible title/description.
  assert.match(summarySource, /<svg/);
  assert.match(summarySource, /role="img"/);
  assert.match(summarySource, /aria-label=\{`Biểu đồ chi tiêu theo tháng:/);
  assert.match(summarySource, /<title>Chi tiêu và tiền cọc theo tháng<\/title>/);
  assert.match(summarySource, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(summarySource, /<rect/);
  assert.doesNotMatch(summarySource, /from "(recharts|chart\.js|d3|victory|@nivo|apexcharts)/);
  assert.doesNotMatch(modelSource, /from "(recharts|chart\.js|d3|victory|@nivo|apexcharts)/);
  assert.doesNotMatch(summarySource, /apiFetch|fetch\(/);
  assert.doesNotMatch(modelSource, /apiFetch|fetch\(/);
  assert.doesNotMatch(modelSource, /from "react"|from "next|from "lucide-react"/);

  // Links to the full stats/AI surface and quick tab actions.
  assert.match(summarySource, /<Link\s+href="\/me\/stats"/);
  assert.match(summarySource, /Thống kê &amp; phân tích AI/);
  assert.match(summarySource, /onClick=\{\(\) => onOpenTab\?\.\(link\.tab\)\}/);
  assert.ok(summarySource.includes('{ tab: "orders"'));
  assert.ok(summarySource.includes('{ tab: "notifications"'));

  // Every interactive element meets the 44px target and visible focus ring.
  const interactiveChunks = summarySource.match(/<(?:button|Link)[\s\S]*?<\/(?:button|Link)>/g) ?? [];
  assert.ok(interactiveChunks.length >= 3, "quick nav, stats link and retry are interactive");
  for (const chunk of interactiveChunks) {
    assert.match(chunk, /min-h-11/, chunk);
    assert.match(chunk, /OVERVIEW_FOCUS_RING/, chunk);
  }
  assert.match(modelSource, /export const OVERVIEW_FOCUS_RING/);
  // No fabricated demo figures or accounts in the overview.
  assert.doesNotMatch(summarySource, /@autonova\.local|Lạc Việt Club Gold/);
  assert.doesNotMatch(modelSource, /@autonova\.local/);
});
