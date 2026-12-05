import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { orderDeliveryApiPath } = await import("./order-delivery.ts");

test("delivery path targets the single dealer-scoped /selling edge", () => {
  assert.equal(orderDeliveryApiPath("ord-1"), "/selling/orders/ord-1/deliver");
  assert.equal(orderDeliveryApiPath("ord-1", null), "/selling/orders/ord-1/deliver");
  assert.equal(orderDeliveryApiPath("ord-1", undefined), "/selling/orders/ord-1/deliver");
  assert.equal(orderDeliveryApiPath("ord-1", ""), "/selling/orders/ord-1/deliver");
});

test("delivery path appends the explicit dealer scope an ADMIN must name", () => {
  assert.equal(orderDeliveryApiPath("ord-1", "dealer-9"), "/selling/orders/ord-1/deliver?dealerId=dealer-9");
});

test("delivery path encodes reserved characters in both params", () => {
  assert.equal(
    orderDeliveryApiPath("ord/1", "dealer?x"),
    "/selling/orders/ord%2F1/deliver?dealerId=dealer%3Fx",
  );
});

const sellerSrc = readFileSync(new URL("../app/seller/orders/page.tsx", import.meta.url), "utf8");
const adminSrc = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
const auditSrc = readFileSync(new URL("../app/admin/audit/page.tsx", import.meta.url), "utf8");

test("seller orders queue wires the handover through the shared helper, never a hardcoded path", () => {
  assert.ok(sellerSrc.includes('import { orderDeliveryApiPath } from "@/lib/order-delivery"'));
  assert.ok(!sellerSrc.includes('"/selling/orders/${'), "seller page must not inline the edge path");
  assert.ok(sellerSrc.includes("orderDeliveryApiPath(order.id, scopeDealerId)"), "seller scope is forwarded");
  assert.ok(sellerSrc.includes('method: "POST"'));
});

test("seller action is gated to ALLOCATED rows, confirmed, and labeled in vi-VN", () => {
  assert.ok(sellerSrc.includes('order.status === "ALLOCATED"'), "button only renders for ALLOCATED");
  assert.ok(sellerSrc.includes("Popconfirm"), "destructive-ish action requires confirmation");
  assert.ok(sellerSrc.includes("Xác nhận giao xe"));
  assert.ok(sellerSrc.includes("Đã xác nhận giao xe."));
  assert.ok(sellerSrc.includes('{ value: "ALLOCATED", label: "Đã phân bổ xe" }'), "ALLOCATED rows are filterable");
  assert.equal(sellerSrc.includes("Xac nhan"), false, "copy must stay Vietnamese");
});

test("admin hub wires the same edge with the order dealer scope for both staff roles", () => {
  assert.ok(adminSrc.includes('import { orderDeliveryApiPath } from "@/lib/order-delivery"'));
  assert.ok(
    adminSrc.includes("orderDeliveryApiPath(order.id, order.dealerId ?? order.dealer?.id)"),
    "ADMIN names the order's dealer; a manager's hint is ignored server-side",
  );
  assert.ok(adminSrc.includes('role === "ADMIN" || role === "DEALER_MANAGER"'), "both hub roles may deliver");
  assert.ok(adminSrc.includes('order.status === "ALLOCATED"'));
  assert.ok(adminSrc.includes("Xác nhận giao xe"));
  assert.ok(adminSrc.includes('statusLabelVi("ALLOCATED")'), "ALLOCATED rows are filterable in the hub");
  // Allocate stays admin-only: the deliver affordance must not weaken it.
  assert.ok(adminSrc.includes('order.status === "DEPOSIT_PAID" && role === "ADMIN"'));
});

test("audit log labels the ORDER_DELIVERED action in vi-VN", () => {
  assert.ok(auditSrc.includes('ORDER_DELIVERED: "Bàn giao xe"'));
});
