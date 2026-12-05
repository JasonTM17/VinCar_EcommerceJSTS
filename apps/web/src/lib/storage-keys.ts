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
  sellerScopeDealer: "lacviet_seller_scope_dealer",
  chatSessionId: "lacviet_chat_session_id",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];
