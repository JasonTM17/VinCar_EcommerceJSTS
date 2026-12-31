"use client";

import type { ChartTheme } from "@/lib/charts";
import { CHART_PALETTE, CHART_THEME_COLORS, niceCeiling, normalizeSeries, round2 } from "@/lib/charts";

export type SparklineProps = {
  values: number[];
  color?: string;
  height?: number;
  width?: number;
  theme?: ChartTheme;
  /** Accessible summary; defaults to a label describing the series. */
  ariaLabel?: string;
  /** Optional formatter used in the accessible label and native title. */
  valueFormatter?: (value: number) => string;
};

/**
 * Tiny inline trend line for KPI cards. Empty input renders an honest dash;
 * a single point renders one dot (never a fabricated segment). No animation, so
 * it is reduced-motion safe by construction.
 */
export function Sparkline({
  values,
  color = CHART_PALETTE.blue,
  height = 36,
  width = 112,
  theme = "light",
  ariaLabel = "Xu hướng theo kỳ",
  valueFormatter = (v) => v.toLocaleString("vi-VN"),
}: SparklineProps) {
  const clean = normalizeSeries(values);
  if (clean.length === 0) {
    return (
      <span
        className="inline-flex items-center text-xs font-semibold"
        style={{ height, color: CHART_THEME_COLORS[theme].muted }}
        aria-label={`${ariaLabel}: chưa có dữ liệu`}
      >
        —
      </span>
    );
  }

  const pad = 3;
  const w = Math.max(24, width);
  const h = Math.max(16, height);
  const max = niceCeiling(Math.max(...clean, 0));
  const min = Math.min(...clean, 0) < 0 ? -niceCeiling(-Math.min(...clean, 0)) : 0;
  const span = max - min || 1;
  const xFor = (index: number) => (clean.length === 1 ? w / 2 : pad + (index * (w - pad * 2)) / (clean.length - 1));
  const yFor = (value: number) => pad + ((max - value) / span) * (h - pad * 2);
  const points = clean.map((value, index) => `${round2(xFor(index))},${round2(yFor(value))}`).join(" ");
  const summary = clean.map((v, i) => `${i + 1}: ${valueFormatter(v)}`).join("; ");

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="img"
      aria-label={`${ariaLabel} (${clean.length} kỳ): ${summary}`}
      className="max-w-full overflow-visible"
      preserveAspectRatio="xMidYMid meet"
    >
      <title>{`${ariaLabel}: ${summary}`}</title>
      {min < 0 ? (
        <line x1={pad} x2={w - pad} y1={round2(yFor(0))} y2={round2(yFor(0))} stroke={CHART_THEME_COLORS[theme].axis} strokeWidth={1} />
      ) : null}
      {clean.length > 1 ? (
        <polyline
          points={points}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {clean.map((value, index) => (
        <circle
          key={index}
          cx={round2(xFor(index))}
          cy={round2(yFor(value))}
          r={clean.length === 1 || index === clean.length - 1 ? 2.5 : 1.8}
          fill={color}
        />
      ))}
    </svg>
  );
}
