import Link from "next/link";
import { Compass } from "lucide-react";

export default function StorefrontNotFound() {
  return (
    <main className="flex-1 flex items-center justify-center px-6 py-24">
      <div className="max-w-xl text-center">
        <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#0066CC]">
          404 — Không tìm thấy trang
        </span>
        <h1 className="mt-3 font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Trang bạn tìm không tồn tại
        </h1>
        <p className="mt-4 text-sm text-slate-600 leading-relaxed">
          Đường dẫn có thể đã thay đổi, bị ẩn hoặc chưa từng được xuất bản. Hãy thử một trong
          những lối tắt dưới đây để tiếp tục hành trình với xe điện Lạc Việt EV.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-6 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Về trang chủ
          </Link>
          <Link
            href="/vehicles"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-800 text-xs font-semibold px-6 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Xem danh sách xe
          </Link>
          <Link
            href="/test-drive"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-800 text-xs font-semibold px-6 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Đăng ký lái thử
          </Link>
        </div>
        <p className="mt-10 flex items-center justify-center gap-2 text-[11px] text-slate-500">
          <Compass className="w-3.5 h-3.5" />
          <span>Lạc Việt EV — Showroom Ô Tô Điện Thuần Việt</span>
        </p>
      </div>
    </main>
  );
}
