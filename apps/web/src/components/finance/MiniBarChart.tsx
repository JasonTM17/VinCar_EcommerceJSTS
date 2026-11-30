"use client";

import { compactVnd } from "./TrendChart";

/**
 * Small single-series bar chart (hand-rolled SVG) used on the seller finance card.
 * Native <title> tooltips only — no hover state, no dependencies.
 */

export type MiniBarDatum = {
  label: string;
  value: number;
};

export type MiniBarChartProps = {
  data: MiniBarDatum[];
  height?: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const VIEW_WIDTH = 480;
const PAD_LEFT = 8;
const PAD_RIGHT = 8;
const PAD_TOP = 10;
const PAD_BOTTOM = 24;
const MAX_X_LABELS = 8;
const BAR_COLOR = "#003F87";

/** Up to `MAX_X_LABELS` evenly spaced indexes, always including the first and last bar. */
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

export function MiniBarChart({ data, height = 150 }: MiniBarChartProps) {
  const bars = (Array.isArray(data) ? data : []).filter(
    (d) => d != null && typeof d.label === "string",
  );

  if (bars.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm font-semibold text-slate-500">
        Chưa có dữ liệu để hiển thị biểu đồ.
      </div>
    );
  }

  const values = bars.map((d) => (Number.isFinite(d.value) ? d.value : 0));
  const max = values.reduce((m, v) => (v > m ? v : m), 1);

  const viewHeight = Math.max(120, height);
  const plotW = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = viewHeight - PAD_TOP - PAD_BOTTOM;
  const slot = plotW / bars.length;
  const barW = Math.max(6, Math.min(56, slot * 0.6));
  const baseline = PAD_TOP + plotH;

  const xLabels = labelIndexesFor(bars.length);

  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
      className="h-auto w-full"
      role="img"
      aria-label="Biểu đồ cột doanh thu theo tháng"
      preserveAspectRatio="xMidYMid meet"
    >
      <line
        x1={PAD_LEFT}
        y1={baseline}
        x2={VIEW_WIDTH - PAD_RIGHT}
        y2={baseline}
        stroke="#cbd5e1"
        strokeWidth={1.5}
      />
      {bars.map((bar, i) => {
        const value = values[i];
        const barHeight = value <= 0 ? 0 : Math.max(2, (value / max) * plotH);
        const x = PAD_LEFT + slot * i + (slot - barW) / 2;
        const y = baseline - barHeight;
        return (
          <g key={`bar-${bar.label}-${i}`}>
            <title>{`${bar.label}: ${compactVnd(value)}`}</title>
            <rect
              x={round2(x)}
              y={round2(y)}
              width={round2(barW)}
              height={round2(barHeight)}
              rx={3}
              fill={BAR_COLOR}
            />
          </g>
        );
      })}
      {xLabels.map((idx) => (
        <text
          key={`x-${idx}`}
          x={round2(PAD_LEFT + slot * idx + slot / 2)}
          y={viewHeight - 6}
          textAnchor="middle"
          className="fill-slate-500 text-[10px] font-semibold"
        >
          {bars[idx]?.label ?? ""}
        </text>
      ))}
    </svg>
  );
}
