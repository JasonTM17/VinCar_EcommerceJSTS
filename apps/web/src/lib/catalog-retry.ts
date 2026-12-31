/**
 * Resilience for the storefront catalog bootstrap. Render's free web service
 * (and Neon) can take tens of seconds to wake after idling; a single 15s fetch
 * would surface "Không tải được danh sách xe" even though the API recovers on
 * the very next request. Retry only transient failures (timeouts/network/5xx/
 * 408/429) with a slightly longer timeout; never retry 4xx business errors.
 */
export const CATALOG_FETCH_TIMEOUT_MS = 25_000;
export const CATALOG_RETRY_DELAYS_MS = [1_000, 2_000] as const;

export function isRetryableCatalogError(error: unknown): boolean {
  if (error && typeof error === "object") {
    const candidate = error as { name?: unknown; status?: unknown };
    if (candidate.name === "ApiError" && typeof candidate.status === "number") {
      if (candidate.status === 408 || candidate.status === 429) return true;
      return candidate.status >= 500 && candidate.status <= 599;
    }
  }
  // Timeout messages ("API timeout after ...") and fetch/network failures are
  // plain Error/TypeError instances and are safe to retry.
  return true;
}

export type CatalogRetryOptions = {
  isCancelled?: () => boolean;
  wait?: (ms: number) => Promise<void>;
  delays?: readonly number[];
};

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchCatalogWithRetry<T>(
  load: (attempt: number) => Promise<T>,
  options: CatalogRetryOptions = {},
): Promise<T> {
  const delays = options.delays ?? CATALOG_RETRY_DELAYS_MS;
  const wait = options.wait ?? defaultWait;
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (options.isCancelled?.()) throw new Error("CATALOG_RETRY_CANCELLED");
    try {
      return await load(attempt);
    } catch (error) {
      lastError = error;
      if (options.isCancelled?.()) throw error;
      if (!isRetryableCatalogError(error) || attempt === delays.length) throw error;
      const delay = delays[attempt] ?? 0;
      if (delay > 0) await wait(delay);
    }
  }
  throw lastError;
}
