import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");

const sources = {
  payouts: read("../app/seller/payouts/page.tsx"),
  inventory: read("../app/seller/inventory/page.tsx"),
  service: read("../app/seller/service/page.tsx"),
  tradeIn: read("../app/seller/trade-in/page.tsx"),
};

const entries = Object.entries(sources);

test("secondary seller pages use shared charts, KPIs and dealer-scoped AI analysis", () => {
  const expectedCharts = {
    payouts: ["KpiCard", "DonutChart", "LineAreaChart"],
    inventory: ["KpiCard", "DonutChart", "BarChart", "HorizontalBarList"],
    service: ["KpiCard", "DonutChart", "BarChart", "HorizontalBarList"],
    tradeIn: ["KpiCard", "DonutChart", "HorizontalBarList"],
  };
  const expectedPrompts = {
    payouts: /prompts=\{PAYOUT_AI_PROMPTS\}/,
    inventory: /prompts=\{INVENTORY_AI_PROMPTS\}/,
    service: /prompts=\{SERVICE_AI_PROMPTS\}/,
    tradeIn: /prompts=\{TRADE_IN_AI_PROMPTS\}/,
  };

  for (const [key, source] of entries) {
    assert.match(source, /^"use client";/);
    assert.match(source, /from "@\/components\/charts"/, `${key} imports shared charts`);
    assert.match(source, /from "@\/lib\/charts"/, `${key} imports chart formatting helpers`);
    for (const component of expectedCharts[key]) {
      assert.ok(source.includes(component), `${key} must use shared ${component}`);
    }
    assert.ok((source.match(/<KpiCard/g) ?? []).length >= 2, `${key} renders KPI cards`);

    assert.match(source, /import \{ RoleStatsAiGate \} from "@\/components\/consult\/RoleStatsAiGate";/);
    assert.equal((source.match(/<RoleStatsAiGate/g) ?? []).length, 1, `${key} has exactly one AI gate`);
    assert.doesNotMatch(source, /RoleConsultGate/, `${key} does not add a conflicting consult panel`);
    assert.match(source, /endpoint="\/consult\/seller"/);
    assert.match(source, /dealerId=\{scopeDealerId\}/);
    assert.doesNotMatch(source, /prompts=\{scopeDealerId\}/, "never passes the dealer id as prompts");
    assert.match(source, expectedPrompts[key]);
    assert.match(source, /\{scope\.ready && \(/);
  }

  assert.match(sources.payouts, /title="Phân tích AI chi trả & đối soát"/);
  assert.match(sources.inventory, /title="Phân tích AI tồn kho & VIN"/);
  assert.match(sources.service, /title="Phân tích AI lịch bảo dưỡng"/);
  assert.match(sources.tradeIn, /title="Phân tích AI thu cũ đổi mới"/);
});

test("payouts keeps its endpoint, CSV/table contract and adds status/period analytics", () => {
  const src = sources.payouts;
  assert.match(src, /buildSellingPath\("\/selling\/payouts", scopeDealerId\)/);
  assert.ok(src.includes("lacviet-chi-tra-${scopeDealerId ?? \"seller\"}.csv"));
  assert.ok(src.includes("Ma_Payout") && src.includes("Ky_Bat_Dau") && src.includes("So_Tien_VND"));
  assert.match(src, /Xuất CSV \(\{payouts\.length\}\)/);
  for (const title of ["Mã chi trả", "Kỳ thanh toán", "Số tiền", "Trạng thái", "Ghi chú", "Ngày tạo"]) {
    assert.ok(src.includes(title), `payout table keeps ${title}`);
  }
  for (const label of ["Đã thanh toán", "Chờ duyệt", "Đã duyệt chờ chi", "Tổng chi trả", "Bình quân mỗi đợt"]) {
    assert.ok(src.includes(label), `payout KPI ${label}`);
  }
  assert.ok(src.includes("statusSlices"));
  assert.ok(src.includes("payoutPeriodKey") && src.includes("monthLabel"));
  assert.ok(src.includes("Xu hướng chi trả theo kỳ"));
  assert.ok(src.includes("Cơ cấu chi trả theo trạng thái"));
  assert.ok(src.includes("REJECTED"), "payout status breakdown covers every API status");
});

test("inventory keeps CSV/actions and adds status, model/trim ranking and value summaries", () => {
  const src = sources.inventory;
  assert.match(src, /buildSellingPath\("\/selling\/inventory", scopeDealerId\)/);
  assert.ok(src.includes('apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")'));
  assert.ok(src.includes("lacviet-ton-kho-${scopeDealerId ?? \"seller\"}.csv"));
  for (const header of ["Ma_Xe", "VIN", "Mau_Xe", "Trang_Thai", "Ngay_Nhap"]) {
    assert.ok(src.includes(header), `inventory CSV keeps ${header}`);
  }
  assert.match(src, /Xuất CSV \(\{data\?\.units\.length \?\? 0\}\)/);
  for (const status of ["IN_STOCK", "IN_TRANSIT", "PREORDER", "RESERVED", "ALLOCATED", "SOLD"]) {
    assert.ok(src.includes(status), `inventory keeps status ${status}`);
  }
  assert.ok(src.includes("Hiển thị 50 xe mới nhất"));
  assert.ok(src.includes("pagination={{ pageSize: 10, hideOnSinglePage: true }}"));
  assert.ok(src.includes("statusSlices"));
  assert.ok(src.includes("stockTopRows"));
  assert.ok(src.includes("trimId"), "ranking is forward-compatible with trim ids");
  assert.ok(src.includes("priceByModelId") && src.includes("estimatedTotalVnd"));
  assert.ok(src.includes("Giá trị tham chiếu") && src.includes("Giá trị TB mỗi xe"));
  assert.ok(src.includes("Xếp hạng tồn kho theo mẫu / phiên bản"));
  assert.ok(src.includes("Giá trị tham chiếu theo mẫu"));
  assert.ok(src.includes("Không tải được tên mẫu xe tham chiếu."));
  assert.ok(src.includes("vehicleReferenceError"));
});

test("service keeps its API, transitions/filters and adds status/type/overdue analytics", () => {
  const src = sources.service;
  assert.ok(
    src.includes('buildSellingPath("/selling/service-bookings", scopeDealerId, status ? { status } : undefined)'),
  );
  assert.ok(src.includes('buildSellingPath(`/selling/service-bookings/${booking.id}/${edge.action}`, scopeDealerId)'));
  assert.ok(src.includes('method: "PATCH"'));
  assert.ok(src.includes("TRANSITIONS"));
  for (const action of ["confirm", "start", "complete"]) {
    assert.ok(src.includes(`action: "${action}"`), `service keeps ${action} transition`);
  }
  assert.ok(src.includes("Popconfirm") && src.includes("onConfirm={() => void transition(row)}"));
  assert.ok(src.includes("Xác nhận lịch bảo dưỡng này?"));
  assert.ok(src.includes("Xe đã vào xưởng — bắt đầu bảo dưỡng?"));
  assert.ok(src.includes("Xác nhận đã hoàn thành bảo dưỡng xe này?"));
  for (const status of ["BOOKED", "CONFIRMED", "IN_SERVICE", "COMPLETED", "CANCELLED"]) {
    assert.ok(src.includes(status), `service keeps status ${status}`);
  }
  assert.ok(src.includes('aria-label="Tìm kiếm lịch bảo dưỡng"'));
  assert.ok(src.includes("serviceSlotInstantMs"));
  assert.ok(src.includes("overdue"));
  for (const label of ["Tổng lịch hẹn", "Sắp tới", "Quá giờ", "Hôm nay", "Chờ xác nhận", "Đang bảo dưỡng"]) {
    assert.ok(src.includes(label), `service KPI ${label}`);
  }
  assert.ok(src.includes("Cơ cấu trạng thái lịch hẹn"));
  assert.ok(src.includes("Cơ cấu loại dịch vụ"));
  assert.ok(src.includes("Lịch hẹn theo ngày"));
});

test("trade-in keeps its API, pipeline actions/modals and adds funnel/offer/credit analytics", () => {
  const src = sources.tradeIn;
  assert.ok(
    src.includes('buildSellingPath("/selling/trade-in-requests", scopeDealerId, status ? { status } : undefined)'),
  );
  assert.ok(src.includes('buildSellingPath(`/selling/trade-in-requests/${row.id}`, scopeDealerId)'));
  assert.ok(src.includes("MAX_OFFER_VND"));
  for (const action of ["START_REVIEW", "MAKE_OFFER", "REJECT"]) {
    assert.ok(src.includes(`"${action}"`), `trade-in keeps ${action}`);
  }
  assert.ok(src.includes("Báo giá xe cũ") && src.includes("Từ chối yêu cầu thu cũ đổi mới"));
  assert.ok(src.includes("Gửi báo giá") && src.includes("Xác nhận từ chối"));
  assert.ok(src.includes('aria-label="Tìm kiếm yêu cầu thu cũ đổi mới"'));
  for (const status of ["SUBMITTED", "REVIEWING", "OFFERED", "ACCEPTED", "REJECTED", "CANCELLED"]) {
    assert.ok(src.includes(status), `trade-in keeps status ${status}`);
  }
  assert.ok(src.includes("PIPELINE_ORDER"));
  assert.ok(src.includes("eligibleTradeInCredits"));
  assert.ok(src.includes("appliedOrderId"));
  for (const label of ["Tổng yêu cầu", "Tổng giá trị báo giá", "Tín dụng khả dụng", "Tỷ lệ chấp nhận"]) {
    assert.ok(src.includes(label), `trade-in KPI ${label}`);
  }
  assert.ok(src.includes("Phân bố trạng thái yêu cầu"));
  assert.ok(src.includes("Phễu xử lý hồ sơ"));
});

test("secondary seller pages keep honest loading/error/empty states and accessible controls", () => {
  for (const [key, source] of entries) {
    assert.match(source, /const CONTROL_CLASS = "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]";/);
    assert.ok((source.match(/className=\{CONTROL_CLASS\}/g) ?? []).length >= 2, `${key} applies accessible control class`);
    assert.match(source, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
    assert.doesNotMatch(source, /(?<!focus-visible:)\boutline-none\b/, `${key} never removes focus outlines without a ring`);
    assert.ok(source.includes('aria-busy="true"'), `${key} exposes loading state`);
    assert.ok(source.includes("<Skeleton active"), `${key} renders loading skeleton`);
    assert.ok(source.includes("Thử lại"), `${key} keeps retry action`);
    assert.ok(source.includes("apiErrorMessageVi"), `${key} uses Vietnamese API errors`);
    assert.ok(source.includes("TableEmpty"), `${key} keeps table empty states`);
    assert.ok(source.includes("emptyTitle="), `${key} passes honest chart empty titles`);
    assert.doesNotMatch(source, /theme="dark"/, `${key} stays on the light portal theme`);
    assert.doesNotMatch(source, /TrendChart/, `${key} uses shared chart primitives`);
    assert.match(source, /DealerScopeGate/, `${key} keeps dealer scope gate`);
    assert.match(source, /isSellerScopeBlocked\(scope\)/, `${key} keeps dealer scope blocking`);
    assert.match(source, /useSellerDealerScope\(\)/, `${key} keeps dealer scope hook`);
  }
});

test("secondary seller pages rely on safe shared helpers for credit and slot timing", async () => {
  const { eligibleTradeInCredits } = await import("./trade-in-credit.ts");
  const { serviceSlotInstantMs } = await import("../components/service/service-meta.ts");

  const credits = eligibleTradeInCredits([
    { id: "a", status: "ACCEPTED", offerVnd: "150000000", appliedOrderId: null },
    { id: "b", status: "ACCEPTED", offerVnd: "200000000", appliedOrderId: "order-1" },
    { id: "c", status: "OFFERED", offerVnd: "100000000" },
    { id: "d", status: "ACCEPTED", offerVnd: "0" },
  ]);
  assert.equal(credits.length, 1);
  assert.equal(credits[0].creditVnd, 150000000n);

  // Slot timing mirrors the API's fixed UTC+7 wall-clock math; malformed input is NaN.
  assert.equal(serviceSlotInstantMs("2026-01-02T00:00:00.000Z", "08:30"), Date.UTC(2026, 0, 2, 1, 30));
  assert.ok(Number.isNaN(serviceSlotInstantMs("not-a-date", "08:30")));
});
