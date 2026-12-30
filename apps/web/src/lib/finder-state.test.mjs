/* global sessionStorage */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FINDER_STORAGE_KEY,
  clearFinderAnswers,
  finderStep,
  loadFinderAnswers,
  parseFinderAnswers,
  sanitizeFinderAnswers,
  saveFinderAnswers,
} from "./finder-state.ts";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    has: (key) => map.has(key),
  };
}

test("sanitize keeps only valid allowlisted answers and drops free text", () => {
  assert.deepEqual(
    sanitizeFinderAnswers({
      maxBudgetVnd: 700_000_000,
      minSeats: 5,
      minRangeKm: 400,
      category: "SUV",
      need: "Tôi cần xe gia đình",
      phone: "0900000000",
    }),
    { maxBudgetVnd: 700_000_000, minSeats: 5, minRangeKm: 400, category: "SUV" },
  );
  assert.deepEqual(
    sanitizeFinderAnswers({
      maxBudgetVnd: "700000000",
      minSeats: 2.5,
      minRangeKm: 9000,
      category: "SUV thể thao!",
    }),
    {},
  );
  assert.deepEqual(sanitizeFinderAnswers({ minSeats: 0, minRangeKm: 10, maxBudgetVnd: 1e15 }), {});
  assert.deepEqual(sanitizeFinderAnswers(null), {});
  assert.deepEqual(sanitizeFinderAnswers(["maxBudgetVnd", 1]), {});
});

test("parse tolerates corrupt storage and save/load round-trips safely", () => {
  assert.deepEqual(parseFinderAnswers("{broken"), {});
  assert.deepEqual(parseFinderAnswers("null"), {});
  assert.deepEqual(parseFinderAnswers(JSON.stringify({ category: "Sedan", chat: "secret" })), {
    category: "Sedan",
  });

  globalThis.sessionStorage = makeStorage();
  const saved = saveFinderAnswers({ maxBudgetVnd: 1_000_000_000, minSeats: 7, note: "secret" });
  assert.deepEqual(saved, { maxBudgetVnd: 1_000_000_000, minSeats: 7 });
  assert.equal(sessionStorage.has(FINDER_STORAGE_KEY), true);
  assert.deepEqual(loadFinderAnswers(), { maxBudgetVnd: 1_000_000_000, minSeats: 7 });
  assert.equal(sessionStorage.getItem(FINDER_STORAGE_KEY).includes("secret"), false);

  saveFinderAnswers({ maxBudgetVnd: "not-a-number" });
  assert.equal(sessionStorage.has(FINDER_STORAGE_KEY), false);
  saveFinderAnswers({ category: "SUV" });
  clearFinderAnswers();
  assert.equal(sessionStorage.has(FINDER_STORAGE_KEY), false);
});

test("storage failures never throw", () => {
  globalThis.sessionStorage = {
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
  assert.deepEqual(loadFinderAnswers(), {});
  assert.deepEqual(saveFinderAnswers({ minSeats: 5 }), { minSeats: 5 });
  clearFinderAnswers();
  delete globalThis.sessionStorage;
  assert.deepEqual(loadFinderAnswers(), {});
  assert.deepEqual(saveFinderAnswers({ maxBudgetVnd: 500_000_000 }), { maxBudgetVnd: 500_000_000 });
  clearFinderAnswers();
});

test("guided finder restores and persists answers only with personal consent", () => {
  const source = readFileSync(new URL("../components/vehicles/GuidedFinder.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!allowed\("personal"\)\) \{/);
  assert.match(source, /allowed\("personal"\) \? saveFinderAnswers\(next\) : sanitizeFinderAnswers\(next\)/);
  assert.match(source, /if \(!allowed\("personal"\)\) clearFinderAnswers\(\)/);
});

test("finderStep resumes at the first unanswered question or the last answered step", () => {
  assert.equal(finderStep({}), 0);
  assert.equal(finderStep({ maxBudgetVnd: 500_000_000 }), 1);
  assert.equal(finderStep({ maxBudgetVnd: 500_000_000, minSeats: 5 }), 2);
  assert.equal(finderStep({ maxBudgetVnd: 500_000_000, minSeats: 5, minRangeKm: 400 }), 3);
  assert.equal(
    finderStep({ maxBudgetVnd: 500_000_000, minSeats: 5, minRangeKm: 400, category: "SUV" }),
    3,
  );
});
