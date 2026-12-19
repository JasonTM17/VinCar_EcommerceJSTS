"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calendar, LogOut, Menu, Moon, ReceiptText, Search, ShieldCheck, Store, Sun, User as UserIcon, X } from "lucide-react";
import { useStorefront } from "@/components/storefront/storefront-context";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { BRAND_MARK_IMAGE } from "@/lib/car-assets";
import { useAuth } from "@/hooks/useAuth";
import {
  HEADER_TOOLS,
  NAV_DESTINATIONS,
  SHOWCASE_SEGMENTS,
  TECHNOLOGIES,
  showcaseCards,
  type NavId,
} from "@/lib/storefront-ui";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export function Header() {
  const pathname = usePathname() ?? "/";
  const { user, token, isLoggedIn, logout } = useAuth();
  const { overlay, theme, vehicles, openMenu, toggleNarrow, openTool, dismiss, toggleTheme } = useStorefront();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dark = theme === "dark";
  const cards = showcaseCards(vehicles);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const utm = params.get("utm_campaign") || params.get("campaign");
    if (utm?.trim()) localStorage.setItem(STORAGE_KEYS.utmCampaign, utm.trim());
  }, [pathname]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const bar = dark ? "border-white/10 bg-[#0B0B0C]/95 text-[#F5F3EE]" : "border-slate-200 bg-white/95 text-slate-800";
  const muted = dark ? "text-[#F5F3EE]/75 hover:text-white" : "text-slate-600 hover:text-slate-950";

  return (
    <header className={`sticky top-0 z-50 border-b backdrop-blur-xl ${bar}`}>
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-4 min-[360px]:gap-3 lg:px-10">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="Lạc Việt EV">
          <img src={BRAND_MARK_IMAGE} alt="" width={32} height={32} loading="eager" fetchPriority="high" decoding="async" className="h-8 w-8 rounded-full object-cover" />
          <span className="hidden text-sm font-bold tracking-[0.16em] min-[360px]:inline">LẠC VIỆT</span>
        </Link>
        <div className="ml-auto hidden items-center gap-1 lg:flex">
          {HEADER_TOOLS.filter((tool) => tool.id !== "intro-film").map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => openTool(tool.id, tool.id === "tech-detail" ? { techId: TECHNOLOGIES[0].id } : undefined)}
              className={`rounded-full px-2.5 py-1.5 text-xs font-medium ${muted}`}
            >
              {tool.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={toggleTheme} aria-label={dark ? "Chuyển giao diện sáng" : "Chuyển giao diện tối"} className={`ml-auto shrink-0 rounded-full p-2 lg:ml-0 ${muted}`}>
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => openTool("search")} aria-label="Tìm kiếm" className={`shrink-0 rounded-full p-2 lg:hidden ${muted}`}>
          <Search className="h-4 w-4" />
        </button>
        <Link href="/test-drive" className="hidden items-center gap-1 rounded-full bg-[#0066CC] px-3 py-1.5 text-xs font-semibold text-white sm:inline-flex">
          <Calendar className="h-3.5 w-3.5" />
          Đặt lái thử
        </Link>
        {isLoggedIn ? (
          <>
          <NotificationBell token={token} />
          <div className="relative" ref={dropdownRef}>
            <button type="button" aria-expanded={userMenuOpen} aria-label="Tài khoản" onClick={() => setUserMenuOpen((open) => !open)} className={`rounded-full px-2 py-1 text-xs font-semibold ${dark ? "bg-white/10" : "bg-slate-100"}`}>
              {user?.name?.[0]?.toUpperCase() ?? "U"}
            </button>
            {userMenuOpen && (
              <div className="absolute right-0 z-50 mt-2 w-60 rounded-xl border border-slate-200 bg-white py-2 text-xs text-slate-800 shadow-2xl">
                <div className="border-b border-slate-100 px-4 py-2">
                  <p className="truncate font-bold">{user?.name}</p>
                  <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
                </div>
                <Link href="/me" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
                  <ReceiptText className="h-4 w-4" /> Đơn đặt cọc của tôi
                </Link>
                {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER") && (
                  <Link href="/admin" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 px-4 py-2.5 font-semibold text-[#0066CC] hover:bg-blue-50">
                    <ShieldCheck className="h-4 w-4" /> Trung tâm điều hành
                  </Link>
                )}
                {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER" || user?.role === "SELLER") && (
                  <Link href="/seller" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
                    <Store className="h-4 w-4" /> Cổng bán hàng
                  </Link>
                )}
                <button type="button" onClick={() => { logout(); setUserMenuOpen(false); }} className="flex w-full items-center gap-2 px-4 py-2 text-left font-semibold text-red-600 hover:bg-red-50">
                  <LogOut className="h-4 w-4" /> Đăng xuất
                </button>
              </div>
            )}
          </div>
          </>
        ) : (
          <Link href="/login" aria-label="Đăng nhập Lạc Việt ID" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${dark ? "bg-white/10" : "bg-slate-100"}`}>
            <UserIcon className="h-4 w-4" />
          </Link>
        )}
        <button type="button" className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold lg:hidden ${muted}`} aria-expanded={overlay.narrowOpen} aria-label="Mở menu" onClick={toggleNarrow}>
          {overlay.narrowOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          Menu
        </button>
      </div>

      <div className={`hidden border-t lg:block ${dark ? "border-white/10 bg-white/[0.05]" : "border-slate-200 bg-slate-50"}`}>
        <nav aria-label="Điều hướng chính" className="mx-auto flex h-12 max-w-[1440px] items-center gap-6 px-4 lg:px-10">
          {NAV_DESTINATIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-expanded={overlay.menuId === item.id}
              onClick={() => openMenu(item.id)}
              className={`border-b-2 py-3 text-sm font-semibold ${overlay.menuId === item.id ? "border-[#0066CC]" : "border-transparent"} ${muted}`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      {overlay.narrowOpen && (
        <nav aria-label="Điều hướng chính" className="border-t px-4 py-3 lg:hidden">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide">Mục lục</p>
            <button type="button" aria-label="Đóng" onClick={dismiss} className="rounded-full p-2">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-col">
            {NAV_DESTINATIONS.map((item) => (
              <button key={item.id} type="button" onClick={() => openMenu(item.id)} className="py-2 text-left text-sm font-medium">
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 border-t pt-3">
            {HEADER_TOOLS.map((tool) => (
              <button key={tool.id} type="button" onClick={() => openTool(tool.id)} className="rounded-full border px-2.5 py-1 text-xs">
                {tool.label}
              </button>
            ))}
          </div>
        </nav>
      )}

      {overlay.menuId && <MegaPanel menuId={overlay.menuId} cards={cards} onClose={dismiss} openTool={openTool} />}
    </header>
  );
}

function MegaPanel({
  menuId,
  cards,
  onClose,
  openTool,
}: {
  menuId: NavId;
  cards: ReturnType<typeof showcaseCards>;
  onClose: () => void;
  openTool: (id: (typeof HEADER_TOOLS)[number]["id"], patch?: { modelSlug?: string; techId?: string; costTab?: "finance" }) => void;
}) {
  return (
    <div className="border-t border-slate-200 bg-white text-slate-900 shadow-2xl">
      <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl">{NAV_DESTINATIONS.find((item) => item.id === menuId)?.label}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded-full p-2 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        {menuId === "san-pham" && <ProductMenu cards={cards} onClose={onClose} />}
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

function ProductMenu({ cards, onClose }: { cards: ReturnType<typeof showcaseCards>; onClose: () => void }) {
  const [segment, setSegment] = useState<string | null>(null);
  const visible = cards.filter((card) => !segment || card.segment === segment).slice(0, 9);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Phân khúc">
        <button type="button" aria-pressed={segment === null} onClick={() => setSegment(null)} className={segmentChip(segment === null)}>
          Tất cả
        </button>
        {SHOWCASE_SEGMENTS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={segment === item.id}
            onClick={() => setSegment(item.id)}
            className={segmentChip(segment === item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-slate-500">Chưa có xe trong phân khúc này.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((card) => (
            <Link key={card.slug} href={`/vehicles/${card.slug}`} onClick={onClose} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3 hover:border-[#0066CC]">
              {card.image ? <img src={card.image} alt="" width={80} height={48} loading="lazy" decoding="async" className="h-12 w-20 object-contain" /> : null}
              <span>
                <span className="block text-sm font-semibold">{card.name}</span>
                <span className="text-xs text-[#0066CC]">{card.priceLabel}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function segmentChip(active: boolean) {
  return active ? "rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold text-white" : "rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600";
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
