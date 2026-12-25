import assert from "node:assert/strict";
import test from "node:test";

const attribution = await import("./campaign-attribution.ts");
const { STORAGE_KEYS } = await import("./storage-keys.ts");

test("campaign codes are trimmed and upper-cased", () => {
  assert.equal(attribution.normalizeCampaignCode("  tet-2026 "), "TET-2026");
  assert.equal(attribution.normalizeCampaignCode(null), "");
  assert.equal(attribution.normalizeCampaignCode(undefined), "");
});

test("campaign code is read from utm_campaign with campaign fallback", () => {
  assert.equal(attribution.campaignCodeFromUrl("/vehicles/lv-sedan-s3?utm_campaign=launch-2026"), "LAUNCH-2026");
  assert.equal(attribution.campaignCodeFromUrl("https://autonova.vn/promo?campaign=tet-2026&x=1"), "TET-2026");
  assert.equal(attribution.campaignCodeFromUrl("/test-drive?utm_campaign=&campaign=spring"), "SPRING");
  assert.equal(attribution.campaignCodeFromUrl("/test-drive"), null);
  assert.equal(attribution.campaignCodeFromUrl("http://[broken"), null);
});

test("storeCampaignCode persists the normalized value and tolerates storage failures", () => {
  const previous = globalThis.window;
  const store = new Map();
  globalThis.window = {
    localStorage: {
      setItem: (key, value) => store.set(key, value),
    },
  };
  try {
    assert.equal(attribution.storeCampaignCode(" tet-2026 "), true);
    assert.equal(store.get(STORAGE_KEYS.utmCampaign), "TET-2026");
    assert.equal(attribution.storeCampaignCode(""), false);
  } finally {
    globalThis.window = previous;
  }
  assert.equal(attribution.storeCampaignCode("TET-2026"), false);

  globalThis.window = {
    localStorage: {
      setItem: () => {
        throw new Error("quota");
      },
    },
  };
  try {
    assert.equal(attribution.storeCampaignCode("TET-2026"), false);
  } finally {
    globalThis.window = previous;
  }
});
