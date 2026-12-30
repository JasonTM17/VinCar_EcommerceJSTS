/* global localStorage */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recent, recordRecent, suggestion, week } from "./home-resume.ts";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  };
}

test("seven-day boundary, deduplication, max five and malformed storage", () => {
  const now = week + 10;
  assert.deepEqual(
    recent(
      [
        { slug: "a", time: now - week },
        { slug: "b", time: now - week + 1 },
        { slug: "b", time: now - 5 },
        { slug: "c", time: now + 1 },
        { slug: "Bad Slug!", time: now - 1 },
        null,
      ],
      now,
    ),
    [{ slug: "b", time: now - 5 }],
  );
  assert.equal(recent(Array.from({ length: 9 }, (_, index) => ({ slug: "ev-" + index, time: now })), now).length, 5);
  assert.deepEqual(recent("not-an-array", now), []);
});

test("recordRecent keeps newest-first unique valid slugs and tolerates absent storage", () => {
  globalThis.localStorage = makeStorage();
  const now = Date.now();
  const realNow = Date.now;
  Date.now = () => now;
  try {
    localStorage.setItem(
      "ev.recent",
      JSON.stringify([
        { slug: "ev-1", time: now - 1000 },
        { slug: "ev-2", time: now - 2000 },
      ]),
    );
    assert.deepEqual(recordRecent("ev-1"), [
      { slug: "ev-1", time: now },
      { slug: "ev-2", time: now - 2000 },
    ]);
    assert.deepEqual(recordRecent("not valid!"), [
      { slug: "ev-1", time: now },
      { slug: "ev-2", time: now - 2000 },
    ]);
    localStorage.setItem("ev.recent", "{broken");
    assert.deepEqual(recordRecent(), []);
    delete globalThis.localStorage;
    assert.deepEqual(recordRecent("ev-1"), []);
  } finally {
    Date.now = realNow;
  }
});

test("priority: consented draft beats two recent models, otherwise compare/recent/default", () => {
  assert.equal(suggestion(false, true, ["a"]), "default");
  assert.equal(suggestion(true, true, ["a", "b"]), "draft");
  assert.equal(suggestion(true, false, ["a", "b"]), "compare");
  assert.equal(suggestion(true, false, ["a"]), "recent");
  assert.equal(suggestion(true, false, []), "default");
});

test("HomeResume uses 50% visible for 1s, fires once per session/mode, and omits group outside eligible consent", () => {
  const source = readFileSync(new URL("../components/home/HomeResume.tsx", import.meta.url), "utf8");
  assert.match(source, /threshold: 0\.5/);
  assert.match(source, /entry\.intersectionRatio >= 0\.5/);
  assert.match(source, /1000/);
  assert.match(source, /const impressionMode = experimentGroup \?\? UNGROUPED_IMPRESSION;/);
  assert.match(source, /if \(!hasResumeImpression\(sid, impressionMode\) && growthSession\(\) === sid\)/);
  assert.match(source, /recordResumeImpression\(sid, impressionMode\);/);
  assert.match(source, /sessionStorage\.setItem\("ev\.resume", JSON\.stringify\(\{ sid, modes \}\)\)/);
  assert.match(source, /eligible !== "default" && sid \?/);
  assert.match(source, /\.\.\.\(experimentGroup \? \{ group: experimentGroup \} : \{\}\)/);
  assert.match(source, /!flag \|\| !allowed\("personal"\) \|\| hidden/);
  assert.match(source, /GROWTH_READY_EVENT/);
});

test("an ungrouped default impression cannot suppress a later grouped impression in the same session", () => {
  const source = readFileSync(new URL("../components/home/HomeResume.tsx", import.meta.url), "utf8");
  // The marker stores the session id plus the set of impression modes already sent.
  assert.match(source, /type ResumeImpressionMark = \{ sid: string; modes: string\[\] \};/);
  assert.match(source, /const UNGROUPED_IMPRESSION = "ungrouped";/);
  assert.match(source, /const impressionMode = experimentGroup \?\? UNGROUPED_IMPRESSION;/);
  assert.match(
    source,
    /const modes = current\?\.sid === sid \? \[\.\.\.new Set\(\[\.\.\.current\.modes, mode\]\)\] : \[mode\];/,
  );
  assert.match(source, /return mark\?\.sid === sid && mark\.modes\.includes\(mode\);/);
  // A legacy sid-only marker counts only as an ungrouped impression, so a
  // later control/personal impression is still sent once for this session.
  assert.match(source, /return \{ sid: raw, modes: \[UNGROUPED_IMPRESSION\] \};/);
  // A new session id starts a fresh mode list; malformed markers are ignored.
  assert.match(source, /if \(!parsed \|\| typeof parsed !== "object"\) return null;/);
  assert.match(source, /if \(typeof sid !== "string" \|\| !Array\.isArray\(modes\)\) return null;/);
  assert.doesNotMatch(source, /sessionStorage\.getItem\("ev\.resume"\) !== sid/);
  assert.doesNotMatch(source, /sessionStorage\.setItem\("ev\.resume", sid\)/);
  // The storage key is unchanged so clearJourney() still removes the marker.
  assert.match(source, /sessionStorage\.getItem\("ev\.resume"\)/);
  assert.match(source, /sessionStorage\.setItem\("ev\.resume"/);
});

test("HomeResume persists hidden state for the session and resyncs on reset", () => {
  const source = readFileSync(new URL("../components/home/HomeResume.tsx", import.meta.url), "utf8");
  assert.match(source, /const RESUME_HIDDEN_KEY = "ev\.resume_hidden"/);
  assert.match(source, /readResumeHidden\(\)/);
  assert.match(source, /sessionStorage\.setItem\(RESUME_HIDDEN_KEY, "1"\)/);
  assert.match(source, /sessionStorage\.removeItem\(RESUME_HIDDEN_KEY\)/);
  assert.match(source, /onClick=\{\(\) => \{\s*writeResumeHidden\(true\);\s*hide\(true\);/);
  assert.match(source, /hide\(readResumeHidden\(\)\)/);
});
