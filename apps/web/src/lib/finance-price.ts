export const DEFAULT_FINANCE_PRICE = 850_000_000;

/**
 * Parses an optional `/finance?price=` query parameter.
 * `undefined` means the parameter was absent (keep the sample default); any
 * present but malformed/non-positive value returns NaN so the page shows the
 * invalid-price state instead of silently substituting the 850M sample.
 */
export function parseFinancePriceParam(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") return Number.NaN;
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return Number.NaN;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : Number.NaN;
}
