export default function AdminLoading() {
  return (
    <div role="status" aria-label="Đang tải trang quản trị" className="w-full px-4 py-6 sm:px-8 sm:py-8">
      <div aria-hidden="true" className="space-y-4">
        <div className="h-4 w-40 animate-pulse rounded-full bg-white/20" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="h-24 animate-pulse rounded-2xl bg-white/10" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-white/10" />
      </div>
    </div>
  );
}
