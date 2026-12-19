import { MAX_BUDGET_VND, MAX_RANGE_KM, MAX_REFERENCED_MODELS, MAX_SEATS } from './chat.constants';

export type ChatIntent =
  | 'GREETING'
  | 'PRICE'
  | 'RANGE'
  | 'SEATING'
  | 'COMPARISON'
  | 'MODEL_INFO'
  | 'TEST_DRIVE'
  | 'ORDER_DEPOSIT'
  | 'FINANCING'
  | 'CHARGING'
  | 'WARRANTY'
  | 'DEALERS'
  | 'PROMOTIONS'
  | 'REGISTRATION'
  | 'TRADE_IN'
  | 'REFERRAL'
  | 'FALLBACK';

/** A published VehicleModel row with brand and trims, as loaded by ChatService. */
export interface CatalogVehicle {
  id: string;
  name: string;
  slug: string;
  category: string;
  seats: number;
  powertrain: string;
  brand: { name: string };
  segment?: string | null;
  bodyStyle?: string | null;
  trims: ReadonlyArray<{
    name: string;
    basePriceVnd: bigint;
    rangeKm: number;
    batteryKwh?: string | number | { toString(): string } | null;
    powerHp?: number | null;
    accelLabel?: string | null;
    colors?: ReadonlyArray<{ name: string; surchargeVnd?: bigint | number }>;
  }>;
}

export interface ChatUnderstanding {
  intent: ChatIntent;
  maxBudgetVnd?: bigint;
  minBudgetVnd?: bigint;
  minSeats?: number;
  minRangeKm?: number;
  maxRangeKm?: number;
  referencedModels: CatalogVehicle[];
}

/** Lowercase, strip Vietnamese diacritics ("Đồng Nai" -> "dong nai"). */
export function foldText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[đ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Folded text with punctuation collapsed to single spaces, for cue matching. */
export function normalizeText(input: string): string {
  return foldText(input)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Replace control/format characters with spaces; used by both DTO and service. */
export function stripControlCharacters(input: string): string {
  return input.replace(/[\p{Cc}\p{Cf}]/gu, ' ');
}

/**
 * Weighted Vietnamese cue table, matched on normalized text. Strong cues are
 * multi-word phrases; weak single-word cues only tip the balance when nothing
 * stronger matched. Scores pick the intent; INTENT_PRIORITY breaks ties.
 */
const INTENT_CUES: Record<Exclude<ChatIntent, 'FALLBACK'>, ReadonlyArray<readonly [string, number]>> = {
  COMPARISON: [
    ['so sanh', 3],
    ['vs', 3],
    ['khac nhau', 2],
    ['so voi', 2],
    ['nen chon', 2],
    ['tot hon', 1],
    ['re hon', 1],
    ['dan hon', 1],
  ],
  PRICE: [
    ['gia bao nhieu', 3],
    ['bao nhieu tien', 3],
    ['gia la bao nhieu', 3],
    ['ngan sach', 3],
    ['budget', 3],
    ['re nhat', 3],
    ['lan banh', 3],
    ['muc gia', 2],
    ['gia ca', 2],
    ['gia xe', 2],
    ['gia re', 2],
    ['gia', 1],
    ['bao nhieu', 1],
    ['tien', 1],
  ],
  RANGE: [
    ['tam xa', 3],
    ['quang duong', 3],
    ['bao nhieu km', 3],
    ['bao xa', 2],
    ['di duoc', 2],
    ['chay duoc', 2],
    ['chay xa', 2],
    ['mot lan sac', 2],
    ['pin chay', 2],
    ['range', 2],
    ['km', 1],
  ],
  SEATING: [
    ['cho ngoi', 3],
    ['so cho', 3],
    ['may cho', 3],
    ['gia dinh', 2],
    ['chau be', 2],
    ['nguoi lon', 1],
    ['dinh chuyen', 1],
  ],
  MODEL_INFO: [
    ['dong xe', 1],
    ['xem xe', 1],
  ],
  TEST_DRIVE: [
    ['lai thu', 3],
    ['chay thu', 3],
    ['test drive', 3],
    ['thu xe', 2],
    ['dat lich lai', 2],
    ['thu nghiem', 1],
  ],
  ORDER_DEPOSIT: [
    ['dat coc', 3],
    ['dat hang', 3],
    ['dat mua', 3],
    ['cach mua', 3],
    ['thu tuc mua', 3],
    ['thu tuc dat', 3],
    ['dat xe', 2],
    ['mua xe', 2],
    ['order', 2],
    ['checkout', 2],
    ['coc', 1],
    ['mua', 1],
  ],
  FINANCING: [
    ['tra gop', 3],
    ['lai suat', 3],
    ['vay mua xe', 3],
    ['tra truoc', 3],
    ['goi vay', 3],
    ['ngan hang', 3],
    ['vay von', 3],
    ['tra no truoc han', 3],
    ['tat toan', 2],
    ['vay', 2],
    ['cong tai chinh', 2],
    ['tra hang thang', 2],
    ['installment', 2],
    ['ho so vay', 2],
    ['dieu kien vay', 2],
    ['gop', 1],
  ],
  CHARGING: [
    ['tram sac', 3],
    ['sac pin', 3],
    ['sac xe', 3],
    ['thoi gian sac', 3],
    ['sac nhanh', 3],
    ['sac o dau', 3],
    ['sac chung cu', 3],
    ['sac tai nha', 3],
    ['charging', 3],
    ['dung luong', 2],
    ['o sac', 2],
    ['con sac', 2],
    ['sac', 1],
  ],
  WARRANTY: [
    ['bao hanh', 3],
    ['bao hiem', 3],
    ['bao duong dinh ky', 3],
    ['bao duong', 3],
    ['dich vu sau ban', 3],
    ['cuu ho', 3],
    ['hau mai', 2],
    ['sau ban hang', 2],
    ['sua chua', 2],
    ['bao tri', 2],
    ['doi tra', 2],
    ['khieu nai', 2],
    ['hoan coc', 2],
    ['huy don', 2],
    ['service', 1],
  ],
  DEALERS: [
    ['showroom', 3],
    ['dai ly', 3],
    ['cua hang', 3],
    ['dia chi', 3],
    ['o dau', 2],
    ['tinh nao', 2],
    ['khu vuc', 2],
    ['chi nhanh', 2],
    ['gan toi', 2],
  ],
  GREETING: [
    ['xin chao', 3],
    ['chao ban', 3],
    ['cam on', 2],
    ['thanks', 2],
    ['tam biet', 2],
    ['hello', 2],
    ['halo', 2],
    ['alo', 2],
    ['hey', 2],
    ['hi', 2],
    ['chao', 1],
  ],
  PROMOTIONS: [
    ['uu dai', 3],
    ['khuyen mai', 3],
    ['coupon', 3],
    ['ma giam gia', 3],
    ['giam gia', 3],
    ['qua tang', 3],
    ['chuong trinh uu dai', 3],
    ['u dai', 2],
  ],
  REGISTRATION: [
    ['dang ky', 3],
    ['dang kiem', 3],
    ['bien so', 3],
    ['thu tuc dang ky', 3],
    ['le phi truoc ba', 3],
    ['sang ten', 2],
    ['giay to xe', 2],
    ['dang ky xe', 3],
  ],
  TRADE_IN: [
    ['thu cu', 3],
    ['doi xe cu', 3],
    ['thu cu doi moi', 3],
    ['trade in', 3],
    ['dinh gia xe cu', 3],
    ['thu mua xe cu', 3],
    ['doi xe', 2],
  ],
  REFERRAL: [
    ['gioi thieu', 3],
    ['moi ban', 3],
    ['referral', 3],
    ['ma gioi thieu', 3],
    ['gioi thieu ban be', 3],
    ['nhan qua', 2],
  ],
};

/**
 * Earlier entries win ties. Domain intents outrank PRICE because a domain
 * question ("sạc pin giá bao nhiêu", "xe đi được bao nhiêu km") also contains
 * price-shaped wording; PRICE stays above GREETING so "hi, giá xe?" still
 * prices a car. FALLBACK applies when nothing scores.
 */
const INTENT_PRIORITY: ReadonlyArray<Exclude<ChatIntent, 'FALLBACK'>> = [
  'COMPARISON',
  'RANGE',
  'TEST_DRIVE',
  'TRADE_IN',
  'REGISTRATION',
  'REFERRAL',
  'PROMOTIONS',
  'FINANCING',
  'CHARGING',
  'WARRANTY',
  'DEALERS',
  'SEATING',
  'MODEL_INFO',
  'ORDER_DEPOSIT',
  'PRICE',
  'GREETING',
];

/**
 * Deterministic intent analysis. User text is data only: it is never executed,
 * never forwarded to a model, and never treated as instructions. Every number
 * in the result is parsed from the message itself.
 */
export function analyzeMessage(rawText: string, catalog: readonly CatalogVehicle[]): ChatUnderstanding {
  const normalized = normalizeText(rawText);
  const padded = ` ${normalized} `;
  const referencedModels = matchModels(rawText, catalog);
  const budget = parseBudget(rawText);
  const minSeats = parseSeats(normalized);
  const minRangeKm = parseRangeKm(normalized);
  const maxRangeKm = parseMaxRangeKm(normalized);

  const scores = new Map<ChatIntent, number>();
  const bump = (intent: ChatIntent, weight: number) => {
    scores.set(intent, (scores.get(intent) ?? 0) + weight);
  };

  for (const [intent, cues] of Object.entries(INTENT_CUES) as ReadonlyArray<
    [Exclude<ChatIntent, 'FALLBACK'>, ReadonlyArray<readonly [string, number]>]
  >) {
    // A matched phrase claims its span, so "giá bao nhiêu" is not also counted
    // as "giá" + "bao nhiêu"; without this, generic price words outvote the
    // actual domain of the question ("sạc pin giá bao nhiêu", "xe đi được bao
    // nhiêu km"). Cues are declared longest-first within each intent.
    const claimed: Array<readonly [number, number]> = [];
    for (const [cue, weight] of cues) {
      const start = padded.indexOf(` ${cue} `);
      if (start === -1) continue;
      const from = start + 1;
      const to = from + cue.length;
      if (claimed.some(([claimedStart, claimedEnd]) => from < claimedEnd && claimedStart < to)) continue;
      claimed.push([from, to]);
      bump(intent, weight);
    }
  }
  if (budget.maxVnd !== undefined || budget.minVnd !== undefined) bump('PRICE', 3);
  if (minRangeKm !== undefined || maxRangeKm !== undefined) bump('RANGE', 3);
  if (minSeats !== undefined) bump('SEATING', 3);
  if (referencedModels.length >= 2) bump('COMPARISON', 3);
  if (referencedModels.length >= 1) bump('MODEL_INFO', 2);

  let intent: ChatIntent = 'FALLBACK';
  let bestScore = 0;
  for (const candidate of INTENT_PRIORITY) {
    const score = scores.get(candidate) ?? 0;
    if (score > bestScore) {
      bestScore = score;
      intent = candidate;
    }
  }

  return {
    intent,
    maxBudgetVnd: budget.maxVnd,
    minBudgetVnd: budget.minVnd,
    minSeats,
    minRangeKm,
    maxRangeKm,
    referencedModels,
  };
}

/**
 * Parses one leading budget amount from Vietnamese phrasing:
 * "dưới 1,2 tỷ", "khoảng 700 triệu", "2ty", "1.000.000.000", "tren 2 ty".
 * Direction words decide the bound; without one, the amount is a ceiling.
 * Compound amounts ("2 tỷ 500 triệu", "1 tỷ 5", "2ty5") are summed into one
 * figure, because reading only the first half silently halves the budget.
 */
export function parseBudget(rawText: string): { minVnd?: bigint; maxVnd?: bigint } {
  let digits = foldText(rawText).replace(/(\d),(\d)/g, '$1.$2');
  // Vietnamese thousands use repeated exactly-three-digit dot groups. Remove
  // those separators in one pass; decimal amounts such as "1.2 tỷ" must remain.
  digits = digits.replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (grouped) => grouped.replace(/\./g, ''));

  // Unit amounts ("500 triệu", "1,2 tỷ") plus raw long numbers ("1000000000"),
  // merged and ordered by position so mixed-unit ranges still pair correctly.
  const unitAmounts: Array<{ value: bigint; index: number; end: number; scale: 'ty' | 'trieu' }> = [];
  const withUnit = /(\d+(?:\.\d+)?)\s*(ty|ti|trieu|tr)(?![a-z])/g;
  for (const match of digits.matchAll(withUnit)) {
    const parsed = Number.parseFloat(match[1]);
    if (!Number.isFinite(parsed)) continue;
    const scale = match[2] === 'ty' || match[2] === 'ti' ? 'ty' : 'trieu';
    const scaled = parsed * (scale === 'ty' ? 1e9 : 1e6);
    if (!Number.isFinite(scaled)) continue;
    const value = BigInt(Math.round(scaled));
    const index = match.index ?? 0;
    if (value > 0n && value <= MAX_BUDGET_VND) {
      unitAmounts.push({ value, index, end: index + match[0].length, scale });
    }
  }

  // "2 tỷ 500 triệu" is one amount: a billion part followed by a million part.
  // Two separate billions ("1 tỷ đến 2 tỷ") never merge, so ranges keep both
  // bounds.
  const amounts: Array<{ value: bigint; index: number; end: number; scale: 'ty' | 'trieu' | 'raw' }> = [];
  for (const amount of unitAmounts) {
    const previous = amounts[amounts.length - 1];
    const gap = previous ? digits.slice(previous.end, amount.index) : '';
    const merged = previous && previous.scale === 'ty' && amount.scale === 'trieu' && /^[\s,.]*$/.test(gap)
      ? previous.value + amount.value
      : null;
    if (previous && merged !== null && merged <= MAX_BUDGET_VND) {
      previous.value = merged;
      previous.end = amount.end;
      continue;
    }
    amounts.push({ ...amount });
  }

  // "1 tỷ 5" / "2ty5" / "1 tỷ 200": trailing digits fraction the billion part
  // (5 -> .5 tỷ, 200 -> .2 tỷ). A trailing unit word means a separate amount
  // ("2 tỷ 5 triệu" = 2.005 tỷ) and is left to the merge above.
  const withFraction = /(\d+(?:\.\d+)?)\s*(?:ty|ti)\s*(\d{1,3})(?!\d)/g;
  for (const match of digits.matchAll(withFraction)) {
    const index = match.index ?? 0;
    const end = index + match[0].length;
    if (amounts.some((entry) => index >= entry.index && end <= entry.end)) continue;
    if (/^\s*(?:ty|ti|trieu|tr)(?![a-z])/.test(digits.slice(end))) continue;
    const base = Number.parseFloat(match[1]);
    if (!Number.isFinite(base)) continue;
    const fraction = Number.parseInt(match[2], 10) / 10 ** match[2].length;
    const scaled = (base + fraction) * 1e9;
    if (!Number.isFinite(scaled)) continue;
    const value = BigInt(Math.round(scaled));
    if (value > 0n && value <= MAX_BUDGET_VND) {
      // The fraction already includes the "2 tỷ" part it starts on.
      for (let position = amounts.length - 1; position >= 0; position -= 1) {
        const entry = amounts[position];
        if (entry.index >= index && entry.end <= end) amounts.splice(position, 1);
      }
      amounts.push({ value, index, end, scale: 'ty' });
    }
  }

  for (const match of digits.matchAll(/(?:^|[^\d.])(\d{8,})(?![\d.])/g)) {
    const value = BigInt(match[1]);
    if (value > 0n && value <= MAX_BUDGET_VND) {
      const index = (match.index ?? 0) + match[0].length - match[1].length;
      if (amounts.some((entry) => index >= entry.index && index < entry.end)) continue;
      amounts.push({ value, index, end: index + match[1].length, scale: 'raw' });
    }
  }
  if (amounts.length === 0) return {};
  amounts.sort((a, b) => a.index - b.index);

  // Two-sided ranges pair the amount right after the lower-bound keyword
  // ("từ", "trên", "tối thiểu", "ít nhất") with the one after the upper-bound
  // keyword ("đến", "dưới", "tối đa", ...), regardless of word order; a lone
  // "đến" still pairs with the amount before it ("1 tỷ đến 2 tỷ").
  const lowerPos = firstMatchIndex(digits, /\b(?:tu|tren|toi thieu|it nhat)\b/);
  const upperPos = firstMatchIndex(digits, /\b(?:den|duoi|toi da|khong qua|nhieu nhat|nho hon|be hon)\b/);
  if (lowerPos !== -1 && upperPos !== -1) {
    const lower = amounts.find((amount) => amount.index > lowerPos);
    const upper = amounts.find((amount) => amount.index > upperPos);
    if (lower && upper && lower !== upper && lower.value <= upper.value) {
      return { minVnd: lower.value, maxVnd: upper.value };
    }
  } else if (upperPos !== -1 && lowerPos === -1) {
    const upper = amounts.find((amount) => amount.index > upperPos);
    const lower = [...amounts].reverse().find((amount) => amount.index < upperPos);
    if (lower && upper && lower.value <= upper.value) {
      return { minVnd: lower.value, maxVnd: upper.value };
    }
  } else if (lowerPos !== -1) {
    // "từ 800 triệu" / "ít nhất 600 triệu" / "từ 1 tỷ trở lên" are floors, not
    // ceilings: filtering for <= the amount would answer the opposite question.
    const lower = amounts.find((amount) => amount.index > lowerPos);
    if (lower) return { minVnd: lower.value };
  }

  const first = amounts[0];
  const wantsOver = /\btren\b/.test(digits) && !/\b(?:duoi|khoang|nho hon|be hon)\b/.test(digits);
  if (wantsOver) return { minVnd: first.value };
  return { maxVnd: first.value };
}

function firstMatchIndex(text: string, pattern: RegExp): number {
  const match = pattern.exec(text);
  return match ? match.index : -1;
}

/** "xe 7 cho" / "7 chỗ ngồi" / "chỗ ngồi cho 7 người" -> minimum seat count. */
export function parseSeats(normalized: string): number | undefined {
  const direct = /(?:^|\s)(\d{1,2})\s*cho(?![a-z])/.exec(normalized);
  // "chỗ ngồi" puts the number after the noun, which the direct form misses.
  const reversed = /cho\s+ngoi(?:\s+cho)?\s+(\d{1,2})(?![a-z])/.exec(normalized);
  const seats = Number.parseInt((direct ?? reversed)?.[1] ?? '', 10);
  return seats >= 1 && seats <= MAX_SEATS ? seats : undefined;
}

const KM_PATTERN = /(?:^|\s)(\d{2,4})\s*km(?![a-z])/g;
/** Direction words only count when they sit right before the "NNN km" figure,
 * so "xe dưới 1 tỷ chạy trên 400km" reads 400km as a minimum, not a ceiling. */
const CEILING_WORD = /\b(?:duoi|it hon|khong qua|ngan hon|nhieu nhat|den|toi da)\b[\p{L}\p{N} ]{0,14}$/u;
const FLOOR_WORD = /\b(?:tren|tu|toi thieu|it nhat)\b[\p{L}\p{N} ]{0,14}$/u;

function rangeBounds(normalized: string): { min?: number; max?: number } {
  let min: number | undefined;
  let max: number | undefined;
  for (const match of normalized.matchAll(KM_PATTERN)) {
    const value = Number.parseInt(match[1], 10);
    if (value < 10 || value > MAX_RANGE_KM) continue;
    const before = normalized.slice(Math.max(0, (match.index ?? 0) - 24), match.index ?? 0);
    const ceiling = CEILING_WORD.test(before);
    const floor = FLOOR_WORD.test(before);
    if (ceiling && !floor) {
      if (max === undefined) max = value;
    } else if (min === undefined) {
      min = value;
    }
  }
  return { min, max };
}

/** "tam xa 500km" / "chay 400 km" -> minimum range in km. */
export function parseRangeKm(normalized: string): number | undefined {
  return rangeBounds(normalized).min;
}

/** "chay duoi 400km" / "it hon 300 km" -> maximum range in km (opposite of
 * the minimum parser, so "dưới 400 km" never filters for range >= 400). */
export function parseMaxRangeKm(normalized: string): number | undefined {
  return rangeBounds(normalized).max;
}

/**
 * Finds published models mentioned by name or canonical slug ("LV-Mini M4",
 * "lv-mini-m4", "LV Urban C5"). Longest terms match first and claim their
 * text span, so "LV-Urban C5" never overlaps a shorter alias.
 */
export function matchModels(rawText: string, catalog: readonly CatalogVehicle[]): CatalogVehicle[] {
  const fold = foldText(rawText);
  const candidates: Array<{ model: CatalogVehicle; term: string; len: number }> = [];
  for (const model of catalog) {
    const seen = new Set<string>();
    for (const term of [model.name, model.slug]) {
      const normalized = normalizeText(term);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        candidates.push({ model, term, len: normalized.length });
      }
    }
  }
  candidates.sort((a, b) => b.len - a.len);

  const matchedModelIds = new Set<string>();
  const claimed: Array<{ model: CatalogVehicle; start: number; end: number }> = [];
  for (const { model, term } of candidates) {
    if (matchedModelIds.has(model.id)) continue;
    const pattern = modelPattern(term);
    const found = pattern.exec(fold);
    if (!found) continue;
    const start = found.index + found[1].length;
    const end = start + found[0].length - found[1].length;
    const overlaps = claimed.some((entry) => start < entry.end && entry.start < end);
    if (!overlaps) {
      matchedModelIds.add(model.id);
      claimed.push({ model, start, end });
    }
  }
  return claimed
    .sort((a, b) => a.start - b.start || a.model.slug.localeCompare(b.model.slug))
    .slice(0, MAX_REFERENCED_MODELS)
    .map((entry) => entry.model);
}

function modelPattern(name: string): RegExp {
  const tokens = normalizeText(name).split(' ').filter(Boolean);
  if (tokens.length === 0) return new RegExp('(?!x)x');
  const body = tokens.map(escapeRegExp).join('[\\s\\-_]*');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'u');
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
