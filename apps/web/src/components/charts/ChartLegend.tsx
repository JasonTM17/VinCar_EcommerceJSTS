"use client";

import type { ChartTheme } from "@/lib/charts";
import { CHART_THEME_COLORS } from "@/lib/charts";

export type ChartLegendItem = {
  label: string;
  color: string;
  value?: string;
};

export type ChartLegendProps = {
  items: ChartLegendItem[];
  theme?: ChartTheme;
  align?: "start" | "end";
  className?: string;
};

/** Shared legend row; colored dot is decorative, the label carries the meaning. */
export function ChartLegend({ items, theme = "light", align = "start", className = "" }: ChartLegendProps) {
  if (!items.length) return null;
  const palette = CHART_THEME_COLORS[theme];
  return (
    <ul
      className={`flex flex-wrap gap-x-4 gap-y-1.5 ${align === "end" ? "justify-end" : ""} ${className}`}
      style={{ color: palette.text }}
    >
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5 text-xs font-bold">
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
          <span>{item.label}</span>
          {item.value ? <span className="font-extrabold" style={{ color: palette.heading }}>{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}
