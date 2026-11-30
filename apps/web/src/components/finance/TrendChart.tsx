"use client";

import { useState } from "react";

/**
 * Dependency-free SVG trend chart (smooth line + translucent area per series)
 * with interactive hover crosshair & tooltip.
 */

export type TrendSeriesValue = {
  label: string;
  value: number;
  color: string;
};

export type TrendBucket = {
  bucket: string;
  values: TrendSeriesValue[];
};

export type TrendChartProps = {
  data: TrendBucket[];
  height?: number;
};

/** Compact Vietnamese money formatter for chart axes: 1,2 tỷ / 450 triệu / full VND below 1 triệu. */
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

/** 'YYYY-MM-DD' (daily) -> 'dd/MM', 'YYYY-MM' (monthly) -> 'MM/yyyy', anything else stays as-is. */
function bucketText(bucket: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
    const [, month = "", day = ""] = bucket.split("-");
    return `${day}/${month}`;
  }
  if (/^\d{4}-\d{2}$/.test(bucket)) {
    const [year = "", month = ""] = bucket.split("-");
    return `${month}/${year}`;
  }
  return bucket;
}

/** Rounds to 2 decimals to keep the generated path strings short. */
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Next "nice" ceiling for the y-axis scale (1 / 2 / 2.5 / 5 / 10 × 10^k). */
function niceCeiling(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const base = Math.pow(10, Math.floor(Math.log10(max)));
  const frac = max / base;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  return nice * base;
}

type ChartPoint = { x: number; y: number };

/** Catmull-Rom spline converted to cubic Bézier segments: a smooth polyline through every point. */
function smoothPath(points: ChartPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  let d = `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i + 2 < points.length ? points[i + 2] : p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${round2(cp1x)} ${round2(cp1y)}, ${round2(cp2x)} ${round2(cp2y)}, ${round2(p2.x)} ${round2(p2.y)}`;
  }
  return d;
}

const VIEW_WIDTH = 720;
const PAD_LEFT = 66;
const PAD_RIGHT = 18;
const PAD_TOP = 14;
const PAD_BOTTOM = 30;
const MAX_X_LABELS = 8;
const GRID_LINES = 4;

/** Up to `MAX_X_LABELS` evenly spaced indexes, always including the first and last bucket. */
function labelIndexesFor(count: number): number[] {
  const labelCount = Math.min(MAX_X_LABELS, count);
  const indexes: number[] = [];
  const step = Math.max(1, labelCount - 1);
  for (let i = 0; i < labelCount; i++) {
    const idx = Math.round((i * (count - 1)) / step);
    if (!indexes.includes(idx)) indexes.push(idx);
  }
  return indexes;
}

export function TrendChart({ data, height = 280 }: TrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const buckets = (Array.isArray(data) ? data : []).filter(
    (b) => b != null && typeof b.bucket === "string",
  );

  // Series = union of value labels across buckets, in order of first appearance.
  const series: Array<{ label: string; color: string }> = [];
  for (const bucket of buckets) {
    for (const v of bucket.values ?? []) {
      if (v == null || typeof v.label !== "string") continue;
      if (!series.some((s) => s.label === v.label)) {
        series.push({ label: v.label, color: typeof v.color === "string" ? v.color : "#003F87" });
      }
    }
  }

  if (buckets.length === 0 || series.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm font-semibold text-slate-500">
        Chưa có dữ liệu để hiển thị biểu đồ.
      </div>
    );
  }

  const valueFor = (label: string, bucketIdx: number): number => {
    const entry = (buckets[bucketIdx]?.values ?? []).find((v) => v != null && v.label === label);
    const n = Number(entry?.value);
    return Number.isFinite(n) ? n : 0;
  };

  const viewHeight = Math.max(160, height);
  const plotW = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = viewHeight - PAD_TOP - PAD_BOTTOM;

  const allValues: number[] = [];
  for (const s of series) {
    for (let b = 0; b < buckets.length; b++) allValues.push(valueFor(s.label, b));
  }
  const rawMax = allValues.reduce((m, v) => (v > m ? v : m), 0);
  const rawMin = allValues.reduce((m, v) => (v < m ? v : m), 0);
  const domainMax = niceCeiling(rawMax);
  const domainMin = rawMin < 0 ? -niceCeiling(-rawMin) : 0;

  const yFor = (v: number) => PAD_TOP + ((domainMax - v) / (domainMax - domainMin)) * plotH;
  const xFor = (idx: number) =>
    PAD_LEFT + (buckets.length <= 1 ? plotW / 2 : (plotW * idx) / (buckets.length - 1));
  const baselineY = yFor(domainMin);

  const gridlines = Array.from({ length: GRID_LINES }, (_, i) => {
    const value = domainMin + ((domainMax - domainMin) * (i + 1)) / GRID_LINES;
    return { y: yFor(value), label: compactVnd(value) };
  });

  const xLabels = labelIndexesFor(buckets.length);
  const activeIdx = hoverIdx !== null && hoverIdx < buckets.length ? hoverIdx : null;
  const colWidth = buckets.length > 0 ? plotW / buckets.length : plotW;

  return (
    <div className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
        {activeIdx !== null && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-900 px-3 py-1 text-[11px] text-white shadow-sm">
            <span className="font-bold text-slate-300">{bucketText(buckets[activeIdx]?.bucket ?? "")}:</span>
            {series.map((s) => (
              <span key={s.label} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="text-slate-300">{s.label}:</span>
                <strong>{compactVnd(valueFor(s.label, activeIdx))}</strong>
              </span>
            ))}
          </div>
        )}
      </div>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Biểu đồ xu hướng tài chính"
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {gridlines.map((g, i) => (
          <g key={`grid-${i}`}>
            <line
              x1={PAD_LEFT}
              y1={round2(g.y)}
              x2={VIEW_WIDTH - PAD_RIGHT}
              y2={round2(g.y)}
              stroke="#e2e8f0"
              strokeWidth={1}
            />
            <text
              x={PAD_LEFT - 8}
              y={round2(g.y)}
              textAnchor="end"
              dy="0.35em"
              className="fill-slate-400 text-[10px] font-semibold"
            >
              {g.label}
            </text>
          </g>
        ))}
        <line
          x1={PAD_LEFT}
          y1={round2(baselineY)}
          x2={VIEW_WIDTH - PAD_RIGHT}
          y2={round2(baselineY)}
          stroke="#cbd5e1"
          strokeWidth={1.5}
        />
        {activeIdx !== null && (
          <line
            x1={round2(xFor(activeIdx))}
            y1={PAD_TOP}
            x2={round2(xFor(activeIdx))}
            y2={round2(baselineY)}
            stroke="#94a3b8"
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        )}
        {series.map((s) => {
          const points = buckets.map((_, idx) => ({ x: xFor(idx), y: yFor(valueFor(s.label, idx)) }));
          const line = smoothPath(points);
          const last = points[points.length - 1];
          const first = points[0];
          const area =
            line && last && first
              ? `${line} L ${round2(last.x)} ${round2(baselineY)} L ${round2(first.x)} ${round2(baselineY)} Z`
              : "";
          return (
            <g key={`series-${s.label}`}>
              {area && <path d={area} fill={s.color} fillOpacity={0.12} />}
              {line && (
                <path
                  d={line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {points.map((p, idx) => (
                <circle
                  key={`pt-${idx}`}
                  cx={round2(p.x)}
                  cy={round2(p.y)}
                  r={activeIdx === idx ? 5 : 3}
                  fill={s.color}
                  stroke={activeIdx === idx ? "#ffffff" : "none"}
                  strokeWidth={activeIdx === idx ? 2 : 0}
                />
              ))}
            </g>
          );
        })}
        {xLabels.map((idx) => (
          <text
            key={`x-${idx}`}
            x={round2(xFor(idx))}
            y={viewHeight - 8}
            textAnchor="middle"
            className="fill-slate-500 text-[10px] font-semibold"
          >
            {bucketText(buckets[idx]?.bucket ?? "")}
          </text>
        ))}
        {buckets.map((b, idx) => {
          const cx = xFor(idx);
          return (
            <rect
              key={`hit-${b.bucket}`}
              x={round2(Math.max(PAD_LEFT, cx - colWidth / 2))}
              y={PAD_TOP}
              width={round2(colWidth)}
              height={round2(plotH)}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>
    </div>
  );
}
