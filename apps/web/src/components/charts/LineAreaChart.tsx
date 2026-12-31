"use client";

import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import type { ChartTheme } from "@/lib/charts";
import {
  CHART_SERIES_COLORS,
  CHART_THEME_COLORS,
  axisTicks,
  compactVnd,
  labelIndexes,
  niceCeiling,
  normalizeSeries,
  round2,
} from "@/lib/charts";
import { ChartEmpty } from "./ChartEmpty";
import { ChartLegend } from "./ChartLegend";

export type LineChartSeries = {
  label: string;
  color?: string;
  values: number[];
  /** Overrides the chart-level area default for this series. */
  area?: boolean;
};

export type LineAreaChartProps = {
  labels: string[];
  series: LineChartSeries[];
  height?: number;
  theme?: ChartTheme;
  /** Formatter for tooltip values (default compactVnd). */
  valueFormatter?: (value: number) => string;
  /** Formatter for the y-axis ticks (default compactVnd). */
  axisFormatter?: (value: number) => string;
  ariaLabel?: string;
  emptyTitle?: string;
};

const VIEW_WIDTH = 720;
const PAD_LEFT = 66;
const PAD_RIGHT = 18;
const PAD_TOP = 14;
const PAD_BOTTOM = 30;
const GRID_LINES = 4;

/**
 * Dependency-free multi-series line/area chart. Accessible via a full sr-only
 * data table, focusable keyboard point navigation (←/→/Home/End/Escape) and
 * an announced live summary. No animation, so reduced-motion safe.
 */
export function LineAreaChart({
  labels,
  series,
  height = 240,
  theme = "light",
  valueFormatter = compactVnd,
  axisFormatter = compactVnd,
  ariaLabel = "Biểu đồ xu hướng",
  emptyTitle,
}: LineAreaChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const tableId = useId();
  const palette = CHART_THEME_COLORS[theme];

  const cleanLabels = (Array.isArray(labels) ? labels : []).map((label) => String(label ?? ""));
  const cleanSeries = (Array.isArray(series) ? series : [])
    .filter((item) => item && typeof item.label === "string")
    .map((item, index) => ({
      label: item.label,
      color: item.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
      values: normalizeSeries(item.values.slice(0, cleanLabels.length)),
      area: item.area,
    }));

  if (cleanLabels.length === 0 || cleanSeries.length === 0 || cleanSeries.every((s) => s.values.length === 0)) {
    return <ChartEmpty title={emptyTitle ?? "Chưa có dữ liệu để hiển thị biểu đồ."} />;
  }

  const valueAt = (seriesIdx: number, labelIdx: number): number => {
    const value = cleanSeries[seriesIdx]?.values[labelIdx];
    return Number.isFinite(value) ? value : 0;
  };

  const allValues: number[] = [];
  for (let s = 0; s < cleanSeries.length; s++) {
    for (let i = 0; i < cleanLabels.length; i++) allValues.push(valueAt(s, i));
  }
  const rawMax = allValues.reduce((m, v) => (v > m ? v : m), 0);
  const rawMin = allValues.reduce((m, v) => (v < m ? v : m), 0);
  const domainMax = niceCeiling(rawMax);
  const domainMin = rawMin < 0 ? -niceCeiling(-rawMin) : 0;
  const span = domainMax - domainMin || 1;

  const viewHeight = Math.max(170, height);
  const plotW = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = viewHeight - PAD_TOP - PAD_BOTTOM;
  const xFor = (idx: number) =>
    PAD_LEFT + (cleanLabels.length <= 1 ? plotW / 2 : (plotW * idx) / (cleanLabels.length - 1));
  const yFor = (value: number) => PAD_TOP + ((domainMax - value) / span) * plotH;
  const baselineY = yFor(domainMin);
  const ticks = axisTicks(domainMin, domainMax, GRID_LINES + 1);
  const xLabelIdx = labelIndexes(cleanLabels.length, 8);
  const colWidth = plotW / cleanLabels.length;
  const active = activeIdx !== null && activeIdx >= 0 && activeIdx < cleanLabels.length ? activeIdx : null;
  const showAreaDefault = cleanSeries.length === 1;

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const current = active ?? cleanLabels.length - 1;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveIdx(Math.max(0, current - 1));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveIdx(Math.min(cleanLabels.length - 1, current + 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIdx(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIdx(cleanLabels.length - 1);
    } else if (event.key === "Escape") {
      setActiveIdx(null);
    }
  };

  const activeSummary =
    active !== null
      ? `${cleanLabels[active]}: ${cleanSeries
          .map((s, sIdx) => `${s.label} ${valueFormatter(valueAt(sIdx, active))}`)
          .join(", ")}`
      : "";

  return (
    <div className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <ChartLegend
          theme={theme}
          items={cleanSeries.map((s) => ({ label: s.label, color: s.color }))}
        />
        {active !== null ? (
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-1 text-[11px] shadow-sm"
            style={{ backgroundColor: palette.tooltipBg, color: palette.tooltipText }}
          >
            <span className="font-bold opacity-80">{cleanLabels[active]}</span>
            {cleanSeries.map((s, sIdx) => (
              <span key={s.label} className="inline-flex items-center gap-1">
                <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="opacity-80">{s.label}:</span>
                <strong>{valueFormatter(valueAt(sIdx, active))}</strong>
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`${ariaLabel}. Dùng phím trái/phải để xem từng điểm dữ liệu.`}
        aria-describedby={tableId}
        tabIndex={0}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setActiveIdx(null)}
        onFocus={() => setActiveIdx((prev) => (prev === null ? cleanLabels.length - 1 : prev))}
        onBlur={() => setActiveIdx(null)}
        onKeyDown={onKeyDown}
        style={{ outlineOffset: 2 }}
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
        {active !== null ? (
          <line
            x1={round2(xFor(active))}
            y1={PAD_TOP}
            x2={round2(xFor(active))}
            y2={round2(baselineY)}
            stroke={palette.axis}
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        ) : null}
        {cleanSeries.map((item, sIdx) => {
          const points = cleanLabels.map((_, idx) => ({ x: xFor(idx), y: yFor(valueAt(sIdx, idx)) }));
          const line = points
            .map((p, idx) => `${idx === 0 ? "M" : "L"} ${round2(p.x)} ${round2(p.y)}`)
            .join(" ");
          const withArea = item.area ?? showAreaDefault;
          const first = points[0];
          const last = points[points.length - 1];
          const areaD =
            withArea && first && last && points.length > 1
              ? `${line} L ${round2(last.x)} ${round2(baselineY)} L ${round2(first.x)} ${round2(baselineY)} Z`
              : "";
          return (
            <g key={item.label}>
              {areaD ? <path d={areaD} fill={item.color} fillOpacity={0.12} /> : null}
              {points.length > 1 ? (
                <path
                  d={line}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {points.map((p, idx) => (
                <circle
                  key={`pt-${idx}`}
                  cx={round2(p.x)}
                  cy={round2(p.y)}
                  r={active === idx ? 4.5 : 2.5}
                  fill={item.color}
                  stroke={active === idx ? palette.surface : "none"}
                  strokeWidth={active === idx ? 2 : 0}
                />
              ))}
            </g>
          );
        })}
        {xLabelIdx.map((idx) => (
          <text
            key={`x-${idx}`}
            x={round2(xFor(idx))}
            y={viewHeight - 8}
            textAnchor="middle"
            fill={palette.text}
            fontSize={10}
            fontWeight={600}
          >
            {cleanLabels[idx]}
          </text>
        ))}
        {cleanLabels.map((label, idx) => (
          <rect
            key={`hit-${label}-${idx}`}
            x={round2(Math.max(PAD_LEFT, xFor(idx) - colWidth / 2))}
            y={PAD_TOP}
            width={round2(colWidth)}
            height={round2(plotH)}
            fill="transparent"
            onMouseEnter={() => setActiveIdx(idx)}
          />
        ))}
      </svg>
      <span className="sr-only" role="status" aria-live="polite">
        {activeSummary}
      </span>
      <table id={tableId} className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Kỳ</th>
            {cleanSeries.map((s) => (
              <th key={s.label} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cleanLabels.map((label, labelIdx) => (
            <tr key={`${label}-${labelIdx}`}>
              <th scope="row">{label}</th>
              {cleanSeries.map((s, sIdx) => (
                <td key={s.label}>{valueFormatter(valueAt(sIdx, labelIdx))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
