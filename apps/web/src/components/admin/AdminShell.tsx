"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { ADMIN_NAV_ITEMS } from "./admin-nav";
import { AdminSidebar } from "./AdminSidebar";

const ADMIN_ROLES = new Set(["ADMIN", "DEALER_MANAGER"]);

function pageTitle(pathname: string): string {
  const item = [...ADMIN_NAV_ITEMS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((entry) => (entry.exact ? pathname === entry.href : pathname === entry.href || pathname.startsWith(`${entry.href}/`)));
  return item?.label ?? "Quản trị";
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, token, loading, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const authorized = !!token && !!user && ADMIN_ROLES.has(user.role);

  useEffect(() => {
    if (!loading && !token) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, token, router, pathname]);

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  if (loading || (!token && typeof window === "undefined")) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100">
        <span className="h-10 w-10 animate-spin rounded-full border-4 border-[#003F87] border-t-transparent" aria-label="Đang tải" />
      </main>
    );
  }

  if (!token) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <span className="text-sm font-semibold text-slate-500">Đang chuyển đến đăng nhập…</span>
      </main>
    );
  }

  if (!authorized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="material-symbols-outlined text-5xl text-slate-400">lock</span>
          <h1 className="mt-4 text-xl font-extrabold text-slate-900">Không có quyền truy cập</h1>
          <p className="mt-2 text-sm text-slate-500">Tài khoản hiện tại không thuộc nhóm quản trị.</p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">Cửa hàng</Link>
            <button
              type="button"
              onClick={() => {
                logout();
                router.push(`/login?next=${encodeURIComponent(pathname)}`);
              }}
              className="rounded-lg bg-[#003F87] px-4 py-2 text-sm font-bold text-white"
            >
              Đổi tài khoản
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-72 lg:block">
        <AdminSidebar />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Đóng menu" onClick={() => setDrawerOpen(false)} className="absolute inset-0 bg-slate-950/60" />
          <aside className="relative h-full w-80 max-w-[86vw] shadow-2xl">
            <AdminSidebar onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-72">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-6">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Mở menu quản trị"
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <span className="material-symbols-outlined">menu</span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">VinFast Console</p>
            <h1 className="truncate text-base font-extrabold text-slate-900">{pageTitle(pathname)}</h1>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 sm:flex">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#003F87] text-xs font-extrabold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="max-w-40 truncate text-xs font-bold text-slate-700">{user.name}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              logout();
              router.push("/login");
            }}
            aria-label="Đăng xuất"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <span className="material-symbols-outlined">logout</span>
          </button>
        </header>

        <div className="flex-1 p-4 sm:p-6 lg:p-8">{children}</div>
      </div>
    </div>
  );
}
