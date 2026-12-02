import assert from "node:assert/strict";
import test from "node:test";

const { newIdempotencyKey, idempotencyKeyForAttempt } = await import("./idempotency.ts");

test("uses crypto.randomUUID when available", () => {
  const key = newIdempotencyKey({ randomUUID: () => "uuid-abc" });
  assert.equal(key, "uuid-abc");
});

test("falls back to hex bytes for insecure contexts without randomUUID", () => {
  const key = newIdempotencyKey({
    getRandomValues: (array) => {
      array.fill(0xab);
      return array;
    },
  });
  assert.match(key, /^[a-f0-9]{32}$/);
  assert.equal(key, "ab".repeat(16));
});

test("falls back to a time-based key when crypto is missing entirely", () => {
  // {} (not undefined) reaches the branch: an omitted/undefined argument means
  // "use globalThis.crypto", which exists in the Node test runtime.
  const key = newIdempotencyKey({});
  assert.match(key, /^ck-[a-z0-9]+-[a-z0-9]+$/);
});

test("one checkout attempt reuses the same key across retries", () => {
  const holder = { current: null };
  const first = idempotencyKeyForAttempt(holder, { randomUUID: () => "uuid-1" });
  const second = idempotencyKeyForAttempt(holder, { randomUUID: () => "uuid-2" });
  assert.equal(first, "uuid-1");
  assert.equal(second, "uuid-1");
});

test("resetting the holder starts a new attempt with a new key", () => {
  let n = 0;
  const holder = { current: null };
  const crypto = { randomUUID: () => `uuid-${++n}` };
  idempotencyKeyForAttempt(holder, crypto);
  holder.current = null;
  const next = idempotencyKeyForAttempt(holder, crypto);
  assert.equal(next, "uuid-2");
});

test("keys satisfy the API DTO pattern (letters, digits, dashes, 8-80 chars)", () => {
  const holders = [{ current: null }, { current: null }];
  const keys = [
    idempotencyKeyForAttempt(holders[0], { randomUUID: () => "3f0c1f6e-9d1b-4a7c-9f39-1c2d3e4f5a6b" }),
    idempotencyKeyForAttempt(holders[1], {}),
  ];
  for (const key of keys) assert.match(key, /^[A-Za-z0-9_-]{8,80}$/);
});
