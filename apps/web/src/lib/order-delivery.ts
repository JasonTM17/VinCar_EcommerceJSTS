/**
 * Single endpoint builder for the dealer-scoped staff handover action.
 * SELLER/DEALER_MANAGER may omit dealerId (the API pins their bound showroom);
 * ADMIN passes the order's dealerId explicitly, matching every `/selling/*` edge.
 */
export function orderDeliveryApiPath(orderId: string, dealerId?: string | null): string {
  const path = `/selling/orders/${encodeURIComponent(orderId)}/deliver`;
  return dealerId ? `${path}?dealerId=${encodeURIComponent(dealerId)}` : path;
}
