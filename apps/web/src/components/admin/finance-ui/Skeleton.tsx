"use client";

/**
 * Shared animate-pulse placeholders. They mirror the real card and table
 * layouts (same wrappers, padding and grid classes) so sections never look
 * blank while fetching and the layout does not shift when data lands.
 */

export function Skeleton({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`block animate-pulse rounded bg-slate-200 ${className}`} />;
}

/**
 * Skeleton for a KPI card grid. Pass the exact grid classes of the real
 * section (e.g. "grid gap-4 sm:grid-cols-2 xl:grid-cols-6") so the skeleton
 * occupies the same footprint as the loaded cards.
 */
export function SkeletonKpiCards({
  count = 6,
  className = "grid gap-4 sm:grid-cols-2 xl:grid-cols-6",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <section aria-hidden="true" className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-3 h-6 w-28" />
        </div>
      ))}
    </section>
  );
}

/**
 * Skeleton rows rendered inside an existing <tbody> — the real <thead> stays
 * visible so the table keeps its exact loaded layout.
 */
export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  const widths = ["w-24", "w-16", "w-20", "w-12"];
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden="true" className="border-t border-slate-100">
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className="px-3 py-2">
              <Skeleton className={`h-4 ${widths[c % widths.length]}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
