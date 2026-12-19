import {
  foldText,
  normalizeText,
  parseBudget,
  parseMaxRangeKm,
  parseRangeKm,
  parseSeats,
} from '../chat/chat-nlu';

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
    parsed = JSON.parse(stripJsonFence(content));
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

function stripJsonFence(content: string): string {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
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

/**
 * Deterministic Vietnamese preference parser used when the external LLM
 * extraction provider is unavailable or returns unusable output. Budget and
 * range reuse the chat NLU parsers so compound amounts, grouped VND and
 * direction words cannot silently invert a customer's constraint.
 *
 * The recommendation contract currently exposes a budget ceiling and minimum
 * range only. A floor-only budget or ceiling-only range is therefore left
 * unapplied instead of being converted into the opposite hard filter.
 */
export function extractPreferencesLocally(
  need: string,
  supported: SupportedVehicleFilters,
): VehiclePreferences {
  const folded = maskInstallmentAmounts(need);
  const normalized = normalizeText(folded);
  const rangeNormalized = normalized.replace(/\bcay\s+so\b/g, 'km');
  const prefs: VehiclePreferences = {};

  const budget = parseBudget(folded);
  if (budget.maxVnd !== undefined && budget.maxVnd > 0n && budget.maxVnd <= BigInt(MAX_BUDGET_VND)) {
    prefs.maxBudgetVnd = Number(budget.maxVnd);
  }

  const explicitSeats = parseSeats(normalized) ?? parsePeopleCount(normalized);
  if (explicitSeats !== undefined) {
    prefs.minSeats = explicitSeats;
  } else if (/\b(gia dinh|rong rai)\b/.test(normalized)) {
    prefs.minSeats = 5;
  }

  const rangeSpan = parseRangeSpan(folded);
  const parsedMinRange = rangeSpan ?? parseRangeKm(rangeNormalized);
  const parsedMaxRange = parseMaxRangeKm(rangeNormalized);
  if (parsedMinRange !== undefined && parsedMinRange >= 1 && parsedMinRange <= MAX_RANGE_KM) {
    prefs.minRangeKm = parsedMinRange;
  } else if (
    parsedMaxRange === undefined &&
    /\b(tam xa|duong dai|di tinh|lien tinh|du lich|ve que|cao toc|di xa)\b/.test(normalized)
  ) {
    prefs.minRangeKm = 350;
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
  for (const [pattern, category] of categoryAliases) {
    if (pattern.test(folded) && supported.categories.includes(category)) {
      prefs.category = category;
      break;
    }
  }

  const hasElectricCue = hasElectricPowertrainCue(need, normalized);
  if (hasElectricCue && supported.powertrains.includes('Electric')) {
    prefs.powertrain = 'Electric';
  }

  if (Object.keys(prefs).length === 0) {
    throw new NoRecognizedPreferencesError();
  }
  return prefs;
}

const INSTALLMENT_AMOUNT = String.raw`(?:\d+(?:[.,]\d+)?\s*(?:ty|ti|trieu|tr|dong)(?![a-z])|\d{1,3}(?:\.\d{3})+|\d{8,})(?:\s*dong(?![a-z]))?`;
const INSTALLMENT_PERIOD = String.raw`(?:moi|mot|hang)\s+thang\b`;
const INSTALLMENT_BARE_PERIOD = String.raw`(?:thang|thg)\b`;
const INSTALLMENT_SLASH_PERIOD = String.raw`\/\s*(?:thang|thg)\b`;
const FINANCE_CONTEXT = /\b(?:tra\s+gop|gop|vay|tra\s+hang\s+thang|installment)\b/;
const INSTALLMENT_INTERVENING_WORDS = String.raw`(?:\s+[a-z]+){0,3}?`;
const PURCHASE_BUDGET_CONTEXT = /\b(?:gia|ngan\s+sach|muc\s+gia|budget)\b/;

/** Monthly finance payments are not the vehicle's purchase-price ceiling.
 * Amounts require a currency unit or full VND figure, never a bare km value.
 * Explicit "giá/ngân sách" wording stays a purchase budget even when the same
 * clause also mentions a month; bare "tháng/thg" additionally needs finance
 * context so ordinary calendar phrases are not treated as installments. */
function maskInstallmentAmounts(input: string): string {
  const folded = foldText(input);
  let masked = folded.replace(
    new RegExp(`${INSTALLMENT_AMOUNT}\\s*${INSTALLMENT_SLASH_PERIOD}`, 'g'),
    ' ',
  );
  masked = masked.replace(
    new RegExp(`${INSTALLMENT_PERIOD}${INSTALLMENT_INTERVENING_WORDS}\\s*${INSTALLMENT_AMOUNT}`, 'g'),
    ' ',
  );
  masked = masked.replace(
    new RegExp(`${INSTALLMENT_AMOUNT}\\s*${INSTALLMENT_PERIOD}`, 'g'),
    maskUnlessPurchaseBudget,
  );
  if (!FINANCE_CONTEXT.test(folded)) return masked;
  return masked
    .replace(new RegExp(`${INSTALLMENT_AMOUNT}\\s*${INSTALLMENT_BARE_PERIOD}`, 'g'), maskUnlessPurchaseBudget)
    .replace(
      new RegExp(`${INSTALLMENT_BARE_PERIOD}${INSTALLMENT_INTERVENING_WORDS}\\s*${INSTALLMENT_AMOUNT}`, 'g'),
      ' ',
    );
}

function maskUnlessPurchaseBudget(match: string, offset: number, text: string): string {
  const prefix = text.slice(Math.max(0, offset - 48), offset);
  const localClause = prefix.split(/[,.!?;]/).pop() ?? prefix;
  return PURCHASE_BUDGET_CONTEXT.test(localClause) ? match : ' ';
}

function hasElectricPowertrainCue(original: string, normalized: string): boolean {
  if (/(?<![\p{L}])điện(?![\p{L}])/iu.test(original)) return true;
  return /\b(dien|ev|electric)\b/.test(normalized) && !/\bdien\s+tich\b/.test(normalized);
}

function parsePeopleCount(normalized: string): number | undefined {
  const match = /(?:^|\s)(\d{1,2})\s*(?:nguoi|khach|hanh khach)(?![a-z])/.exec(normalized);
  const value = Number.parseInt(match?.[1] ?? '', 10);
  return value >= 1 && value <= MAX_SEATS ? value : undefined;
}

/** "300-500km" / "từ 300 đến 500 km" uses the lower bound as minimum range. */
function parseRangeSpan(folded: string): number | undefined {
  const match = /(\d{2,4})\s*(?:km\s*)?(?:-|–|den)\s*(\d{2,4})\s*(?:km|cay\s+so)(?![a-z])/i.exec(folded);
  if (!match) return undefined;
  const first = Number.parseInt(match[1], 10);
  const second = Number.parseInt(match[2], 10);
  const lower = Math.min(first, second);
  return lower >= 1 && lower <= MAX_RANGE_KM ? lower : undefined;
}
