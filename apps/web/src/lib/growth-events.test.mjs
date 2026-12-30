/* global location, localStorage, sessionStorage, window */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  GROWTH_SESSION_IDLE_MS,
  VITAL_METRICS,
  VITAL_RATINGS,
  allowed,
  choose,
  clearJourney,
  enableMeasurement,
  growthSession,
  journeyHeaders,
  resetGrowthRuntimeForTests,
  track,
} from "./growth-events.ts";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
    has: (key) => map.has(key),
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
    location: { search: "?utm_source=fb&utm_medium=cpc&utm_campaign=launch" },
    innerWidth: 360,
  });
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return { status: 204 };
  };
});

test("nothing is sent before consent and consent is stored independently", async () => {
  enableMeasurement(true);
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  assert.equal(sent.length, 0);
  assert.equal(growthSession(), undefined);
  assert.equal(allowed("measure"), false);
  assert.equal(allowed("personal"), false);

  choose("measure", true);
  assert.equal(allowed("measure"), true);
  assert.equal(allowed("personal"), false);
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].session, growthSession());
  assert.equal(sent[0].source, "fb");
  assert.equal(sent[0].medium, "cpc");
  assert.equal(sent[0].campaign, "launch");
  assert.equal(sent[0].device, "mobile");
  assert.deepEqual(
    sent[0].events.map((event) => event.kind),
    ["session_start", "vehicle_view"],
  );
});

test("offline retry sends the identical ids at most once and stops after a success", async () => {
  choose("measure", true);
  enableMeasurement(true);
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    sent.push(options.body);
    if (calls === 1) throw new Error("offline");
    return { status: 200 };
  };
  track("finder_complete", { duration: 1200, count: 2, result: "guided" });
  await flush();
  await flush();
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1]);
  const body = JSON.parse(sent[0]);
  assert.equal(body.events.length, 2);
  assert.equal(body.events[0].id, JSON.parse(sent[1]).events[0].id);
  assert.equal(body.events[1].duration, 1200);
  assert.equal(body.events[1].count, 2);

  track("finder_result_click", { position: 1, model: "lv-5-suv" });
  await flush();
  assert.equal(sent.length, 3);
});

test("a 4xx/404 rejection stops retrying and never blocks later UI work", async () => {
  choose("measure", true);
  enableMeasurement(true);
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { status: 404 };
  };
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  await flush();
  assert.equal(calls, 1);
});

test("a 400 rejection drops the local session so the next event bootstraps session_start", async () => {
  choose("measure", true);
  enableMeasurement(true);
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return { status: 400 };
  };
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  await flush();
  assert.equal(growthSession(), undefined);

  track("finder_start", { result: "text" });
  await flush();
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1].session, sent[0].session);
  assert.deepEqual(
    sent[1].events.map((event) => event.kind),
    ["session_start", "finder_start"],
  );
});

test("a first send that exhausts retries resets the session for the next event", async () => {
  choose("measure", true);
  enableMeasurement(true);
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("offline");
  };
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  await flush();
  assert.equal(calls, 2);
  assert.equal(growthSession(), undefined);

  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return { status: 204 };
  };
  track("finder_start", { result: "text" });
  await flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(
    sent[0].events.map((event) => event.kind),
    ["session_start", "finder_start"],
  );
});

test("free text, raw URLs and unknown info fields never enter the event payload", async () => {
  choose("measure", true);
  enableMeasurement(true);
  track("finder_start", {
    result: "guided",
    chat: "my phone is 0900000000",
    model: "bad model!",
    url: location.search,
    phone: "0900000000",
  });
  await flush();
  const event = sent[0].events[1];
  assert.deepEqual(Object.keys(event).sort(), ["id", "kind", "result"]);
  assert.equal(JSON.stringify(sent[0]).includes("0900000000"), false);
  assert.equal(JSON.stringify(sent[0]).includes("utm_source"), false);
});

test("price-alert return kinds are allowlisted and free text stays out of the payload", async () => {
  choose("measure", true);
  enableMeasurement(true);
  assert.equal(track("price_alert_unknown", { model: "lv-5-suv" }), false);
  assert.equal(
    track("price_alert_open", {
      model: "lv-5-suv",
      trimId: "trim_1",
      note: "Bạn đến từ thông báo giảm giá",
      phone: "0900000000",
    }),
    true,
  );
  assert.equal(
    track("price_alert_test_drive_click", {
      model: "lv-5-suv",
      trimId: "trim_1",
      result: "malicious",
      url: location.search,
    }),
    true,
  );
  await flush();
  const events = sent.flatMap((body) => body.events);
  const open = events.find((event) => event.kind === "price_alert_open");
  const click = events.find((event) => event.kind === "price_alert_test_drive_click");
  assert.ok(open);
  assert.deepEqual(Object.keys(open).sort(), ["id", "kind", "model", "trimId"]);
  assert.ok(click);
  assert.deepEqual(Object.keys(click).sort(), ["id", "kind", "model", "trimId"]);
  const payload = JSON.stringify(sent);
  assert.equal(payload.includes("0900000000"), false);
  assert.equal(payload.includes("malicious"), false);
  assert.equal(payload.includes("note"), false);
});

test("CTA and voucher experiment kinds accept control/variant groups and drop unknown groups", async () => {
  choose("measure", true);
  enableMeasurement(true);
  track("pdp_cta_impression", { model: "lv-5-suv", group: "variant", note: "free text" });
  track("pdp_cta_click", { model: "lv-5-suv", group: "control" });
  track("voucher_offer_impression", { group: "variant", phone: "0900000000" });
  track("voucher_offer_click", { group: "hacker" });
  await flush();
  const events = sent.flatMap((body) => body.events);
  const impression = events.find((event) => event.kind === "pdp_cta_impression");
  const click = events.find((event) => event.kind === "pdp_cta_click");
  const voucherImpression = events.find((event) => event.kind === "voucher_offer_impression");
  const voucherClick = events.find((event) => event.kind === "voucher_offer_click");
  assert.ok(impression && click && voucherImpression && voucherClick);
  assert.equal(impression.group, "variant");
  assert.equal(impression.model, "lv-5-suv");
  assert.equal(click.group, "control");
  assert.equal(click.model, "lv-5-suv");
  assert.equal(voucherImpression.group, "variant");
  assert.deepEqual(Object.keys(voucherClick).sort(), ["id", "kind"]);
  const payload = JSON.stringify(sent);
  assert.equal(payload.includes("free text"), false);
  assert.equal(payload.includes("0900000000"), false);
  assert.equal(payload.includes("hacker"), false);
});

test("web_vital sends nothing before consent and keeps only allowlisted metric/value/rating fields", async () => {
  enableMeasurement(true);
  assert.equal(
    track("web_vital", { metric: "lcp", value: 4200, rating: "poor", note: "Bạn gọi 0900000000" }),
    false,
  );
  await flush();
  assert.equal(sent.length, 0);

  choose("measure", true);
  assert.equal(
    track("web_vital", {
      metric: "lcp",
      value: 4200,
      rating: "poor",
      url: location.search,
      note: "Bạn gọi 0900000000",
      phone: "0900000000",
    }),
    true,
  );
  await flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(
    sent[0].events.map((event) => event.kind),
    ["session_start", "web_vital"],
  );
  const event = sent[0].events[1];
  assert.deepEqual(Object.keys(event).sort(), ["id", "kind", "metric", "rating", "value"]);
  assert.equal(event.metric, "lcp");
  assert.equal(event.value, 4200);
  assert.equal(event.rating, "poor");
  const payload = JSON.stringify(sent);
  assert.equal(payload.includes("0900000000"), false);
  assert.equal(payload.includes("note"), false);
  assert.equal(payload.includes("utm_source"), false);
});

test("web_vital strips unknown enums, floats, out-of-range values and stays scoped to web_vital", async () => {
  choose("measure", true);
  enableMeasurement(true);
  assert.deepEqual([...VITAL_METRICS].sort(), ["cls", "fcp", "inp", "lcp", "ttfb"]);
  assert.deepEqual([...VITAL_RATINGS], ["good", "needs_improvement", "poor"]);

  track("web_vital", { metric: "cls", value: 300, rating: "poor" });
  track("web_vital", { metric: "evil", value: 100, rating: "good" });
  track("web_vital", { metric: "lcp", value: 1234.5, rating: "good" });
  track("web_vital", { metric: "inp", value: -1, rating: "good" });
  track("web_vital", { metric: "ttfb", value: 120001, rating: "good" });
  track("web_vital", { metric: "fcp", value: 1800, rating: "excellent" });
  track("web_vital", { metric: "cls", value: 0.05, rating: "good" });
  track("web_vital", { metric: "lcp", value: "1000", rating: "good" });
  track("vehicle_view", { model: "lv-5-suv", metric: "lcp", value: 100, rating: "good" });
  await flush();

  const events = sent.flatMap((body) => body.events);
  const vitals = events.filter((event) => event.kind === "web_vital");
  assert.equal(vitals.length, 8);
  assert.deepEqual(vitals[0], {
    id: vitals[0].id,
    kind: "web_vital",
    metric: "cls",
    value: 300,
    rating: "poor",
  });
  // Unknown metric dropped, allowlisted value/rating survive.
  assert.deepEqual(Object.keys(vitals[1]).sort(), ["id", "kind", "rating", "value"]);
  assert.equal(vitals[1].metric, undefined);
  // Float, negative, out-of-range and string values are dropped.
  for (const index of [2, 3, 4, 6, 7]) {
    assert.deepEqual(Object.keys(vitals[index]).sort(), ["id", "kind", "metric", "rating"]);
    assert.equal(vitals[index].value, undefined);
  }
  // Unknown rating dropped, valid value survives.
  assert.deepEqual(Object.keys(vitals[5]).sort(), ["id", "kind", "metric", "value"]);
  assert.equal(vitals[5].value, 1800);
  // Vital fields never leak into other event kinds.
  const vehicle = events.find((event) => event.kind === "vehicle_view");
  assert.deepEqual(Object.keys(vehicle).sort(), ["id", "kind", "model"]);
  assert.equal(JSON.stringify(events).includes("excellent"), false);
});

test("withdrawing measurement aborts the inflight request and removes session/resume ids", async () => {
  choose("measure", true);
  enableMeasurement(true);
  let signal;
  globalThis.fetch = (_url, options) => {
    signal = options.signal;
    return new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("aborted")));
    });
  };
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  const id = growthSession();
  assert.ok(id);
  sessionStorage.setItem("ev.resume", id);
  sessionStorage.setItem("ev.finder", JSON.stringify({ minSeats: 5 }));
  sessionStorage.setItem("ev.resume_hidden", "1");
  choose("measure", false);
  assert.equal(signal.aborted, true);
  assert.equal(growthSession(), undefined);
  assert.equal(sessionStorage.getItem("ev.journey"), null);
  assert.equal(sessionStorage.getItem("ev.resume"), null);
  assert.equal(sessionStorage.getItem("ev.finder"), null);
  assert.equal(sessionStorage.getItem("ev.resume_hidden"), null);
  await flush();
  assert.equal(sent.length, 0);

  choose("personal", true);
  localStorage.setItem("ev.recent", JSON.stringify([{ slug: "lv-5-suv", time: Date.now() }]));
  sessionStorage.setItem("ev.finder", JSON.stringify({ minSeats: 5 }));
  sessionStorage.setItem("ev.resume_hidden", "1");
  choose("personal", false);
  assert.equal(localStorage.getItem("ev.recent"), null);
  assert.equal(sessionStorage.getItem("ev.finder"), null);
  assert.equal(sessionStorage.getItem("ev.resume_hidden"), null);
});

test("personalization consent is independent from measurement consent", () => {
  choose("personal", true);
  assert.equal(allowed("personal"), true);
  assert.equal(allowed("measure"), false);
  enableMeasurement(true);
  track("resume_click", { result: "recent", group: "personal", model: "lv-5-suv" });
  assert.equal(growthSession(), undefined);
});

test("logout/account switch clears session, resume marker, recent history and sends no stale retry", async () => {
  choose("measure", true);
  choose("personal", true);
  enableMeasurement(true);
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  const id = growthSession();
  sessionStorage.setItem("ev.resume", id);
  sessionStorage.setItem("ev.finder", JSON.stringify({ maxBudgetVnd: 700000000, minSeats: 5 }));
  sessionStorage.setItem("ev.resume_hidden", "1");
  localStorage.setItem("ev.recent", JSON.stringify([{ slug: "lv-5-suv", time: Date.now() }]));
  sent = [];
  let resetEvents = 0;
  window.addEventListener("ev-reset", () => {
    resetEvents += 1;
  });
  clearJourney();
  assert.equal(growthSession(), undefined);
  assert.equal(journeyHeaders()["x-growth-session"], undefined);
  assert.equal(sessionStorage.getItem("ev.resume"), null);
  assert.equal(sessionStorage.getItem("ev.finder"), null);
  assert.equal(sessionStorage.getItem("ev.resume_hidden"), null);
  assert.equal(localStorage.getItem("ev.recent"), null);
  assert.equal(resetEvents, 1);
  await flush();
  assert.equal(sent.length, 0);
  // Consent choices survive logout; only identity-scoped data is cleared.
  assert.equal(allowed("measure"), true);
  assert.equal(allowed("personal"), true);
});

test("idle session expires after 30 minutes and the next event rotates to a fresh id", async () => {
  choose("measure", true);
  enableMeasurement(true);
  const old = "11111111-2222-4333-8444-555555555555";
  sessionStorage.setItem(
    "ev.journey",
    JSON.stringify({ id: old, time: Date.now() - GROWTH_SESSION_IDLE_MS - 1 }),
  );
  assert.equal(growthSession(), undefined);
  track("vehicle_view", { model: "lv-5-suv" });
  await flush();
  assert.notEqual(sent[0].session, old);
  assert.match(sent[0].session, /^[a-f0-9-]{36}$/);
});

test("login/registration and logout paths call clearJourney before persisting an identity", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const login = read("../app/(storefront)/login/page.tsx");
  assert.match(login, /import \{ clearJourney \} from "@\/lib\/growth-events"/);
  const clearIndex = login.indexOf("clearJourney();");
  const tokenIndex = login.indexOf("localStorage.setItem(STORAGE_KEYS.token, res.token)");
  assert.ok(clearIndex > 0 && clearIndex < tokenIndex);
  const auth = read("../hooks/useAuth.ts");
  assert.match(auth, /clearJourney\(\);[\s\S]{0,200}localStorage\.setItem\(STORAGE_KEYS\.token, res\.token\)/);
  assert.ok(auth.indexOf("clearJourney();") < auth.indexOf("localStorage.setItem(STORAGE_KEYS.token, res.token)"));
});
