"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button, Card, Spin, Typography } from "antd";
import {
  Bell,
  CarFront,
  Lock,
  LogOut,
  Menu,
  Search,
  ShoppingBag,
  TriangleAlert,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { ADMIN_NAV_ITEMS, type AdminNavItem } from "./admin-nav";
import { AdminVisualStyles } from "./AdminVisualStyles";

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  if (!(pathname === href || pathname.startsWith(`${href}/`))) return false;
  // Nested nav routes (e.g. /admin/finance/owner) own the highlight; the
  // shorter parent (/admin/finance) must not light up at the same time.
  const hasDeeperMatch = ADMIN_NAV_ITEMS.some(
    (candidate) =>
      candidate.href.length > href.length &&
      candidate.href.startsWith(`${href}/`) &&
      (pathname === candidate.href || pathname.startsWith(`${candidate.href}/`)),
  );
  return !hasDeeperMatch;
}

function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function FullscreenAdminState({ children }: { children: ReactNode }) {
  return (
    <main className="admin-command admin-ambient-mesh flex min-h-screen items-center justify-center bg-[#051424] px-4 text-[#d4e4fa]">
      <AdminVisualStyles />
      {children}
    </main>
  );
}

function NavLink({ item, pathname, onNavigate }: { item: AdminNavItem; pathname: string; onNavigate: () => void }) {
  const active = isActive(pathname, item.href, item.exact);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`group flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] leading-4 tracking-[0.02em] transition-all duration-200 ${
        active
          ? "admin-nav-active-glow font-semibold text-[#a2c9ff]"
          : "font-medium text-[#c0c7d4] hover:bg-[#1c2b3c]/50 hover:text-[#d4e4fa]"
      }`}
    >
      <Icon aria-hidden size={20} strokeWidth={active ? 2.35 : 2} className="shrink-0 transition-transform duration-200 group-hover:scale-[1.04]" />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, token, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navQuery, setNavQuery] = useState("");
  // Fail-closed: the shell renders only after the server confirms the token
  // belongs to an admin role. localStorage alone is never trusted.
  const [verifyState, setVerifyState] = useState<"checking" | "ok" | "forbidden" | "error">("checking");
  const [probeError, setProbeError] = useState("");

  const verifyAdmin = useCallback(async () => {
    if (!token) return;
    setVerifyState("checking");
    setProbeError("");
    try {
      // GET /admin/orders is guarded server-side (ADMIN | DEALER_MANAGER only),
      // so a 2xx here is the authoritative role confirmation.
      await apiFetch("/admin/orders", { token });
      setVerifyState("ok");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setVerifyState("forbidden");
        return;
      }
      // 5xx / timeout / network: unknown state — fail closed, never render the shell.
      setProbeError(apiErrorMessageVi(err));
      setVerifyState("error");
    }
  }, [token, router, pathname]);

  useEffect(() => {
    if (!loading && !token) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, token, router, pathname]);

  useEffect(() => {
    if (!loading && token) void verifyAdmin();
  }, [loading, token, verifyAdmin]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const originalOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  const visibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => !item.roles || (user?.role ? item.roles.includes(user.role) : false)),
    [user?.role],
  );

  const normalizedQuery = normalizeSearchText(navQuery);
  const filteredNavItems = useMemo(() => {
    if (!normalizedQuery) return visibleNavItems;
    return visibleNavItems.filter((item) => normalizeSearchText(item.label).includes(normalizedQuery));
  }, [visibleNavItems, normalizedQuery]);

  const storeMatchesQuery = normalizedQuery.length > 0 && normalizeSearchText("Cửa hàng").includes(normalizedQuery);
  const firstSearchTarget = normalizedQuery ? filteredNavItems[0] ?? (storeMatchesQuery ? { href: "/", label: "Cửa hàng" } : null) : null;

  function submitNavSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!firstSearchTarget) return;
    router.push(firstSearchTarget.href);
    setMobileOpen(false);
  }

  const closeMobileNav = useCallback(() => setMobileOpen(false), []);

  if (loading || (!token && typeof window === "undefined")) {
    return (
      <FullscreenAdminState>
        <Spin size="large" aria-label="Đang tải" />
      </FullscreenAdminState>
    );
  }

  if (!token) {
    return (
      <FullscreenAdminState>
        <Typography.Text type="secondary" strong>
          Đang chuyển đến đăng nhập…
        </Typography.Text>
      </FullscreenAdminState>
    );
  }

  if (verifyState === "checking") {
    return (
      <FullscreenAdminState>
        <div className="flex flex-col items-center justify-center gap-3">
          <Spin size="large" aria-label="Đang xác minh quyền quản trị" />
          <Typography.Text type="secondary" strong>
            Đang xác minh quyền quản trị với máy chủ…
          </Typography.Text>
        </div>
      </FullscreenAdminState>
    );
  }

  if (verifyState === "error") {
    return (
      <FullscreenAdminState>
        <Card className="w-full max-w-md text-center" styles={{ body: { padding: 32 } }}>
          <TriangleAlert size={48} color="#fbbf24" aria-hidden className="mx-auto" />
          <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
            Không thể xác minh quyền quản trị
          </Typography.Title>
          <Typography.Text type="secondary">
            Máy chủ chưa trả lời thành công. Vì lý do an toàn, bảng quản trị chưa được mở.
          </Typography.Text>
          {probeError && (
            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
              {probeError}
            </Typography.Paragraph>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <Button type="primary" onClick={() => void verifyAdmin()}>
              Thử lại
            </Button>
            <Button
              onClick={() => {
                logout();
                router.push(`/login?next=${encodeURIComponent(pathname)}`);
              }}
            >
              Đăng nhập lại
            </Button>
          </div>
        </Card>
      </FullscreenAdminState>
    );
  }

  if (verifyState === "forbidden") {
    return (
      <FullscreenAdminState>
        <Card className="w-full max-w-md text-center" styles={{ body: { padding: 32 } }}>
          <Lock size={48} color="#8a919e" aria-hidden className="mx-auto" />
          <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
            Không có quyền truy cập
          </Typography.Title>
          <Typography.Text type="secondary">Tài khoản hiện tại không thuộc nhóm quản trị.</Typography.Text>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/">
              <Button>Cửa hàng</Button>
            </Link>
            <Button
              type="primary"
              onClick={() => {
                logout();
                router.push(`/login?next=${encodeURIComponent(pathname)}`);
              }}
            >
              Đổi tài khoản
            </Button>
          </div>
        </Card>
      </FullscreenAdminState>
    );
  }

  const notificationHref = user?.role === "ADMIN" ? "/admin/operations" : "/seller";
  const notificationLabel = user?.role === "ADMIN" ? "Mở thông báo vận hành" : "Mở tổng quan đại lý";
  const userInitial = user?.name?.trim().charAt(0).toUpperCase() || "A";

  return (
    <div className="admin-command admin-ambient-mesh min-h-screen bg-[#051424] text-[#d4e4fa] antialiased">
      <AdminVisualStyles />

      {mobileOpen ? (
        <button
          type="button"
          aria-label="Đóng menu quản trị"
          className="fixed inset-0 z-30 cursor-default border-0 bg-[#010f1f]/80 p-0 backdrop-blur-sm lg:hidden"
          onClick={closeMobileNav}
        />
      ) : null}

      <aside
        id="admin-sidebar"
        aria-label="Điều hướng quản trị"
        className={`fixed left-0 top-0 z-40 flex h-screen w-60 flex-col border-r border-[#404752]/20 bg-[#0d1c2d]/80 px-4 py-6 backdrop-blur-md transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } lg:translate-x-0`}
      >
        <div className="mb-6 flex items-center justify-between px-2">
          <Link href="/admin" className="flex min-w-0 items-center gap-3" onClick={closeMobileNav}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3b9dff] to-[#0066cc] shadow-lg shadow-[#3b9dff]/20">
              <CarFront aria-hidden size={21} color="#001c38" strokeWidth={2.3} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[18px] font-semibold leading-6 tracking-[-0.01em] text-[#d4e4fa]">Lạc Việt EV</span>
              <span className="block text-[11px] font-medium leading-[14px] tracking-[0.04em] text-[#c0c7d4]">Admin Portal</span>
            </span>
          </Link>
          <button type="button" aria-label="Đóng menu quản trị" className="admin-icon-button inline-flex lg:hidden" onClick={closeMobileNav}>
            <X aria-hidden size={20} />
          </button>
        </div>

        <nav aria-label="Khu vực quản trị" className="admin-custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
          <div className="space-y-1">
            {filteredNavItems.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} onNavigate={closeMobileNav} />
            ))}
            {filteredNavItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#404752]/60 px-3 py-4 text-[12px] leading-4 text-[#8a919e]">
                Không có mục phù hợp.
              </p>
            ) : null}
          </div>
        </nav>

        <div className="mt-4 border-t border-[#404752]/20 pt-3">
          <p className="px-3 pb-2 text-[11px] font-medium uppercase leading-[14px] tracking-[0.08em] text-[#8a919e]">Hệ thống</p>
          <Link
            href="/"
            onClick={closeMobileNav}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-medium leading-4 tracking-[0.02em] text-[#c0c7d4] transition-all duration-200 hover:bg-[#1c2b3c]/50 hover:text-[#d4e4fa]"
          >
            <ShoppingBag aria-hidden size={20} className="shrink-0" />
            <span>Cửa hàng</span>
          </Link>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col lg:pl-60">
        <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between gap-3 border-b border-[#404752]/20 bg-[#0d1c2d]/80 px-4 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 max-w-md flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label="Mở menu quản trị"
              aria-controls="admin-sidebar"
              aria-expanded={mobileOpen}
              className="admin-icon-button inline-flex lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu aria-hidden size={21} />
            </button>
            <form role="search" className="relative min-w-0 flex-1" onSubmit={submitNavSearch}>
              <Search aria-hidden size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8a919e]" />
              <input
                aria-label="Tìm kiếm menu quản trị"
                className="admin-shell-search pl-9 pr-9"
                placeholder="Tìm kiếm..."
                type="search"
                value={navQuery}
                onChange={(event) => setNavQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && navQuery) {
                    event.stopPropagation();
                    setNavQuery("");
                  }
                }}
              />
              {navQuery ? (
                <button
                  type="button"
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#8a919e] transition-colors hover:bg-[#1c2b3c]/70 hover:text-[#d4e4fa]"
                  onClick={() => setNavQuery("")}
                >
                  <X aria-hidden size={15} />
                </button>
              ) : null}
            </form>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link href={notificationHref} aria-label={notificationLabel} className="admin-icon-button inline-flex relative">
              <Bell aria-hidden size={21} />
            </Link>

            <div className="flex items-center gap-3 border-l border-[#404752]/20 pl-3">
              <span
                aria-hidden
                className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#3b9dff] to-[#0066cc] text-[13px] font-bold text-[#001c38] ring-1 ring-[#404752]/40"
              >
                {userInitial}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-40 truncate text-[12px] font-semibold leading-4 tracking-[0.02em] text-[#d4e4fa]">
                  {user?.name ?? "Admin Lạc Việt EV"}
                </span>
                <span className="mt-0.5 block text-[11px] leading-[14px] text-[#8a919e]">
                  {user?.role === "ADMIN" ? "Hệ thống" : "Quản lý đại lý"}
                </span>
              </span>
            </div>

            <button
              type="button"
              aria-label="Đăng xuất"
              className="admin-icon-button inline-flex"
              onClick={() => {
                logout();
                router.push("/login");
              }}
            >
              <LogOut aria-hidden size={20} />
            </button>
          </div>
        </header>

        <main className="w-full flex-1 px-4 py-4 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-[1600px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
