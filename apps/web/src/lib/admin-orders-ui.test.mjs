import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  adminOrderDetailApiPath,
  auditMetaSummaryVi,
  formatOrderDateTimeVi,
  formatOrderMoneyVnd,
  isPaidPaymentStatus,
  normalizeAdminOrderDetail,
  normalizeVndString,
  orderTimelineLabelVi,
  paymentEventLabelVi,
  selectedOrderIdFromSearch,
  withSelectedOrderParam,
} = await import("./admin-orders-ui.ts");

test("normalizeAdminOrderDetail never throws on malformed or partial payloads", () => {
  for (const payload of [null, undefined, [], "bad", 42, {}, { payments: "nope", refunds: 3, user: "x" }]) {
    const detail = normalizeAdminOrderDetail(payload, "ord-fallback");
    assert.equal(detail.id, "ord-fallback");
    assert.equal(detail.status, "UNKNOWN");
    assert.equal(detail.money.amountVnd, "0");
    assert.equal(detail.money.netPayableVnd, "0");
    assert.deepEqual(detail.payments, []);
    assert.deepEqual(detail.refunds, []);
    assert.deepEqual(detail.timeline, []);
    assert.equal(detail.user, null);
    assert.equal(detail.dealer, null);
  }
});

test("normalizes the full expected GET /admin/orders/:id shape defensively", () => {
  const raw = {
    id: "ord-1234567890",
    status: "DEPOSIT_PAID",
    createdAt: "2026-12-31T02:00:00.000Z",
    updatedAt: "2026-12-31T03:00:00.000Z",
    dealerId: "dlr-1",
    dealer: { id: "dlr-1", name: "Showroom Quận 1", province: "TP.HCM" },
    user: { id: "usr-1", name: "Nguyễn Văn A", email: "a@example.com" },
    campaignCode: "TET2026",
    referralCode: "LV-ABC123",
    amountVnd: "900000000",
    discountVnd: "15000000",
    tradeInCreditVnd: "50000000",
    depositVnd: "83500000",
    commissionRateBps: 250,
    commissionVnd: "20875000",
    quote: {
      id: "quote-1",
      totalVnd: "950000000",
      status: "ACTIVE",
      expiresAt: "2027-01-07T00:00:00.000Z",
      config: {
        trimId: "trim-1",
        province: "TP.HCM",
        promotionCode: "TET2026",
        batteryMode: "RENTAL",
        batteryRentalPlanId: "plan-1",
        optionIds: ["opt-1", "opt-2"],
      },
      snapshot: {
        configuration: {
          modelName: "LV 7",
          modelSlug: "lv-7",
          trimName: "Prestige",
          colorName: "Trắng Ngọc Trai",
        },
        promotions: [{ code: "TET2026", name: "Tết 2026", discountVnd: "30000000" }],
        breakdown: {
          vehicleBeforeDiscountVnd: "900000000",
          discountVnd: "30000000",
          onRoadTotalVnd: "950000000",
          options: [
            { id: "opt-1", name: "Gói an toàn", priceVnd: "15000000" },
            { id: "opt-2", name: "Cảm biến va chạm", priceVnd: "5000000" },
          ],
          optionsTotalVnd: "20000000",
          batteryRental: {
            planCode: "RENT-80",
            planName: "Thuê pin 80 kWh",
            monthlyFeeVnd: "2800000",
            deductedVnd: "120000000",
          },
        },
      },
    },
    payments: [
      {
        id: "pay-1",
        provider: "mock",
        amountVnd: "83500000",
        status: "SUCCEEDED",
        createdAt: "2026-12-31T02:05:00.000Z",
        providerRef: "mock_ref_1",
        events: [
          { id: "evt-1", type: "payment.succeeded", createdAt: "2026-12-31T02:05:00.000Z", raw: { ok: true } },
        ],
      },
    ],
    refunds: [
      { id: "ref-1", amountVnd: "1000000", status: "REQUESTED", reason: "Khách đổi ý", createdAt: "2026-12-31T04:00:00.000Z" },
    ],
    reservation: {
      id: "res-1",
      status: "HELD",
      expiresAt: "2027-01-01T00:00:00.000Z",
      vehicleUnitId: "unit-1",
      vehicleUnit: {
        id: "unit-1",
        vin: "LVSEED27000000001",
        status: "RESERVED",
        model: { name: "LV 7" },
        trim: { name: "Prestige" },
      },
    },
    couponRedemption: {
      id: "red-1",
      discountVnd: "15000000",
      createdAt: "2026-12-31T02:00:00.000Z",
      coupon: { id: "cpn-1", code: "WELCOME500", name: "Chào mừng", discountType: "FIXED", description: "Ưu đãi khách mới" },
    },
    referral: {
      id: "rf-1",
      code: "LV-ABC123",
      status: "QUALIFIED",
      rewardType: "CREDIT",
      rewardVnd: "500000",
      qualifiedAt: "2026-12-31T02:05:00.000Z",
      referrer: { name: "Trần B" },
    },
    tradeInRequest: {
      id: "tr-1",
      brand: "Lạc Việt",
      model: "LV 5",
      year: 2022,
      mileageKm: 25000,
      plate: "51A-12345",
      status: "ACCEPTED",
      offerVnd: "50000000",
    },
    ledgerEntries: [
      { id: "led-1", type: "COMMISSION_ACCRUAL", direction: "CREDIT", amountVnd: "20875000", marker: "ACCRUAL:ord-1234567890", createdAt: "2026-12-31T02:05:00.000Z" },
    ],
    audit: [
      {
        id: "aud-1",
        action: "ORDER_CREATED",
        createdAt: "2026-12-31T02:00:00.000Z",
        meta: { depositVnd: "83500000", payableAmountVnd: "885000000" },
      },
      { id: "aud-2", action: "ORDER_ALLOCATED", createdAt: "2026-12-31T05:00:00.000Z" },
    ],
  };
  const detail = normalizeAdminOrderDetail(raw, "ord-fallback");

  assert.equal(detail.id, "ord-1234567890");
  assert.equal(detail.status, "DEPOSIT_PAID");
  assert.equal(detail.dealer?.name, "Showroom Quận 1");
  assert.equal(detail.dealer?.province, "TP.HCM");
  assert.equal(detail.user?.email, "a@example.com");
  assert.equal(detail.userId, "usr-1");
  assert.equal(detail.campaignCode, "TET2026");
  assert.equal(detail.referralCode, "LV-ABC123");

  // Money: net payable falls back to amount - discount; paid total sums only paid payments.
  assert.equal(detail.money.amountVnd, "900000000");
  assert.equal(detail.money.netPayableVnd, "885000000");
  assert.equal(detail.money.paidTotalVnd, "83500000");
  assert.equal(detail.money.remainingVnd, "801500000");
  assert.equal(detail.money.paymentsTotalVnd, "83500000");
  assert.equal(detail.money.refundsTotalVnd, "1000000");
  assert.equal(detail.money.tradeInCreditVnd, "50000000");
  assert.equal(detail.money.commissionRateBps, 250);
  assert.equal(detail.money.commissionVnd, "20875000");

  // Quote config/snapshot.
  assert.equal(detail.quote?.vehicle.modelName, "LV 7");
  assert.equal(detail.quote?.vehicle.trimName, "Prestige");
  assert.equal(detail.quote?.vehicle.colorName, "Trắng Ngọc Trai");
  assert.deepEqual(
    detail.quote?.vehicle.options.map((o) => [o.name, o.priceVnd]),
    [
      ["Gói an toàn", "15000000"],
      ["Cảm biến va chạm", "5000000"],
    ],
  );
  assert.equal(detail.quote?.vehicle.batteryRental?.planName, "Thuê pin 80 kWh");
  assert.equal(detail.quote?.vehicle.batteryRental?.monthlyFeeVnd, "2800000");
  assert.equal(detail.quote?.vehicle.batteryRental?.deductedVnd, "120000000");
  assert.equal(detail.quote?.vehicle.promotions[0]?.code, "TET2026");
  assert.equal(detail.quote?.vehicle.province, "TP.HCM");

  // Payments + events.
  assert.equal(detail.payments[0]?.events[0]?.type, "payment.succeeded");
  assert.equal(detail.payments[0]?.providerRef, "mock_ref_1");
  assert.equal(detail.refunds[0]?.reason, "Khách đổi ý");

  // Reservation/vehicle unit.
  assert.equal(detail.reservation?.vehicleUnit?.vin, "LVSEED27000000001");
  assert.equal(detail.reservation?.vehicleUnit?.modelName, "LV 7");
  assert.equal(detail.reservation?.vehicleUnit?.status, "RESERVED");

  // Coupon/referral/trade-in/ledger.
  assert.equal(detail.coupon?.code, "WELCOME500");
  assert.equal(detail.coupon?.discountVnd, "15000000");
  assert.equal(detail.referral?.status, "QUALIFIED");
  assert.equal(detail.referral?.rewardVnd, "500000");
  assert.equal(detail.referral?.referrerName, "Trần B");
  assert.equal(detail.tradeIn?.plate, "51A-12345");
  assert.equal(detail.tradeIn?.creditVnd, "50000000");
  assert.equal(detail.ledgerEntries[0]?.direction, "CREDIT");
  assert.equal(detail.ledgerEntries[0]?.marker, "ACCRUAL:ord-1234567890");

  // Timeline falls back to audit with vi-VN labels + meta summary.
  assert.equal(detail.timeline.length, 2);
  assert.equal(detail.timeline[0]?.label, "Tạo đơn hàng");
  assert.match(detail.timeline[0]?.description ?? "", /Đặt cọc 83\.500\.000/);
  assert.equal(detail.timeline[1]?.label, "Phân bổ xe cho đơn");
});

test("handles flat/aliased payloads and summary money overrides", () => {
  const detail = normalizeAdminOrderDetail({
    status: "ALLOCATED",
    dealerName: "Showroom Hà Nội",
    customerName: "Lê C",
    customerEmail: "c@example.com",
    amountVnd: 500000000,
    discountVnd: 0,
    netPayableVnd: "490000000",
    summary: { paidTotalVnd: "49000000", netPayableVnd: "490000000" },
    couponCode: "FLAT50",
    tradeInRequestId: "tr-9",
    timeline: [{ at: "2026-12-30T01:02:03.000Z", label: "ORDER_DELIVERED", description: "Giao tại showroom" }],
    customFlag: true,
    unexpectedField: "raw-value",
  });
  assert.equal(detail.dealer?.name, "Showroom Hà Nội");
  assert.equal(detail.user?.name, "Lê C");
  assert.equal(detail.user?.email, "c@example.com");
  assert.equal(detail.money.netPayableVnd, "490000000");
  assert.equal(detail.money.paidTotalVnd, "49000000");
  assert.equal(detail.money.remainingVnd, "441000000");
  assert.equal(detail.coupon?.code, "FLAT50");
  assert.equal(detail.tradeIn?.id, "tr-9");
  assert.equal(detail.timeline[0]?.label, "Bàn giao xe");
  assert.equal(detail.timeline[0]?.description, "Giao tại showroom");
  assert.deepEqual(detail.extraFields, [
    { label: "customFlag", value: "true" },
    { label: "unexpectedField", value: "raw-value" },
  ]);
});

test("supports the backend summary shape (refundedTotalVnd, timeline data summaries)", () => {
  const detail = normalizeAdminOrderDetail({
    id: "ord-real",
    status: "CANCELLED",
    amountVnd: "500000000",
    discountVnd: "10000000",
    depositVnd: "49000000",
    summary: {
      netPayableVnd: "490000000",
      paidTotalVnd: "49000000",
      refundedTotalVnd: "49000000",
      remainingVnd: "0",
    },
    timeline: [
      {
        at: "2026-12-31T02:00:00.000Z",
        kind: "ORDER",
        type: "ORDER_CREATED",
        label: "Đơn hàng được tạo",
        data: { status: "CANCELLED" },
      },
      {
        at: "2026-12-31T02:05:00.000Z",
        kind: "REFUND",
        type: "REFUND_REQUESTED",
        label: "Yêu cầu hoàn tiền",
        data: { amountVnd: "49000000", reason: "Khách hủy" },
      },
    ],
  });
  assert.equal(detail.money.refundsTotalVnd, "49000000");
  assert.equal(detail.money.remainingVnd, "0");
  assert.equal(detail.timeline[0]?.label, "Đơn hàng được tạo");
  assert.equal(detail.timeline[0]?.kind, "ORDER");
  assert.equal(detail.timeline[1]?.label, "Yêu cầu hoàn tiền");
  assert.equal(detail.timeline[1]?.description, "Số tiền 49.000.000 ₫ · Lý do: Khách hủy");
});

test("money normalizer and formatter are BigInt-safe and never produce NaN", () => {
  assert.equal(normalizeVndString(null), "0");
  assert.equal(normalizeVndString(""), "0");
  assert.equal(normalizeVndString("abc"), "0");
  assert.equal(normalizeVndString(12345678901234567890n), "12345678901234567890");
  assert.equal(normalizeVndString(15000000), "15000000");
  assert.equal(normalizeVndString(" 15000000 "), "15000000");
  assert.equal(normalizeVndString(12.9), "12");
  assert.equal(normalizeVndString("12.9"), "12");
  assert.equal(formatOrderMoneyVnd("15000000").includes("15.000.000"), true);
  assert.equal(formatOrderMoneyVnd("15000000").endsWith("₫"), true);
  assert.equal(formatOrderMoneyVnd(null), "0 ₫");
  assert.equal(isPaidPaymentStatus("SUCCEEDED"), true);
  assert.equal(isPaidPaymentStatus("PAID"), true);
  assert.equal(isPaidPaymentStatus("CREATED"), false);
  assert.equal(isPaidPaymentStatus(null), false);
});

test("date-time and timeline labels are Vietnamese and defensive", () => {
  const localDate = new Date(2026, 11, 31, 9, 5);
  const formatted = formatOrderDateTimeVi(localDate);
  assert.ok(formatted.includes("2026"));
  assert.ok(formatted.includes("09:05"));
  assert.equal(formatOrderDateTimeVi(null), "—");
  assert.equal(formatOrderDateTimeVi("not-a-date"), "—");
  assert.equal(formatOrderDateTimeVi(""), "—");

  assert.equal(orderTimelineLabelVi("ORDER_CREATED"), "Tạo đơn hàng");
  assert.equal(orderTimelineLabelVi("order_delivered"), "Bàn giao xe");
  assert.equal(orderTimelineLabelVi("UNKNOWN_ACTION"), "UNKNOWN_ACTION");
  assert.equal(orderTimelineLabelVi(null), "—");
  assert.equal(paymentEventLabelVi("payment.succeeded"), "Thanh toán thành công");
  assert.equal(paymentEventLabelVi("payment.failed"), "Thanh toán thất bại");
  assert.equal(paymentEventLabelVi("custom.type"), "custom.type");
  assert.equal(auditMetaSummaryVi({ from: "PENDING_DEPOSIT", to: "DEPOSIT_PAID", amountVnd: "100000" }), "PENDING_DEPOSIT → DEPOSIT_PAID · Số tiền 100.000 ₫");
  assert.equal(auditMetaSummaryVi(null), null);
});

test("deep-link helpers preserve other query params and never loop or reload", () => {
  const path = adminOrderDetailApiPath("ord/1?a=b");
  assert.equal(path, "/admin/orders/ord%2F1%3Fa%3Db");
  assert.equal(selectedOrderIdFromSearch("?order=ord-1&status=PAID"), "ord-1");
  assert.equal(selectedOrderIdFromSearch("order=ord-1"), "ord-1");
  assert.equal(selectedOrderIdFromSearch("?order="), null);
  assert.equal(selectedOrderIdFromSearch(""), null);

  const opened = withSelectedOrderParam("?status=PAID&dealerId=d1", "ord-9");
  assert.equal(opened, "?status=PAID&dealerId=d1&order=ord-9");
  assert.equal(selectedOrderIdFromSearch(opened), "ord-9");
  const closed = withSelectedOrderParam(opened, null);
  assert.equal(closed, "?status=PAID&dealerId=d1");
  assert.equal(withSelectedOrderParam("", null), "");
  assert.equal(withSelectedOrderParam(null, "ord-2"), "?order=ord-2");
});

test("admin page wires accessible click-to-open detail controls without breaking allocate/deliver", () => {
  const page = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
  assert.match(page, /import \{ OrderDetailDrawer \} from "@\/components\/admin\/OrderDetailDrawer"/);
  assert.match(page, /import \{ selectedOrderIdFromSearch, withSelectedOrderParam \} from "@\/lib\/admin-orders-ui"/);
  assert.match(page, /openOrderDetail\(order\.id\)/);
  assert.match(page, /onRow=\{\(order\) => \(\{/);
  assert.match(page, /style: \{ cursor: "pointer" \}/);
  assert.match(page, /aria-label=\{`Xem chi tiết đơn \$\{order\.id\}`\}/);
  assert.match(page, /stopPropagation\(\)/);
  assert.match(page, /focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
  assert.match(page, /min-h-11/);
  assert.match(page, /Xem chi tiết/);
  assert.match(page, /window\.history\.replaceState/);
  assert.match(page, /addEventListener\("popstate", syncFromLocation\)/);
  assert.match(page, /<OrderDetailDrawer[\s\S]*open=\{Boolean\(detailOrderId\)/);
  // Existing actions and role semantics stay intact.
  assert.match(page, /order\.status === "DEPOSIT_PAID" && role === "ADMIN"/);
  assert.match(page, /order\.status === "ALLOCATED"/);
  assert.match(page, /Xác nhận giao xe/);
  assert.match(page, /Popconfirm/);
  assert.match(page, /orderDeliveryApiPath\(order\.id, order\.dealerId \?\? order\.dealer\?\.id\)/);
  assert.equal(/window\.(alert|confirm|prompt)\(/.test(page), false);
});

test("order detail drawer renders all sections, loading/error states and accessible close control", () => {
  const drawer = readFileSync(new URL("../components/admin/OrderDetailDrawer.tsx", import.meta.url), "utf8");
  assert.match(drawer, /import \{ Alert, Button, Drawer \} from "antd"/);
  assert.match(drawer, /<Drawer[\s\S]*open=\{open\}[\s\S]*onClose=\{onClose\}/);
  assert.match(drawer, /placement="right"/);
  assert.match(drawer, /size="min\(94vw, 760px\)"/);
  assert.match(drawer, /aria-label="Đóng chi tiết đơn"/);
  assert.match(drawer, /min-h-11 min-w-11/);
  assert.match(drawer, /focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
  assert.match(drawer, /apiFetch<unknown>\(adminOrderDetailApiPath\(orderId\)/);
  assert.match(drawer, /normalizeAdminOrderDetail\(raw, orderId\)/);
  assert.match(drawer, /apiErrorMessageVi\(err\)/);
  assert.match(drawer, /type="error"[\s\S]*Không tải được chi tiết đơn hàng/);
  assert.match(drawer, /Thử lại/);
  assert.match(drawer, /aria-busy="true"/);
  assert.match(drawer, /role="status"[\s\S]*Đang tải chi tiết đơn hàng…/);
  assert.doesNotMatch(drawer, /aria-busy="true"[^>]*>\s*<p[^>]*role="status"/);
  assert.match(drawer, /statusLabelVi/);
  assert.match(drawer, /formatVND/);
  assert.match(drawer, /formatOrderDateTimeVi/);
  for (const section of [
    "Tổng quan đơn",
    "Khách hàng",
    "Xe & cấu hình",
    "Tài chính",
    "Thanh toán",
    "Hoàn tiền",
    "Phân bổ xe / VIN",
    "Coupon / khuyến mãi",
    "Giới thiệu & thu cũ đổi mới",
    "Lịch sử / audit timeline",
  ]) {
    assert.ok(drawer.includes(section), `missing section ${section}`);
  }
  assert.match(drawer, /paymentEventLabelVi/);
  assert.match(drawer, /emptyHint=/);
  assert.equal(/window\.(alert|confirm|prompt)\(/.test(drawer), false);
});
