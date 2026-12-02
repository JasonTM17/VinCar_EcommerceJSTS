import Link from "next/link";
import { BrandLogo } from "@/components/common/BrandLogo";

// Global 404 for URLs that match no route at all (rendered inside the root
// layout only — no storefront Header/Footer), so it carries its own way home.
export default function RootNotFound() {
  return (
    <main className="min-h-screen flex flex-col bg-white">
      <div className="px-6 lg:px-16 py-6 border-b border-slate-100">
        <BrandLogo />
      </div>
      <div className="flex-1 flex items-center justify-center px-6 py-20">
        <div className="max-w-xl text-center">
          <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#0066CC]">
            404 — Không tìm thấy trang
          </span>
          <h1 className="mt-3 font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
            Trang bạn tìm không tồn tại
          </h1>
          <p className="mt-4 text-sm text-slate-600 leading-relaxed">
            Đường dẫn này không có trên Lạc Việt EV. Về showroom để khám phá các dòng xe điện
            và các công cụ hỗ trợ mua xe.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-6 py-3 transition"
            >
              Về trang chủ
            </Link>
            <Link
              href="/vehicles"
              className="inline-block rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-800 text-xs font-semibold px-6 py-3 transition"
            >
              Xem danh sách xe
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
