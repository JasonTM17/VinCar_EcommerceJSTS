"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calculator,
  Calendar,
  GitCompare,
  Glasses,
  LogOut,
  Menu,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  User as UserIcon,
  X,
  type LucideIcon,
} from "lucide-react";
import { useStorefront } from "@/components/storefront/storefront-context";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { BRAND_MARK_IMAGE } from "@/lib/car-assets";
import { useAuth } from "@/hooks/useAuth";
import {
  HEADER_TOOLS,
  NAV_DESTINATIONS,
  TECHNOLOGIES,
  type NavId,
} from "@/lib/storefront-ui";

// Global tools that complement the five destination menus. "Chi tiết sản
// phẩm", "Chi tiết công nghệ", "Showroom" and "Đăng ký lái thử" already live
// inside those menus / the primary CTA, so repeating them here only cluttered
// the header and created duplicate entry points.
const UTILITY_TOOL_IDS = ["vr-showroom", "compare", "cost-estimator", "search"] as const;
const UTILITY_TOOLS = HEADER_TOOLS.filter((tool) => (UTILITY_TOOL_IDS as readonly string[]).includes(tool.id));
const UTILITY_TOOL_ICONS: Partial<Record<(typeof HEADER_TOOLS)[number]["id"], LucideIcon>> = {
  "vr-showroom": Glasses,
  compare: GitCompare,
  "cost-estimator": Calculator,
  search: Search,
};

export function Header() {
  const { user, token, isLoggedIn, logout } = useAuth();
  const { overlay, openMenu, toggleNarrow, openTool, dismiss } = useStorefront();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const narrowWasOpenRef = useRef(false);
  const pathname = usePathname();

  // Mobile menu behaves like a dialog while body scroll is locked: focus moves
  // to its first control, stays inside on Tab, and returns to the toggle on
  // Escape/close so keyboard users are never dropped onto <body>.
  useEffect(() => {
    if (!overlay.narrowOpen) {
      if (narrowWasOpenRef.current) {
        narrowWasOpenRef.current = false;
        menuToggleRef.current?.focus();
      }
      return;
    }
    narrowWasOpenRef.current = true;
    const nav = mobileNavRef.current;
    const focusables = () =>
      Array.from(nav?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
    const frame = window.requestAnimationFrame(() => focusables()[0]?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !nav?.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !nav?.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [overlay.narrowOpen, dismiss]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setUserMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const muted = "text-slate-600 hover:text-slate-950";

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 text-slate-800 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-1 px-3 min-[360px]:gap-2 sm:gap-3 sm:px-4 lg:px-10">
        <Link href="/" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2" aria-label="Lạc Việt EV">
          <img src={BRAND_MARK_IMAGE} alt="" width={32} height={32} loading="eager" fetchPriority="high" decoding="async" className="h-8 w-8 rounded-full object-cover" />
          <span className="hidden text-sm font-bold tracking-[0.16em] min-[480px]:inline">LẠC VIỆT</span>
        </Link>
        <div className="ml-auto hidden items-center gap-0.5 lg:flex">
          {UTILITY_TOOLS.map((tool) => {
            const Icon = UTILITY_TOOL_ICONS[tool.id];
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => openTool(tool.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors hover:bg-slate-100 ${muted}`}
              >
                {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                {tool.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => openTool("search")}
          aria-label="Tìm kiếm"
          className={`ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full p-2 lg:ml-0 lg:hidden ${muted}`}
        >
          <Search className="h-4 w-4" />
        </button>
        <Link href="/test-drive" className="hidden min-h-11 items-center gap-1 rounded-full bg-[#0066CC] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#0052A3] sm:inline-flex">
          <Calendar className="h-3.5 w-3.5" />
          Đăng ký lái thử
        </Link>
        <Link
          href="/cart"
          aria-label="Giỏ hàng"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200"
        >
          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Giỏ hàng</span>
        </Link>
        {isLoggedIn ? (
          <>
            <NotificationBell token={token} />
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                aria-expanded={userMenuOpen}
                aria-label="Tài khoản"
                onClick={() => setUserMenuOpen((open) => !open)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-slate-100 px-2 py-2 text-xs font-semibold text-slate-800"
              >
                {user?.name?.[0]?.toUpperCase() ?? "U"}
              </button>
              {userMenuOpen && (
                <div className="absolute right-0 z-50 mt-2 w-60 rounded-xl border border-slate-200 bg-white py-2 text-xs text-slate-800 shadow-2xl">
                  <div className="border-b border-slate-100 px-4 py-2">
                    <p className="truncate font-bold">{user?.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
                  </div>
                  <Link href="/me" onClick={() => setUserMenuOpen(false)} className="flex min-h-10 items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
                    <ReceiptText className="h-4 w-4" /> Đơn đặt cọc của tôi
                  </Link>
                  {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER") && (
                    <Link href="/admin" onClick={() => setUserMenuOpen(false)} className="flex min-h-10 items-center gap-2 px-4 py-2.5 font-semibold text-[#0066CC] hover:bg-blue-50">
                      <ShieldCheck className="h-4 w-4" /> Trung tâm điều hành
                    </Link>
                  )}
                  {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER" || user?.role === "SELLER") && (
                    <Link href="/seller" onClick={() => setUserMenuOpen(false)} className="flex min-h-10 items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
                      <Store className="h-4 w-4" /> Cổng bán hàng
                    </Link>
                  )}
                  <button type="button" onClick={() => { logout(); setUserMenuOpen(false); }} className="flex min-h-10 w-full items-center gap-2 px-4 py-2 text-left font-semibold text-red-600 hover:bg-red-50">
                    <LogOut className="h-4 w-4" /> Đăng xuất
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <Link
            href="/login"
            aria-label="Đăng nhập Lạc Việt ID"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-slate-100 px-0 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 sm:w-auto sm:px-3"
          >
            <UserIcon className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Đăng nhập</span>
          </Link>
        )}
        <button
          ref={menuToggleRef}
          type="button"
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 min-h-11 min-w-11 text-xs font-semibold lg:hidden ${muted}`}
          aria-expanded={overlay.narrowOpen}
          aria-controls="mobile-nav"
          aria-label={overlay.narrowOpen ? "Đóng menu" : "Mở menu"}
          onClick={toggleNarrow}
        >
          {overlay.narrowOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span className="hidden sm:inline">Menu</span>
        </button>
      </div>

      <div className="hidden border-t border-slate-200 bg-slate-50 lg:block">
        <nav aria-label="Điều hướng chính" className="mx-auto flex h-12 max-w-[1440px] items-center gap-6 px-4 lg:px-10">
          {NAV_DESTINATIONS.map((item) =>
            item.id === "san-pham" ? (
              <Link
                key={item.id}
                href="/"
                aria-current={pathname === "/" ? "page" : undefined}
                className={`border-b-2 py-3 text-sm font-semibold transition-colors ${pathname === "/" ? "border-[#0066CC] text-slate-950" : "border-transparent text-slate-600 hover:text-slate-950"}`}
              >
                {item.label}
              </Link>
            ) : (
              <button
                key={item.id}
                type="button"
                aria-expanded={overlay.menuId === item.id}
                aria-haspopup="true"
                aria-controls={overlay.menuId === item.id ? "mega-panel" : undefined}
                onClick={() => openMenu(item.id)}
                className={`border-b-2 py-3 text-sm font-semibold transition-colors ${overlay.menuId === item.id ? "border-[#0066CC] text-slate-950" : "border-transparent text-slate-600 hover:text-slate-950"}`}
              >
                {item.label}
              </button>
            ),
          )}
        </nav>
      </div>

      {overlay.narrowOpen && !overlay.menuId && (
        <nav
          ref={mobileNavRef}
          id="mobile-nav"
          aria-label="Menu di động"
          className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-slate-200 bg-white px-4 py-3 lg:hidden"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">Mục lục</p>
            <button type="button" aria-label="Đóng" onClick={dismiss} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 text-slate-600">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-1 flex flex-col">
            {NAV_DESTINATIONS.map((item) =>
              item.id === "san-pham" ? (
                <Link
                  key={item.id}
                  href="/"
                  onClick={dismiss}
                  aria-current={pathname === "/" ? "page" : undefined}
                  className="min-h-11 py-2.5 text-left text-sm font-medium text-slate-800"
                >
                  {item.label}
                </Link>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  aria-expanded={overlay.menuId === item.id}
                  aria-controls={overlay.menuId === item.id ? "mega-panel" : undefined}
                  onClick={() => openMenu(item.id)}
                  className="min-h-11 py-2.5 text-left text-sm font-medium text-slate-800"
                >
                  {item.label}
                </button>
              ),
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
            {UTILITY_TOOLS.map((tool) => (
              <button key={tool.id} type="button" onClick={() => openTool(tool.id)} className="min-h-10 rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-700">
                {tool.label}
              </button>
            ))}
          </div>
          <Link
            href="/test-drive"
            onClick={dismiss}
            className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#0066CC] px-4 text-sm font-semibold text-white"
          >
            <Calendar className="h-4 w-4" />
            Đăng ký lái thử
          </Link>
        </nav>
      )}

      {overlay.menuId && <MegaPanel menuId={overlay.menuId} onClose={dismiss} openTool={openTool} />}
    </header>
  );
}

function MegaPanel({
  menuId,
  onClose,
  openTool,
}: {
  menuId: NavId;
  onClose: () => void;
  openTool: (id: (typeof HEADER_TOOLS)[number]["id"], patch?: { modelSlug?: string; techId?: string; costTab?: "finance" }) => void;
}) {
  return (
    <div id="mega-panel" role="region" aria-label={NAV_DESTINATIONS.find((item) => item.id === menuId)?.label} className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-slate-200 bg-white text-slate-900 shadow-2xl">
      <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl">{NAV_DESTINATIONS.find((item) => item.id === menuId)?.label}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        {menuId === "cong-nghe" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {TECHNOLOGIES.map((tech) => (
              <button key={tech.id} type="button" onClick={() => openTool("tech-detail", { techId: tech.id })} className="rounded-2xl border border-slate-200 p-4 text-left hover:border-[#0066CC]">
                <span className="block font-semibold">{tech.label}</span>
                <span className="mt-1 block text-sm text-slate-600">{tech.summary}</span>
              </button>
            ))}
          </div>
        )}
        {menuId === "dich-vu" && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <PanelLink href="/services" label="Bảo dưỡng & hậu mãi" onClick={onClose} />
            <PanelLink href="/service" label="Đặt lịch bảo dưỡng" onClick={onClose} />
            <PanelLink href="/charging" label="Sạc VIETCHARGE" onClick={onClose} />
            <PanelLink href="/on-road" label="Dự toán lăn bánh" onClick={onClose} />
            <PanelButton label="Đăng ký lái thử" onClick={() => openTool("test-drive")} />
            <PanelButton label="Ước tính trả góp" onClick={() => openTool("cost-estimator", { costTab: "finance" })} />
            <PanelButton label="So sánh xe" onClick={() => openTool("compare")} />
            <PanelButton label="Showroom VR" onClick={() => openTool("vr-showroom")} />
          </div>
        )}
        {menuId === "tin-tuc" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <PanelLink href="/cms/chinh-sach-bao-hanh" label="Chính sách bảo hành" onClick={onClose} />
            <PanelLink href="/cms/huong-dan-dat-coc" label="Hướng dẫn đặt cọc" onClick={onClose} />
            <PanelLink href="/cms/thue-pin-va-tra-gop" label="Thuê pin & trả góp" onClick={onClose} />
            <PanelLink href="/cms/chinh-sach-doi-xe-cu" label="Đổi xe cũ lấy xe mới" onClick={onClose} />
            <PanelLink href="/cms/huong-dan-sac-pin" label="Hướng dẫn sạc pin" onClick={onClose} />
            <PanelLink href="/cms/huong-dan-lai-thu" label="Đặt lịch lái thử" onClick={onClose} />
            <PanelLink href="/cms/cam-ket-dich-vu-showroom" label="Cam kết dịch vụ" onClick={onClose} />
            <PanelLink href="/recommend" label="Gợi ý chọn xe" onClick={onClose} hard />
          </div>
        )}
        {menuId === "ve-lac-viet" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-sm leading-7 text-slate-600">Lạc Việt EV là showroom ô tô điện thuần Việt: cấu hình, dự toán và đặt cọc trên cùng một hành trình.</p>
            <div className="grid gap-3">
              <PanelLink href="/dealers" label="Hệ thống showroom" onClick={onClose} />
              <PanelLink href="/recommend" label="Gợi ý chọn xe" onClick={onClose} hard />
              <PanelButton label="Phim giới thiệu" onClick={() => openTool("intro-film")} />
              <PanelButton label="Không gian VR" onClick={() => openTool("vr-showroom")} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PanelLink({ href, label, onClick, hard }: { href: string; label: string; onClick: () => void; hard?: boolean }) {
  // `hard` renders a plain anchor so the browser creates a FRESH document for
  // the target — required for /recommend, whose Permissions-Policy override
  // (microphone=(self)) only applies at document load, not on soft navigation.
  const className = "rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold hover:border-[#0066CC]";
  if (hard) {
    return (
      <a href={href} onClick={onClick} className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link href={href} onClick={onClick} className={className}>
      {label}
    </Link>
  );
}

function PanelButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-2xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold hover:border-[#0066CC]">
      {label}
    </button>
  );
}
