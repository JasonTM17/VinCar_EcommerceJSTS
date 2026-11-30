"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Calendar,
  ChevronRight,
  LogOut,
  MapPin,
  ReceiptText,
  Search,
  ShieldCheck,
  Store,
  User as UserIcon,
  X,
} from "lucide-react";
import { BRAND_MARK_IMAGE } from "@/lib/car-assets";
import { VINFAST_MODELS_PREVIEW } from "@/lib/constants";
import { useAuth } from "@/hooks/useAuth";

export function Header() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { user, isLoggedIn, logout } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [heroLight, setHeroLight] = useState<boolean | null>(pathname === "/" ? false : null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const isDarkCampaign = pathname.startsWith("/vehicles/");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const utm = params.get("utm_campaign") || params.get("campaign");
    if (utm?.trim()) localStorage.setItem("autonova_utm_campaign", utm.trim());
  }, [pathname]);

  useEffect(() => {
    const onTone = (e: Event) => setHeroLight((e as CustomEvent).detail?.light ?? null);
    window.addEventListener("hero-tone", onTone);
    return () => window.removeEventListener("hero-tone", onTone);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMegaMenuOpen(false);
        setSearchOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  const overHero = pathname === "/" && heroLight !== null && !scrolled && !megaMenuOpen;
  const isOverDarkHero = overHero && !heroLight;
  const isOverLightHero = overHero && heroLight;
  const isDarkTone = isDarkCampaign || isOverDarkHero;
  const useFixedHeader = pathname === "/" || isDarkCampaign;

  const filteredModels = VINFAST_MODELS_PREVIEW.filter((m) =>
    `${m.name} ${m.segment}`.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  return (
    <>
      <header
        className={`${useFixedHeader ? "fixed" : "sticky"} top-0 inset-x-0 z-50 transition-all duration-300 border-b ${
          isOverDarkHero
            ? "bg-gradient-to-b from-black/45 via-black/15 to-transparent border-transparent text-[#F5F3EE]"
            : isOverLightHero
              ? "bg-gradient-to-b from-white/40 to-transparent border-transparent text-[#141414]"
              : isDarkCampaign
                ? "bg-[#0B0B0C]/90 backdrop-blur-xl saturate-150 border-[#C9C5BD]/15 text-[#F5F3EE]"
                : scrolled || megaMenuOpen
                  ? "bg-white/95 backdrop-blur-xl saturate-150 border-slate-200/80 shadow-sm text-slate-800"
                  : "bg-white/92 backdrop-blur-md border-slate-200/70 text-slate-800"
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-12 h-16 flex items-center justify-between gap-2">
          <nav
            className={`hidden md:flex items-center space-x-5 lg:space-x-7 text-[13px] font-medium ${
              isDarkTone
                ? "text-[#F5F3EE]/85"
                : isOverLightHero
                  ? "text-[#141414]/85"
                  : "text-slate-600"
            }`}
          >
            <button
              type="button"
              onClick={() => setMegaMenuOpen((prev) => !prev)}
              className={`transition py-5 border-b-2 cursor-pointer whitespace-nowrap ${
                isDarkTone
                  ? megaMenuOpen
                    ? "border-[#C9C5BD] text-white"
                    : "border-transparent hover:text-white"
                  : isOverLightHero
                    ? megaMenuOpen
                      ? "border-[#141414] text-black"
                      : "border-transparent hover:text-black"
                    : megaMenuOpen
                      ? "border-[#0066CC] text-slate-950"
                      : "border-transparent hover:text-slate-950"
              }`}
            >
              Các dòng xe
            </button>
            <Link
              href={pathname === "/" ? "#lineup" : "/vehicles"}
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 whitespace-nowrap ${
                isDarkTone ? "hover:text-white" : isOverLightHero ? "hover:text-black" : "hover:text-slate-950"
              }`}
            >
              Chọn xe &amp; Giá
            </Link>
            <Link
              href="/on-road"
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 whitespace-nowrap ${
                isDarkTone ? "hover:text-white" : isOverLightHero ? "hover:text-black" : "hover:text-slate-950"
              }`}
            >
              Lăn bánh
            </Link>
            <Link
              href="/finance"
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 whitespace-nowrap ${
                isDarkTone ? "hover:text-white" : isOverLightHero ? "hover:text-black" : "hover:text-slate-950"
              }`}
            >
              Trả góp
            </Link>
          </nav>

          <Link
            href="/"
            onClick={() => setMegaMenuOpen(false)}
            className="flex items-center space-x-2.5 group shrink-0"
            aria-label="Lạc Việt EV Home"
          >
            <div
              className={`w-9 h-9 rounded-full border overflow-hidden bg-black flex items-center justify-center ${
                isDarkTone ? "border-white/25" : "border-slate-200/70"
              }`}
            >
              <img
                src={BRAND_MARK_IMAGE}
                alt="Lạc Việt EV"
                width={36}
                height={36}
                decoding="async"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex flex-col leading-none">
              <span
                className={`text-sm font-bold tracking-[0.18em] whitespace-nowrap ${
                  isDarkTone ? "text-[#F5F3EE]" : isOverLightHero ? "text-[#141414]" : "text-slate-950"
                }`}
              >
                LẠC VIỆT
              </span>
              <span
                className={`text-[9px] font-semibold tracking-[0.26em] mt-0.5 whitespace-nowrap ${
                  isDarkTone ? "text-[#C9C5BD]" : isOverLightHero ? "text-[#141414]/75" : "text-[#0066CC]"
                }`}
              >
                ELECTRIC
              </span>
            </div>
          </Link>

          <div
            className={`flex items-center space-x-2 sm:space-x-3 lg:space-x-4 shrink-0 ${
              isDarkTone ? "text-[#F5F3EE]/90" : isOverLightHero ? "text-[#141414]/90" : "text-slate-700"
            }`}
          >
            <Link
              href="/dealers"
              className={`hidden xl:flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 rounded-full transition whitespace-nowrap ${
                isDarkTone
                  ? "hover:text-white hover:bg-white/10"
                  : isOverLightHero
                    ? "hover:text-black hover:bg-black/10"
                    : "hover:bg-slate-100"
              }`}
            >
              <MapPin
                className={`w-3.5 h-3.5 ${
                  isDarkTone ? "text-[#C9C5BD]" : isOverLightHero ? "text-[#141414]" : "text-[#0066CC]"
                }`}
              />
              <span>Showroom &amp; Sạc</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                setMegaMenuOpen(false);
              }}
              className={`p-2 rounded-full transition cursor-pointer ${
                isDarkTone
                  ? "text-[#F5F3EE]/90 hover:text-white hover:bg-white/10"
                  : isOverLightHero
                    ? "text-[#141414] hover:bg-black/10"
                    : "hover:bg-slate-100 text-slate-700"
              }`}
              aria-label="Tìm kiếm xe"
            >
              <Search className="w-4 h-4" />
            </button>

            <Link
              href="/test-drive"
              className={`inline-flex items-center space-x-1.5 text-xs font-semibold px-3.5 sm:px-4 py-2 transition whitespace-nowrap ${
                isDarkCampaign
                  ? "rounded-[2px] bg-[#C9C5BD] text-[#0B0B0C] hover:bg-[#F5F3EE]"
                  : isOverDarkHero
                    ? "rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-white shadow-lg shadow-black/25"
                    : isOverLightHero
                      ? "rounded-full bg-[#141414] hover:bg-[#0066CC] text-[#F5F3EE]"
                      : "rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Đặt lái thử</span>
            </Link>

            {isLoggedIn ? (
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-label="Tài khoản"
                  className={`inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs font-semibold transition cursor-pointer ${
                    isDarkTone ? "bg-white/15 text-white hover:bg-white/25" : "bg-slate-100 text-slate-800 hover:bg-slate-200"
                  }`}
                >
                  <span className="w-6 h-6 rounded-full bg-[#0066CC] text-white flex items-center justify-center text-[11px] font-bold">
                    {user?.name ? user.name[0].toUpperCase() : "U"}
                  </span>
                  <span className="hidden lg:inline max-w-[100px] truncate">{user?.name}</span>
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 bg-white text-slate-800 rounded-xl shadow-2xl border border-slate-200 py-2 z-50 text-xs">
                    <div className="px-4 py-2 border-b border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900 truncate">{user?.name}</p>
                        {user?.role && (
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            {user.role === "ADMIN"
                              ? "Admin"
                              : user.role === "DEALER_MANAGER"
                                ? "Quản lý"
                                : user.role === "SELLER"
                                  ? "Seller"
                                  : "Khách"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
                    </div>
                    <Link
                      href="/me"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-4 py-2.5 text-slate-700 hover:bg-slate-50 hover:text-[#0066CC]"
                    >
                      <ReceiptText className="w-4 h-4" />
                      <span>Đơn đặt cọc của tôi</span>
                    </Link>
                    <Link
                      href="/me?tab=testdrives"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-4 py-2.5 text-slate-700 hover:bg-slate-50 hover:text-[#0066CC]"
                    >
                      <Calendar className="w-4 h-4" />
                      <span>Lịch hẹn lái thử</span>
                    </Link>
                    {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER") && (
                      <>
                        <Link
                          href="/admin"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-[#0066CC] font-semibold hover:bg-blue-50"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>{user?.role === "ADMIN" ? "Trung tâm Điều hành & Doanh số" : "Bảng điều hành Khu vực"}</span>
                        </Link>
                        <Link
                          href="/seller"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-slate-700 font-semibold hover:bg-blue-50 hover:text-[#0066CC]"
                        >
                          <Store className="w-4 h-4" />
                          <span>Theo dõi KPI từng Showroom</span>
                        </Link>
                      </>
                    )}
                    {user?.role === "SELLER" && (
                      <Link
                        href="/seller"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-4 py-2.5 text-[#0066CC] font-semibold hover:bg-blue-50"
                      >
                        <Store className="w-4 h-4" />
                        <span>Cổng chỉ số bán hàng Seller</span>
                      </Link>
                    )}
                    <div className="border-t border-slate-100 my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        logout();
                        setUserMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-4 py-2 text-red-600 hover:bg-red-50 text-left font-semibold cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href="/login"
                aria-label="Đăng nhập Lạc Việt ID"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                  isDarkTone ? "bg-white/15 hover:bg-white/25 text-white" : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                }`}
              >
                <UserIcon className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>

        {/* Mobile sub-nav strip (no wrap / clean horizontal scroll) */}
        <div
          className={`md:hidden border-t px-4 py-2 flex items-center gap-4 text-xs font-medium overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            isDarkTone
              ? "border-white/10 bg-[#0B0B0C]/85 text-[#F5F3EE]"
              : "border-slate-200/70 bg-white/95 text-slate-700"
          }`}
        >
          <Link href="/vehicles">Các dòng xe</Link>
          <Link href="/charging">VIETCHARGE</Link>
          <Link href="/on-road">Lăn bánh</Link>
          <Link href="/finance">Trả góp</Link>
          <Link href="/compare">So sánh</Link>
          <Link href="/dealers">Showroom</Link>
          <Link href="/services">Hậu mãi</Link>
        </div>

        {megaMenuOpen && (
          <div className="bg-white text-slate-900 border-b border-slate-200 shadow-2xl">
            <div className="max-w-[1440px] mx-auto px-6 lg:px-12 py-8">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="font-display text-2xl font-medium text-slate-950">
                    Dòng Ô tô Điện LẠC VIỆT EV
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chọn mẫu xe để xem cấu hình 360°, giá lăn bánh và đặt cọc giữ chỗ ưu tiên.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMegaMenuOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-900 rounded-full hover:bg-slate-100 cursor-pointer"
                  aria-label="Đóng menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {VINFAST_MODELS_PREVIEW.map((car) => (
                  <Link
                    key={car.slug}
                    href={`/vehicles/${car.slug}`}
                    onClick={() => setMegaMenuOpen(false)}
                    className="group p-4 rounded-2xl border border-slate-200 hover:border-[#0066CC] hover:shadow-md transition flex items-center gap-4 bg-white"
                  >
                    <img
                      src={
                        car.slug === "vf-7"
                          ? "/assets/cars/lv-sport-gt.webp"
                          : car.slug === "vf-5-plus"
                            ? "/assets/cars/lv-urban-c5.webp"
                            : car.slug === "vf-3"
                              ? "/assets/cars/lv-mini-m4.webp"
                              : car.slug === "vf-6"
                                ? "/assets/cars/lv-5-suv.webp"
                                : car.slug === "vf-9"
                                  ? "/assets/cars/lv-7-mpv.webp"
                                  : "/assets/cars/lv-cargo-v9.webp"
                      }
                      alt={car.name}
                      className="w-28 h-16 object-contain shrink-0 group-hover:scale-105 transition"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0066CC]">
                        {car.segment}
                      </span>
                      <div className="font-display text-lg font-medium text-slate-950 truncate">
                        {car.name}
                      </div>
                      <div className="text-xs font-bold text-slate-700 mt-0.5">{car.priceFrom}</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0066CC] shrink-0" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>

      {searchOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-start justify-center pt-20 px-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center px-5 py-4 border-b border-slate-100 gap-3">
              <Search className="w-5 h-5 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mẫu xe điện Lạc Việt (Sport GT, 5 SUV, 7 MPV, Mini M4...)"
                className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Đóng tìm kiếm"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 p-2">
              {filteredModels.map((car) => (
                <button
                  key={car.slug}
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    router.push(`/vehicles/${car.slug}`);
                  }}
                  className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-50 rounded-xl transition text-left cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{car.name}</div>
                    <div className="text-xs text-slate-500">
                      {car.segment} • {car.rangeKm} km/sạc • {car.seats} chỗ
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#0066CC]">{car.priceFrom}</span>
                </button>
              ))}
              {filteredModels.length === 0 && (
                <div className="py-8 text-center text-sm text-slate-500">
                  Không tìm thấy mẫu xe phù hợp với &ldquo;{searchQuery}&rdquo;
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
