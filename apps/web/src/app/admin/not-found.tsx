import Link from "next/link";

/** Admin-scoped 404: a mistyped admin URL used to fall through to the shopper
 * storefront shell, which is the wrong context for an operator. */
export default function AdminNotFound() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h2 className="text-lg font-semibold text-[#d4e4fa]">Không có trang quản trị này</h2>
      <p className="mt-2 text-sm text-[#8a919e]">Địa chỉ có thể đã đổi hoặc bị gõ sai.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#3b9dff] px-5 text-sm font-semibold text-[#001c38] transition-colors hover:bg-[#5cb0ff] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]"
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
