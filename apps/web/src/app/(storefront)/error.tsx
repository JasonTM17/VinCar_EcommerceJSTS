"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

// Storefront-wide React error boundary: an API hiccup or render error on a
// force-dynamic page degrades to this branded screen with a retry, instead of
// Next's default English error page. Next 16 passes `retry` (not `reset`).
export default function StorefrontError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="flex-1 flex items-center justify-center px-6 py-24">
      <div className="max-w-xl text-center">
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-red-600">
          <AlertTriangle className="w-4 h-4" />
          Có lỗi xảy ra
        </span>
        <h1 className="mt-3 font-display text-3xl sm:text-4xl font-medium text-slate-950 tracking-tight">
          Không tải được nội dung trang
        </h1>
        <p className="mt-4 text-sm text-slate-600 leading-relaxed">
          Hệ thống đang tạm thời gián đoạn hoặc kết nối tới máy chủ chưa ổn định. Bạn thử lại
          ngay nhé — nếu lỗi vẫn tiếp diễn, hãy quay lại sau ít phút.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-6 py-3 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Thử lại
          </button>
          <a
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-800 text-xs font-semibold px-6 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Về trang chủ
          </a>
        </div>
      </div>
    </main>
  );
}
