"use client";

import { useId } from "react";
import type { ChartTheme } from "@/lib/charts";
import {
  CHART_SERIES_COLORS,
  CHART_THEME_COLORS,
  axisTicks,
  compactCount,
  labelIndexes,
  niceCeiling,
  normalizeSeries,
  round2,
} from "@/lib/charts";
import { ChartEmpty } from "./ChartEmpty";
import { ChartLegend } from "./ChartLegend";

export type BarChartSeries = {
  label: string;
  color?: string;
  values: number[];
};

export type BarChartProps = {
  categories: string[];
  series: BarChartSeries[];
  /** Stack series on one bar per category. Falls back to grouped if any value is negative. */
  stacked?: boolean;
  height?: number;
  theme?: ChartTheme;
  valueFormatter?: (value: number) => string;
  axisFormatter?: (value: number) => string;
  ariaLabel?: string;
  emptyTitle?: string;
};

const VIEW_WIDTH = 720;
const PAD_LEFT = 56;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 30;
const GRID_LINES = 4;

/** Dependency-free grouped/stacked SVG bar chart with sr-only data table. */
export function BarChart({
  categories,
  series,
  stacked = false,
  height = 220,
  theme = "light",
  valueFormatter = compactCount,
  axisFormatter = compactCount,
  ariaLabel = "Biểu đồ cột",
  emptyTitle,
}: BarChartProps) {
  const tableId = useId();
  const palette = CHART_THEME_COLORS[theme];

  const cleanCategories = (Array.isArray(categories) ? categories : []).map((c) => String(c ?? ""));
  const cleanSeries = (Array.isArray(series) ? series : [])
    .filter((item) => item && typeof item.label === "string")
    .map((item, index) => ({
      label: item.label,
      color: item.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
      values: normalizeSeries(item.values.slice(0, cleanCategories.length)),
    }));

  if (cleanCategories.length === 0 || cleanSeries.length === 0) {
    return <ChartEmpty title={emptyTitle ?? "Chưa có dữ liệu để hiển thị biểu đồ."} />;
  }

  const valueAt = (sIdx: number, cIdx: number): number => {
    const value = cleanSeries[sIdx]?.values[cIdx];
    return Number.isFinite(value) ? value : 0;
  };

  const allValues: number[] = [];
  for (let s = 0; s < cleanSeries.length; s++) {
    for (let c = 0; c < cleanCategories.length; c++) allValues.push(valueAt(s, c));
  }
  const canStack = stacked && allValues.every((v) => v >= 0);

  const totalsPerCategory = cleanCategories.map((_, cIdx) => {
    if (canStack) {
      return cleanSeries.reduce((sum, _, sIdx) => sum + valueAt(sIdx, cIdx), 0);
    }
    return Math.max(0, ...cleanSeries.map((_, sIdx) => valueAt(sIdx, cIdx)));
  });

  const rawMax = canStack
    ? Math.max(0, ...totalsPerCategory)
    : Math.max(0, ...allValues);
  const rawMin = Math.min(0, ...allValues);
  const domainMax = niceCeiling(rawMax);
  const domainMin = rawMin < 0 ? -niceCeiling(-rawMin) : 0;
  const span = domainMax - domainMin || 1;

  const viewHeight = Math.max(160, height);
  const plotW = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = viewHeight - PAD_TOP - PAD_BOTTOM;
  const yFor = (value: number) => PAD_TOP + ((domainMax - value) / span) * plotH;
  const baselineY = yFor(0);
  const slot = plotW / cleanCategories.length;
  const groupPad = Math.min(10, slot * 0.18);
  const groupW = Math.max(4, slot - groupPad * 2);
  const ticks = axisTicks(domainMin, domainMax, GRID_LINES + 1);
  const xLabelIdx = labelIndexes(cleanCategories.length, 8);
  const barGap = cleanSeries.length > 1 ? Math.min(3, groupW * 0.12) : 0;
  const singleBarW = Math.max(4, Math.min(44, groupW));
  const groupedBarW = Math.max(2, Math.min(28, (groupW - barGap * (cleanSeries.length - 1)) / cleanSeries.length));

  return (
    <div className="relative w-full">
      {cleanSeries.length > 1 ? (
        <ChartLegend
          theme={theme}
          className="mb-2"
          items={cleanSeries.map((s) => ({ label: s.label, color: s.color }))}
        />
      ) : null}
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={ariaLabel}
        aria-describedby={tableId}
        preserveAspectRatio="xMidYMid meet"
      >
        {ticks.map((tick, i) => {
          const y = yFor(tick);
          return (
            <g key={`grid-${i}`}>
              <line x1={PAD_LEFT} y1={round2(y)} x2={VIEW_WIDTH - PAD_RIGHT} y2={round2(y)} stroke={palette.grid} strokeWidth={1} />
              <text x={PAD_LEFT - 8} y={round2(y)} textAnchor="end" dy="0.35em" fill={palette.muted} fontSize={10} fontWeight={600}>
                {axisFormatter(tick)}
              </text>
            </g>
          );
        })}
        <line x1={PAD_LEFT} y1={round2(baselineY)} x2={VIEW_WIDTH - PAD_RIGHT} y2={round2(baselineY)} stroke={palette.axis} strokeWidth={1.5} />
        {cleanCategories.map((category, cIdx) => {
          const slotX = PAD_LEFT + slot * cIdx;
          if (canStack) {
            let running = 0;
            const barX = slotX + (slot - singleBarW) / 2;
            return (
              <g key={`cat-${category}-${cIdx}`}>
                {cleanSeries.map((item, sIdx) => {
                  const value = valueAt(sIdx, cIdx);
                  if (value <= 0) return null;
                  const yTop = yFor(running + value);
                  const yBottom = yFor(running);
                  running += value;
                  const h = Math.max(0, yBottom - yTop);
                  return (
                    <rect
                      key={item.label}
                      x={round2(barX)}
                      y={round2(yTop)}
                      width={round2(singleBarW)}
                      height={round2(h)}
                      rx={2}
                      fill={item.color}
                    >
                      <title>{`${category} · ${item.label}: ${valueFormatter(value)}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          }
          const groupStart = slotX + (slot - groupW) / 2;
          return (
            <g key={`cat-${category}-${cIdx}`}>
              {cleanSeries.map((item, sIdx) => {
                const value = valueAt(sIdx, cIdx);
                const x =
                  cleanSeries.length === 1
                    ? slotX + (slot - singleBarW) / 2
                    : groupStart + sIdx * (groupedBarW + barGap);
                const width = cleanSeries.length === 1 ? singleBarW : groupedBarW;
                const yValue = yFor(value);
                const y = Math.min(yValue, baselineY);
                const h = Math.abs(baselineY - yValue);
                return (
                  <rect
                    key={item.label}
                    x={round2(x)}
                    y={round2(y)}
                    width={round2(width)}
                    height={round2(Math.max(0, h))}
                    rx={2}
                    fill={item.color}
                  >
                    <title>{`${category} · ${item.label}: ${valueFormatter(value)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
        {xLabelIdx.map((idx) => (
          <text
            key={`x-${idx}`}
            x={round2(PAD_LEFT + slot * idx + slot / 2)}
            y={viewHeight - 8}
            textAnchor="middle"
            fill={palette.text}
            fontSize={10}
            fontWeight={600}
          >
            {cleanCategories[idx]}
          </text>
        ))}
      </svg>
      <table id={tableId} className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Danh mục</th>
            {cleanSeries.map((s) => (
              <th key={s.label} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cleanCategories.map((category, cIdx) => (
            <tr key={`${category}-${cIdx}`}>
              <th scope="row">{category}</th>
              {cleanSeries.map((s, sIdx) => (
                <td key={s.label}>{valueFormatter(valueAt(sIdx, cIdx))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
