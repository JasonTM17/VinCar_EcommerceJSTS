/**
 * Currency & numerical formatters for the Lạc Việt EV platform.
 */

/**
 * Formats an integer VND amount as vi-VN with the ₫ suffix.
 * Never throws: strings are parsed with BigInt (no float round-trip), numbers
 * use their exact integer value when safe, and anything unparsable falls back
 * to "0 ₫" so a bad payload can never break rendering.
 */
export function formatVND(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0 ₫";
  let num: bigint;
  try {
    if (typeof value === "bigint") {
      num = value;
    } else if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return "0 ₫";
      num = BigInt(trimmed);
    } else if (Number.isSafeInteger(value)) {
      num = BigInt(value);
    } else if (Number.isFinite(value)) {
      num = BigInt(Math.round(value));
    } else {
      return "0 ₫";
    }
  } catch {
    return "0 ₫";
  }
  return `${new Intl.NumberFormat("vi-VN").format(num)} ₫`;
}

export function formatNumber(value: number | string): string {
  return new Intl.NumberFormat("vi-VN").format(Number(value));
}

export function formatKm(km: number | string): string {
  return `${formatNumber(km)} km`;
}

export function formatPercent(rate: number): string {
  return `${rate.toFixed(1)}%`;
}
