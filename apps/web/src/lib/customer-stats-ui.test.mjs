import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const model = await import("../components/customer/CustomerStatsModel.ts");

const dashboardSource = readFileSync(
  new URL("../components/customer/CustomerStatsDashboard.tsx", import.meta.url),
  "utf8",
);
const chartsSource = readFileSync(
  new URL("../components/customer/CustomerStatsCharts.tsx", import.meta.url),
  "utf8",
);
const pageSource = readFileSync(new URL("../app/(storefront)/me/stats/page.tsx", import.meta.url), "utf8");
const layoutSource = readFileSync(new URL("../app/(storefront)/me/stats/layout.tsx", import.meta.url), "utf8");
const modelSource = readFileSync(new URL("../components/customer/CustomerStatsModel.ts", import.meta.url), "utf8");

test("normalizeCustomerStats tolerates empty/legacy payloads with honest zero values", () => {
  const empty = model.normalizeCustomerStats(null);
  assert.equal(empty.totals.orders, 0);
  assert.equal(empty.totals.totalOrderValueVnd, "0");
  assert.equal(empty.period.months, 12);
  assert.deepEqual(empty.months, []);
  assert.deepEqual(empty.orderStatuses, []);
  assert.deepEqual(empty.paymentStatuses, []);
  assert.deepEqual(empty.recentPayments, []);
  assert.deepEqual(empty.recentRefunds, []);
  assert.deepEqual(empty.recentOrders, []);
  assert.equal(empty.loyalty.tier, "BRONZE");
  assert.equal(empty.loyalty.tierLabel, "Đồng");
  assert.equal(empty.loyalty.points, 0);
  assert.equal(empty.tradeIn.totalCreditVnd, "0");
  assert.equal(model.isEmptyCustomerStats(empty), true);
});

test("normalizeCustomerStats sanitizes amounts/counts, sorts months and keeps chart data truthful", () => {
  const normalized = model.normalizeCustomerStats(
    {
      totals: {
        orders: "4",
        activeOrders: -2,
        deliveredOrders: 2.9,
        cancelledOrders: "abc",
        totalOrderValueVnd: "8000",
        totalDepositsPaidVnd: 2500000,
        pendingRefundsVnd: "-500",
        couponSavingsVnd: "700",
        userId: "should-be-ignored",
      },
      months: 24,
      monthly: [
        {
          month: "2025-06",
          orders: 1,
          spendVnd: "4000",
          netSpendVnd: "3300",
          couponSavingsVnd: "700",
          depositsPaidVnd: "2500000",
          succeededPayments: 1,
          pendingRefundsVnd: "0",
          refunds: 0,
        },
        { month: "not-a-month", orders: 99 },
        {
          month: "2025-04",
          orders: "2",
          spendVnd: "4000",
          couponSavingsVnd: "0",
          depositsPaidVnd: "0",
          refunds: "1",
          pendingRefundsVnd: "120",
        },
      ],
      recentPayments: [
        {
          id: "p-1",
          orderId: "o-1",
          orderStatus: "DELIVERED",
          amountVnd: "1000",
          status: "SUCCEEDED",
          createdAt: "2025-06-10T09:00:00Z",
        },
        { id: 5, amountVnd: "bad" },
      ],
      recentRefunds: [
        {
          id: "r-1",
          orderId: "o-1",
          orderStatus: "CANCELLED",
          amountVnd: 200,
          status: "REQUESTED",
          reason: "Doi ke hoach",
          createdAt: "2025-06-12T10:00:00Z",
        },
      ],
      recentOrders: [
        {
          id: "o-1",
          status: "DELIVERED",
          amountVnd: "5000",
          discountVnd: "500",
          depositVnd: "1000",
          tradeInCreditVnd: "300",
          createdAt: "2025-06-01T10:00:00Z",
        },
      ],
      refunds: {
        pendingCount: 1,
        pendingVnd: "120",
        processedCount: 2,
        processedVnd: "80",
        rejectedCount: 0,
        rejectedVnd: "0",
        totalCount: 3,
        totalVnd: "200",
        byStatus: [
          { status: "REQUESTED", count: 1, amountVnd: "120" },
          { status: "PROCESSED", count: 2, amountVnd: "80" },
        ],
      },
      ownership: {
        savedVehicles: 3,
        testDrives: {
          total: 2,
          byStatus: [
            { status: "COMPLETED", count: 1 },
            { status: "CONFIRMED", count: 1 },
          ],
        },
        reviews: {
          byStatus: [{ status: "PUBLISHED", count: 2 }],
        },
      },
      loyalty: {
        tier: "GOLD",
        points: 1350,
        lifetimePoints: 1650,
        redeemedPoints: 300,
        nextTier: { tier: "PLATINUM", requiredPoints: 3000, remainingPoints: 1350 },
        recentRedemptions: [
          {
            id: "lr-1",
            rewardKey: "VOUCHER_1M",
            rewardLabel: "Voucher 1 triệu",
            pointsCost: 300,
            couponCode: "LV-ABC123",
            discountVnd: 1000000,
            expiresAt: "2099-01-01T00:00:00Z",
            status: "AVAILABLE",
            createdAt: "2025-06-05T10:00:00Z",
          },
        ],
      },
    },
    "not-a-period",
  );

  assert.equal(normalized.totals.orders, 4);
  assert.equal(normalized.totals.activeOrders, 0);
  assert.equal(normalized.totals.deliveredOrders, 2);
  assert.equal(normalized.totals.cancelledOrders, 0);
  assert.equal(normalized.totals.totalOrderValueVnd, "8000");
  assert.equal(normalized.totals.totalDepositsPaidVnd, "2500000");
  assert.equal(normalized.totals.pendingRefundsVnd, "0");
  assert.equal(normalized.period.months, 24);
  assert.deepEqual(
    normalized.months.map((m) => m.month),
    ["2025-04", "2025-06"],
  );
  assert.equal(normalized.months[1].pendingRefundsVnd, "0");
  assert.equal(normalized.recentPayments.length, 1);
  assert.equal(normalized.recentRefunds[0].amountVnd, "200");
  assert.equal(normalized.recentOrders[0].tradeInCreditVnd, "300");
  assert.equal(normalized.refunds.pendingVnd, "120");
  assert.equal(normalized.ownership.ownedVehicles, 2);
  assert.equal(normalized.ownership.testDrives.total, 2);
  assert.equal(normalized.ownership.reviews.total, 2);
  assert.equal(normalized.ownership.reviews.published, 2);
  assert.equal(normalized.loyalty.tierLabel, "Vàng");
  assert.equal(normalized.loyalty.nextTier.tierLabel, "Bạch kim");
  assert.equal(normalized.loyalty.recentRedemptions[0].status, "AVAILABLE");
  assert.equal(normalized.loyalty.recentRedemptions[0].discountVnd, "1000000");
  assert.equal(model.isEmptyCustomerStats(normalized), false);
  assert.equal("userId" in normalized.totals, false);
  // A valid explicit period is preserved even when the payload omits `months`.
  assert.equal(model.normalizeCustomerStats({}, "6").period.months, 6);
  // Unknown/unsupported periods fall back to the default 12.
  assert.equal(model.parseCustomerStatsPeriod(99), 12);
  assert.equal(model.parseCustomerStatsPeriod("3"), 3);
  assert.equal(model.parseCustomerStatsPeriod("6"), 6);
  assert.equal(model.parseCustomerStatsPeriod("24"), 24);
});

test("safeAmountString never throws and keeps BigInt-scale strings exact", () => {
  assert.equal(model.safeAmountString("98765432100987654321"), "98765432100987654321");
  assert.equal(model.safeAmountString(123n), "123");
  assert.equal(model.safeAmountString(-10), "0");
  assert.equal(model.safeAmountString("abc"), "0");
  assert.equal(model.safeAmountString(""), "0");
  assert.equal(model.safeAmountString(null), "0");
});

test("chart math produces bounded bars, donut geometry and compact vi-VN labels", () => {
  assert.equal(model.niceChartMax([]), 0);
  assert.equal(model.niceChartMax(["0", 0]), 0);
  assert.equal(model.niceChartMax([45]), 50);
  assert.equal(model.niceChartMax([100]), 200);
  assert.equal(model.barHeightRatio(0, 100), 0);
  assert.equal(model.barHeightRatio(100, 100), 1);
  assert.equal(model.barHeightRatio(200, 100), 1);
  assert.equal(model.barHeightRatio(25, 100), 0.25);
  assert.equal(model.barHeightRatio(0, 0), 0);

  const indexes = model.labelIndexesFor(24, 8);
  assert.ok(indexes.length <= 8);
  assert.equal(indexes[0], 0);
  assert.equal(indexes[indexes.length - 1], 23);
  assert.deepEqual(model.labelIndexesFor(0), []);
  assert.deepEqual(model.labelIndexesFor(1), [0]);
  assert.deepEqual(model.labelIndexesFor(3, 8), [0, 1, 2]);

  const segments = model.donutSegments(
    [
      { label: "Đã giao", value: 1, color: "#059669" },
      { label: "Đã hủy", value: 1, color: "#dc2626" },
      { label: "Bỏ qua", value: 0 },
    ],
    1,
  );
  assert.equal(segments.length, 2);
  assert.equal(segments[0].percent, 50);
  assert.equal(segments[1].percent, 50);
  assert.equal(segments[0].color, "#059669");
  assert.equal(segments[1].color, "#dc2626");
  assert.ok(segments[1].dashOffset < 0);
  assert.deepEqual(model.donutSegments([{ label: "x", value: 0 }]), []);
  assert.equal(model.donutSegments([{ label: "x", value: 3 }])[0].percent, 100);

  assert.equal(model.compactVnd("5000000000"), "5 tỷ");
  assert.equal(model.compactVnd("1250000"), "1,3 tr");
  assert.equal(model.compactVnd("5000"), "5 nghìn");
  assert.equal(model.compactVnd("500"), "500 đ");
  assert.equal(model.monthShortLabel("2025-06"), "T6/25");
  assert.equal(model.monthLongLabel("2025-06"), "Tháng 6/2025");
  assert.equal(model.formatCountVi(1234567), "1.234.567");
  assert.equal(model.formatDateVi("not-a-date"), "—");
  assert.equal(model.formatDateVi("2025-06-10T09:00:00Z").length > 0, true);

  const months = [
    { month: "2025-05", spendVnd: "1000", depositsPaidVnd: "500", couponSavingsVnd: "100", pendingRefundsVnd: "0" },
    { month: "2025-06", spendVnd: "2000", depositsPaidVnd: "1500", couponSavingsVnd: "300", pendingRefundsVnd: "200" },
  ];
  assert.equal(model.monthlyFieldSum(months, "spendVnd"), 3000);
  assert.equal(model.monthlyFieldSum(months, "depositsPaidVnd"), 2000);
  assert.equal(model.monthlyFieldSum(months, "couponSavingsVnd"), 400);
  assert.equal(model.monthlyFieldSum(months, "pendingRefundsVnd"), 200);
});

test("stats page is noindex and renders the customer dashboard", () => {
  assert.match(layoutSource, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false,?\s*\}/);
  assert.match(layoutSource, /title:\s*"Thống kê của tôi"/);
  assert.match(layoutSource, /export default function MeStatsLayout/);
  assert.match(pageSource, /import \{ CustomerStatsDashboard \} from "@\/components\/customer\/CustomerStatsDashboard"/);
  assert.match(pageSource, /<CustomerStatsDashboard \/>/);
});

test("dashboard fetches scoped /me/finance with the token, period selector and auth guards", () => {
  assert.match(dashboardSource, /"use client";/);
  assert.match(dashboardSource, /const \{ token, isLoggedIn, loading: authLoading, logout \} = useAuth\(\);/);
  assert.match(dashboardSource, /if \(!isLoggedIn \|\| !token\) return <LoginRequired \/>;/);
  assert.match(dashboardSource, /href="\/login\?next=\/me\/stats"/);
  assert.match(dashboardSource, /href="\/me"/);
  assert.match(dashboardSource, /apiFetch<unknown>\(`\/me\/finance\?months=\$\{months\}`, \{ token \}\)/);
  assert.match(dashboardSource, /CUSTOMER_STATS_PERIODS\.map/);
  assert.match(modelSource, /CUSTOMER_STATS_PERIODS = \[3, 6, 12, 24\] as const/);
  assert.match(dashboardSource, /err instanceof ApiError && err\.status === 401/);
  assert.match(dashboardSource, /normalizeCustomerStats\(res, months\)/);
  assert.match(dashboardSource, /role="group"/);
  assert.match(dashboardSource, /aria-label="Khoảng thời gian thống kê"/);
  assert.match(dashboardSource, /aria-pressed=\{selected\}/);
  assert.match(dashboardSource, /setMonths\(option\)/);
});

test("dashboard covers loading, error/retry, empty states and vi-VN money/date formatting", () => {
  assert.match(dashboardSource, /role="status"/);
  assert.match(dashboardSource, /aria-busy=\{loading\}/);
  assert.match(dashboardSource, /role="alert"/);
  assert.match(dashboardSource, /onClick=\{retry\}/);
  assert.match(dashboardSource, /Thử lại/);
  assert.match(dashboardSource, /Chưa có dữ liệu thống kê/);
  assert.match(dashboardSource, /Chưa có đơn hàng nào\./);
  assert.match(dashboardSource, /Chưa có giao dịch thanh toán nào\./);
  assert.match(dashboardSource, /Chưa có yêu cầu hoàn cọc nào\./);
  assert.match(dashboardSource, /formatVND\(/);
  assert.match(dashboardSource, /formatDateVi\(/);
  assert.match(dashboardSource, /formatDateTimeVi\(/);
  // No demo accounts or fabricated figures hardcoded in the dashboard.
  assert.doesNotMatch(dashboardSource, /@autonova\.local/);
});

test("dashboard exposes enterprise sections: KPIs, charts, ownership highlights and bounded tables", () => {
  assert.match(dashboardSource, /aria-label="Chỉ số tổng quan"/);
  assert.match(dashboardSource, /Tổng giá trị đơn hàng/);
  assert.match(dashboardSource, /Tiền cọc đã thanh toán/);
  assert.match(dashboardSource, /Tiết kiệm từ coupon/);
  assert.match(dashboardSource, /Hoàn cọc đang chờ/);
  assert.match(dashboardSource, /Điểm & hạng thành viên/);
  assert.match(dashboardSource, /Tổng số đơn hàng/);
  assert.match(dashboardSource, /<CustomerStatsTrendChart months=\{stats\.months\} \/>/);
  assert.match(dashboardSource, /<CustomerStatsDonut/);
  assert.match(dashboardSource, /title="Phân bổ trạng thái đơn hàng"/);
  assert.match(dashboardSource, /title="Trạng thái thanh toán"/);
  assert.match(dashboardSource, /title="Trạng thái hoàn cọc"/);
  assert.match(dashboardSource, /title="Tiết kiệm từ coupon theo tháng"/);
  assert.match(dashboardSource, /Xe & hoạt động sở hữu/);
  assert.match(dashboardSource, /stats\.ownership\.ownedVehicles/);
  assert.match(dashboardSource, /stats\.tradeIn\.totalCreditVnd/);
  assert.match(dashboardSource, /stats\.loyalty\.recentRedemptions/);
  assert.match(dashboardSource, /Đơn hàng gần đây/);
  assert.match(dashboardSource, /Thanh toán gần đây/);
  assert.match(dashboardSource, /Hoàn cọc gần đây/);
  assert.match(dashboardSource, /min-w-full/);
});

test("charts are accessible SVG figures with honest empty states and zero new dependencies", () => {
  assert.match(chartsSource, /role="img"/);
  assert.match(chartsSource, /aria-label=/);
  assert.match(chartsSource, /<title>/);
  assert.match(chartsSource, /<svg/);
  assert.match(chartsSource, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(chartsSource, /Chưa có dữ liệu chi tiêu theo tháng\./);
  assert.match(chartsSource, /Chưa có đơn hàng hoặc giao dịch cọc trong kỳ này\./);
  assert.match(dashboardSource, /emptyLabel="Chưa có đơn hàng để phân bổ trạng thái\."/);
  assert.match(dashboardSource, /emptyLabel="Chưa có giao dịch thanh toán nào\."/);
  assert.match(dashboardSource, /emptyLabel="Chưa có yêu cầu hoàn cọc nào\."/);
  assert.match(dashboardSource, /emptyLabel="Chưa có khoản tiết kiệm từ coupon trong kỳ này\."/);
  assert.doesNotMatch(chartsSource, /from "(recharts|chart\.js|d3|victory|@nivo|apexcharts)/);
  assert.doesNotMatch(dashboardSource, /from "(recharts|chart\.js|d3|victory|@nivo|apexcharts)/);
  // Empty states never invent a fake series.
  assert.match(chartsSource, /segments\.length === 0 \?/);
  assert.match(chartsSource, /clean\.length === 0 \?/);
});

test("interactive controls meet 44px target, focus-ring and semantic table accessibility contracts", () => {
  assert.match(dashboardSource, /focus-visible:ring-2/);
  assert.match(dashboardSource, /min-h-11/);
  assert.match(dashboardSource, /min-h-11/);
  // Every button/link in the dashboard should pair min-h-11 with the focus ring.
  const interactiveChunks = dashboardSource.match(/<(?:button|Link)[\s\S]*?<\/(?:button|Link)>/g) ?? [];
  assert.ok(interactiveChunks.length >= 4);
  for (const chunk of interactiveChunks) {
    assert.match(chunk, /min-h-11/, chunk);
    assert.match(chunk, /FOCUS_RING/, chunk);
  }
  assert.match(dashboardSource, /<caption className="sr-only">/);
  assert.match(dashboardSource, /<th scope="col"/);
  assert.match(dashboardSource, /<th scope="row"/);
  assert.match(dashboardSource, /<table className="min-w-full text-left text-xs">/);
  // Legend list for the donut and aria-label on the chart.
  assert.ok(chartsSource.includes("aria-label={`${title} — chú giải`}"));
  assert.ok(chartsSource.includes("aria-label={`${title}: ${segments"));
});
