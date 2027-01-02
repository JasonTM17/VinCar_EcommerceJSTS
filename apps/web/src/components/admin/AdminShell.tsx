"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button, Card, Spin, Typography } from "antd";
import {
  Award,
  Bell,
  CarFront,
  ClipboardList,
  Lightbulb,
  Lock,
  LogOut,
  Menu,
  PhoneCall,
  Search,
  ShoppingBag,
  Target,
  TriangleAlert,
  X,
} from "lucide-react";
import { notifyAuthChanged, useAuth } from "@/hooks/useAuth";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { ADMIN_NAV_GROUPS, ADMIN_NAV_ITEMS, type AdminNavItem } from "./admin-nav";
import { AdminVisualStyles } from "./AdminVisualStyles";

/** Focusable targets used for the mobile drawer Tab loop; disabled controls are skipped. */
const ADMIN_DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Growth-toolkit admin routes owned by AdminShell (mobile + desktop share one list). */
const ADMIN_CRM_NAV_ITEMS: AdminNavItem[] = [
  {
    href: "/admin/opportunities",
    label: "Cơ hội chuyển đổi",
    icon: Target,
    group: "Khách hàng & bán hàng",
    roles: ["ADMIN"],
  },
  {
    href: "/admin/waitlist",
    label: "Danh sách chờ",
    icon: ClipboardList,
    group: "Khách hàng & bán hàng",
    roles: ["ADMIN"],
  },
  {
    href: "/admin/loyalty",
    label: "Khách hàng thân thiết",
    icon: Award,
    group: "Khách hàng & bán hàng",
    roles: ["ADMIN"],
  },
  {
    href: "/admin/chat-leads",
    label: "Lead tư vấn",
    icon: PhoneCall,
    group: "Khách hàng & bán hàng",
    roles: ["ADMIN"],
  },
  {
    href: "/admin/sales-strategy",
    label: "Chiến lược doanh số",
    icon: Lightbulb,
    group: "Khách hàng & bán hàng",
    roles: ["ADMIN"],
  },
];

const NAV_ITEMS: AdminNavItem[] = [...ADMIN_NAV_ITEMS, ...ADMIN_CRM_NAV_ITEMS];

function groupNavItems(items: AdminNavItem[]) {
  return ADMIN_NAV_GROUPS.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((section) => section.items.length > 0);
}

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  if (!(pathname === href || pathname.startsWith(`${href}/`))) return false;
  // Nested nav routes (e.g. /admin/finance/owner) own the highlight; the
  // shorter parent (/admin/finance) must not light up at the same time.
  const hasDeeperMatch = NAV_ITEMS.some(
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

/**
 * Từ vựng người vận hành thật sự gõ: thuật ngữ tiếng Anh của tính năng mà nhãn
 * tiếng Việt không chứa. Đường dẫn cũng được đưa vào chuỗi tìm nên "audit log",
 * "feature flag", "seo" đều tới đúng trang.
 */
const NAV_SEARCH_ALIASES: Record<string, string> = {
  "/admin/audit": "audit log nhat ky he thong lich su thao tac",
  "/admin/feature-flags": "feature flag co tinh nang bat tat rag",
  "/admin/cms": "cms noi dung bai viet trang",
  "/admin/seo": "seo toi uu tim kiem meta sitemap",
  "/admin/catalog": "catalog danh muc xe phien ban mau sac gia",
  "/admin/inventory": "inventory kho ton xe vin cap phat",
  "/admin/reviews": "review danh gia kiem duyet tam ly khach hang",
  "/admin/assistant": "assistant tro ly ai rag hoi dap",
  "/admin/promotion-analytics": "promotion khuyen mai ma giam gia hieu qua",
  "/admin/marketing-pacing": "pacing ngan sach nhip chi tieu",
  "/admin/emails": "email mail thu outbox hang doi template mau gui thu phan tich mo click",
  "/admin/opportunities": "crm co hoi chuyen doi co hoi ban hang báo giá lái thử ưu đãi",
  "/admin/waitlist": "waitlist danh sach cho khach dang ky nhan xe",
  "/admin/loyalty": "loyalty khach hang than thiet diem thuong hang",
  "/admin/chat-leads": "chat lead lead tu van khach de lai so dien thoai goi lai lien he",
  "/admin/sales-strategy": "sales strategy chien luoc doanh so phân tích đánh giá ai bán hàng",
};

function navSearchText(item: AdminNavItem): string {
  const hrefText = item.href.replace(/[/_-]+/g, " ");
  return normalizeSearchText(`${item.label} ${hrefText} ${NAV_SEARCH_ALIASES[item.href] ?? ""}`);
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
  const [isDesktop, setIsDesktop] = useState(false);
  const [navQuery, setNavQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLFormElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileDialogTitleId = useId();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  // Fail-closed: the shell renders only after the server confirms the token
  // belongs to an admin role. localStorage alone is never trusted.
  const [verifyState, setVerifyState] = useState<"checking" | "ok" | "forbidden" | "error">("checking");
  const [probeError, setProbeError] = useState("");
  const [serverRole, setServerRole] = useState<string | null>(null);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const loggingOutRef = useRef(false);

  const authNextPath = useCallback(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    return `${pathnameRef.current}${search}`;
  }, []);

  const verifyAdmin = useCallback(async () => {
    if (!token) return;
    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    setVerifyState("checking");
    setProbeError("");
    try {
      // GET /auth/me returns the role the guard just re-read from the database,
      // so nav visibility and the dashboard branch can never come from a
      // client-editable localStorage value.
      const me = await apiFetch<{ id: string; email: string; name: string; role: string; dealerId: string | null }>(
        "/auth/me",
        { token, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (!["ADMIN", "DEALER_MANAGER"].includes(me.role)) {
        setVerifyState("forbidden");
        return;
      }
      setServerRole(me.role);
      // Cache the confirmed identity; the dashboard reads it before its role branch.
      try {
        localStorage.setItem(STORAGE_KEYS.user, JSON.stringify({ id: me.id, email: me.email, name: me.name, role: me.role, dealerId: me.dealerId }));
        // Tell useAuth to re-read storage now, so no component keeps branching on
        // the role value that was in localStorage before this verification.
        notifyAuthChanged();
      } catch {
        // Storage may be unavailable; nav still uses the in-memory server role.
      }
      setVerifyState("ok");
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) {
        logout();
        router.replace(`/login?next=${encodeURIComponent(authNextPath())}`);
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
  }, [token, router, logout, authNextPath]);

  useEffect(() => {
    if (!loading && !token) {
      const target = loggingOutRef.current
        ? "/login"
        : `/login?next=${encodeURIComponent(authNextPath())}`;
      router.replace(target);
    }
  }, [loading, token, router, authNextPath]);

  useEffect(() => {
    if (!loading && token) void verifyAdmin();
    return () => {
      verifyAbortRef.current?.abort();
    };
  }, [loading, token, verifyAdmin]);

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setNavQuery("");
  }, [pathname]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onShortcut);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onShortcut);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  // Mobile drawer = a real modal dialog: Escape closes, Tab loops inside the
  // drawer (the page behind stays out of reach), focus moves in on open and
  // returns to the menu trigger on close. The desktop sidebar is always visible
  // and never modal, so this effect only runs while mobileOpen is true.
  useEffect(() => {
    if (!mobileOpen) return;
    // The drawer is only modal below the lg breakpoint (the breakpoint that hides
    // the trigger and the backdrop). Widening the viewport while it is open
    // closes it instead of trapping focus inside the always-visible sidebar.
    const desktopQuery = window.matchMedia("(min-width: 1024px)");
    if (desktopQuery.matches) {
      setMobileOpen(false);
      return;
    }
    const onBreakpoint = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileOpen(false);
    };
    const sidebar = sidebarRef.current;
    const originalOverflow = document.body.style.overflow;
    const trigger = mobileMenuButtonRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const focusable = () =>
      Array.from(sidebar?.querySelectorAll<HTMLElement>(ADMIN_DIALOG_FOCUSABLE_SELECTOR) ?? []).filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      );
    const frame = window.requestAnimationFrame(() => {
      if (!sidebar || sidebar.contains(document.activeElement)) return;
      const first = focusable()[0];
      if (first) first.focus();
      else sidebar.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        sidebar?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !sidebar?.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !sidebar?.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    desktopQuery.addEventListener("change", onBreakpoint);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", onKeyDown);
      desktopQuery.removeEventListener("change", onBreakpoint);
      if (trigger && trigger.isConnected) trigger.focus();
    };
  }, [mobileOpen]);

  // Track the lg breakpoint so the closed mobile drawer can be `inert`:
  // otherwise it stays in the tab order while visibly translated off-screen.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => !item.roles || (serverRole ?? user?.role ? item.roles.includes((serverRole ?? user?.role) as string) : false)),
    [serverRole, user?.role],
  );

  const normalizedQuery = normalizeSearchText(navQuery);
  const filteredNavItems = useMemo(() => {
    if (!normalizedQuery) return visibleNavItems;
    return visibleNavItems.filter((item) => navSearchText(item).includes(normalizedQuery));
  }, [visibleNavItems, normalizedQuery]);

  const navSections = useMemo(() => groupNavItems(filteredNavItems), [filteredNavItems]);
  const activeNavItem = useMemo(
    () => visibleNavItems.find((item) => isActive(pathname, item.href, item.exact)),
    [visibleNavItems, pathname],
  );
  const pageLabel = activeNavItem?.label ?? "Quản trị";

  const storeMatchesQuery = normalizedQuery.length > 0 && normalizeSearchText("Cửa hàng").includes(normalizedQuery);
  const searchTargets = useMemo(() => {
    if (!normalizedQuery) return [];
    const targets: Array<{ href: string; label: string; icon: AdminNavItem["icon"] }> = filteredNavItems.map((item) => ({
      href: item.href,
      label: item.label,
      icon: item.icon,
    }));
    if (storeMatchesQuery) targets.push({ href: "/", label: "Cửa hàng", icon: ShoppingBag });
    return targets.slice(0, 8);
  }, [normalizedQuery, filteredNavItems, storeMatchesQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [normalizedQuery]);

  function goToSearchTarget(target: { href: string }) {
    router.push(target.href);
    setMobileOpen(false);
    setSearchOpen(false);
    setNavQuery("");
  }

  function submitNavSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = searchTargets[activeIndex] ?? searchTargets[0];
    if (!target) return;
    goToSearchTarget(target);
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
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button type="primary" onClick={() => void verifyAdmin()}>
              Thử lại
            </Button>
            <Button
              onClick={() => {
                logout();
                router.replace(`/login?next=${encodeURIComponent(authNextPath())}`);
              }}
            >
              Đăng nhập lại
            </Button>
            <Button href="/">Cửa hàng</Button>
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
            <Button href="/">Cửa hàng</Button>
            <Button
              type="primary"
              onClick={() => {
                logout();
                router.replace(`/login?next=${encodeURIComponent(authNextPath())}`);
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
      <a href="#admin-main" className="skip-link">
        Bỏ qua tới nội dung quản trị
      </a>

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
        ref={sidebarRef}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-labelledby={mobileOpen ? mobileDialogTitleId : undefined}
        aria-label="Điều hướng quản trị"
        tabIndex={mobileOpen ? -1 : undefined}
        inert={!isDesktop && !mobileOpen}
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
              <span id={mobileDialogTitleId} className="block truncate text-[18px] font-semibold leading-6 tracking-[-0.01em] text-[#d4e4fa]">Lạc Việt EV</span>
              <span className="block text-[11px] font-medium leading-[14px] tracking-[0.04em] text-[#c0c7d4]">Cổng quản trị</span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Đóng menu quản trị"
            aria-controls="admin-sidebar"
            aria-expanded={mobileOpen}
            className="admin-icon-button inline-flex min-h-11 min-w-11 items-center justify-center lg:hidden"
            onClick={closeMobileNav}
          >
            <X aria-hidden size={20} />
          </button>
        </div>

        <nav aria-label="Khu vực quản trị" className="admin-custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
          <div className="space-y-4">
            {navSections.map((section) => (
              <div key={section.group}>
                <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase leading-4 tracking-[0.12em] text-[#8a919e]">
                  {section.group}
                </p>
                <div className="space-y-1">
                  {section.items.map((item) => (
                    <NavLink key={item.href} item={item} pathname={pathname} onNavigate={closeMobileNav} />
                  ))}
                </div>
              </div>
            ))}
            {filteredNavItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#404752]/60 px-3 py-4 text-[12px] leading-4 text-[#8a919e]">
                Không có mục phù hợp.
              </p>
            ) : null}
          </div>
        </nav>

        <div className="mt-4 border-t border-[#404752]/20 pt-3">
          <p className="px-3 pb-2 text-[11px] font-medium uppercase leading-[14px] tracking-[0.08em] text-[#8a919e]">Lối tắt</p>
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
              ref={mobileMenuButtonRef}
              aria-label="Mở menu quản trị"
              aria-controls="admin-sidebar"
              aria-expanded={mobileOpen}
              className="admin-icon-button inline-flex min-h-11 min-w-11 items-center justify-center lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu aria-hidden size={21} />
            </button>
            <form role="search" ref={searchBoxRef} className="relative min-w-0 flex-1" onSubmit={submitNavSearch}>
              <Search aria-hidden size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8a919e]" />
              <input
                ref={searchInputRef}
                role="combobox"
                aria-label="Tìm kiếm menu quản trị"
                aria-expanded={searchOpen && normalizedQuery.length > 0}
                aria-controls="admin-nav-search-results"
                aria-autocomplete="list"
                aria-activedescendant={searchOpen && searchTargets[activeIndex] ? `admin-nav-option-${activeIndex}` : undefined}
                className="admin-shell-search pl-9 pr-14"
                placeholder="Tìm trang quản trị… (Ctrl K)"
                type="search"
                value={navQuery}
                onChange={(event) => {
                  setNavQuery(event.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => {
                  if (navQuery) setSearchOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((index) => Math.min(Math.max(searchTargets.length - 1, 0), index + 1));
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((index) => Math.max(0, index - 1));
                  } else if (event.key === "Escape") {
                    event.stopPropagation();
                    if (navQuery) setNavQuery("");
                    setSearchOpen(false);
                  }
                }}
              />
              <kbd className="pointer-events-none absolute right-9 top-1/2 z-10 hidden -translate-y-1/2 rounded border border-[#404752]/60 bg-[#0b1726] px-1.5 py-0.5 text-[10px] font-medium text-[#8a919e] sm:block">
                Ctrl K
              </kbd>
              {navQuery ? (
                <button
                  type="button"
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-1.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#8a919e] transition-colors hover:bg-[#1c2b3c]/70 hover:text-[#d4e4fa]"
                  onClick={() => {
                    setNavQuery("");
                    setSearchOpen(false);
                    searchInputRef.current?.focus();
                  }}
                >
                  <X aria-hidden size={15} />
                </button>
              ) : null}
              {searchOpen && normalizedQuery ? (
                <div
                  id="admin-nav-search-results"
                  role="listbox"
                  aria-label="Kết quả tìm kiếm menu"
                  className="absolute inset-x-0 top-[calc(100%+6px)] z-50 rounded-xl border border-[#404752]/50 bg-[#0d1c2d] p-1.5 shadow-2xl"
                >
                  {searchTargets.length === 0 ? (
                    <p className="px-3 py-2.5 text-[12px] text-[#8a919e]">Không có mục phù hợp.</p>
                  ) : (
                    searchTargets.map((target, index) => {
                      const Icon = target.icon;
                      const active = index === activeIndex;
                      return (
                        <button
                          key={target.href}
                          id={`admin-nav-option-${index}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => goToSearchTarget(target)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12px] transition-colors ${
                            active ? "bg-[#1c2b3c] text-[#a2c9ff]" : "text-[#c0c7d4] hover:bg-[#1c2b3c]/60"
                          }`}
                        >
                          <Icon aria-hidden size={16} className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{target.label}</span>
                          {active ? <span className="text-[10px] text-[#8a919e]">Enter ↵</span> : null}
                        </button>
                      );
                    })
                  )}
                </div>
              ) : null}
            </form>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link href={notificationHref} aria-label={notificationLabel} className="admin-icon-button inline-flex min-h-11 min-w-11 items-center justify-center relative">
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
              className="admin-icon-button inline-flex min-h-11 min-w-11 items-center justify-center"
              onClick={() => {
                loggingOutRef.current = true;
                logout();
                router.replace("/login");
              }}
            >
              <LogOut aria-hidden size={20} />
            </button>
          </div>
        </header>

        <main id="admin-main" tabIndex={-1} className="w-full flex-1 px-4 py-4 outline-none sm:px-8 sm:py-8">
          <div className="mx-auto max-w-[1600px]">
            {pathname !== "/admin" ? <h1 className="sr-only">{pageLabel}</h1> : null}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
