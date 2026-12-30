/* global sessionStorage */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  EXPERIMENT_EVENT_KINDS,
  assignmentFor,
  deterministicArm,
  hasExperimentImpression,
  trackExperimentClick,
  trackExperimentImpression,
} from "./experiments.ts";
import {
  choose,
  clearJourney,
  enableMeasurement,
  growthSession,
  resetGrowthRuntimeForTests,
  track,
} from "./growth-events.ts";

const EVEN_ID = "22222222-3333-4444-8555-666666666666";
const ODD_ID = "11111111-2222-4333-8444-555555555555";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
let sent;

test.beforeEach(() => {
  resetGrowthRuntimeForTests();
  sent = [];
  Object.assign(globalThis, {
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    window: new EventTarget(),
    location: { search: "" },
    innerWidth: 1024,
  });
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return { status: 204 };
  };
});

async function startMeasuredSession() {
  choose("measure", true);
  enableMeasurement(true);
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  const sid = growthSession();
  assert.ok(sid);
  return sid;
}

test("deterministic arm follows the first session-id hex nibble and defaults to control", () => {
  assert.equal(deterministicArm(EVEN_ID), "control");
  assert.equal(deterministicArm(ODD_ID), "variant");
  assert.equal(deterministicArm("a0000000-0000-4000-8000-000000000000"), "control");
  assert.equal(deterministicArm("f0000000-0000-4000-8000-000000000000"), "variant");
  assert.equal(deterministicArm(undefined), "control");
  assert.equal(deterministicArm(null), "control");
  assert.equal(deterministicArm("not-a-session"), "control");
});

test("no consent or no growth session means control and no tracking", () => {
  enableMeasurement(true);
  assert.deepEqual(assignmentFor("pdp_cta"), {
    experiment: "pdp_cta",
    group: "control",
    tracking: false,
  });
  assert.equal(trackExperimentImpression("pdp_cta", "control", { model: "lv-5-suv" }), false);
  assert.equal(trackExperimentClick("pdp_cta", "control", { model: "lv-5-suv" }), false);
  assert.equal(trackExperimentImpression("voucher_offer", "variant"), false);
  assert.equal(trackExperimentClick("voucher_offer", "variant"), false);
  assert.equal(sent.length, 0);

  choose("measure", true);
  // Consent alone without a persisted growth session still stays control/no tracking.
  assert.equal(assignmentFor("voucher_offer").tracking, false);
  assert.equal(trackExperimentImpression("voucher_offer", "control"), false);
  assert.equal(sent.length, 0);
});

test("pdp_cta assignment is deterministic and impression fires once per session/arm with model", async () => {
  const sid = await startMeasuredSession();
  const group = deterministicArm(sid);
  const assignment = assignmentFor("pdp_cta");
  assert.deepEqual(assignment, { experiment: "pdp_cta", group, tracking: true });

  assert.equal(trackExperimentImpression("pdp_cta", group, { model: "lv-5-suv" }), true);
  assert.equal(trackExperimentImpression("pdp_cta", group, { model: "lv-5-suv" }), false);
  assert.equal(hasExperimentImpression("pdp_cta", sid, group), true);
  assert.equal(trackExperimentImpression("pdp_cta", group === "control" ? "variant" : "control"), false);
  assert.equal(trackExperimentClick("pdp_cta", group, { model: "lv-5-suv" }), true);
  await flush();

  const events = sent.flatMap((body) => body.events);
  const impressions = events.filter((event) => event.kind === EXPERIMENT_EVENT_KINDS.pdp_cta.impression);
  assert.equal(impressions.length, 1);
  assert.equal(impressions[0].group, group);
  assert.equal(impressions[0].model, "lv-5-suv");
  const clicks = events.filter((event) => event.kind === EXPERIMENT_EVENT_KINDS.pdp_cta.click);
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].group, group);
  assert.equal(clicks[0].model, "lv-5-suv");
});

test("voucher_offer impression/click track the arm group and a new session resets the dedupe mark", async () => {
  const sid = await startMeasuredSession();
  const group = deterministicArm(sid);
  assert.equal(trackExperimentImpression("voucher_offer", group), true);
  assert.equal(trackExperimentImpression("voucher_offer", group), false);
  assert.equal(trackExperimentClick("voucher_offer", group), true);
  await flush();

  const first = sent.flatMap((body) => body.events);
  const impression = first.find((event) => event.kind === "voucher_offer_impression");
  const click = first.find((event) => event.kind === "voucher_offer_click");
  assert.ok(impression && click);
  assert.equal(impression.group, group);
  assert.equal(impression.model, undefined);
  assert.equal(click.group, group);
  assert.equal(click.model, undefined);

  // Same persisted session still suppresses after navigation/remount.
  assert.equal(trackExperimentImpression("voucher_offer", group), false);

  // A rotated session id starts a fresh impression for its own deterministic arm.
  const nextId = sid === EVEN_ID ? ODD_ID : EVEN_ID;
  sessionStorage.setItem("ev.journey", JSON.stringify({ id: nextId, time: Date.now() }));
  assert.equal(growthSession(), nextId);
  const nextGroup = deterministicArm(nextId);
  assert.equal(trackExperimentImpression("voucher_offer", nextGroup), true);
  await flush();
  const nextEvent = sent
    .flatMap((body) => body.events)
    .find((event) => event.kind === "voucher_offer_impression" && event.group === nextGroup);
  assert.ok(nextEvent);
});

test("clearJourney removes experiment impression marks", async () => {
  const sid = await startMeasuredSession();
  const group = deterministicArm(sid);
  assert.equal(trackExperimentImpression("pdp_cta", group, { model: "lv-5-suv" }), true);
  assert.notEqual(sessionStorage.getItem("ev.experiment_impressions"), null);
  clearJourney();
  assert.equal(sessionStorage.getItem("ev.experiment_impressions"), null);
});

test("vehicle detail hero wires pdp_cta with unchanged control label and honest variant label", () => {
  const source = readFileSync(
    new URL("../components/vehicles/VehicleDetailClient.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /import \{[^}]*assignmentFor[\s\S]*?\} from "@\/lib\/experiments"/);
  assert.match(source, /assignmentFor\("pdp_cta"\)/);
  assert.match(source, /trackExperimentImpression\("pdp_cta", pdpCtaGroup, \{ model: vehicle\.slug \}\)/);
  assert.match(source, /trackExperimentClick\("pdp_cta", pdpCta\.group, \{ model: vehicle\.slug \}\)/);
  assert.match(source, /Đặt cọc giữ chỗ/);
  assert.match(source, /"Giữ chỗ & nhận báo giá"/);
  assert.match(source, /href=\{configuratorHref\}\s*onClick=\{handlePdpCtaClick\}/);
  assert.match(source, /GROWTH_SESSION_EVENT/);
});

test("checkout coupon section wires voucher_offer with a focusable honest hint only for the variant", () => {
  const source = readFileSync(
    new URL("../app/(storefront)/checkout/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /import \{[^}]*assignmentFor[\s\S]*?\} from "@\/lib\/experiments"/);
  assert.match(source, /assignmentFor\("voucher_offer"\)/);
  assert.match(source, /trackExperimentImpression\("voucher_offer", voucherOfferGroup\)/);
  assert.match(source, /trackExperimentClick\("voucher_offer", voucherOffer\.group\)/);
  assert.match(source, /voucherOfferGroup === "variant" \? \(/);
  assert.match(source, /Có mã giảm giá\? Nhập mã để áp dụng/);
  assert.match(source, /couponInputRef\.current\?\.focus\(\)/);
  assert.match(source, /ref=\{couponInputRef\}/);
  // Existing coupon flow stays intact: same input label and apply button.
  assert.match(source, /aria-label="Mã giảm giá"/);
  assert.match(source, /value=\{couponInput\}/);
  assert.match(source, /handleValidateCoupon\(\)/);
  assert.match(source, /"Áp dụng"/);
});
