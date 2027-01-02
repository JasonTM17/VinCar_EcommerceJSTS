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

/**
 * Parses an integer VND string/number/bigint safely without throwing.
 * Rejects decimal strings, scientific notation, and non-finite numbers.
 */
export function toBigIntOrNull(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    try {
      return BigInt(trimmed);
    } catch {
      return null;
    }
  }
  return null;
}

export function toBigIntOrZero(value: unknown): bigint {
  return toBigIntOrNull(value) ?? 0n;
}

/**
 * Accepts only root-relative internal paths; rejects protocol-relative (`//`),
 * backslashes anywhere, and ASCII control characters. Browsers strip tab/LF/CR
 * before URL parsing, so `/\t/evil.example` would otherwise resolve off-site.
 */
export function isSafeInternalPath(href: string | null | undefined): href is string {
  if (typeof href !== "string" || !href.startsWith("/") || href.startsWith("//")) return false;
  if (/[\\\u0000-\u001f\u007f]/.test(href)) return false;
  try {
    return new URL(href, "https://internal.invalid").origin === "https://internal.invalid";
  } catch {
    return false;
  }
}

export function formatPercent(rate: number): string {
  return `${rate.toFixed(1)}%`;
}
