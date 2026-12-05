"use client";

export type CockpitRatioChipProps = {
  label: string;
  bps?: number | null;
};

/** Compact dark-glass basis-point ratio pill used by the admin cockpit. */
export function CockpitRatioChip({ label, bps }: CockpitRatioChipProps) {
  const raw = bps ?? null;
  const text =
    raw === null || !Number.isFinite(raw) || raw === 0
      ? "0%"
      : `${(raw / 100).toLocaleString("vi-VN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}%`;
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 backdrop-blur-sm">
      <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#8a919e]">{label}</span>
      <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">{text}</strong>
    </span>
  );
}
