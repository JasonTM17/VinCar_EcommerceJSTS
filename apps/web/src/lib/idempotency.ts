/**
 * Idempotency keys for order creation.
 *
 * The API dedupes `POST /orders` on `idempotencyKey`, so one checkout attempt
 * must reuse a single key across retries — generating a fresh key per click
 * turns a retry after a network error into a duplicate order.
 */

import { STORAGE_KEYS } from "./storage-keys.ts";

type CryptoLike = {
  randomUUID?: () => string;
  getRandomValues?: (array: Uint8Array) => Uint8Array;
};

/** A holder with the same shape as a React ref (and a mutable string). */
export type KeyHolder = { current: string | null };

/**
 * Builds one key. Prefers `crypto.randomUUID`, falls back to hex bytes from
 * `crypto.getRandomValues` (both are unavailable in insecure contexts only for
 * randomUUID), and finally to a time+machine-random string.
 */
export function newIdempotencyKey(cryptoApi: CryptoLike | undefined = (globalThis as { crypto?: CryptoLike }).crypto): string {
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  if (cryptoApi?.getRandomValues) {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Returns the attempt's key, creating it once and reusing it until reset. */
export function idempotencyKeyForAttempt(holder: KeyHolder, cryptoApi?: CryptoLike): string {
  holder.current ??= newIdempotencyKey(cryptoApi);
  return holder.current;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function defaultStorage(): StorageLike | null {
  try {
    return (globalThis as { localStorage?: StorageLike }).localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reloading after an order succeeded but the payment call failed used to lose
 * the in-memory key and create a second order for the same quote. Persisting
 * the attempt key per quote lets a reload or a second tab reuse the same
 * order; a different quote always gets a fresh key.
 */
export function readCheckoutAttemptKey(quoteId: string, storage: StorageLike | null = defaultStorage()): string | null {
  if (!quoteId || !storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEYS.checkoutAttempt);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { quoteId?: unknown; key?: unknown };
    if (parsed?.quoteId !== quoteId || typeof parsed.key !== "string") return null;
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(parsed.key)) return null;
    return parsed.key;
  } catch {
    return null;
  }
}

export function persistCheckoutAttemptKey(
  quoteId: string,
  key: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!quoteId || !storage) return;
  try {
    storage.setItem(STORAGE_KEYS.checkoutAttempt, JSON.stringify({ quoteId, key }));
  } catch {
    // Storage unavailable or full: the in-memory ref still dedupes retries.
  }
}

export function clearCheckoutAttemptKey(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEYS.checkoutAttempt);
  } catch {
    // Storage unavailable: nothing persisted to clear.
  }
}
