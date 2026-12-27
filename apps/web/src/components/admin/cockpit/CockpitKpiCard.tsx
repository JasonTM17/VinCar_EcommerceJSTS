"use client";

import { useId, type ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";

const POSITIVE = "#34d399";
const NEGATIVE = "#ffb4ab";
const MUTED = "#8a919e";

function alpha(hex: string, alphaHex: string) {
  return `${hex}${alphaHex}`;
}

export function DeltaTrendPill({ deltaPct }: { deltaPct: number | null | undefined }) {
  const valid = typeof deltaPct === "number" && Number.isFinite(deltaPct);
  if (!valid) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[14px]"
        style={{ color: MUTED, backgroundColor: alpha(MUTED, "1a"), borderColor: alpha(MUTED, "40") }}
      >
        <Minus aria-hidden size={12} />
        —
      </span>
    );
  }
  const pct = deltaPct ?? 0;
  const up = pct >= 0;
  const color = up ? POSITIVE : NEGATIVE;
  const Icon = up ? TrendingUp : TrendingDown;
  const text = `${up ? "+" : ""}${pct.toLocaleString("vi-VN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-[14px]"
      style={{ color, backgroundColor: alpha(color, "1a"), borderColor: alpha(color, "40") }}
    >
      <Icon aria-hidden size={12} />
      {text}
    </span>
  );
}

type SparklineKind = "revenue" | "orders" | "inventory" | "testDrive" | "none";

const SPARKLINE_COLORS: Record<Exclude<SparklineKind, "none">, string> = {
  revenue: "#3b9dff",
  orders: "#a2c9ff",
  inventory: "#c0c1ff",
  testDrive: "#aac7ff",
};

type SparkPoint = { x: number; y: number };
const round2 = (n: number) => Math.round(n * 100) / 100;

function smoothPath(points: SparkPoint[]): string {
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

function sparkGeometry(values: number[] | undefined): { line: string; area: string } | null {
  const clean = (values ?? []).filter((value) => Number.isFinite(value));
  if (clean.length < 2) return null;
  const width = 96;
  const height = 40;
  const padX = 2;
  const padY = 4;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min;
  const points = clean.map((value, index) => ({
    x: padX + ((width - padX * 2) * index) / (clean.length - 1),
    y: range === 0 ? (min === 0 ? height - padY : height / 2) : height - padY - ((value - min) / range) * (height - padY * 2),
  }));
  const line = smoothPath(points);
  const first = points[0];
  const last = points[points.length - 1];
  return {
    line,
    area: `${line} L ${round2(last.x)} ${height} L ${round2(first.x)} ${height} Z`,
  };
}

export type CockpitKpiCardProps = {
  title: string;
  value: string | number;
  deltaPct?: number | null;
  deltaHint?: ReactNode;
  meta?: ReactNode;
  /** Palette slot for the optional sparkline; never renders invented sample data. */
  sparkline?: SparklineKind;
  /** Real period series backing the sparkline. Omit it and no sparkline is shown. */
  sparklineValues?: number[];
  loading?: boolean;
};

/** Glassmorphic command KPI card copied from the Stitch cockpit anatomy. */
export function CockpitKpiCard({
  title,
  value,
  deltaPct,
  deltaHint,
  meta,
  sparkline = "revenue",
  sparklineValues,
  loading = false,
}: CockpitKpiCardProps) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const sparkColor = sparkline === "none" ? null : SPARKLINE_COLORS[sparkline];
  const spark = sparkColor ? sparkGeometry(sparklineValues) : null;

  if (loading) {
    return (
      <div className="admin-glass-card rounded-xl p-5" aria-busy="true">
        <div className="flex items-center justify-between gap-3">
          <span className="h-3 w-28 animate-pulse rounded-full bg-white/10" />
          <span className="h-5 w-14 animate-pulse rounded-full bg-white/10" />
        </div>
        <div className="mt-4 h-9 w-36 animate-pulse rounded-lg bg-white/10" />
      </div>
    );
  }

  return (
    <div className="admin-glass-card rounded-xl p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[12px] font-medium leading-4 tracking-[0.02em] text-[#c0c7d4]">{title}</span>
        {deltaPct !== undefined ? <DeltaTrendPill deltaPct={deltaPct} /> : meta ? <span className="min-w-0 max-w-[55%] break-words text-right text-[11px] font-medium leading-[14px] text-[#c0c7d4]">{meta}</span> : null}
      </div>
      <div className="mt-3 min-h-10">
        <div className="admin-kpi-value">{value}</div>
      </div>
      {deltaHint || (spark && sparkColor) ? (
        <div className="mt-1 flex items-end justify-between gap-2">
          {deltaHint ? <div className="min-w-0 text-[11px] leading-[14px] text-[#8a919e]">{deltaHint}</div> : <span />}
          {spark && sparkColor ? (
            <svg aria-hidden className="h-8 w-20 shrink-0" fill="none" viewBox="0 0 96 40">
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={sparkColor} stopOpacity="0.35" />
                  <stop offset="100%" stopColor={sparkColor} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={spark.area} fill={`url(#${gradientId})`} />
              <path d={spark.line} stroke={sparkColor} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </svg>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
