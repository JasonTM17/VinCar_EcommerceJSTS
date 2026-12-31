/* global localStorage */
import assert from "node:assert/strict";
import test from "node:test";
import { STORAGE_KEYS, clearAccountScopedStorage } from "./storage-keys.ts";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    keys: () => [...map.keys()],
  };
}

test("account switch clears quote, configured car and chat but keeps identity/consent/campaign", () => {
  globalThis.localStorage = makeStorage();
  localStorage.setItem(STORAGE_KEYS.token, "token-a");
  localStorage.setItem(STORAGE_KEYS.user, '{"id":"a"}');
  localStorage.setItem(STORAGE_KEYS.quote, "quote-a");
  localStorage.setItem(STORAGE_KEYS.configuredCar, '{"slug":"lv-5-suv"}');
  localStorage.setItem(STORAGE_KEYS.chatSessionId, "chat-a");
  localStorage.setItem(STORAGE_KEYS.checkoutAttempt, '{"quoteId":"q","key":"k"}');
  localStorage.setItem(STORAGE_KEYS.guestCart, '["trim_1"]');
  localStorage.setItem(STORAGE_KEYS.utmCampaign, "LAUNCH");
  localStorage.setItem("ev.personal", "yes");

  clearAccountScopedStorage();

  assert.deepEqual(localStorage.keys().sort(), [
    "ev.personal",
    STORAGE_KEYS.token,
    STORAGE_KEYS.user,
    STORAGE_KEYS.utmCampaign,
  ]);
});

test("storage failures never throw during cleanup", () => {
  globalThis.localStorage = {
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.doesNotThrow(() => clearAccountScopedStorage());
  delete globalThis.localStorage;
  assert.doesNotThrow(() => clearAccountScopedStorage());
});
