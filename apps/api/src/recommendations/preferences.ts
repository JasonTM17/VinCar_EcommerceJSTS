export const MAX_NEED_LENGTH = 600;
export const MAX_BUDGET_VND = 100_000_000_000;
export const MAX_RANGE_KM = 5_000;
export const MAX_SEATS = 20;

export interface VehiclePreferences {
  maxBudgetVnd?: number;
  minRangeKm?: number;
  minSeats?: number;
  category?: string;
  powertrain?: string;
}

export interface SupportedVehicleFilters {
  categories: readonly string[];
  powertrains: readonly string[];
}

export class InvalidPreferenceExtractionError extends Error {}
export class NoRecognizedPreferencesError extends Error {}

const ALLOWED_KEYS = new Set(['maxBudgetVnd', 'minRangeKm', 'minSeats', 'category', 'powertrain']);

export function parseVehiclePreferences(
  content: string,
  supported: SupportedVehicleFilters,
): VehiclePreferences {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new InvalidPreferenceExtractionError();
  }

  if (!isRecord(parsed)) throw new InvalidPreferenceExtractionError();
  const keys = Object.keys(parsed);
  if (keys.some((key) => !ALLOWED_KEYS.has(key))) throw new InvalidPreferenceExtractionError();

  const preferences: VehiclePreferences = {};
  if ('maxBudgetVnd' in parsed) {
    preferences.maxBudgetVnd = readInteger(parsed.maxBudgetVnd, 1, MAX_BUDGET_VND);
  }
  if ('minRangeKm' in parsed) {
    preferences.minRangeKm = readInteger(parsed.minRangeKm, 1, MAX_RANGE_KM);
  }
  if ('minSeats' in parsed) {
    preferences.minSeats = readInteger(parsed.minSeats, 1, MAX_SEATS);
  }
  if ('category' in parsed) {
    preferences.category = readSupportedString(parsed.category, supported.categories);
  }
  if ('powertrain' in parsed) {
    preferences.powertrain = readSupportedString(parsed.powertrain, supported.powertrains);
  }

  if (keys.length === 0) throw new NoRecognizedPreferencesError();
  return preferences;
}

function readInteger(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new InvalidPreferenceExtractionError();
  }
  return value;
}

function readSupportedString(value: unknown, allowed: readonly string[]): string {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new InvalidPreferenceExtractionError();
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function foldVietnamese(input: string): string {
  return input
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Deterministic Vietnamese preference parser used when the external LLM
 * extraction provider is unavailable (e.g. missing LONGCAT_API_KEY in dev).
 */
export function extractPreferencesLocally(
  need: string,
  supported: SupportedVehicleFilters,
): VehiclePreferences {
  const folded = foldVietnamese(need);
  const prefs: VehiclePreferences = {};

  const budgetMatches: number[] = [];
  const billionRe = /(\d+(?:[.,]\d+)?)\s*(?:ty|ti)\b/g;
  for (const m of folded.matchAll(billionRe)) {
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) budgetMatches.push(Math.round(val * 1_000_000_000));
  }
  const millionRe = /(\d+(?:[.,]\d+)?)\s*(?:trieu|tr)\b/g;
  for (const m of folded.matchAll(millionRe)) {
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) budgetMatches.push(Math.round(val * 1_000_000));
  }
  if (budgetMatches.length > 0) {
    const maxBudget = Math.max(...budgetMatches);
    if (maxBudget >= 1 && maxBudget <= MAX_BUDGET_VND) prefs.maxBudgetVnd = maxBudget;
  }

  const rangeMatch = folded.match(/(\d{2,4})\s*km\b/);
  if (rangeMatch) {
    const km = Number(rangeMatch[1]);
    if (Number.isSafeInteger(km) && km >= 1 && km <= MAX_RANGE_KM) prefs.minRangeKm = km;
  } else if (/\b(tam xa|duong dai|di tinh)\b/.test(folded)) {
    prefs.minRangeKm = 350;
  }

  const seatsMatch = folded.match(/(\d{1,2})\s*cho\b/);
  if (seatsMatch) {
    const seats = Number(seatsMatch[1]);
    if (Number.isSafeInteger(seats) && seats >= 1 && seats <= MAX_SEATS) prefs.minSeats = seats;
  } else if (/\b(gia dinh|rong rai)\b/.test(folded)) {
    prefs.minSeats = 5;
  }

  const categoryAliases: Array<[RegExp, string]> = [
    [/\b(suv|gam cao)\b/, 'SUV'],
    [/\b(sedan)\b/, 'Sedan'],
    [/\b(mpv)\b/, 'MPV'],
    [/\b(mini|nho gon|do thi)\b/, 'Mini'],
    [/\b(hatchback)\b/, 'Hatchback'],
    [/\b(pickup|ban tai)\b/, 'Pickup'],
    [/\b(coupe|the thao)\b/, 'Coupe'],
    [/\b(van|tai van|cho hang)\b/, 'Van'],
  ];
  for (const [pattern, cat] of categoryAliases) {
    if (pattern.test(folded) && supported.categories.includes(cat)) {
      prefs.category = cat;
      break;
    }
  }

  if (/\b(dien|thuan dien|ev|electric)\b/.test(folded) && supported.powertrains.includes('Electric')) {
    prefs.powertrain = 'Electric';
  }

  if (Object.keys(prefs).length === 0) {
    throw new NoRecognizedPreferencesError();
  }
  return prefs;
}
