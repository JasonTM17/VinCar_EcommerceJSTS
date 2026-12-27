/**
 * Small JSON client shared by the seeders.
 *
 * The deployed API runs on a free instance that answers 502/503 while waking
 * up, so a request is retried on transient statuses and network errors. Every
 * write the seeders perform is keyed by a natural unique field (code, slug,
 * VIN, dealer+date+startTime, order idempotency key), which makes a retried
 * POST safe: the duplicate answers 409 or returns the existing row.
 */

const RETRY_STATUS = new Set([408, 429, 502, 503, 504]);

export function createApiClient({
  baseUrl,
  timeoutMs = 45_000,
  retries = 3,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms)),
}) {
  const root = baseUrl.replace(/\/+$/, "");

  return async function api(path, { method = "GET", body, token } = {}) {
    const headers = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;

    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetchImpl(`${root}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (attempt >= retries) throw new Error(`${method} ${path} failed: ${error.message}`);
        await sleep(2_000 * (attempt + 1));
        continue;
      }

      const text = await response.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text.slice(0, 200);
      }

      if (RETRY_STATUS.has(response.status) && attempt < retries) {
        let delayMs = 2_000 * (attempt + 1);
        if (response.status === 429) {
          const retryAfter = response.headers?.get?.("retry-after");
          const seconds = retryAfter !== null && retryAfter !== undefined ? Number.parseInt(String(retryAfter), 10) : NaN;
          if (Number.isFinite(seconds) && seconds > 0) {
            delayMs = Math.max(1_000, Math.min(65_000, seconds * 1_000));
          }
        }
        await sleep(delayMs);
        continue;
      }
      return { status: response.status, data };
    }
  };
}

export function ok(response) {
  return response.status >= 200 && response.status < 300;
}
