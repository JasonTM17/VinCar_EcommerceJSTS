import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  CATALOG_FETCH_TIMEOUT_MS,
  CATALOG_RETRY_DELAYS_MS,
  fetchCatalogWithRetry,
  isRetryableCatalogError,
} from "./catalog-retry.ts";

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("retries transient failures with delays and succeeds on a later attempt", async () => {
  const waits = [];
  let calls = 0;
  const result = await fetchCatalogWithRetry(
    async () => {
      calls += 1;
      if (calls === 1) throw new Error("API timeout after 25000ms");
      if (calls === 2) throw { name: "ApiError", status: 503 };
      return "ok";
    },
    { wait: async (ms) => waits.push(ms) },
  );
  assert.equal(result, "ok");
  assert.equal(calls, 3);
  assert.deepEqual(waits, [...CATALOG_RETRY_DELAYS_MS]);
});

test("does not retry non-retryable 4xx API errors", async () => {
  let calls = 0;
  const waits = [];
  await assert.rejects(
    fetchCatalogWithRetry(
      async () => {
        calls += 1;
        throw { name: "ApiError", status: 404 };
      },
      { wait: async (ms) => waits.push(ms) },
    ),
    (err) => err && err.status === 404,
  );
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test("retries 408/429/5xx but not 400/403", () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(isRetryableCatalogError({ name: "ApiError", status }), true, String(status));
  }
  for (const status of [400, 401, 403, 404, 422]) {
    assert.equal(isRetryableCatalogError({ name: "ApiError", status }), false, String(status));
  }
  assert.equal(isRetryableCatalogError(new TypeError("Failed to fetch")), true);
  assert.equal(isRetryableCatalogError(new Error("API timeout after 25000ms")), true);
});

test("stops retrying once the caller is cancelled", async () => {
  let calls = 0;
  let cancelled = false;
  await assert.rejects(
    fetchCatalogWithRetry(
      async () => {
        calls += 1;
        throw new Error("API timeout after 25000ms");
      },
      {
        isCancelled: () => cancelled,
        wait: async () => {
          cancelled = true;
        },
      },
    ),
    /timeout|CATALOG_RETRY_CANCELLED/,
  );
  assert.equal(calls, 1);
});

test("storefront shell uses the retry helper, longer timeout and context retry without reload", () => {
  const shell = readSource("../components/storefront/StorefrontShell.tsx");
  const context = readSource("../components/storefront/storefront-context.tsx");
  const showcase = readSource("../components/storefront/CatalogShowcase.tsx");
  assert.match(shell, /fetchCatalogWithRetry/);
  assert.match(shell, /timeoutMs:\s*CATALOG_FETCH_TIMEOUT_MS/);
  assert.match(shell, /retryVehicles/);
  assert.match(context, /retryVehicles:\s*\(\)\s*=>\s*void/);
  assert.match(showcase, /retryVehicles/);
  assert.doesNotMatch(showcase, /window\.location\.reload\(\)/);
  assert.equal(CATALOG_FETCH_TIMEOUT_MS, 25000);
});
