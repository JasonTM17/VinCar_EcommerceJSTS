/** Bounded limits for the public chat surface. */
export const MAX_MESSAGE_LENGTH = 800;
export const MAX_PAGE_CONTEXT_LENGTH = 120;
export const MAX_SESSION_ID_LENGTH = 64;
export const MAX_SESSION_TITLE_LENGTH = 80;
export const MAX_LISTED_VEHICLES = 3;
export const MAX_LISTED_DEALERS = 3;
export const MAX_SUGGESTIONS = 4;
export const MAX_REFERENCED_MODELS = 3;

/**
 * Published models that are test fixtures / legacy aliases and are hidden
 * from every storefront editorial listing (web `isShowroomVehicle`), so the
 * chatbot must not surface them either. Their routes stay usable.
 */
export const CHAT_EXCLUDED_MODEL_SLUGS: readonly string[] = ['nova-v8', 'vf-8'];
export const MESSAGE_WINDOW = 50;
export const MAX_BUDGET_VND = 100_000_000_000n;
export const MAX_RANGE_KM = 5_000;
export const MAX_SEATS = 20;

/** Per-IP chat message rate limit per minute. A garbage env value must never
 * become NaN and disable/break the throttler — fall back to the default. */
export const CHAT_MESSAGE_RATE_LIMIT = (() => {
  const parsed = Number(process.env.CHAT_RATE_LIMIT ?? 20);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 20;
})();

export const MessageRole = {
  USER: 'USER',
  ASSISTANT: 'ASSISTANT',
} as const;

/**
 * Non-vehicle support facts mirrored from the storefront constants
 * (apps/web/src/lib/constants.ts LACVIET_INFO). Kept here so replies stay
 * consistent with the public site; never fabricate these per reply.
 */
export const SUPPORT = {
  brandName: 'Lạc Việt EV',
  hotlineDisplay: '1900 26 02 88',
  hotlineHref: 'tel:1900260288',
  warrantyYears: 10,
  warrantyKm: 200_000,
  chargingNetwork: 'VIETCHARGE',
  chargingPorts: '150.000+',
  serviceProvinces: '63',
} as const;

/** BigInt -> "240.000.000" (Vietnamese grouping). Never converts through Number. */
export function formatVnd(value: bigint): string {
  const digits = value.toString();
  if (digits.length <= 3) return digits;
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end));
  }
  return groups.join('.');
}
