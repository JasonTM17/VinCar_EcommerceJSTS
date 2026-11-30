"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_NAV_ITEMS } from "./admin-nav";

function isActive(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col bg-[#071326] text-white">
      <Link href="/admin" onClick={onNavigate} className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#003F87] shadow-lg">
          <svg className="h-6 w-6 text-white" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21.35L2.5 4h4.15L12 14.88 17.35 4h4.15L12 21.35z" />
          </svg>
        </span>
        <span>
          <span className="block text-sm font-extrabold tracking-wide">VinFast Admin</span>
          <span className="block text-[11px] font-medium text-slate-400">Commerce Console</span>
        </span>
      </Link>

      <nav aria-label="Quản trị" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {ADMIN_NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] ${
                active ? "bg-[#003F87] text-white shadow-lg" : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="material-symbols-outlined text-xl">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]"
        >
          <span className="material-symbols-outlined text-xl">storefront</span>
          Cửa hàng
        </Link>
      </div>
    </div>
  );
}
