"use client";

/**
 * Shared friendly empty state — never a bare empty table.
 * Use <EmptyState> standalone or <EmptyRow> inside a <tbody>.
 */

export function EmptyState({
  icon = "inbox",
  title = "Chưa có dữ liệu",
  hint,
}: {
  icon?: string;
  title?: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
      <span className="material-symbols-outlined text-3xl text-slate-300" aria-hidden="true">
        {icon}
      </span>
      <p className="text-sm font-bold text-slate-700">{title}</p>
      {hint ? <p className="max-w-md text-xs leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function EmptyRow({
  colSpan,
  icon,
  title,
  hint,
}: {
  colSpan: number;
  icon?: string;
  title?: string;
  hint?: string;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-6">
        <EmptyState icon={icon} title={title} hint={hint} />
      </td>
    </tr>
  );
}
