import type { ReactNode } from "react";
import Link from "next/link";

const NAV_LINKS = [
  { href: "/seller", label: "Tổng quan" },
  { href: "/seller/orders", label: "Đơn hàng" },
  { href: "/seller/payouts", label: "Thanh toán" },
];

export const metadata = {
  title: "Cổng người bán · AutoNova",
};

export default function SellerLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur-md">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/seller" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-tr from-[#002A5D] to-[#00B4D8]">
              <span className="material-symbols-outlined text-lg text-white">storefront</span>
            </span>
            <span className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
              Cổng người bán <span className="text-slate-400">·</span>{" "}
              <span className="text-[#003F87]">AutoNova</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-semibold md:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-slate-800 transition-colors hover:text-[#003F87]"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <Link
            href="/"
            className="shrink-0 rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#002D62]"
          >
            Về cửa hàng
          </Link>
        </div>

        {/* Mobile navigation */}
        <nav className="flex items-center gap-2 overflow-x-auto border-t border-slate-100 px-4 py-2.5 text-xs font-semibold md:hidden">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="whitespace-nowrap rounded-full bg-slate-100 px-3.5 py-1.5 font-semibold text-slate-700 transition-colors hover:bg-slate-200"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
