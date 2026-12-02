/**
 * Idempotency keys for order creation.
 *
 * The API dedupes `POST /orders` on `idempotencyKey`, so one checkout attempt
 * must reuse a single key across retries — generating a fresh key per click
 * turns a retry after a network error into a duplicate order.
 */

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
