/* global localStorage */
import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "./api.ts";
import {
  MAX_GUEST_CART_ITEMS,
  addGuestCartItem,
  clearGuestCart,
  normalizeGuestCart,
  readGuestCart,
  removeGuestCartItem,
  writeGuestCart,
} from "./guest-cart.ts";
import { mergeGuestCart } from "./guest-cart-merge.ts";
import { STORAGE_KEYS } from "./storage-keys.ts";

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("normalizeGuestCart keeps a bounded unique allowlist and drops junk", () => {
  assert.deepEqual(normalizeGuestCart(["trim_1", "trim_1", "bad id", 5, null, "trim-2"]), ["trim_1", "trim-2"]);
  const tooMany = Array.from({ length: MAX_GUEST_CART_ITEMS + 5 }, (_, index) => `trim_${index}`);
  assert.equal(normalizeGuestCart(tooMany).length, MAX_GUEST_CART_ITEMS);
  assert.deepEqual(normalizeGuestCart("trim_1"), []);
  assert.deepEqual(normalizeGuestCart(null), []);
});

test("guest cart add/remove/clear is safe on corrupt or unavailable storage", () => {
  globalThis.localStorage = makeStorage();
  assert.deepEqual(readGuestCart(), []);
  assert.deepEqual(addGuestCartItem("trim_1"), { ok: true, already: false, count: 1 });
  assert.deepEqual(addGuestCartItem("trim_1"), { ok: true, already: true, count: 1 });
  assert.deepEqual(addGuestCartItem("bad id"), { ok: false, reason: "INVALID" });
  assert.deepEqual(readGuestCart(), ["trim_1"]);
  assert.equal(removeGuestCartItem("trim_1"), true);
  assert.equal(removeGuestCartItem("trim_1"), false);
  assert.deepEqual(readGuestCart(), []);

  localStorage.setItem(STORAGE_KEYS.guestCart, "{not-json");
  assert.deepEqual(readGuestCart(), []);
  writeGuestCart(["trim_a", "trim_b"]);
  assert.deepEqual(readGuestCart(), ["trim_a", "trim_b"]);
  clearGuestCart();
  assert.equal(localStorage.getItem(STORAGE_KEYS.guestCart), null);

  for (const id of Array.from({ length: MAX_GUEST_CART_ITEMS }, (_, index) => `t_${index}`)) {
    addGuestCartItem(id);
  }
  assert.deepEqual(addGuestCartItem("overflow"), { ok: false, reason: "LIMIT" });

  delete globalThis.localStorage;
  assert.deepEqual(readGuestCart(), []);
  assert.deepEqual(writeGuestCart(["trim_1"]), ["trim_1"]);
});

test("mergeGuestCart moves guest ids into the account, drops stale ones and keeps transient failures", async () => {
  globalThis.localStorage = makeStorage();
  writeGuestCart(["good", "already", "gone", "flaky"]);
  const calls = [];
  const fetcher = async (path, init) => {
    const trimId = JSON.parse(init.body).trimId;
    calls.push({ path, token: init.token, trimId });
    if (trimId === "gone") throw new ApiError(404, "Not Found");
    if (trimId === "flaky") throw new ApiError(503, "Service Unavailable");
    return { id: trimId };
  };
  const result = await mergeGuestCart("token-1", fetcher);
  assert.equal(result.merged, 2);
  assert.equal(result.remaining, 1);
  assert.deepEqual(calls.map((call) => call.trimId).sort(), ["already", "flaky", "gone", "good"]);
  assert.ok(calls.every((call) => call.path === "/me/cart" && call.token === "token-1"));
  assert.deepEqual(readGuestCart(), ["flaky"]);

  // Empty guest cart is a no-op without network calls.
  clearGuestCart();
  let called = 0;
  await mergeGuestCart("token-1", async () => {
    called += 1;
  });
  assert.equal(called, 0);
  delete globalThis.localStorage;
});

test("mergeGuestCart treats 409 full-cart as deterministic and does not retry forever", async () => {
  globalThis.localStorage = makeStorage();
  writeGuestCart(["full"]);
  let calls = 0;
  const result = await mergeGuestCart("token-full", async () => {
    calls += 1;
    throw new ApiError(409, "Conflict", { code: "CART_LIMIT" });
  });
  assert.equal(calls, 1);
  assert.equal(result.merged, 0);
  assert.equal(result.remaining, 0);
  assert.equal(result.limitReached, true);
  assert.deepEqual(readGuestCart(), []);
  delete globalThis.localStorage;
});

test("mergeGuestCart is single-flight and never resurrects ids cleared while in flight", async () => {
  globalThis.localStorage = makeStorage();
  writeGuestCart(["trim_1"]);
  let calls = 0;
  let resolveFetch;
  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => {
      resolveFetch = () => resolve({ id: "trim_1" });
    });
  };
  const first = mergeGuestCart("token-single", fetcher);
  const second = mergeGuestCart("token-single", fetcher);
  assert.equal(first, second);
  assert.equal(calls, 1);
  // Logout/account switch clears localStorage before the in-flight merge ends.
  clearGuestCart();
  resolveFetch();
  await first;
  assert.deepEqual(readGuestCart(), []);
  delete globalThis.localStorage;
});
