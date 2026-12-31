"use client";

/** Honest empty state shared by every chart primitive — no fake lines or zero bars. */
export function ChartEmpty({
  title = "Chưa có dữ liệu để hiển thị biểu đồ.",
  hint,
  height = "h-40",
}: {
  title?: string;
  hint?: string;
  height?: string;
}) {
  return (
    <div
      role="status"
      className={`flex ${height} w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 text-center`}
    >
      <span className="text-sm font-semibold text-slate-500">{title}</span>
      {hint ? <span className="mt-1 text-xs text-slate-400">{hint}</span> : null}
    </div>
  );
}
