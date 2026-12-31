/**
 * Pure chart math/formatting helpers shared by the admin statistics SVG charts.
 * No React, no DOM and no third-party chart dependency so the helpers can be
 * imported directly by `node --test` as well as by the client components.
 */

export type StatDatum = {
  label: string;
  value: number;
  color?: string;
  /** Pre-formatted value (BigInt-safe VND from the caller) for labels/tooltips. */
  formatted?: string;
  secondary?: string;
};

export type StatSeries = {
  label: string;
  color: string;
  values: number[];
};

export type StatWaterfallStep = {
  label: string;
  value: number;
  formatted?: string;
  kind?: "delta" | "total";
};

export const CHART_COLORS = {
  blue: "#3b9dff",
  cyan: "#22d3ee",
  green: "#34d399",
  amber: "#fbbf24",
  purple: "#8c8fff",
  rose: "#ffb4ab",
  pink: "#f472b6",
  teal: "#2dd4bf",
  slate: "#8a919e",
} as const;

export const CHART_PALETTE: string[] = [
  CHART_COLORS.blue,
  CHART_COLORS.cyan,
  CHART_COLORS.amber,
  CHART_COLORS.green,
  CHART_COLORS.purple,
  CHART_COLORS.rose,
  CHART_COLORS.pink,
  CHART_COLORS.teal,
];

export function chartColor(index: number): string {
  if (!Number.isFinite(index) || index < 0) return CHART_COLORS.blue;
  return CHART_PALETTE[Math.floor(index) % CHART_PALETTE.length] ?? CHART_COLORS.blue;
}

/**
 * Converts API money/count values (integer VND strings, numbers, bigint) to a
 * finite chart coordinate. Display labels must still use the BigInt-safe
 * formatter from `admin-finance-insights`; this helper only drives SVG geometry.
 */
export function toChartNumber(value: number | string | bigint | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : 0;
  }
  if (typeof value !== "string") return 0;
  const trimmed = value.trim();
  if (!trimmed) return 0;
  if (/^-?\d+$/.test(trimmed)) {
    try {
      const converted = Number(BigInt(trimmed));
      return Number.isFinite(converted) ? converted : 0;
    } catch {
      return 0;
    }
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sumChartNumbers(values: Array<number | null | undefined>): number {
  return values.reduce<number>((total, value) => {
    const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
    return total + numeric;
  }, 0);
}

export function hasFiniteValues(values: Array<number | null | undefined>): boolean {
  return values.some((value) => typeof value === "number" && Number.isFinite(value));
}

/** True when at least one finite non-zero value exists (all-zero API zero-fill is treated as empty). */
export function hasChartSignal(values: Array<number | null | undefined>): boolean {
  return values.some((value) => typeof value === "number" && Number.isFinite(value) && value !== 0);
}

export function seriesHasSignal(series: StatSeries[]): boolean {
  return series.some((entry) => Array.isArray(entry.values) && hasChartSignal(entry.values));
}

export function formatViNumber(value: number, maximumFractionDigits = 0): string {
  const n = Number.isFinite(value) ? value : 0;
  return n.toLocaleString("vi-VN", { maximumFractionDigits });
}

export function formatCompactNumber(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} triệu`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} nghìn`;
  }
  return Math.round(n).toLocaleString("vi-VN");
}

export function formatPercentVi(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("vi-VN", { maximumFractionDigits })}%`;
}

/** part/whole * 100 rounded to `digits`; null when the denominator is not positive (never NaN/fake 0%). */
export function safePercent(part: number, whole: number, digits = 2): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  const factor = 10 ** Math.max(0, Math.trunc(digits));
  return Math.round((part / whole) * 100 * factor) / factor;
}

export function niceCeiling(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const base = 10 ** Math.floor(Math.log10(max));
  const fraction = max / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

export function niceDomain(min: number, max: number): { min: number; max: number } {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 0;
  if (safeMax === 0 && safeMin === 0) return { min: 0, max: 1 };
  const domainMax = safeMax > 0 ? niceCeiling(safeMax) : 0;
  const domainMin = safeMin < 0 ? -niceCeiling(-safeMin) : 0;
  if (domainMax === domainMin) return { min: 0, max: 1 };
  return { min: domainMin, max: domainMax };
}

export function seriesDomain(series: StatSeries[]): { min: number; max: number } {
  const values: number[] = [];
  for (const entry of series) {
    for (const value of entry.values ?? []) {
      if (typeof value === "number" && Number.isFinite(value)) values.push(value);
    }
  }
  if (values.length === 0) return { min: 0, max: 1 };
  return niceDomain(Math.min(...values), Math.max(...values));
}

/** Evenly spaced axis ticks from min to max inclusive (`count + 1` values). */
export function axisTicks(min: number, max: number, count = 4): number[] {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 1;
  const intervals = Math.max(1, Math.trunc(count));
  if (safeMin === safeMax) return [safeMin];
  const ticks: number[] = [];
  for (let index = 0; index <= intervals; index += 1) {
    ticks.push(safeMin + ((safeMax - safeMin) * index) / intervals);
  }
  return ticks;
}

/** 'YYYY-MM-DD' -> 'dd/MM', 'YYYY-MM' -> 'MM/yyyy', ISO timestamps -> 'dd/MM', else unchanged. */
export function bucketLabel(bucket: string | null | undefined): string {
  const raw = typeof bucket === "string" ? bucket.trim() : "";
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [, month = "", day = ""] = raw.split("-");
    return `${day}/${month}`;
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const [year = "", month = ""] = raw.split("-");
    return `${month}/${year}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const [datePart] = raw.split("T");
    const [, month = "", day = ""] = datePart.split("-");
    return `${day}/${month}`;
  }
  return raw;
}

/** Indices for at most `maxLabels` x-axis labels, always including first and last. */
export function labelIndexesFor(count: number, maxLabels = 8): number[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  const total = Math.floor(count);
  const limit = Math.max(1, Math.trunc(maxLabels));
  if (total <= limit) return Array.from({ length: total }, (_, index) => index);
  if (limit === 1) return [0];
  const indexes: number[] = [];
  const step = limit - 1;
  for (let i = 0; i <= step; i += 1) {
    const index = Math.round((i * (total - 1)) / step);
    if (!indexes.includes(index)) indexes.push(index);
  }
  return indexes;
}

export function scaleLinear(value: number, min: number, max: number, outMin: number, outMax: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max)) return outMin;
  if (max === min) return outMin;
  return outMin + ((value - min) / (max - min)) * (outMax - outMin);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Catmull-Rom spline converted to cubic Bézier segments (safe for 0/1/2+ points). */
export function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (!Array.isArray(points) || points.length === 0) return "";
  if (points.length === 1) return `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  let path = `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = index > 0 ? points[index - 1] : points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = index + 2 < points.length ? points[index + 2] : p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${round2(cp1x)} ${round2(cp1y)}, ${round2(cp2x)} ${round2(cp2y)}, ${round2(p2.x)} ${round2(p2.y)}`;
  }
  return path;
}

export function truncateLabel(label: string, maxLength = 18): string {
  const raw = typeof label === "string" ? label : "";
  const limit = Math.max(1, Math.trunc(maxLength));
  if (raw.length <= limit) return raw;
  return `${raw.slice(0, Math.max(1, limit - 1))}…`;
}

/** Horizontal stacked segments for one bucket; negative/non-finite values contribute 0. */
export function stackSegments(
  series: StatSeries[],
  bucketIndex: number,
): Array<{ series: StatSeries; start: number; end: number; value: number }> {
  const segments: Array<{ series: StatSeries; start: number; end: number; value: number }> = [];
  let cursor = 0;
  for (const entry of series) {
    const raw = entry.values?.[bucketIndex];
    const value = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
    segments.push({ series: entry, start: cursor, end: cursor + value, value });
    cursor += value;
  }
  return segments;
}
