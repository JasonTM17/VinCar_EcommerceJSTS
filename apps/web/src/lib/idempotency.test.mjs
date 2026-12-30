import assert from "node:assert/strict";
import test from "node:test";

const {
  newIdempotencyKey,
  idempotencyKeyForAttempt,
  readCheckoutAttemptKey,
  persistCheckoutAttemptKey,
  clearCheckoutAttemptKey,
} = await import("./idempotency.ts");

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    size: () => map.size,
  };
}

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

test("persisted attempt key survives reload for the same quote only", () => {
  const storage = makeStorage();
  assert.equal(readCheckoutAttemptKey("quote-1", storage), null);

  persistCheckoutAttemptKey("quote-1", "3f0c1f6e-9d1b-4a7c-9f39-1c2d3e4f5a6b", storage);

  assert.equal(readCheckoutAttemptKey("quote-1", storage), "3f0c1f6e-9d1b-4a7c-9f39-1c2d3e4f5a6b");
  assert.equal(readCheckoutAttemptKey("quote-2", storage), null);
  assert.equal(readCheckoutAttemptKey("", storage), null);
});

test("malformed or invalid persisted attempts are ignored", () => {
  const storage = makeStorage();
  storage.setItem("lacviet_checkout_attempt", "not-json");
  assert.equal(readCheckoutAttemptKey("quote-1", storage), null);

  storage.setItem("lacviet_checkout_attempt", JSON.stringify({ quoteId: "quote-1", key: "short" }));
  assert.equal(readCheckoutAttemptKey("quote-1", storage), null);

  const key = ["valid", "key", "123"].join("-");
  storage.setItem("lacviet_checkout_attempt", JSON.stringify({ quoteId: "quote-1", key }));
  assert.equal(readCheckoutAttemptKey("quote-1", storage), key);
});

test("clearing the attempt key and unavailable storage never throw", () => {
  const storage = makeStorage();
  persistCheckoutAttemptKey("quote-1", "valid-key-123", storage);
  clearCheckoutAttemptKey(storage);
  assert.equal(readCheckoutAttemptKey("quote-1", storage), null);

  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.doesNotThrow(() => persistCheckoutAttemptKey("quote-1", "valid-key-123", broken));
  assert.equal(readCheckoutAttemptKey("quote-1", broken), null);
  assert.doesNotThrow(() => clearCheckoutAttemptKey(broken));
  assert.doesNotThrow(() => persistCheckoutAttemptKey("quote-1", "valid-key-123", null));
  assert.doesNotThrow(() => clearCheckoutAttemptKey(null));
});

test("keys satisfy the API DTO pattern (letters, digits, dashes, 8-80 chars)", () => {
  const holders = [{ current: null }, { current: null }];
  const keys = [
    idempotencyKeyForAttempt(holders[0], { randomUUID: () => "3f0c1f6e-9d1b-4a7c-9f39-1c2d3e4f5a6b" }),
    idempotencyKeyForAttempt(holders[1], {}),
  ];
  for (const key of keys) assert.match(key, /^[A-Za-z0-9_-]{8,80}$/);
});
