// Instant loading state for storefront navigations while the segment streams
// in. Server component on purpose (no client JS needed for a spinner).
export default function Loading() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-24">
      <div className="flex flex-col items-center gap-4 text-center">
        <span
          aria-hidden="true"
          className="h-10 w-10 animate-spin rounded-full border-2 border-slate-200 border-t-[#0066CC]"
        />
        <p className="text-sm font-medium text-slate-600">Đang tải nội dung trang…</p>
      </div>
    </main>
  );
}
