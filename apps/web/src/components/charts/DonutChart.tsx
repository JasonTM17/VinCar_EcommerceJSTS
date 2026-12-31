"use client";

import type { ChartTheme } from "@/lib/charts";
import {
  CHART_SERIES_COLORS,
  CHART_THEME_COLORS,
  compactVnd,
  donutArcPath,
  donutFractions,
  formatPctVi,
  normalizeSeries,
} from "@/lib/charts";
import { ChartEmpty } from "./ChartEmpty";

export type DonutSlice = {
  label: string;
  value: number;
  color?: string;
};

export type DonutChartProps = {
  slices: DonutSlice[];
  theme?: ChartTheme;
  size?: number;
  thickness?: number;
  centerValue?: string;
  centerLabel?: string;
  valueFormatter?: (value: number) => string;
  ariaLabel?: string;
  emptyTitle?: string;
};

/**
 * Dependency-free SVG donut chart with a visible, readable legend list (value
 * + share). Non-positive slices are dropped honestly; all-zero data renders
 * the empty state instead of a fake ring.
 */
export function DonutChart({
  slices,
  theme = "light",
  size = 168,
  thickness = 26,
  centerValue,
  centerLabel,
  valueFormatter = compactVnd,
  ariaLabel = "Biểu đồ cấu trúc",
  emptyTitle,
}: DonutChartProps) {
  const palette = CHART_THEME_COLORS[theme];
  const clean = (Array.isArray(slices) ? slices : [])
    .filter((slice) => slice && typeof slice.label === "string")
    .map((slice, index) => ({
      label: slice.label,
      value: Number.isFinite(slice.value) ? slice.value : 0,
      color: slice.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
    }));
  const values = normalizeSeries(clean.map((slice) => slice.value));
  const fractions = donutFractions(values);
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);

  if (clean.length === 0 || total <= 0 || fractions.length === 0) {
    return <ChartEmpty title={emptyTitle ?? "Chưa có dữ liệu để hiển thị biểu đồ."} />;
  }

  const box = 180;
  const cx = box / 2;
  const cy = box / 2;
  const outer = 82;
  const inner = Math.max(20, outer - thickness);

  let cumulative = 0;
  const arcs = clean
    .map((slice, index) => {
      const fraction = fractions[index] ?? 0;
      if (slice.value <= 0 || fraction <= 0) return null;
      const start = cumulative * 360;
      cumulative += fraction;
      const end = cumulative * 360;
      return {
        ...slice,
        fraction,
        path: donutArcPath(cx, cy, outer, inner, start, end),
      };
    })
    .filter((arc): arc is NonNullable<typeof arc> => arc !== null);

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg
        viewBox={`0 0 ${box} ${box}`}
        width={size}
        height={size}
        className="h-auto max-w-full shrink-0"
        role="img"
        aria-label={`${ariaLabel}: ${clean
          .map((slice, idx) => ({ slice, fraction: fractions[idx] ?? 0 }))
          .filter((item) => item.slice.value > 0)
          .map((item) => `${item.slice.label} ${valueFormatter(item.slice.value)} (${formatPctVi(item.fraction * 100, 1)})`)
          .join(", ")}`}
      >
        {arcs.map((arc) => (
          <path key={arc.label} d={arc.path} fill={arc.color} stroke={palette.surface} strokeWidth={1.5}>
            <title>{`${arc.label}: ${valueFormatter(arc.value)} (${formatPctVi(arc.fraction * 100, 1)})`}</title>
          </path>
        ))}
        {centerValue || centerLabel ? (
          <g>
            {centerValue ? (
              <text x={cx} y={centerLabel ? cy - 2 : cy + 4} textAnchor="middle" fill={palette.heading} fontSize={20} fontWeight={800}>
                {centerValue}
              </text>
            ) : null}
            {centerLabel ? (
              <text x={cx} y={cy + 16} textAnchor="middle" fill={palette.text} fontSize={10} fontWeight={600}>
                {centerLabel}
              </text>
            ) : null}
          </g>
        ) : null}
      </svg>
      <ul className="min-w-[180px] flex-1 space-y-2" style={{ color: palette.text }}>
        {clean.map((slice, index) => {
          const fraction = fractions[index] ?? 0;
          const active = slice.value > 0 && fraction > 0;
          return (
            <li
              key={slice.label}
              className={`flex items-center justify-between gap-3 text-xs ${active ? "" : "opacity-60"}`}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                <span className="truncate font-semibold">{slice.label}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <strong style={{ color: palette.heading }}>{valueFormatter(slice.value)}</strong>
                <span className="ml-1.5 opacity-80">{formatPctVi(fraction * 100, 1)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
