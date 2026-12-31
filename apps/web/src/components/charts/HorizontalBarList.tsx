"use client";

import type { ChartTheme } from "@/lib/charts";
import { CHART_SERIES_COLORS, CHART_THEME_COLORS, clamp, compactVnd, formatPctVi } from "@/lib/charts";
import { ChartEmpty } from "./ChartEmpty";

export type HorizontalBarRow = {
  label: string;
  value: number;
  /** Pre-formatted value shown on the right; falls back to compactVnd(value). */
  display?: string;
  color?: string;
  /** Optional secondary note under the row label. */
  hint?: string;
  /** Explicit 0..100 share; computed against the list max when omitted. */
  sharePct?: number | null;
};

export type HorizontalBarListProps = {
  rows: HorizontalBarRow[];
  theme?: ChartTheme;
  /** Max used to scale bar widths; defaults to the largest positive row value. */
  maxValue?: number;
  valueFormatter?: (value: number) => string;
  /** Gives each row a rank badge ("1", "2", ...). */
  ranked?: boolean;
  ariaLabel?: string;
  emptyTitle?: string;
  emptyHint?: string;
};

/**
 * Accessible ranked horizontal bar list (HTML, no SVG): each row exposes its
 * label, value and share as text, plus a decorative bar. Empty input shows an
 * honest empty state.
 */
export function HorizontalBarList({
  rows,
  theme = "light",
  maxValue,
  valueFormatter = compactVnd,
  ranked = false,
  ariaLabel = "Bảng xếp hạng theo giá trị",
  emptyTitle,
  emptyHint,
}: HorizontalBarListProps) {
  const palette = CHART_THEME_COLORS[theme];
  const clean = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && typeof row.label === "string")
    .map((row, index) => ({
      ...row,
      value: Number.isFinite(row.value) ? row.value : 0,
      color: row.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
    }));

  if (clean.length === 0) {
    return <ChartEmpty title={emptyTitle ?? "Chưa có dữ liệu để hiển thị."} hint={emptyHint} />;
  }

  const positive = clean.map((row) => row.value).filter((v) => v > 0);
  const max = maxValue && maxValue > 0 ? maxValue : Math.max(1, ...positive);

  return (
    <ul className="w-full space-y-3" aria-label={ariaLabel} style={{ color: palette.text }}>
      {clean.map((row, index) => {
        const widthPct = row.value <= 0 ? 0 : clamp((row.value / max) * 100, 0, 100);
        const share = row.sharePct !== undefined ? row.sharePct : row.value > 0 ? (row.value / max) * 100 : 0;
        return (
          <li key={`${row.label}-${index}`} className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex min-w-0 items-center gap-2">
                {ranked ? (
                  <span
                    aria-hidden
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
                    style={{ backgroundColor: row.color }}
                  >
                    {index + 1}
                  </span>
                ) : null}
                <span className="truncate font-semibold" style={{ color: palette.heading }}>
                  {row.label}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                <strong style={{ color: palette.heading }}>{row.display ?? valueFormatter(row.value)}</strong>
                <span className="ml-1.5 opacity-80">{formatPctVi(share, 1)}</span>
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              role="presentation"
              style={{ backgroundColor: palette.track }}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${roundWidth(widthPct)}%`, backgroundColor: row.color }}
              />
            </div>
            {row.hint ? (
              <p className="text-[11px]" style={{ color: palette.muted }}>
                {row.hint}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const roundWidth = (value: number): number => Math.round(value * 10) / 10;
