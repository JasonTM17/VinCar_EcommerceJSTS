import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  VITAL_METRICS,
  VITAL_RATINGS,
  VITAL_MAX_VALUE,
  VITAL_THRESHOLDS,
  buildVitalPayload,
  createVitalsCollector,
  formatVitalValue,
  isVitalMetric,
  isVitalRating,
  normalizeVitalValue,
  rateVital,
} from "./web-vitals.ts";

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

function makeRuntime(options = {}) {
  const entries = new Map();
  const unsupported = new Set(options.unsupported ?? []);
  const observers = new Map();
  const pageHide = new Set();
  const visibilityHidden = new Set();
  const interactions = new Set();
  const paints = new Set();
  const calls = { observe: [], readEntries: [], interactionListeners: 0, scheduledPaints: 0, cancelledPaints: 0, disposed: 0 };
  let nowValue = 0;
  const runtime = {
    now: () => nowValue,
    readEntries(type) {
      calls.readEntries.push(type);
      return entries.has(type) ? [...entries.get(type)] : [];
    },
    observe(type, onEntries) {
      if (unsupported.has(type)) return null;
      calls.observe.push(type);
      const set = observers.get(type) ?? new Set();
      set.add(onEntries);
      observers.set(type, set);
      return () => {
        if (!set.delete(onEntries)) return;
        calls.disposed += 1;
        if (!set.size) observers.delete(type);
      };
    },
    onPageHide(listener) {
      pageHide.add(listener);
      return () => pageHide.delete(listener);
    },
    onVisibilityHidden(listener) {
      visibilityHidden.add(listener);
      return () => visibilityHidden.delete(listener);
    },
    listenInteractions(listener) {
      interactions.add(listener);
      calls.interactionListeners += 1;
      return () => {
        if (!interactions.delete(listener)) return;
        calls.interactionListeners -= 1;
      };
    },
    schedulePaint(callback) {
      calls.scheduledPaints += 1;
      let cancelled = false;
      const run = () => {
        if (cancelled) return;
        paints.delete(cancel);
        callback();
      };
      const cancel = () => {
        if (cancelled) return;
        cancelled = true;
        paints.delete(cancel);
        calls.cancelledPaints += 1;
      };
      paints.add(cancel);
      // Tests trigger paint frames explicitly via firePaint().
      runtime._nextPaint = run;
      return cancel;
    },
    legacyTtfb: () => options.legacyTtfb,
    // Test helpers
    entries,
    calls,
    emit(type, nextEntries) {
      for (const callback of Array.from(observers.get(type) ?? [])) callback(nextEntries);
    },
    hide() {
      for (const listener of Array.from(pageHide)) listener();
      for (const listener of Array.from(visibilityHidden)) listener();
    },
    firePaint() {
      const run = runtime._nextPaint;
      runtime._nextPaint = null;
      if (run) run();
    },
    triggerInteraction() {
      for (const listener of Array.from(interactions)) listener();
    },
    setNow(value) {
      nowValue = value;
    },
    observerCount() {
      return Array.from(observers.values()).reduce((total, set) => total + set.size, 0);
    },
    listenerCounts() {
      return { pageHide: pageHide.size, visibilityHidden: visibilityHidden.size, interactions: interactions.size };
    },
  };
  return runtime;
}

test("metric allowlists and threshold bands match the documented Core Web Vitals thresholds", () => {
  assert.deepEqual([...VITAL_METRICS].sort(), ["cls", "fcp", "inp", "lcp", "ttfb"]);
  assert.deepEqual([...VITAL_RATINGS], ["good", "needs_improvement", "poor"]);
  assert.equal(VITAL_MAX_VALUE, 120000);
  assert.deepEqual(VITAL_THRESHOLDS.lcp, { good: 2500, poor: 4000, unit: "ms" });
  assert.deepEqual(VITAL_THRESHOLDS.inp, { good: 200, poor: 500, unit: "ms" });
  assert.deepEqual(VITAL_THRESHOLDS.cls, { good: 100, poor: 250, unit: "cls_milli" });
  assert.deepEqual(VITAL_THRESHOLDS.fcp, { good: 1800, poor: 3000, unit: "ms" });
  assert.deepEqual(VITAL_THRESHOLDS.ttfb, { good: 800, poor: 1800, unit: "ms" });
  assert.equal(isVitalMetric("lcp"), true);
  assert.equal(isVitalMetric("LCP"), false);
  assert.equal(isVitalMetric("unknown"), false);
  assert.equal(isVitalRating("needs_improvement"), true);
  assert.equal(isVitalRating("ok"), false);
});

test("rating boundaries: good is inclusive, poor is exclusive of the good/needs edge", () => {
  const cases = [
    ["lcp", 2500, "good"],
    ["lcp", 2501, "needs_improvement"],
    ["lcp", 4000, "needs_improvement"],
    ["lcp", 4001, "poor"],
    ["inp", 200, "good"],
    ["inp", 201, "needs_improvement"],
    ["inp", 500, "needs_improvement"],
    ["inp", 501, "poor"],
    ["cls", 100, "good"],
    ["cls", 101, "needs_improvement"],
    ["cls", 250, "needs_improvement"],
    ["cls", 251, "poor"],
    ["fcp", 1800, "good"],
    ["fcp", 1801, "needs_improvement"],
    ["fcp", 3000, "needs_improvement"],
    ["fcp", 3001, "poor"],
    ["ttfb", 800, "good"],
    ["ttfb", 801, "needs_improvement"],
    ["ttfb", 1800, "needs_improvement"],
    ["ttfb", 1801, "poor"],
  ];
  for (const [metric, value, expected] of cases) {
    assert.equal(rateVital(metric, value), expected, `${metric} ${value}`);
  }
});

test("normalizeVitalValue produces integer transport values and scales CLS to milli-units", () => {
  assert.equal(normalizeVitalValue("lcp", 2500.4), 2500);
  assert.equal(normalizeVitalValue("lcp", 2500.5), 2501);
  assert.equal(normalizeVitalValue("cls", 0.1), 100);
  assert.equal(normalizeVitalValue("cls", 0.25), 250);
  assert.equal(normalizeVitalValue("cls", 0.1234), 123);
  assert.equal(normalizeVitalValue("inp", 199.6), 200);
  assert.equal(normalizeVitalValue("ttfb", 0), 0);
  for (const [metric, raw] of [
    ["lcp", 999999],
    ["cls", 500],
    ["inp", 999999],
  ]) {
    assert.equal(normalizeVitalValue(metric, raw), VITAL_MAX_VALUE);
    assert.equal(Number.isInteger(normalizeVitalValue(metric, raw)), true);
  }
  assert.equal(normalizeVitalValue("lcp", -10), 0);
  assert.equal(normalizeVitalValue("cls", -0.2), 0);
});

test("invalid metric names and non-finite samples are rejected; floats never leave normalization", () => {
  for (const raw of [NaN, Infinity, -Infinity, null, undefined, "1200", {}, []]) {
    assert.equal(normalizeVitalValue("lcp", raw), null, String(raw));
    assert.equal(normalizeVitalValue("cls", raw), null, String(raw));
  }
  assert.equal(normalizeVitalValue("unknown", 10), null);
  assert.equal(normalizeVitalValue("", 10), null);
  assert.equal(rateVital("lcp", 10.5), null);
  assert.equal(rateVital("lcp", -1), null);
  assert.equal(rateVital("lcp", VITAL_MAX_VALUE + 1), null);
  assert.equal(rateVital("unknown", 10), null);
  assert.equal(formatVitalValue("lcp", 10.5), null);
});

test("buildVitalPayload returns the exact allowlisted transport payload", () => {
  assert.deepEqual(buildVitalPayload("lcp", 4200.4), { metric: "lcp", value: 4200, rating: "poor" });
  assert.deepEqual(buildVitalPayload("cls", 0.05), { metric: "cls", value: 50, rating: "good" });
  assert.deepEqual(buildVitalPayload("cls", 0.3001), { metric: "cls", value: 300, rating: "poor" });
  assert.deepEqual(buildVitalPayload("inp", 240), { metric: "inp", value: 240, rating: "needs_improvement" });
  assert.deepEqual(buildVitalPayload("fcp", 1200), { metric: "fcp", value: 1200, rating: "good" });
  assert.deepEqual(buildVitalPayload("ttfb", 1900), { metric: "ttfb", value: 1900, rating: "poor" });
  assert.deepEqual(buildVitalPayload("ttfb", 999999), { metric: "ttfb", value: 120000, rating: "poor" });
  assert.equal(buildVitalPayload("lcp", NaN), null);
  assert.equal(buildVitalPayload("nope", 100), null);
});

test("formatVitalValue renders ms/s and CLS milli-units safely", () => {
  assert.equal(formatVitalValue("lcp", 2500), "2.50 s");
  assert.equal(formatVitalValue("fcp", 800), "800 ms");
  assert.equal(formatVitalValue("cls", 50), "0.050");
  assert.equal(formatVitalValue("cls", 250), "0.250");
  assert.equal(formatVitalValue("lcp", "2500"), null);
  assert.equal(formatVitalValue("nope", 2500), null);
});

test("consent-off collector never observes, reads or tracks anything", () => {
  const runtime = makeRuntime();
  const sent = [];
  const collector = createVitalsCollector({
    runtime,
    isActive: () => false,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  });
  collector.start({ captureExisting: true });
  assert.equal(collector.running, false);
  assert.deepEqual(runtime.calls.observe, []);
  assert.deepEqual(runtime.calls.readEntries, []);

  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 700 }]);
  runtime.emit("largest-contentful-paint", [{ startTime: 2600 }]);
  runtime.emit("layout-shift", [{ value: 0.2, startTime: 100, hadRecentInput: false }]);
  runtime.emit("event", [{ duration: 320, interactionId: 1 }]);
  runtime.hide();
  assert.equal(sent.length, 0);
  assert.equal(runtime.observerCount(), 0);
  assert.deepEqual(runtime.listenerCounts(), { pageHide: 0, visibilityHidden: 0, interactions: 0 });
  collector.stop();
});

test("delayed consent discards pre-consent variables and never flushes buffered FCP/TTFB/LCP/CLS/INP", () => {
  const runtime = makeRuntime();
  runtime.entries.set("navigation", [{ responseStart: 350 }]);
  runtime.entries.set("paint", [{ name: "first-contentful-paint", startTime: 900 }]);
  runtime.entries.set("largest-contentful-paint", [{ startTime: 2000 }]);
  runtime.entries.set("layout-shift", [{ value: 0.2, startTime: 100, hadRecentInput: false }]);
  runtime.entries.set("event", [{ duration: 250, interactionId: 1 }]);

  let active = false;
  const sent = [];
  const collector = createVitalsCollector({
    runtime,
    isActive: () => active,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  });
  // Flag + consent not ready yet: no collector state, no raw-value queue.
  collector.start({ captureExisting: true });
  assert.equal(collector.running, false);
  assert.deepEqual(runtime.calls.observe, []);
  assert.deepEqual(runtime.calls.readEntries, []);

  // Delayed activation (GROWTH_READY_EVENT / ev-preferences): pre-existing
  // entries are discarded; observers start only for future entries.
  active = true;
  collector.start({ captureExisting: false });
  assert.equal(collector.running, true);
  assert.deepEqual(runtime.calls.readEntries, []);
  assert.equal(sent.length, 0);
  runtime.hide();
  assert.equal(sent.length, 0, "hide must not flush pre-consent entries");

  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 1500 }]);
  assert.deepEqual(sent, [{ metric: "fcp", value: 1500, rating: "good" }]);

  runtime.emit("largest-contentful-paint", [{ startTime: 3000 }]);
  runtime.emit("layout-shift", [{ value: 0.2, startTime: 200, hadRecentInput: false }]);
  runtime.emit("event", [{ duration: 320, interactionId: 2 }]);
  runtime.hide();
  assert.deepEqual(sent, [
    { metric: "fcp", value: 1500, rating: "good" },
    { metric: "lcp", value: 3000, rating: "needs_improvement" },
    { metric: "cls", value: 200, rating: "needs_improvement" },
    { metric: "inp", value: 320, rating: "needs_improvement" },
  ]);
});

test("initial-document active mount reads existing paint/navigation timings once", () => {
  const runtime = makeRuntime({ legacyTtfb: 280 });
  runtime.entries.set("paint", [{ name: "first-contentful-paint", startTime: 800 }]);
  runtime.entries.set("largest-contentful-paint", [{ startTime: 2100 }]);
  runtime.entries.set("layout-shift", [{ value: 0.05, startTime: 400, hadRecentInput: false }]);
  const sent = [];
  const collector = createVitalsCollector({
    runtime,
    isActive: () => true,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  });
  collector.start({ captureExisting: true });
  assert.deepEqual(sent, [
    { metric: "ttfb", value: 280, rating: "good" },
    { metric: "fcp", value: 800, rating: "good" },
  ]);
  runtime.hide();
  assert.deepEqual(sent, [
    { metric: "ttfb", value: 280, rating: "good" },
    { metric: "fcp", value: 800, rating: "good" },
    { metric: "lcp", value: 2100, rating: "good" },
    { metric: "cls", value: 50, rating: "good" },
  ]);
});

test("withdrawal stops observers/listeners and discards local values; re-consent does not replay them", () => {
  const runtime = makeRuntime();
  let active = true;
  const sent = [];
  const collector = createVitalsCollector({
    runtime,
    isActive: () => active,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  });
  collector.start({ captureExisting: false });
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 700 }]);
  runtime.emit("largest-contentful-paint", [{ startTime: 3200 }]);
  runtime.emit("layout-shift", [{ value: 0.3, startTime: 100, hadRecentInput: false }]);
  runtime.emit("event", [{ duration: 600, interactionId: 1 }]);
  assert.deepEqual(sent.map((payload) => payload.metric), ["fcp"]);

  // Consent withdrawn (or flag turned off): component sync calls stop().
  active = false;
  collector.stop();
  assert.equal(collector.running, false);
  assert.equal(runtime.observerCount(), 0);
  assert.deepEqual(runtime.listenerCounts(), { pageHide: 0, visibilityHidden: 0, interactions: 0 });
  runtime.emit("largest-contentful-paint", [{ startTime: 3900 }]);
  runtime.hide();
  assert.deepEqual(sent.map((payload) => payload.metric), ["fcp"]);

  // Re-consent within the same page view: fresh collection, no old LCP/CLS/INP.
  active = true;
  collector.start({ captureExisting: false });
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 1100 }]);
  runtime.hide();
  assert.deepEqual(sent.map((payload) => payload.metric), ["fcp"]);

  runtime.emit("largest-contentful-paint", [{ startTime: 3400 }]);
  runtime.hide();
  assert.deepEqual(sent.map((payload) => payload.metric), ["fcp", "lcp"]);
  assert.equal(sent[1].value, 3400);
  collector.stop();
});

test("route/page-view reset uses a fresh collector with disposed observers and fresh emission state", () => {
  const runtime = makeRuntime();
  const sent = [];
  const deps = {
    runtime,
    isActive: () => true,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  };
  const firstView = createVitalsCollector(deps);
  firstView.start({ captureExisting: false });
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 900 }]);
  assert.deepEqual(sent.map((payload) => payload.metric), ["fcp"]);
  // Route change: previous effect cleanup calls stop() before the next starts.
  firstView.stop();
  assert.equal(runtime.observerCount(), 0);
  assert.deepEqual(runtime.listenerCounts(), { pageHide: 0, visibilityHidden: 0, interactions: 0 });

  const secondView = createVitalsCollector(deps);
  secondView.start({ captureExisting: false });
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 1100 }]);
  runtime.emit("largest-contentful-paint", [{ startTime: 2400 }]);
  runtime.hide();
  assert.deepEqual(sent, [
    { metric: "fcp", value: 900, rating: "good" },
    { metric: "fcp", value: 1100, rating: "good" },
    { metric: "lcp", value: 2400, rating: "good" },
  ]);
  secondView.stop();
});

test("a failed emit drops the sample instead of queuing it, while later live samples still work", () => {
  const runtime = makeRuntime();
  const sent = [];
  let accept = true;
  const collector = createVitalsCollector({
    runtime,
    isActive: () => true,
    emit: (payload) => {
      if (!accept) return false;
      sent.push(payload);
      return true;
    },
  });
  collector.start({ captureExisting: false });
  accept = false;
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 900 }]);
  runtime.emit("largest-contentful-paint", [{ startTime: 2500 }]);
  runtime.hide();
  assert.deepEqual(sent, []);

  // Later consent/flag recovery must not replay the dropped samples.
  accept = true;
  runtime.hide();
  assert.deepEqual(sent, []);
  runtime.emit("paint", [{ name: "first-contentful-paint", startTime: 1000 }]);
  assert.deepEqual(sent, [{ metric: "fcp", value: 1000, rating: "good" }]);
  collector.stop();
});

test("INP falls back to first-input and DOM interactions without Event Timing and cleans up", () => {
  const runtime = makeRuntime({ unsupported: ["event"] });
  runtime.entries.set("first-input", [{ duration: 180 }]);
  const sent = [];
  const collector = createVitalsCollector({
    runtime,
    isActive: () => true,
    emit: (payload) => {
      sent.push(payload);
      return true;
    },
  });
  collector.start({ captureExisting: true });
  assert.equal(runtime.calls.interactionListeners, 1);
  // Fallback interaction: dispatch at 100ms, next paint at 260ms -> 160ms (max stays 180).
  runtime.setNow(100);
  runtime.triggerInteraction();
  runtime.setNow(260);
  runtime.firePaint();
  runtime.hide();
  const inp = sent.find((payload) => payload.metric === "inp");
  assert.deepEqual(inp, { metric: "inp", value: 180, rating: "good" });
  collector.stop();
  assert.equal(runtime.calls.interactionListeners, 0);
  assert.equal(runtime.observerCount(), 0);
});

test("WebVitals is consent/flag-gated at capture time, route-aware, cleans up and is mounted in the root layout", () => {
  const component = readSource("../components/common/WebVitals.tsx");
  const lib = readSource("./web-vitals.ts");
  assert.match(component, /^"use client";/);
  assert.match(component, /typeof window === "undefined" \|\| typeof performance === "undefined"/);
  assert.match(component, /PerformanceObserver/);
  assert.match(component, /buffered: false/);
  assert.doesNotMatch(component, /buffered:\s*true/);
  assert.match(component, /usePathname/);
  assert.match(component, /\[pathname\]/);
  assert.match(component, /measurementReady\(\)/);
  assert.match(component, /allowed\("measure"\)/);
  assert.match(component, /GROWTH_READY_EVENT/);
  assert.match(component, /ev-preferences/);
  assert.match(component, /createVitalsCollector/);
  assert.match(component, /captureExisting: initialDocument/);
  assert.match(component, /captureExisting: false/);
  assert.match(component, /collector\.stop\(\)/);
  assert.match(component, /track\("web_vital", payload\)/);
  assert.doesNotMatch(component, /\bfetch\s*\(/);
  assert.doesNotMatch(component, /pending/i);
  assert.doesNotMatch(component, /flushPending/);

  assert.match(lib, /largest-contentful-paint/);
  assert.match(lib, /layout-shift/);
  assert.match(lib, /first-contentful-paint/);
  assert.match(lib, /responseStart/);
  assert.match(lib, /interactionId/);
  assert.match(lib, /first-input/);
  assert.match(lib, /legacyTtfb/);
  assert.match(lib, /if \(emit\(payload\)\) emitted\.add\(metric\)/);
  assert.match(lib, /never queued/);
  assert.match(component, /pagehide/);
  assert.match(component, /visibilitychange/);

  const layout = readSource("../app/layout.tsx");
  assert.match(layout, /import \{ WebVitals \} from "@\/components\/common\/WebVitals"/);
  assert.match(layout, /<WebVitals \/>/);
});
