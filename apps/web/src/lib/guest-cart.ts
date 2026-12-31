import { STORAGE_KEYS } from "./storage-keys.ts";

/**
 * Guest cart persisted in localStorage for logged-out visitors. Only trim ids
 * are stored (no prices, tokens or personal data); pricing/promotions are
 * always resolved live by POST /cart/preview.
 */
export const MAX_GUEST_CART_ITEMS = 50;
export const GUEST_CART_EVENT = "lacviet-guest-cart-changed";
const GUEST_CART_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function storageOrNull(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function notifyGuestCartChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(GUEST_CART_EVENT));
  } catch {
    // Ignore non-browser/test environments.
  }
}

/** Normalizes any JSON value into a bounded, deduplicated allowlist of ids. */
export function normalizeGuestCart(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !GUEST_CART_ID_PATTERN.test(entry)) continue;
    if (ids.includes(entry)) continue;
    ids.push(entry);
    if (ids.length >= MAX_GUEST_CART_ITEMS) break;
  }
  return ids;
}

export function readGuestCart(): string[] {
  const storage = storageOrNull();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEYS.guestCart);
    if (!raw) return [];
    return normalizeGuestCart(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeGuestCart(ids: readonly unknown[]): string[] {
  const normalized = normalizeGuestCart(ids);
  const storage = storageOrNull();
  if (storage) {
    try {
      if (normalized.length === 0) storage.removeItem(STORAGE_KEYS.guestCart);
      else storage.setItem(STORAGE_KEYS.guestCart, JSON.stringify(normalized));
    } catch {
      // Storage unavailable/quota exceeded: keep local UI state truthful.
    }
  }
  notifyGuestCartChanged();
  return normalized;
}

export function guestCartContains(trimId: string): boolean {
  return readGuestCart().includes(trimId);
}

export function addGuestCartItem(
  trimId: string,
): { ok: true; already: boolean; count: number } | { ok: false; reason: "INVALID" | "LIMIT" } {
  if (typeof trimId !== "string" || !GUEST_CART_ID_PATTERN.test(trimId)) return { ok: false, reason: "INVALID" };
  const current = readGuestCart();
  if (current.includes(trimId)) return { ok: true, already: true, count: current.length };
  if (current.length >= MAX_GUEST_CART_ITEMS) return { ok: false, reason: "LIMIT" };
  const next = [...current, trimId];
  writeGuestCart(next);
  return { ok: true, already: false, count: next.length };
}

export function removeGuestCartItem(trimId: string): boolean {
  const current = readGuestCart();
  if (!current.includes(trimId)) return false;
  writeGuestCart(current.filter((id) => id !== trimId));
  return true;
}

export function clearGuestCart(): void {
  writeGuestCart([]);
}
