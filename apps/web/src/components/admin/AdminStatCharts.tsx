"use client";

import { useId, useState, type ReactNode } from "react";
import {
  CHART_COLORS,
  axisTicks,
  bucketLabel,
  chartColor,
  formatCompactNumber,
  formatPercentVi,
  formatViNumber,
  hasChartSignal,
  labelIndexesFor,
  niceDomain,
  safePercent,
  scaleLinear,
  seriesDomain,
  seriesHasSignal,
  smoothPath,
  stackSegments,
  sumChartNumbers,
  truncateLabel,
  type StatDatum,
  type StatSeries,
  type StatWaterfallStep,
} from "./AdminStatChartCore";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d1c2d]";

const VIEW_WIDTH = 720;
const ROUND2 = (value: number) => Math.round(value * 100) / 100;

function withAlpha(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function valueOrZero(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/* -------------------------------------------------------------------------- */
/* Shared states / primitives                                                 */
/* -------------------------------------------------------------------------- */

export function ChartEmpty({
  title = "Chưa có dữ liệu để hiển thị biểu đồ.",
  hint,
  height = 160,
}: {
  title?: string;
  hint?: string;
  height?: number;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#404752] bg-[#010f1f]/40 px-4 py-5 text-center text-[13px] font-medium text-[#8a919e]"
      style={{ minHeight: height }}
    >
      <span>{title}</span>
      {hint ? <span className="text-[11px] font-normal text-[#8a919e]">{hint}</span> : null}
    </div>
  );
}

export function ChartLoading({ label = "Đang tải biểu đồ…", height = 160 }: { label?: string; height?: number }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex items-center justify-center gap-2 rounded-xl border border-white/5 bg-[#010f1f]/40 px-4 text-xs text-[#8a919e]"
      style={{ minHeight: height }}
    >
      <span aria-hidden className="h-3 w-3 animate-pulse rounded-full bg-[#3b9dff]" />
      <span>{label}</span>
    </div>
  );
}

export function ChartError({
  title = "Không tải được biểu đồ.",
  message,
  onRetry,
  height = 160,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  height?: number;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#ffb4ab]/25 bg-[#ffb4ab]/[0.06] px-4 py-5 text-center"
      style={{ minHeight: height }}
    >
      <span className="text-[13px] font-semibold text-[#ffb4ab]">{title}</span>
      {message ? <span className="text-xs text-[#c0c7d4]">{message}</span> : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className={`min-h-11 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-[#d4e4fa] ${FOCUS}`}
        >
          Thử lại
        </button>
      ) : null}
    </div>
  );
}

export type ChartLegendItem = {
  label: string;
  color: string;
  value?: string;
};

export function ChartLegend({ items, className = "" }: { items: ChartLegendItem[]; className?: string }) {
  const safeItems = Array.isArray(items) ? items.filter((item) => item && typeof item.label === "string") : [];
  if (safeItems.length === 0) return null;
  return (
    <ul aria-label="Chú thích biểu đồ" className={`flex flex-wrap gap-x-4 gap-y-1.5 ${className}`}>
      {safeItems.map((item, index) => (
        <li
          key={`${item.label}-${index}`}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium leading-[14px] text-[#c0c7d4]"
        >
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: item.color, boxShadow: `0 0 10px ${item.color}55` }}
          />
          <span>{item.label}</span>
          {item.value ? <strong className="tabular-nums text-[#d4e4fa]">{item.value}</strong> : null}
        </li>
      ))}
    </ul>
  );
}

function SummaryTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={`${column}-${index}`} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) =>
                cellIndex === 0 ? (
                  <th key={cellIndex} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={cellIndex}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Sparkline({
  values,
  color = CHART_COLORS.blue,
  height = 36,
  width = 112,
  ariaLabel = "Xu hướng thu nhỏ",
  decorative = false,
  className,
}: {
  values?: Array<number | null | undefined>;
  color?: string;
  height?: number;
  width?: number;
  ariaLabel?: string;
  decorative?: boolean;
  className?: string;
}) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const clean = (Array.isArray(values) ? values : []).filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value),
  );
  if (clean.length < 2) {
    return decorative ? null : <span className="text-[11px] text-[#8a919e]">Chưa đủ dữ liệu xu hướng</span>;
  }
  const widthN = Math.max(24, width);
  const heightN = Math.max(16, height);
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min;
  const padX = 2;
  const padY = 4;
  const points = clean.map((value, index) => ({
    x: padX + ((widthN - padX * 2) * index) / (clean.length - 1),
    y:
      range === 0
        ? heightN / 2
        : heightN - padY - ((value - min) / range) * (heightN - padY * 2),
  }));
  const line = smoothPath(points);
  const first = points[0];
  const last = points[points.length - 1];
  const area = `${line} L ${ROUND2(last.x)} ${heightN} L ${ROUND2(first.x)} ${heightN} Z`;
  return (
    <svg
      className={className}
      width={widthN}
      height={heightN}
      viewBox={`0 0 ${widthN} ${heightN}`}
      fill="none"
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={
        decorative
          ? undefined
          : `${ariaLabel}: thấp nhất ${formatViNumber(min)}, cao nhất ${formatViNumber(max)}, gần nhất ${formatViNumber(clean[clean.length - 1])}`
      }
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
      <circle cx={ROUND2(last.x)} cy={ROUND2(last.y)} r="2.4" fill={color} />
    </svg>
  );
}

function DeltaPill({ deltaPct }: { deltaPct: number | null | undefined }) {
  const valid = typeof deltaPct === "number" && Number.isFinite(deltaPct);
  if (!valid) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[14px] text-[#8a919e] [background:rgba(138,145,158,0.1)] [border-color:rgba(138,145,158,0.25)]">
        —
      </span>
    );
  }
  const value = deltaPct ?? 0;
  const up = value >= 0;
  const color = up ? "#34d399" : "#ffb4ab";
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-[14px]"
      style={{ color, backgroundColor: withAlpha(color, 0.1), borderColor: withAlpha(color, 0.25) }}
    >
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      {up ? "+" : ""}
      {value.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
    </span>
  );
}

export type KpiCardProps = {
  title: string;
  value: string | number;
  deltaPct?: number | null;
  deltaHint?: ReactNode;
  meta?: ReactNode;
  sparklineValues?: Array<number | null | undefined>;
  sparkColor?: string;
  loading?: boolean;
};

/** Dark-glass admin KPI card matching the Stitch cockpit anatomy. */
export function KpiCard({
  title,
  value,
  deltaPct,
  deltaHint,
  meta,
  sparklineValues,
  sparkColor = CHART_COLORS.blue,
  loading = false,
}: KpiCardProps) {
  if (loading) {
    return (
      <div
        className="admin-glass-card rounded-xl p-5"
        aria-busy="true"
        role="status"
        aria-label={`Đang tải ${title || "chỉ số"}`}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="h-3 w-28 animate-pulse rounded-full bg-white/10" />
          <span className="h-5 w-14 animate-pulse rounded-full bg-white/10" />
        </div>
        <div className="mt-4 h-9 w-36 animate-pulse rounded-lg bg-white/10" />
      </div>
    );
  }
  const hasSpark =
    Array.isArray(sparklineValues) &&
    sparklineValues.filter((entry) => typeof entry === "number" && Number.isFinite(entry)).length >= 2;
  return (
    <div className="admin-glass-card rounded-xl p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[12px] font-medium leading-4 tracking-[0.02em] text-[#c0c7d4]">{title}</span>
        {deltaPct !== undefined ? (
          <DeltaPill deltaPct={deltaPct} />
        ) : meta ? (
          <span className="min-w-0 max-w-[55%] break-words text-right text-[11px] font-medium leading-[14px] text-[#c0c7d4]">
            {meta}
          </span>
        ) : null}
      </div>
      <div className="mt-3 min-h-10">
        <div className="admin-kpi-value">{value}</div>
      </div>
      {deltaHint || hasSpark ? (
        <div className="mt-1 flex items-end justify-between gap-2">
          {deltaHint ? (
            <div className="min-w-0 text-[11px] leading-[14px] text-[#8a919e]">{deltaHint}</div>
          ) : (
            <span />
          )}
          {hasSpark ? (
            <Sparkline decorative values={sparklineValues} color={sparkColor} height={32} width={80} className="shrink-0" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Trend / area line chart                                                    */
/* -------------------------------------------------------------------------- */

export type TrendLineChartProps = {
  title?: string;
  ariaLabel?: string;
  buckets: string[];
  series: StatSeries[];
  height?: number;
  formatValue?: (value: number) => string;
  formatAxis?: (value: number) => string;
  formatBucket?: (bucket: string) => string;
  partialFlags?: boolean[];
  area?: boolean;
  showPoints?: boolean;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

export function TrendLineChart({
  title = "Biểu đồ xu hướng",
  ariaLabel,
  buckets,
  series,
  height = 260,
  formatValue = (value) => formatViNumber(value),
  formatAxis = formatCompactNumber,
  formatBucket = bucketLabel,
  partialFlags,
  area = true,
  showPoints,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị biểu đồ.",
  emptyHint,
}: TrendLineChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={height} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={height} />;

  const safeBuckets = Array.isArray(buckets) ? buckets : [];
  const safeSeries = (Array.isArray(series) ? series : []).filter(
    (entry) => entry != null && typeof entry.label === "string",
  );
  if (safeBuckets.length === 0 || safeSeries.length === 0 || !seriesHasSignal(safeSeries)) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;
  }

  const viewHeight = Math.max(190, height);
  const padLeft = 66;
  const padRight = 28;
  const padTop = 16;
  const padBottom = 30;
  const plotW = VIEW_WIDTH - padLeft - padRight;
  const plotH = viewHeight - padTop - padBottom;
  const domain = seriesDomain(safeSeries);
  const yFor = (value: number) => padTop + scaleLinear(value, domain.min, domain.max, plotH, 0);
  const xFor = (index: number) =>
    padLeft + (safeBuckets.length <= 1 ? plotW / 2 : (plotW * index) / (safeBuckets.length - 1));
  const baselineY = yFor(0);
  const ticks = axisTicks(domain.min, domain.max, 4);
  const xLabelIndexes = labelIndexesFor(safeBuckets.length, 8);
  const colWidth = plotW / Math.max(1, safeBuckets.length);
  const valueAt = (entry: StatSeries, index: number) => valueOrZero(entry.values?.[index]);
  const activeIdx = hoverIdx !== null && hoverIdx < safeBuckets.length ? hoverIdx : null;
  const hasPartial = Array.isArray(partialFlags) && partialFlags.some(Boolean);
  const drawAllPoints = showPoints ?? safeBuckets.length <= 31;
  const legendItems = safeSeries.map((entry) => ({
    label: entry.label,
    color: entry.color || CHART_COLORS.blue,
    value: safeSeries.length <= 4 ? formatValue(sumChartNumbers(entry.values ?? [])) : undefined,
  }));

  return (
    <div className="relative w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ChartLegend items={legendItems} />
        {activeIdx !== null ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/10 bg-[#010f1f]/90 px-3 py-1.5 text-[11px] text-[#d4e4fa] shadow-lg shadow-black/20">
            <span className="font-semibold text-[#8a919e]">
              {formatBucket(safeBuckets[activeIdx] ?? "")}
              {partialFlags?.[activeIdx] ? " (một phần)" : ""}:
            </span>
            {safeSeries.map((entry) => (
              <span key={entry.label} className="inline-flex items-center gap-1">
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color || CHART_COLORS.blue }}
                />
                <span className="text-[#8a919e]">{entry.label}:</span>
                <strong className="tabular-nums">{formatValue(valueAt(entry, activeIdx))}</strong>
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`${ariaLabel ?? title}: ${safeSeries.map((entry) => entry.label).join(", ")} theo kỳ`}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {ticks.map((tick, index) => (
          <g key={`grid-${index}`}>
            <line
              x1={padLeft}
              y1={ROUND2(yFor(tick))}
              x2={VIEW_WIDTH - padRight}
              y2={ROUND2(yFor(tick))}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={ROUND2(yFor(tick))}
              textAnchor="end"
              dy="0.35em"
              fill="#8a919e"
              fontSize="10"
              fontWeight="600"
            >
              {formatAxis(tick)}
            </text>
          </g>
        ))}
        <line
          x1={padLeft}
          y1={ROUND2(baselineY)}
          x2={VIEW_WIDTH - padRight}
          y2={ROUND2(baselineY)}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1.2}
        />
        {activeIdx !== null ? (
          <line
            x1={ROUND2(xFor(activeIdx))}
            y1={padTop}
            x2={ROUND2(xFor(activeIdx))}
            y2={ROUND2(baselineY)}
            stroke="#8a919e"
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        ) : null}
        {safeSeries.map((entry) => {
          const color = entry.color || CHART_COLORS.blue;
          const points = safeBuckets.map((_, index) => ({
            x: xFor(index),
            y: yFor(valueAt(entry, index)),
          }));
          const line = smoothPath(points);
          const first = points[0];
          const last = points[points.length - 1];
          const areaPath =
            area && line && first && last
              ? `${line} L ${ROUND2(last.x)} ${ROUND2(baselineY)} L ${ROUND2(first.x)} ${ROUND2(baselineY)} Z`
              : "";
          return (
            <g key={`series-${entry.label}`}>
              {areaPath ? <path d={areaPath} fill={color} fillOpacity={safeSeries.length === 1 ? 0.16 : 0.08} /> : null}
              {line ? (
                <path
                  d={line}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {points.map((point, index) => {
                const active = activeIdx === index;
                if (!drawAllPoints && !active) return null;
                return (
                  <circle
                    key={`pt-${index}`}
                    cx={ROUND2(point.x)}
                    cy={ROUND2(point.y)}
                    r={active ? 5 : 3}
                    fill={active ? color : "#051424"}
                    stroke={color}
                    strokeWidth={active ? 2.5 : 1.8}
                  />
                );
              })}
            </g>
          );
        })}
        {xLabelIndexes.map((index) => (
          <text
            key={`x-${index}`}
            x={ROUND2(xFor(index))}
            y={viewHeight - 8}
            textAnchor="middle"
            fill="#8a919e"
            fontSize="10"
            fontWeight="600"
          >
            {formatBucket(safeBuckets[index] ?? "")}
            {partialFlags?.[index] ? "*" : ""}
          </text>
        ))}
        {safeBuckets.map((bucket, index) => {
          const center = xFor(index);
          return (
            <rect
              key={`hit-${bucket}-${index}`}
              x={ROUND2(Math.max(padLeft, center - colWidth / 2))}
              y={padTop}
              width={ROUND2(Math.min(colWidth, VIEW_WIDTH - padRight - Math.max(padLeft, center - colWidth / 2)))}
              height={ROUND2(plotH)}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(index)}
            />
          );
        })}
      </svg>
      {hasPartial ? (
        <p className="mt-1 text-[11px] text-[#8a919e]">* Kỳ lọc chỉ phủ một phần tháng.</p>
      ) : null}
      <SummaryTable
        caption={`${title} — bảng số liệu`}
        columns={["Kỳ", ...safeSeries.map((entry) => entry.label)]}
        rows={safeBuckets.map((bucket, index) => [
          `${formatBucket(bucket)}${partialFlags?.[index] ? " (một phần)" : ""}`,
          ...safeSeries.map((entry) => formatValue(valueAt(entry, index))),
        ])}
      />
    </div>
  );
}

export type AreaChartProps = Omit<TrendLineChartProps, "buckets" | "series"> & {
  data: Array<{ label: string; value: number; color?: string }>;
  color?: string;
  seriesLabel?: string;
};

export function AreaChart({ data, color, seriesLabel = "Giá trị", ...rest }: AreaChartProps) {
  const list = Array.isArray(data) ? data : [];
  const buckets = list.map((item) => item?.label ?? "");
  const series: StatSeries[] = [
    {
      label: seriesLabel,
      color: color ?? list.find((item) => item?.color)?.color ?? CHART_COLORS.blue,
      values: list.map((item) => (typeof item?.value === "number" && Number.isFinite(item.value) ? item.value : 0)),
    },
  ];
  return <TrendLineChart {...rest} buckets={buckets} series={series} />;
}

/* -------------------------------------------------------------------------- */
/* Grouped & stacked bars                                                     */
/* -------------------------------------------------------------------------- */

export type BarChartProps = {
  title?: string;
  ariaLabel?: string;
  buckets: string[];
  series: StatSeries[];
  height?: number;
  formatValue?: (value: number) => string;
  formatAxis?: (value: number) => string;
  formatBucket?: (bucket: string) => string;
  partialFlags?: boolean[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

function BarTooltip({
  bucket,
  formatBucket,
  series,
  index,
  formatValue,
}: {
  bucket: string;
  formatBucket: (bucket: string) => string;
  series: StatSeries[];
  index: number;
  formatValue: (value: number) => string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/10 bg-[#010f1f]/90 px-3 py-1.5 text-[11px] text-[#d4e4fa] shadow-lg shadow-black/20">
      <span className="font-semibold text-[#8a919e]">{formatBucket(bucket)}:</span>
      {series.map((entry) => (
        <span key={entry.label} className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: entry.color || CHART_COLORS.blue }}
          />
          <span className="text-[#8a919e]">{entry.label}:</span>
          <strong className="tabular-nums">{formatValue(valueOrZero(entry.values?.[index]))}</strong>
        </span>
      ))}
    </div>
  );
}

export function GroupedBarChart({
  title = "Biểu đồ cột so sánh",
  ariaLabel,
  buckets,
  series,
  height = 240,
  formatValue = (value) => formatViNumber(value),
  formatAxis = formatCompactNumber,
  formatBucket = bucketLabel,
  partialFlags,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị biểu đồ.",
  emptyHint,
}: BarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={height} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={height} />;

  const safeBuckets = Array.isArray(buckets) ? buckets : [];
  const safeSeries = (Array.isArray(series) ? series : []).filter(
    (entry) => entry != null && typeof entry.label === "string",
  );
  if (safeBuckets.length === 0 || safeSeries.length === 0 || !seriesHasSignal(safeSeries)) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;
  }

  const viewHeight = Math.max(190, height);
  const padLeft = 66;
  const padRight = 24;
  const padTop = 16;
  const padBottom = 34;
  const plotW = VIEW_WIDTH - padLeft - padRight;
  const plotH = viewHeight - padTop - padBottom;
  const domain = seriesDomain(safeSeries);
  const yFor = (value: number) => padTop + scaleLinear(value, domain.min, domain.max, plotH, 0);
  const zeroY = yFor(0);
  const ticks = axisTicks(domain.min, domain.max, 4);
  const colWidth = plotW / safeBuckets.length;
  const groupWidth = Math.min(colWidth * 0.72, colWidth - 4);
  const gap = safeSeries.length > 1 ? (colWidth < 16 ? 1 : 2) : 0;
  const barWidth = Math.max(0.8, (groupWidth - gap * (safeSeries.length - 1)) / safeSeries.length);
  const xLabels = labelIndexesFor(safeBuckets.length, 8);
  const activeIdx = hoverIdx !== null && hoverIdx < safeBuckets.length ? hoverIdx : null;
  const legendItems = safeSeries.map((entry) => ({
    label: entry.label,
    color: entry.color || CHART_COLORS.blue,
    value: safeSeries.length <= 4 ? formatValue(sumChartNumbers(entry.values ?? [])) : undefined,
  }));

  return (
    <div className="relative w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ChartLegend items={legendItems} />
        {activeIdx !== null && safeBuckets[activeIdx] !== undefined ? (
          <BarTooltip
            bucket={safeBuckets[activeIdx]}
            formatBucket={formatBucket}
            series={safeSeries}
            index={activeIdx}
            formatValue={formatValue}
          />
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`${ariaLabel ?? title}: ${safeSeries.map((entry) => entry.label).join(", ")} theo kỳ`}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {ticks.map((tick, index) => (
          <g key={`grid-${index}`}>
            <line
              x1={padLeft}
              y1={ROUND2(yFor(tick))}
              x2={VIEW_WIDTH - padRight}
              y2={ROUND2(yFor(tick))}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={ROUND2(yFor(tick))}
              textAnchor="end"
              dy="0.35em"
              fill="#8a919e"
              fontSize="10"
              fontWeight="600"
            >
              {formatAxis(tick)}
            </text>
          </g>
        ))}
        <line
          x1={padLeft}
          y1={ROUND2(zeroY)}
          x2={VIEW_WIDTH - padRight}
          y2={ROUND2(zeroY)}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1.2}
        />
        {safeBuckets.map((_, bucketIndex) => {
          const groupLeft = padLeft + colWidth * bucketIndex + (colWidth - groupWidth) / 2;
          return (
            <g key={`bars-${bucketIndex}`}>
              {safeSeries.map((entry, seriesIndex) => {
                const value = valueOrZero(entry.values?.[bucketIndex]);
                if (value === 0) return null;
                const x = groupLeft + seriesIndex * (barWidth + gap);
                const yValue = yFor(value);
                const top = Math.min(yValue, zeroY);
                const barHeight = Math.max(1, Math.abs(zeroY - yValue));
                return (
                  <rect
                    key={`bar-${entry.label}-${bucketIndex}`}
                    x={ROUND2(x)}
                    y={ROUND2(top)}
                    width={ROUND2(barWidth)}
                    height={ROUND2(barHeight)}
                    rx={Math.min(3, barWidth / 2)}
                    fill={entry.color || CHART_COLORS.blue}
                    className="transition-opacity hover:opacity-80"
                  >
                    <title>{`${entry.label} · ${formatBucket(safeBuckets[bucketIndex] ?? "")}: ${formatValue(value)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
        {xLabels.map((index) => (
          <text
            key={`x-${index}`}
            x={ROUND2(padLeft + colWidth * index + colWidth / 2)}
            y={viewHeight - 8}
            textAnchor="middle"
            fill="#8a919e"
            fontSize="10"
            fontWeight="600"
          >
            {formatBucket(safeBuckets[index] ?? "")}
            {partialFlags?.[index] ? "*" : ""}
          </text>
        ))}
        {safeBuckets.map((bucket, index) => (
          <rect
            key={`hit-${bucket}-${index}`}
            x={ROUND2(padLeft + colWidth * index)}
            y={padTop}
            width={ROUND2(colWidth)}
            height={ROUND2(plotH)}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(index)}
          />
        ))}
      </svg>
      {partialFlags?.some(Boolean) ? (
        <p className="mt-1 text-[11px] text-[#8a919e]">* Kỳ lọc chỉ phủ một phần tháng.</p>
      ) : null}
      <SummaryTable
        caption={`${title} — bảng số liệu`}
        columns={["Kỳ", ...safeSeries.map((entry) => entry.label)]}
        rows={safeBuckets.map((bucket, index) => [
          `${formatBucket(bucket)}${partialFlags?.[index] ? " (một phần)" : ""}`,
          ...safeSeries.map((entry) => formatValue(valueOrZero(entry.values?.[index]))),
        ])}
      />
    </div>
  );
}

export function StackedBarChart({
  title = "Biểu đồ cột chồng",
  ariaLabel,
  buckets,
  series,
  height = 250,
  formatValue = (value) => formatViNumber(value),
  formatAxis = formatCompactNumber,
  formatBucket = bucketLabel,
  partialFlags,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị biểu đồ.",
  emptyHint,
}: BarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={height} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={height} />;

  const safeBuckets = Array.isArray(buckets) ? buckets : [];
  const safeSeries = (Array.isArray(series) ? series : []).filter(
    (entry) => entry != null && typeof entry.label === "string",
  );
  if (safeBuckets.length === 0 || safeSeries.length === 0 || !seriesHasSignal(safeSeries)) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;
  }

  const totals = safeBuckets.map((_, bucketIndex) =>
    stackSegments(safeSeries, bucketIndex).reduce((sum, segment) => sum + segment.value, 0),
  );
  const maxTotal = Math.max(...totals, 0);
  if (maxTotal <= 0) return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;

  const viewHeight = Math.max(200, height);
  const padLeft = 66;
  const padRight = 24;
  const padTop = 16;
  const padBottom = 34;
  const plotW = VIEW_WIDTH - padLeft - padRight;
  const plotH = viewHeight - padTop - padBottom;
  const domain = niceDomain(0, maxTotal);
  const yFor = (value: number) => padTop + scaleLinear(value, 0, domain.max, plotH, 0);
  const ticks = axisTicks(0, domain.max, 4);
  const colWidth = plotW / safeBuckets.length;
  const barWidth = Math.max(4, Math.min(colWidth * 0.7, colWidth - 4));
  const xLabels = labelIndexesFor(safeBuckets.length, 8);
  const activeIdx = hoverIdx !== null && hoverIdx < safeBuckets.length ? hoverIdx : null;
  const legendItems = safeSeries.map((entry) => ({
    label: entry.label,
    color: entry.color || CHART_COLORS.blue,
    value: safeSeries.length <= 6 ? formatValue(sumChartNumbers(entry.values ?? [])) : undefined,
  }));

  return (
    <div className="relative w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ChartLegend items={legendItems} />
        {activeIdx !== null && safeBuckets[activeIdx] !== undefined ? (
          <BarTooltip
            bucket={safeBuckets[activeIdx]}
            formatBucket={formatBucket}
            series={safeSeries}
            index={activeIdx}
            formatValue={formatValue}
          />
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`${ariaLabel ?? title}: ${safeSeries.map((entry) => entry.label).join(", ")} theo kỳ`}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {ticks.map((tick, index) => (
          <g key={`grid-${index}`}>
            <line
              x1={padLeft}
              y1={ROUND2(yFor(tick))}
              x2={VIEW_WIDTH - padRight}
              y2={ROUND2(yFor(tick))}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={ROUND2(yFor(tick))}
              textAnchor="end"
              dy="0.35em"
              fill="#8a919e"
              fontSize="10"
              fontWeight="600"
            >
              {formatAxis(tick)}
            </text>
          </g>
        ))}
        <line
          x1={padLeft}
          y1={ROUND2(yFor(0))}
          x2={VIEW_WIDTH - padRight}
          y2={ROUND2(yFor(0))}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1.2}
        />
        {safeBuckets.map((_, bucketIndex) => {
          const segments = stackSegments(safeSeries, bucketIndex);
          const x = padLeft + colWidth * bucketIndex + (colWidth - barWidth) / 2;
          return (
            <g key={`stack-${bucketIndex}`}>
              {segments.map((segment) => {
                if (segment.value <= 0) return null;
                const yTop = yFor(segment.end);
                const yBottom = yFor(segment.start);
                return (
                  <rect
                    key={`segment-${segment.series.label}-${bucketIndex}`}
                    x={ROUND2(x)}
                    y={ROUND2(yTop)}
                    width={ROUND2(barWidth)}
                    height={ROUND2(Math.max(1, yBottom - yTop))}
                    rx={1.5}
                    fill={segment.series.color || CHART_COLORS.blue}
                    className="transition-opacity hover:opacity-80"
                  >
                    <title>{`${segment.series.label} · ${formatBucket(safeBuckets[bucketIndex] ?? "")}: ${formatValue(segment.value)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
        {xLabels.map((index) => (
          <text
            key={`x-${index}`}
            x={ROUND2(padLeft + colWidth * index + colWidth / 2)}
            y={viewHeight - 8}
            textAnchor="middle"
            fill="#8a919e"
            fontSize="10"
            fontWeight="600"
          >
            {formatBucket(safeBuckets[index] ?? "")}
            {partialFlags?.[index] ? "*" : ""}
          </text>
        ))}
        {safeBuckets.map((bucket, index) => (
          <rect
            key={`hit-${bucket}-${index}`}
            x={ROUND2(padLeft + colWidth * index)}
            y={padTop}
            width={ROUND2(colWidth)}
            height={ROUND2(plotH)}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(index)}
          />
        ))}
      </svg>
      {partialFlags?.some(Boolean) ? (
        <p className="mt-1 text-[11px] text-[#8a919e]">* Kỳ lọc chỉ phủ một phần tháng.</p>
      ) : null}
      <SummaryTable
        caption={`${title} — bảng số liệu`}
        columns={["Kỳ", ...safeSeries.map((entry) => entry.label), "Tổng"]}
        rows={safeBuckets.map((bucket, index) => [
          `${formatBucket(bucket)}${partialFlags?.[index] ? " (một phần)" : ""}`,
          ...safeSeries.map((entry) => formatValue(valueOrZero(entry.values?.[index]))),
          formatValue(totals[index] ?? 0),
        ])}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Donut                                                                      */
/* -------------------------------------------------------------------------- */

export type DonutChartProps = {
  title?: string;
  ariaLabel?: string;
  data: StatDatum[];
  formatValue?: (value: number) => string;
  centerLabel?: string;
  totalFormatted?: string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

export function DonutChart({
  title = "Biểu đồ cơ cấu",
  ariaLabel,
  data,
  formatValue = (value) => formatViNumber(value),
  centerLabel = "Tổng",
  totalFormatted,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị biểu đồ.",
  emptyHint,
}: DonutChartProps) {
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={180} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={180} />;

  const items = (Array.isArray(data) ? data : [])
    .filter((item) => item != null && typeof item.label === "string")
    .map((item, index) => ({
      label: item.label,
      value: typeof item.value === "number" && Number.isFinite(item.value) && item.value > 0 ? item.value : 0,
      color: item.color ?? chartColor(index),
      formatted: item.formatted,
    }))
    .filter((item) => item.value > 0);
  if (items.length === 0 || !hasChartSignal(items.map((item) => item.value))) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={180} />;
  }
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const display = (item: { value: number; formatted?: string }) => item.formatted ?? formatValue(item.value);
  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = items.map((item) => {
    const fraction = total > 0 ? item.value / total : 0;
    const length = fraction * circumference;
    const segment = { ...item, fraction, length, offset };
    offset += length;
    return segment;
  });
  const summary = items
    .map((item) => `${item.label} ${display(item)} (${formatPercentVi(safePercent(item.value, total))})`)
    .join("; ");

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg
        viewBox="0 0 180 180"
        className="h-40 w-40 shrink-0"
        role="img"
        aria-label={`${ariaLabel ?? title}: ${summary}`}
      >
        <circle cx="90" cy="90" r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={strokeWidth} />
        {segments.map((segment) => (
          <circle
            key={segment.label}
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke={segment.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${Math.max(0.5, segment.length - (segments.length > 1 ? 1.5 : 0))} ${circumference}`}
            strokeDashoffset={-segment.offset}
            transform="rotate(-90 90 90)"
          >
            <title>{`${segment.label}: ${display(segment)} (${formatPercentVi(segment.fraction * 100)})`}</title>
          </circle>
        ))}
        <text x="90" y="84" textAnchor="middle" fill="#8a919e" fontSize="10" fontWeight="600">
          {centerLabel}
        </text>
        <text x="90" y="104" textAnchor="middle" fill="#d4e4fa" fontSize="12" fontWeight="700">
          {totalFormatted ?? display({ value: total, formatted: undefined })}
        </text>
      </svg>
      <ul aria-label={`${title} — chú thích`} className="min-w-0 flex-1 space-y-2">
        {segments.map((segment) => (
          <li key={segment.label} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="inline-flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: segment.color }}
              />
              <span className="truncate font-medium text-[#c0c7d4]" title={segment.label}>
                {segment.label}
              </span>
            </span>
            <span className="shrink-0 tabular-nums font-semibold text-[#d4e4fa]">
              {display(segment)}
              <span className="ml-1 text-[11px] font-normal text-[#8a919e]">
                · {formatPercentVi(segment.fraction * 100)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <SummaryTable
        caption={`${title} — bảng số liệu`}
        columns={["Hạng mục", "Giá trị", "Tỷ trọng"]}
        rows={segments.map((segment) => [
          segment.label,
          display(segment),
          formatPercentVi(segment.fraction * 100),
        ])}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Ranking bars                                                               */
/* -------------------------------------------------------------------------- */

export type RankingBarItem = {
  label: string;
  value: number;
  formatted?: string;
  secondary?: string;
  color?: string;
};

export type RankingBarProps = {
  title?: string;
  ariaLabel?: string;
  items: RankingBarItem[];
  formatValue?: (value: number) => string;
  maxItems?: number;
  showShare?: boolean;
  /** Denominator for share labels when the ranking is a top slice (defaults to the sum of listed items). */
  shareTotal?: number;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

export function RankingBar({
  title = "Bảng xếp hạng",
  ariaLabel,
  items,
  formatValue = (value) => formatViNumber(value),
  maxItems,
  showShare = false,
  shareTotal,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để xếp hạng.",
  emptyHint,
}: RankingBarProps) {
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={140} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={140} />;

  const all = (Array.isArray(items) ? items : []).filter(
    (item) => item != null && typeof item.label === "string",
  );
  const trimmed =
    typeof maxItems === "number" && maxItems > 0 ? all.slice(0, Math.max(1, Math.trunc(maxItems))) : all;
  const numericValues = trimmed.map((item) => valueOrZero(item.value));
  if (trimmed.length === 0 || !hasChartSignal(numericValues)) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={140} />;
  }
  const maxValue = Math.max(1, ...numericValues.map((value) => Math.abs(value)));
  const listedTotal = numericValues.reduce((sum, value) => sum + Math.max(0, value), 0);
  const total =
    typeof shareTotal === "number" && Number.isFinite(shareTotal) && shareTotal > 0 ? shareTotal : listedTotal;

  return (
    <div className="space-y-2.5">
      <ol aria-label={ariaLabel ?? title} className="space-y-2.5">
        {trimmed.map((item, index) => {
          const value = valueOrZero(item.value);
          const width = Math.max(value !== 0 ? 2 : 0, (Math.max(0, value) / maxValue) * 100);
          const share = showShare && total > 0 ? safePercent(Math.max(0, value), total, 1) : null;
          return (
            <li key={`${item.label}-${index}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-[#c0c7d4]" title={item.label}>
                  {item.label}
                </span>
                <span className="shrink-0 tabular-nums font-semibold text-[#d4e4fa]">
                  {item.formatted ?? formatValue(value)}
                  {share !== null ? (
                    <span className="ml-1 text-[11px] font-normal text-[#8a919e]">
                      · {formatPercentVi(share, 1)}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.max(0, width))}%`,
                    backgroundColor: item.color ?? chartColor(index),
                  }}
                />
              </div>
              {item.secondary ? <p className="text-[11px] text-[#8a919e]">{item.secondary}</p> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Heatmap                                                                    */
/* -------------------------------------------------------------------------- */

export type HeatmapProps = {
  title?: string;
  ariaLabel?: string;
  rows: string[];
  columns: string[];
  values: Array<Array<number | null | undefined>>;
  formatValue?: (value: number) => string;
  color?: string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

export function Heatmap({
  title = "Bản đồ nhiệt",
  ariaLabel,
  rows,
  columns,
  values,
  formatValue = (value) => formatViNumber(value),
  color = CHART_COLORS.blue,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị bản đồ nhiệt.",
  emptyHint,
}: HeatmapProps) {
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={180} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={180} />;

  const safeRows = Array.isArray(rows) ? rows : [];
  const safeColumns = Array.isArray(columns) ? columns : [];
  const flat = (Array.isArray(values) ? values : [])
    .flatMap((row) => (Array.isArray(row) ? row : []))
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (safeRows.length === 0 || safeColumns.length === 0 || !hasChartSignal(flat)) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={180} />;
  }
  const max = Math.max(1, ...flat.map((value) => Math.max(0, value)));

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table
          className="w-full min-w-[360px] border-separate border-spacing-1 text-center text-[11px]"
          aria-label={ariaLabel ?? title}
        >
          <caption className="sr-only">{`${title} — bảng số liệu`}</caption>
          <thead>
            <tr>
              <th scope="col" className="px-2 py-1 text-left font-medium text-[#8a919e]">
                <span className="sr-only">Nhóm</span>
              </th>
              {safeColumns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="px-1 py-1 font-medium text-[#8a919e]"
                  title={column}
                >
                  {truncateLabel(column, 8)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {safeRows.map((row, rowIndex) => (
              <tr key={row}>
                <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium text-[#c0c7d4]">
                  {row}
                </th>
                {safeColumns.map((column, columnIndex) => {
                  const raw = values?.[rowIndex]?.[columnIndex];
                  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
                  const ratio = value !== null && max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
                  const cellBg =
                    value === null
                      ? "rgba(255,255,255,0.03)"
                      : value > 0
                        ? withAlpha(color, 0.1 + ratio * 0.65)
                        : "rgba(255,255,255,0.04)";
                  const textColor = ratio > 0.45 ? "#051424" : "#d4e4fa";
                  const display = value === null ? "—" : formatValue(value);
                  return (
                    <td
                      key={`${row}-${column}`}
                      className="rounded-md px-1.5 py-1.5 font-semibold tabular-nums"
                      style={{ backgroundColor: cellBg, color: textColor }}
                      title={`${row} · ${column}: ${display}`}
                    >
                      {display}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {emptyHint ? <p className="text-[11px] text-[#8a919e]">{emptyHint}</p> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Waterfall                                                                  */
/* -------------------------------------------------------------------------- */

export type WaterfallChartProps = {
  title?: string;
  ariaLabel?: string;
  steps: StatWaterfallStep[];
  height?: number;
  formatValue?: (value: number) => string;
  formatAxis?: (value: number) => string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
};

export function WaterfallChart({
  title = "Biểu đồ thác nước",
  ariaLabel,
  steps,
  height = 240,
  formatValue = (value) => formatViNumber(value),
  formatAxis = formatCompactNumber,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Chưa có dữ liệu để hiển thị biểu đồ.",
  emptyHint,
}: WaterfallChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (loading) return <ChartLoading label={`Đang tải ${title.toLowerCase()}…`} height={height} />;
  if (error) return <ChartError message={error} onRetry={onRetry} height={height} />;

  const safeSteps = (Array.isArray(steps) ? steps : []).filter(
    (step) => step != null && typeof step.label === "string" && Number.isFinite(step.value),
  );
  if (safeSteps.length === 0 || !hasChartSignal(safeSteps.map((step) => step.value))) {
    return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;
  }

  let running = 0;
  const bars = safeSteps.map((step) => {
    const isTotal = step.kind === "total";
    let from: number;
    let to: number;
    if (isTotal) {
      from = 0;
      to = step.value;
      running = step.value;
    } else {
      from = running;
      running += step.value;
      to = running;
    }
    return {
      step,
      isTotal,
      from,
      to,
      low: Math.min(from, to),
      high: Math.max(from, to),
      after: isTotal ? step.value : running,
    };
  });
  const allLevels = bars.flatMap((bar) => [bar.low, bar.high, 0]);
  const domain = niceDomain(Math.min(...allLevels), Math.max(...allLevels));
  if (domain.max === domain.min) return <ChartEmpty title={emptyTitle} hint={emptyHint} height={height} />;

  const viewHeight = Math.max(200, height);
  const padLeft = 66;
  const padRight = 24;
  const padTop = 16;
  const padBottom = 34;
  const plotW = VIEW_WIDTH - padLeft - padRight;
  const plotH = viewHeight - padTop - padBottom;
  const yFor = (value: number) => padTop + scaleLinear(value, domain.min, domain.max, plotH, 0);
  const ticks = axisTicks(domain.min, domain.max, 4);
  const colWidth = plotW / bars.length;
  const barWidth = Math.max(12, Math.min(colWidth * 0.52, colWidth - 16));
  const activeIdx = hoverIdx !== null && hoverIdx < bars.length ? hoverIdx : null;
  const displayValue = (bar: (typeof bars)[number]) =>
    bar.step.formatted ?? formatValue(bar.step.value);

  return (
    <div className="relative w-full">
      {activeIdx !== null ? (
        <div className="mb-2 flex justify-end">
          <span className="rounded-lg border border-white/10 bg-[#010f1f]/90 px-3 py-1.5 text-[11px] text-[#d4e4fa]">
            <span className="text-[#8a919e]">{bars[activeIdx].step.label}:</span>{" "}
            <strong className="tabular-nums">{displayValue(bars[activeIdx])}</strong>
            <span className="ml-2 text-[#8a919e]">
              Lũy kế: <strong className="tabular-nums text-[#d4e4fa]">{formatValue(bars[activeIdx].after)}</strong>
            </span>
          </span>
        </div>
      ) : null}
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`${ariaLabel ?? title}: ${bars.map((bar) => `${bar.step.label} ${displayValue(bar)}`).join(", ")}`}
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {ticks.map((tick, index) => (
          <g key={`grid-${index}`}>
            <line
              x1={padLeft}
              y1={ROUND2(yFor(tick))}
              x2={VIEW_WIDTH - padRight}
              y2={ROUND2(yFor(tick))}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={ROUND2(yFor(tick))}
              textAnchor="end"
              dy="0.35em"
              fill="#8a919e"
              fontSize="10"
              fontWeight="600"
            >
              {formatAxis(tick)}
            </text>
          </g>
        ))}
        <line
          x1={padLeft}
          y1={ROUND2(yFor(0))}
          x2={VIEW_WIDTH - padRight}
          y2={ROUND2(yFor(0))}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1.2}
        />
        {bars.map((bar, index) => {
          const center = padLeft + colWidth * index + colWidth / 2;
          const x = center - barWidth / 2;
          const yTop = yFor(bar.high);
          const yBottom = yFor(bar.low);
          const positive = bar.step.value >= 0;
          const fill = bar.isTotal
            ? positive
              ? CHART_COLORS.cyan
              : CHART_COLORS.rose
            : positive
              ? CHART_COLORS.blue
              : CHART_COLORS.rose;
          const previous = index > 0 ? bars[index - 1] : null;
          const previousCenter = padLeft + colWidth * (index - 1) + colWidth / 2;
          return (
            <g key={`step-${bar.step.label}-${index}`}>
              {previous ? (
                <line
                  x1={ROUND2(previousCenter + barWidth / 2)}
                  y1={ROUND2(yFor(previous.after))}
                  x2={ROUND2(center - barWidth / 2)}
                  y2={ROUND2(yFor(previous.after))}
                  stroke="rgba(138,145,158,0.55)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
              ) : null}
              <rect
                x={ROUND2(x)}
                y={ROUND2(yTop)}
                width={ROUND2(barWidth)}
                height={ROUND2(Math.max(1.5, yBottom - yTop))}
                rx={3}
                fill={fill}
                className="transition-opacity hover:opacity-80"
                onMouseEnter={() => setHoverIdx(index)}
              >
                <title>{`${bar.step.label}: ${displayValue(bar)} (lũy kế ${formatValue(bar.after)})`}</title>
              </rect>
              <text
                x={ROUND2(center)}
                y={viewHeight - 8}
                textAnchor="middle"
                fill="#8a919e"
                fontSize="10"
                fontWeight="600"
              >
                {truncateLabel(bar.step.label, 13)}
              </text>
            </g>
          );
        })}
      </svg>
      <SummaryTable
        caption={`${title} — bảng số liệu`}
        columns={["Bước", "Giá trị", "Lũy kế"]}
        rows={bars.map((bar) => [bar.step.label, displayValue(bar), formatValue(bar.after)])}
      />
    </div>
  );
}

/* Components are exported above; pure helpers live in AdminStatChartCore.ts. */
