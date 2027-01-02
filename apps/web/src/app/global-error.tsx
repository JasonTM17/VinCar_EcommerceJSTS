"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import "./globals.css";

// Root global error boundary: replaces the root layout when layout.tsx itself
// throws, so it renders its own <html>/<body>. Next 16 passes `retry` (not
// `reset`) and does not include global styles automatically, so we import
// globals.css here to keep the fallback styled and usable.
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="vi">
      <body className="min-h-screen bg-white text-slate-900 antialiased">
        <main className="flex min-h-screen items-center justify-center px-6 py-24">
          <div className="max-w-xl text-center">
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-red-600">
              <AlertTriangle className="w-4 h-4" />
              Có lỗi xảy ra
            </span>
            <h1 className="mt-3 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
              Đã có lỗi không mong muốn
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              Hệ thống đang tạm thời gián đoạn. Bạn thử lại ngay nhé — nếu lỗi vẫn tiếp diễn, hãy
              quay lại sau ít phút.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => retry()}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-slate-950 px-6 py-3 text-xs font-semibold text-white transition hover:bg-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Thử lại
              </button>
              <a
                href="/"
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-6 py-3 text-xs font-semibold text-slate-800 transition hover:border-[#0066CC] hover:text-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                Về trang chủ
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
