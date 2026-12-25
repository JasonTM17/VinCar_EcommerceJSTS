import { STORAGE_KEYS } from "./storage-keys.ts";

/**
 * Campaign codes are stored upper-cased by the API (coupon/campaign DTOs and
 * attribution lookups are case-insensitive), so the browser normalises before
 * persisting too. That keeps a lowercase utm_campaign in a shared link working
 * everywhere: checkout attribution, newsletter signup and banner tracking.
 */
export function normalizeCampaignCode(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase();
}

/** Extracts the campaign code a banner/link URL carries (utm_campaign or campaign). */
export function campaignCodeFromUrl(linkUrl: string): string | null {
  try {
    const params = new URL(linkUrl, "https://autonova.local").searchParams;
    const code = normalizeCampaignCode(params.get("utm_campaign") || params.get("campaign"));
    return code || null;
  } catch {
    return null;
  }
}

/** Persists the campaign code for later checkout/newsletter attribution. */
export function storeCampaignCode(raw: string | null | undefined): boolean {
  const code = normalizeCampaignCode(raw);
  if (!code || typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEYS.utmCampaign, code);
    return true;
  } catch {
    return false;
  }
}
