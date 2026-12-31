/**
 * Canonical localStorage keys for the Lạc Việt EV web app.
 * Always read/write through these constants — never hardcode the strings.
 */
export const STORAGE_KEYS = {
  token: "lacviet_token",
  user: "lacviet_user",
  utmCampaign: "lacviet_utm_campaign",
  quote: "lacviet_quote",
  configuredCar: "lacviet_configured_car",
  checkoutAttempt: "lacviet_checkout_attempt",
  sellerScopeDealer: "lacviet_seller_scope_dealer",
  chatSessionId: "lacviet_chat_session_id",
  guestCart: "lacviet_guest_cart",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

/** Removes account-scoped commerce/chat context on logout or account switch.
 * Guest sign-in keeps the cart/quote it built before authenticating. */
export function clearAccountScopedStorage(): void {
  try {
    for (const key of [
      STORAGE_KEYS.quote,
      STORAGE_KEYS.configuredCar,
      STORAGE_KEYS.checkoutAttempt,
      STORAGE_KEYS.chatSessionId,
      STORAGE_KEYS.guestCart,
    ]) {
      localStorage.removeItem(key);
    }
  } catch {
    // Storage unavailable: nothing persisted to clear.
  }
}
