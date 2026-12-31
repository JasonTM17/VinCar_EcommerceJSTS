"use client";

import type { ReactNode } from "react";
import type { ChartTheme } from "@/lib/charts";
import { CHART_THEME_COLORS, formatDeltaPct } from "@/lib/charts";
import { Sparkline } from "./Sparkline";

export type KpiTone = "default" | "primary" | "success" | "warning" | "danger";

export type KpiCardProps = {
  label: string;
  value: string;
  /** One-line definition of the metric (shown under the value, used for aria-description). */
  definition?: string;
  /** Period-over-period delta in percent; null/undefined means no comparable baseline. */
  deltaPct?: number | null;
  /** What the delta compares against, e.g. "so với cùng kỳ tháng trước". */
  deltaLabel?: string;
  /** Direction considered good; "down" flips the color for metrics like cancellations. */
  deltaGoodWhen?: "up" | "down" | "none";
  icon?: ReactNode;
  tone?: KpiTone;
  sparkline?: number[];
  sparklineColor?: string;
  sparklineFormatter?: (value: number) => string;
  theme?: ChartTheme;
  loading?: boolean;
};

const TONE_COLOR: Record<KpiTone, string> = {
  default: "#0f172a",
  primary: "#003F87",
  success: "#166534",
  warning: "#b45309",
  danger: "#b91c1c",
};

const TONE_ACCENT: Record<KpiTone, string> = {
  default: "#64748B",
  primary: "#003F87",
  success: "#10B981",
  warning: "#F59E0B",
  danger: "#EF4444",
};

export function KpiCard({
  label,
  value,
  definition,
  deltaPct,
  deltaLabel = "so với kỳ trước",
  deltaGoodWhen = "up",
  icon,
  tone = "default",
  sparkline,
  sparklineColor,
  sparklineFormatter,
  theme = "light",
  loading = false,
}: KpiCardProps) {
  const palette = CHART_THEME_COLORS[theme];
  const cardStyle = { backgroundColor: palette.cardBg, borderColor: palette.cardBorder };

  if (loading) {
    return (
      <div className="rounded-2xl border p-4 shadow-sm" style={cardStyle} aria-busy="true" aria-label={`Đang tải ${label}`}>
        <div className="h-3 w-1/2 motion-safe:animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-6 w-2/3 motion-safe:animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-3 w-1/3 motion-safe:animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  const hasDelta = deltaPct !== null && deltaPct !== undefined && Number.isFinite(deltaPct);
  const good = !hasDelta
    ? null
    : deltaGoodWhen === "none"
      ? null
      : deltaGoodWhen === "down"
        ? deltaPct! <= 0
        : deltaPct! >= 0;
  const deltaClass = good === null ? "bg-slate-100 text-slate-500" : good ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700";

  return (
    <article
      className="flex h-full flex-col rounded-2xl border p-4 shadow-sm"
      style={cardStyle}
      aria-label={`${label}: ${value}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: palette.text }}>
          {label}
        </p>
        {icon ? (
          <span aria-hidden className="text-base leading-none" style={{ color: TONE_ACCENT[tone] }}>
            {icon}
          </span>
        ) : null}
      </div>
      <strong className="mt-1.5 block text-xl font-extrabold leading-tight sm:text-2xl" style={{ color: TONE_COLOR[tone] }}>
        {value}
      </strong>
      {definition ? (
        <p className="mt-1 text-[11px] leading-snug" style={{ color: palette.text }}>
          {definition}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2.5">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {deltaLabel ? (
            <>
              <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${deltaClass}`}>
                {hasDelta ? (
                  <>
                    <span aria-hidden>{deltaPct! >= 0 ? "▲" : "▼"}</span>
                    {formatDeltaPct(deltaPct)}
                  </>
                ) : (
                  "—"
                )}
              </span>
              <span className="text-[11px]" style={{ color: palette.muted }}>
                {hasDelta ? deltaLabel : "chưa có kỳ trước"}
              </span>
            </>
          ) : null}
        </span>
        {sparkline ? (
          <Sparkline
            values={sparkline}
            color={sparklineColor ?? TONE_ACCENT[tone]}
            theme={theme}
            ariaLabel={`Xu hướng ${label}`}
            valueFormatter={sparklineFormatter}
            width={96}
            height={32}
          />
        ) : null}
      </div>
    </article>
  );
}
