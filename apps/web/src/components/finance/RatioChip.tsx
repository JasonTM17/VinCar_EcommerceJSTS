"use client";

/**
 * Small slate pill rendering a basis-point rate as a percentage.
 * bps = 250 -> "2,5%", bps = 0 / null / undefined -> "0%".
 */

export type RatioChipProps = {
  label: string;
  bps?: number | null;
};

export function RatioChip({ label, bps }: RatioChipProps) {
  const raw = bps ?? null;
  const text =
    raw === null || !Number.isFinite(raw) || raw === 0
      ? "0%"
      : `${(raw / 100).toLocaleString("vi-VN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}%`;
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5">
      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
      <strong className="text-sm font-extrabold text-slate-900">{text}</strong>
    </span>
  );
}
