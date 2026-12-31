/**
 * Pure math, scaling and formatting helpers for the shared seller chart
 * primitives. No React and no dependencies so Node's test runner can import it
 * directly and the SVG components stay deterministic.
 */

export const CHART_PALETTE = {
  blue: "#003F87",
  cyan: "#00B4D8",
  amber: "#F59E0B",
  emerald: "#10B981",
  violet: "#8B5CF6",
  teal: "#0D9488",
  rose: "#EF4444",
  slate: "#64748B",
} as const;

/** Ordered categorical palette used when a caller does not supply colors. */
export const CHART_SERIES_COLORS: string[] = [
  CHART_PALETTE.blue,
  CHART_PALETTE.cyan,
  CHART_PALETTE.amber,
  CHART_PALETTE.emerald,
  CHART_PALETTE.violet,
  CHART_PALETTE.teal,
  CHART_PALETTE.rose,
  CHART_PALETTE.slate,
];

export type ChartTheme = "light" | "dark";

export const CHART_THEME_COLORS = {
  light: {
    grid: "#e2e8f0",
    axis: "#cbd5e1",
    text: "#64748b",
    muted: "#94a3b8",
    surface: "#ffffff",
    tooltipBg: "#0f172a",
    tooltipText: "#ffffff",
    track: "#e2e8f0",
    cardBg: "#ffffff",
    cardBorder: "#e2e8f0",
    heading: "#0f172a",
  },
  dark: {
    grid: "rgba(148,163,184,0.22)",
    axis: "rgba(148,163,184,0.45)",
    text: "#cbd5e1",
    muted: "#94a3b8",
    surface: "#0f172a",
    tooltipBg: "#e2e8f0",
    tooltipText: "#0f172a",
    track: "rgba(148,163,184,0.22)",
    cardBg: "#0f172a",
    cardBorder: "rgba(148,163,184,0.3)",
    heading: "#f8fafc",
  },
} as const;

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Compact Vietnamese money formatter for chart axes: 1,2 tỷ / 450 triệu / raw VND below 1 triệu. */
export function compactVnd(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) {
    return `${(n / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} triệu`;
  }
  return Math.round(n).toLocaleString("vi-VN");
}

/** Compact count formatter for chart axes: 1,2 N / raw grouping below 1000. */
export function compactCount(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} Tr`;
  }
  if (abs >= 10_000) {
    return `${(n / 1_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} N`;
  }
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

/** Next "nice" ceiling for a y-axis scale (1 / 2 / 2.5 / 5 / 10 × 10^k); at least 1. */
export function niceCeiling(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const base = Math.pow(10, Math.floor(Math.log10(max)));
  const frac = max / base;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  return nice * base;
}

/** Up to `maxLabels` evenly spaced indexes, always including the first and last item. */
export function labelIndexes(count: number, maxLabels = 8): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  const labelCount = Math.min(maxLabels, count);
  if (labelCount === 1) return [0];
  const indexes: number[] = [];
  const step = labelCount - 1;
  for (let i = 0; i < labelCount; i++) {
    const idx = Math.round((i * (count - 1)) / step);
    if (!indexes.includes(idx)) indexes.push(idx);
  }
  return indexes;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Replaces non-finite inputs with 0 while keeping length/order stable. */
export function normalizeSeries(values: number[]): number[] {
  return (Array.isArray(values) ? values : []).map((v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  });
}

export function sumValues(values: number[]): number {
  return normalizeSeries(values).reduce((sum, v) => sum + v, 0);
}

/** part / base * 100; null when the base is 0 or not finite (never a fake 0%). */
export function percentOf(part: number, base: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(base) || base === 0) return null;
  return (part / base) * 100;
}

/** Average of finite numeric values; null for an empty/invalid set (never a fake 0). */
export function averageOf(values: number[]): number | null {
  const clean = (Array.isArray(values) ? values : []).map((v) => Number(v)).filter((v) => Number.isFinite(v));
  if (clean.length === 0) return null;
  return clean.reduce((sum, v) => sum + v, 0) / clean.length;
}

/** Positive values normalized to fractions summing to 1; all-zero/empty -> []. */
export function donutFractions(values: number[]): number[] {
  const clean = normalizeSeries(values).map((v) => (v > 0 ? v : 0));
  const total = clean.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return [];
  return clean.map((v) => v / total);
}

export function formatPctVi(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("vi-VN", { maximumFractionDigits })}%`;
}

/** Signed MTD delta label; null becomes "—" and 0 stays "+0%". */
export function formatDeltaPct(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("vi-VN", { maximumFractionDigits })}%`;
}

/** Axis tick labels for an even split; always includes endpoints in [min,max]. */
export function axisTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || count <= 0) return [];
  const hi = max > min ? max : min + 1;
  return Array.from({ length: count }, (_, i) => min + ((hi - min) * i) / (count - 1));
}

/** SVG arc path for a donut slice between two angles in degrees (0 = 12 o'clock, clockwise). */
export function polarPoint(cx: number, cy: number, radius: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
}

export function donutArcPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = clamp(endAngle - startAngle, 0, 359.99);
  if (sweep <= 0) return "";
  const largeArc = sweep > 180 ? 1 : 0;
  const oStart = polarPoint(cx, cy, outerRadius, startAngle);
  const oEnd = polarPoint(cx, cy, outerRadius, startAngle + sweep);
  const iEnd = polarPoint(cx, cy, innerRadius, startAngle + sweep);
  const iStart = polarPoint(cx, cy, innerRadius, startAngle);
  return [
    `M ${round2(oStart.x)} ${round2(oStart.y)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${round2(oEnd.x)} ${round2(oEnd.y)}`,
    `L ${round2(iEnd.x)} ${round2(iEnd.y)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${round2(iStart.x)} ${round2(iStart.y)}`,
    "Z",
  ].join(" ");
}
