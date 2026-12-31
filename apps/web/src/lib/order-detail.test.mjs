import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  customerOrderDetailApiPath,
  formatCouponValueVi,
  formatOrderJson,
  formatOrderMoneyVi,
  hasPositiveMoney,
  orderStatusLabelVi,
  paymentStatusLabelVi,
  readOrderConfiguration,
  refundStatusLabelVi,
  sellingOrderDetailApiPath,
  timelineKindLabelVi,
} = await import("./order-detail.ts");

const sellerSrc = readFileSync(new URL("../app/seller/orders/page.tsx", import.meta.url), "utf8");
const drawerSrc = readFileSync(new URL("../components/orders/SellerOrderDetailDrawer.tsx", import.meta.url), "utf8");
const bodySrc = readFileSync(new URL("../components/orders/OrderDetailBody.tsx", import.meta.url), "utf8");
const meSrc = readFileSync(new URL("../app/(storefront)/me/page.tsx", import.meta.url), "utf8");
const dialogSrc = readFileSync(new URL("../components/orders/OrderDetailDialog.tsx", import.meta.url), "utf8");

test("order detail path builders encode ids and respect the staff dealer scope", () => {
  assert.equal(sellingOrderDetailApiPath("ord-1"), "/selling/orders/ord-1");
  assert.equal(sellingOrderDetailApiPath("ord-1", null), "/selling/orders/ord-1");
  assert.equal(sellingOrderDetailApiPath("ord-1", ""), "/selling/orders/ord-1");
  assert.equal(sellingOrderDetailApiPath("ord-1", "dealer-9"), "/selling/orders/ord-1?dealerId=dealer-9");
  assert.equal(sellingOrderDetailApiPath("ord/1", "dealer?x"), "/selling/orders/ord%2F1?dealerId=dealer%3Fx");
  assert.equal(customerOrderDetailApiPath("ord-1"), "/orders/ord-1");
  assert.equal(customerOrderDetailApiPath("ord/1?x"), "/orders/ord%2F1%3Fx");
});

test("order detail display helpers format vi-VN money/statuses and safely summarize quote config", () => {
  assert.ok(formatOrderMoneyVi("900000").includes("900.000"));
  assert.ok(formatOrderMoneyVi("900000").includes("₫"));
  assert.equal(formatOrderMoneyVi("bad"), "0 ₫");
  assert.equal(formatCouponValueVi("PERCENTAGE", "1250"), "12,5%");
  assert.equal(formatCouponValueVi("PERCENTAGE", "1000"), "10%");
  assert.ok(formatCouponValueVi("FIXED", "100000").includes("100.000"));
  assert.equal(hasPositiveMoney("0"), false);
  assert.equal(hasPositiveMoney("1"), true);
  assert.equal(hasPositiveMoney(null), false);
  assert.equal(orderStatusLabelVi("PENDING_DEPOSIT"), "Chờ đặt cọc");
  assert.equal(orderStatusLabelVi("FUTURE_STATUS"), "Đang xử lý");
  assert.equal(paymentStatusLabelVi("SUCCEEDED"), "Thành công");
  assert.equal(refundStatusLabelVi("PROCESSED"), "Đã hoàn tiền");
  assert.equal(timelineKindLabelVi("ORDER_CREATED"), "Khởi tạo đơn hàng");
  assert.equal(timelineKindLabelVi("UNKNOWN_KIND"), "UNKNOWN_KIND");

  const summary = readOrderConfiguration({
    quote: {
      id: "q1",
      totalVnd: "100",
      status: "ACTIVE",
      expiresAt: null,
      createdAt: null,
      config: { trimId: "trim-1", optionIds: ["o1", "o2"] },
      snapshot: { configuration: { modelName: "LV-5", trimName: "Plus", colorName: "Trắng", modelSlug: "lv-5" } },
    },
  });
  assert.deepEqual(summary, {
    modelName: "LV-5",
    trimName: "Plus",
    colorName: "Trắng",
    trimId: "trim-1",
    optionCount: 2,
  });
  assert.deepEqual(readOrderConfiguration({ quote: null }), {
    modelName: null,
    trimName: null,
    colorName: null,
    trimId: null,
    optionCount: 0,
  });
  assert.match(formatOrderJson({ a: 1 }), /"a": 1/);
  assert.equal(formatOrderJson(null), "—");
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(formatOrderJson(cyclic), "—");
});

test("seller orders page makes rows clickable and opens the new detail drawer without breaking delivery", () => {
  assert.ok(sellerSrc.includes('import { SellerOrderDetailDrawer } from "@/components/orders/SellerOrderDetailDrawer";'));
  assert.ok(sellerSrc.includes("<SellerOrderDetailDrawer"));
  assert.ok(sellerSrc.includes("onRow={(record) => ({"));
  assert.ok(sellerSrc.includes("setDetailOrderId(record.id)"));
  assert.ok(sellerSrc.includes("Xem chi tiết"));
  assert.ok(sellerSrc.includes("min-h-11"));
  assert.ok(sellerSrc.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok(sellerSrc.includes("orderDeliveryApiPath(order.id, scopeDealerId)"), "handover action path is preserved");
  assert.ok(sellerSrc.includes("Xác nhận giao xe"), "handover action is preserved");
  assert.equal(sellerSrc.includes('"/selling/orders/${'), false, "detail edge path lives in the shared helper");
});

test("seller detail drawer fetches the dealer-scoped endpoint with loading, error and retry states", () => {
  assert.ok(drawerSrc.includes('import { sellingOrderDetailApiPath, type OrderDetail } from "@/lib/order-detail";'));
  assert.ok(drawerSrc.includes("sellingOrderDetailApiPath(orderId, dealerId)"));
  assert.ok(drawerSrc.includes("apiFetch<OrderDetail>"));
  assert.ok(drawerSrc.includes("token: sellerToken()"));
  assert.ok(drawerSrc.includes("setLoading(true)"));
  assert.ok(drawerSrc.includes("setError(apiErrorMessageVi(err))"));
  assert.ok(drawerSrc.includes('role="status"'));
  assert.ok(drawerSrc.includes('aria-busy="true"'));
  assert.ok(drawerSrc.includes("role=\"alert\""));
  assert.ok(drawerSrc.includes("Thử lại"));
  assert.ok(drawerSrc.includes("setReloadKey((key) => key + 1)"));
  assert.ok(drawerSrc.includes("<OrderDetailBody detail={detail} />"));
  assert.ok(drawerSrc.includes("min-h-11"));
  assert.ok(drawerSrc.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.equal(drawerSrc.includes("/selling/orders/${"), false, "uses the shared path helper");
});

test("shared order detail body renders full sections with safe fields only", () => {
  for (const section of [
    "Khách hàng & showroom",
    "Cấu hình xe & báo giá",
    "Tổng hợp thanh toán",
    "Thanh toán & sự kiện",
    "Hoàn tiền",
    "Phân bổ xe & VIN",
    "Mã giảm giá & ưu đãi",
    "Giới thiệu bạn bè",
    "Thu cũ đổi mới",
    "Sổ cái đại lý",
    "Nhật ký kiểm toán",
    "Dòng thời gian",
  ]) {
    assert.ok(bodySrc.includes(section), `missing section: ${section}`);
  }
  assert.ok(bodySrc.includes("formatOrderMoneyVi"));
  assert.ok(bodySrc.includes("formatOrderDateVi"));
  assert.ok(bodySrc.includes("readOrderConfiguration"));
  assert.ok(bodySrc.includes("formatOrderJson"));
  assert.ok(bodySrc.includes("timelineKindLabelVi"));
  assert.ok(bodySrc.includes("VIN"));
  assert.ok(bodySrc.includes("Số tiền phải trả"));
  assert.ok(bodySrc.includes("ledgerEntries"));
  assert.ok(bodySrc.includes("auditLogs"));
  assert.equal(bodySrc.includes("dangerouslySetInnerHTML"), false);
  for (const forbidden of ["passwordHash", "tokenVersion", "providerRef", "idempotencyKey", ".raw"]) {
    assert.equal(bodySrc.includes(forbidden), false, `body must not read ${forbidden}`);
  }
});

test("customer /me orders add an accessible detail trigger and keep existing order actions", () => {
  assert.ok(meSrc.includes('import { OrderDetailDialog } from "@/components/orders/OrderDetailDialog";'));
  assert.ok(meSrc.includes("<OrderDetailDialog"));
  assert.ok(meSrc.includes("orderId={detailOrderId}"));
  assert.ok(meSrc.includes("token={token}"));
  assert.ok(meSrc.includes("setDetailOrderId(order.id)"));
  assert.ok(meSrc.includes("Xem chi tiết"));
  assert.ok(meSrc.includes("min-h-11"));
  assert.ok(meSrc.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok(meSrc.includes("Xem chứng nhận"), "existing certificate action preserved");
  assert.ok(meSrc.includes("Hủy đơn"), "existing cancel action preserved");
  assert.ok(meSrc.includes("<OrderTimeline"), "existing timeline preserved");
});

test("customer order detail dialog is accessible, owner-scoped and never requests staff endpoints", () => {
  assert.ok(dialogSrc.includes('import { customerOrderDetailApiPath, type OrderDetail } from "@/lib/order-detail";'));
  assert.ok(dialogSrc.includes("customerOrderDetailApiPath(orderId)"));
  assert.ok(dialogSrc.includes("apiFetch<OrderDetail>"));
  assert.ok(dialogSrc.includes("{ token }"));
  assert.ok(dialogSrc.includes('role="dialog"'));
  assert.ok(dialogSrc.includes('aria-modal="true"'));
  assert.ok(dialogSrc.includes("aria-labelledby={titleId}"));
  assert.ok(dialogSrc.includes('event.key === "Escape"'));
  assert.ok(dialogSrc.includes('event.key !== "Tab"'));
  assert.ok(dialogSrc.includes('role="status"'));
  assert.ok(dialogSrc.includes('aria-busy="true"'));
  assert.ok(dialogSrc.includes('role="alert"'));
  assert.ok(dialogSrc.includes("Thử lại"));
  assert.ok(dialogSrc.includes("setReloadKey((key) => key + 1)"));
  assert.ok(dialogSrc.includes('aria-label="Đóng chi tiết đơn hàng"'));
  assert.ok(dialogSrc.includes("min-h-11 min-w-11"));
  assert.ok(dialogSrc.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok(dialogSrc.includes("<OrderDetailBody detail={detail} />"));
  assert.equal(dialogSrc.includes("/selling"), false, "customer dialog must not call staff endpoints");
  assert.equal(dialogSrc.includes("dangerouslySetInnerHTML"), false);
  for (const forbidden of ["passwordHash", "tokenVersion", "providerRef", "idempotencyKey"]) {
    assert.equal(dialogSrc.includes(forbidden), false, `dialog must not read ${forbidden}`);
  }
});
