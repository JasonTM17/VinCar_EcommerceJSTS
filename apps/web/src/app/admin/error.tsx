"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Error boundary for the whole admin hub. This Next version hands the boundary
 * `{ error, retry }` (not `reset`), so recovery is wired to `retry`. */
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto max-w-xl py-16 text-center">
      <h2 className="text-lg font-semibold text-[#d4e4fa]">Trang quản trị gặp lỗi</h2>
      <p className="mt-2 text-sm text-[#8a919e]">Thử lại bước vừa lỗi, hoặc về tổng quan để làm tiếp.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#3b9dff] px-5 text-sm font-semibold text-[#001c38] transition-colors hover:bg-[#5cb0ff] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]"
        >
          Thử lại
        </button>
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#404752]/50 px-5 text-sm font-semibold text-[#d4e4fa] transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]"
        >
          Về tổng quan
        </Link>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#404752]/50 px-5 text-sm font-semibold text-[#d4e4fa] transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]"
        >
          Cửa hàng
        </Link>
      </div>
    </div>
  );
}
