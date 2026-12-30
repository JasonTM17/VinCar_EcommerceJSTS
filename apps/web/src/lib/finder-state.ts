export const FINDER_STORAGE_KEY = "ev.finder";

export type FinderKey = "maxBudgetVnd" | "minSeats" | "minRangeKm" | "category";
export type FinderAnswers = Record<string, string | number>;

const KEYS: readonly FinderKey[] = ["maxBudgetVnd", "minSeats", "minRangeKm", "category"];
const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const RANGES: Record<"maxBudgetVnd" | "minSeats" | "minRangeKm", readonly [number, number]> = {
  maxBudgetVnd: [50_000_000, 10_000_000_000],
  minSeats: [1, 9],
  minRangeKm: [50, 2000],
};

function validNumber(key: "maxBudgetVnd" | "minSeats" | "minRangeKm", value: unknown): value is number {
  const [min, max] = RANGES[key];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** Keeps only allowlisted, range-checked finder answers; every other field is dropped. */
export function sanitizeFinderAnswers(input: unknown): FinderAnswers {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const source = input as Record<string, unknown>;
  const clean: FinderAnswers = {};
  for (const key of KEYS) {
    const value = source[key];
    if (key === "category") {
      if (typeof value === "string" && SLUG_PATTERN.test(value)) clean[key] = value;
    } else if (validNumber(key, value)) {
      clean[key] = value;
    }
  }
  return clean;
}

export function parseFinderAnswers(raw: string | null): FinderAnswers {
  if (!raw) return {};
  try {
    return sanitizeFinderAnswers(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function loadFinderAnswers(): FinderAnswers {
  try {
    return parseFinderAnswers(sessionStorage.getItem(FINDER_STORAGE_KEY));
  } catch {
    return {};
  }
}

export function saveFinderAnswers(input: unknown): FinderAnswers {
  const clean = sanitizeFinderAnswers(input);
  try {
    if (Object.keys(clean).length) {
      sessionStorage.setItem(FINDER_STORAGE_KEY, JSON.stringify(clean));
    } else {
      sessionStorage.removeItem(FINDER_STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable (private mode/quota); finder still works in memory.
  }
  return clean;
}

export function clearFinderAnswers(): void {
  try {
    sessionStorage.removeItem(FINDER_STORAGE_KEY);
  } catch {
    // Best-effort: nothing to clear when storage is unavailable.
  }
}

/** First unanswered question, or the last question when all answers are present. */
export function finderStep(answers: FinderAnswers): number {
  for (let index = 0; index < KEYS.length; index += 1) {
    if (answers[KEYS[index]] === undefined) return index;
  }
  return KEYS.length - 1;
}
