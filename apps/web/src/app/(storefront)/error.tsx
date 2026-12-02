"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

// Storefront-wide React error boundary: an API hiccup or render error on a
// force-dynamic page degrades to this branded screen with a retry, instead of
// Next's default English error page.
export default function StorefrontError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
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
        <button
          type="button"
          onClick={() => reset()}
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-6 py-3 transition cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Thử lại
        </button>
      </div>
    </main>
  );
}
