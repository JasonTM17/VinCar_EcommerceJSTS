"use client";

/**
 * KPI card with a period-over-period delta chip:
 * ▲ green for >= 0, ▼ red for < 0, "—" slate when there is nothing to compare.
 */

export type DeltaPctChipProps = {
  deltaPct: number | null | undefined;
};

/** The delta chip on its own (reused by the seller growth chip). */
export function DeltaPctChip({ deltaPct }: DeltaPctChipProps) {
  const pct = deltaPct ?? null;
  if (pct === null || !Number.isFinite(pct)) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-500">
        —
      </span>
    );
  }
  const up = pct >= 0;
  const text = `${pct.toLocaleString("vi-VN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold ${
        up ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
      }`}
    >
      {up ? "▲" : "▼"} {text}
    </span>
  );
}

export type StatDeltaCardProps = {
  label: string;
  value: string;
  deltaPct: number | null;
  hint?: string;
};

export function StatDeltaCard({ label, value, deltaPct, hint = "(kỳ trước)" }: StatDeltaCardProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <strong className="mt-2 block text-2xl font-extrabold text-slate-900">{value}</strong>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <DeltaPctChip deltaPct={deltaPct} />
        {hint ? <span className="text-xs text-slate-500">{hint}</span> : null}
      </div>
    </div>
  );
}
