"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

// Root error boundary: catches errors outside the (storefront) segment too
// (admin, seller, login, ...). Replaces the root layout, so it renders its
// own <html>/<body>. Copy stays Vietnamese and offers a reset/retry.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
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
            <button
              type="button"
              onClick={() => reset()}
              className="mt-8 inline-flex cursor-pointer items-center gap-2 rounded-full bg-slate-950 px-6 py-3 text-xs font-semibold text-white transition hover:bg-[#0066CC]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Thử lại
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
