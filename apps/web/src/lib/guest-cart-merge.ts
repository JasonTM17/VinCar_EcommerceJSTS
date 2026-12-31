import { ApiError, apiFetch } from "./api.ts";
import { readGuestCart, writeGuestCart } from "./guest-cart.ts";

const MERGE_CHUNK_SIZE = 5;

export type GuestCartMergeResult = { merged: number; remaining: number; limitReached?: boolean };

// Single-flight per token: concurrent callers (login, /cart mount, StrictMode
// effects, reload) share one pass instead of racing writes to localStorage.
const inFlightMerges = new Map<string, Promise<GuestCartMergeResult>>();

async function runMerge(token: string, fetcher: typeof apiFetch): Promise<GuestCartMergeResult> {
  const snapshot = readGuestCart();
  if (snapshot.length === 0) return { merged: 0, remaining: 0 };

  let merged = 0;
  let limitReached = false;
  const completedIds = new Set<string>();

  for (let index = 0; index < snapshot.length; index += MERGE_CHUNK_SIZE) {
    const chunk = snapshot.slice(index, index + MERGE_CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map(async (trimId) => {
        try {
          const res = await fetcher<{ already?: boolean }>("/me/cart", {
            method: "POST",
            token,
            body: JSON.stringify({ trimId }),
          });
          return { trimId, drop: true, merged: res?.already !== true, transient: false, limit: false };
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 0;
          // 409 means the account cart is full (50 items): retrying forever
          // would strand the guest cart and keep showing an error banner, so
          // drop the id and surface the limit once instead.
          const limit = status === 409;
          const drop = status === 400 || status === 404 || limit;
          return { trimId, drop, merged: false, transient: !drop, limit };
        }
      }),
    );
    let chunkTransient = false;
    for (const result of results) {
      if (result.merged) merged += 1;
      if (result.limit) limitReached = true;
      if (result.drop) completedIds.add(result.trimId);
      if (result.transient) chunkTransient = true;
    }
    if (chunkTransient) break;
  }

  // Filter the *current* storage instead of writing back the snapshot result:
  // logout/account switch clears storage while a merge is in flight and must
  // never be undone; ids added after merge start are preserved.
  const current = readGuestCart();
  const next = current.filter((trimId) => !completedIds.has(trimId));
  writeGuestCart(next);
  return limitReached ? { merged, remaining: next.length, limitReached: true } : { merged, remaining: next.length };
}

/**
 * Idempotently merges the localStorage guest cart into the signed-in account
 * via POST /me/cart. Successful (new or already-present), permanently invalid
 * (400/404) and account-full (409) ids are removed from the current guest cart;
 * a transient failure stops further chunks and keeps unattempted/failed ids so
 * a later login or /cart visit can retry without losing the guest's choices.
 */
export function mergeGuestCart(
  token: string,
  fetcher: typeof apiFetch = apiFetch,
): Promise<GuestCartMergeResult> {
  const currentIds = readGuestCart();
  if (!token || currentIds.length === 0) return Promise.resolve({ merged: 0, remaining: currentIds.length });
  const existing = inFlightMerges.get(token);
  if (existing) return existing;
  const promise = runMerge(token, fetcher).finally(() => {
    if (inFlightMerges.get(token) === promise) inFlightMerges.delete(token);
  });
  inFlightMerges.set(token, promise);
  return promise;
}
