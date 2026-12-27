import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiClient, ok } from "./seed-http.mjs";

function fakeResponse(status, body) {
  return {
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

test("retries transient statuses and returns the eventual success", async () => {
  const seen = [];
  const fetchImpl = async () => {
    seen.push(seen.length);
    return seen.length < 3 ? fakeResponse(503, { message: "starting" }) : fakeResponse(200, { id: "x" });
  };
  const api = createApiClient({ baseUrl: "https://api.test/v1", retries: 3, fetchImpl, sleep: async () => {} });
  const result = await api("/items");
  assert.equal(seen.length, 3);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { id: "x" });
});

test("retries a network error then throws once the budget is spent", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new TypeError("fetch failed");
  };
  const api = createApiClient({ baseUrl: "https://api.test/v1", retries: 1, fetchImpl, sleep: async () => {} });
  await assert.rejects(api("/items"), /GET \/items failed: fetch failed/);
  assert.equal(calls, 2);
});

test("does not retry a 409 and keeps the parsed body", async () => {
  const fetchImpl = async () => fakeResponse(409, { message: "Dữ liệu đã tồn tại." });
  const api = createApiClient({ baseUrl: "https://api.test/v1", retries: 3, fetchImpl, sleep: async () => {} });
  const result = await api("/admin/promotions", { method: "POST", body: {} });
  assert.equal(result.status, 409);
  assert.equal(ok(result), false);
  assert.equal(result.data.message, "Dữ liệu đã tồn tại.");
});

test("sends the bearer token and JSON body", async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return fakeResponse(201, { ok: true });
  };
  const api = createApiClient({ baseUrl: "https://api.test/v1", fetchImpl, sleep: async () => {} });
  await api("/orders", { method: "POST", token: "t0", body: { a: 1 } });
  assert.equal(captured.url, "https://api.test/v1/orders");
  assert.equal(captured.init.headers.authorization, "Bearer t0");
  assert.equal(captured.init.body, '{"a":1}');
});

test("honors numeric Retry-After header on HTTP 429 responses (clamped 1..65s)", async () => {
  const slept = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) {
      return {
        status: 429,
        headers: { get: (name) => (name.toLowerCase() === "retry-after" ? "12" : null) },
        text: async () => JSON.stringify({ message: "Too Many Requests" }),
      };
    }
    return fakeResponse(200, { ok: true });
  };
  const api = createApiClient({ baseUrl: "https://api.test/v1", retries: 2, fetchImpl, sleep: async (ms) => slept.push(ms) });
  const result = await api("/auth/login", { method: "POST", body: {} });
  assert.equal(result.status, 200);
  assert.deepEqual(slept, [12_000]);
});
