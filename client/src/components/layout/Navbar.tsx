import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calculator,
  Calendar,
  CarFront,
  ChevronDown,
  MapPin,
  Menu,
  Moon,
  Search,
  Shield,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  CostEstimatorTab,
  formatMillionLabel,
  HEADER_MODELS,
  HEADER_TECHNOLOGIES,
  HeaderProductSegment,
  MAIN_NAV_ITEMS,
  MainNavId,
  MegaLinkItem,
  PRODUCT_FILTER_TABS,
  PRODUCT_QUICK_LINKS,
  ProductQuickLink,
  SIMPLE_MEGA_PANELS,
  ToolModalId,
  UTILITY_ITEMS,
} from '../../data/headerToolsData';
import { User } from '../../types/api';
import { CustomerToolsDialogs } from './CustomerToolsDialogs';

interface NavbarProps {
  onOpenTestDrive?: (modelId?: string, showroomId?: string) => void;
  user: User | null;
}

const THEME_STORAGE_KEY = 'lv-theme-mode';

function QuickLinkIcon({ icon }: { icon: ProductQuickLink['icon'] }) {
  switch (icon) {
    case 'calendar':
      return <Calendar className="w-4 h-4 shrink-0" />;
    case 'calculator':
      return <Calculator className="w-4 h-4 shrink-0" />;
    case 'shield':
      return <Shield className="w-4 h-4 shrink-0" />;
    case 'map-pin':
      return <MapPin className="w-4 h-4 shrink-0" />;
  }
}

export const Navbar: React.FC<NavbarProps> = ({ user }) => {
  const navigate = useNavigate();
  const headerRef = useRef<HTMLElement | null>(null);

  const [openMenu, setOpenMenu] = useState<MainNavId | null>(null);
  const [productSegment, setProductSegment] =
    useState<HeaderProductSegment>('Tất cả');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileExpandedNav, setMobileExpandedNav] = useState<MainNavId | null>('san-pham');

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  });

  const [activeModal, setActiveModal] = useState<ToolModalId | null>(null);
  const [costTab, setCostTab] = useState<CostEstimatorTab>('finance');
  const [selectedModelSlug, setSelectedModelSlug] = useState<string | null>(null);
  const [selectedTechId, setSelectedTechId] = useState<string | null>(null);
  const [selectedShowroomId, setSelectedShowroomId] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Bỏ qua lỗi bộ nhớ trình duyệt ở chế độ riêng tư
    }
  }, [theme]);

  const filteredModels = useMemo(() => {
    if (productSegment === 'Tất cả') return HEADER_MODELS;
    return HEADER_MODELS.filter((m) => m.segment === productSegment);
  }, [productSegment]);

  const closeAllPanels = useCallback(() => {
    setOpenMenu(null);
    setMobileMenuOpen(false);
  }, []);

  const openToolModal = useCallback(
    (
      modal: ToolModalId,
      options?: {
        modelSlug?: string;
        techId?: string;
        showroomId?: string;
        costTab?: CostEstimatorTab;
      },
    ) => {
      closeAllPanels();
      if (options?.modelSlug !== undefined) setSelectedModelSlug(options.modelSlug);
      if (options?.techId !== undefined) setSelectedTechId(options.techId);
      if (options?.showroomId !== undefined) setSelectedShowroomId(options.showroomId);
      if (options?.costTab) setCostTab(options.costTab);
      setActiveModal(modal);
    },
    [closeAllPanels],
  );

  const navigateAndClose = useCallback(
    (href: string) => {
      closeAllPanels();
      setActiveModal(null);
      if (href.startsWith('/#')) {
        const hashId = href.slice(2);
        navigate('/');
        window.setTimeout(() => {
          document.getElementById(hashId)?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      } else {
        navigate(href);
      }
    },
    [closeAllPanels, navigate],
  );

  const handleMegaLinkAction = (item: MegaLinkItem) => {
    if (item.action.type === 'modal') {
      openToolModal(item.action.modal, { costTab: item.action.costTab });
    } else {
      navigateAndClose(item.action.href);
    }
  };

  // Đóng mega-menu khi nhấn ra ngoài header hoặc nhấn phím Esc
  useEffect(() => {
    if (!openMenu && !mobileMenuOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        closeAllPanels();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeModal) {
        closeAllPanels();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu, mobileMenuOpen, activeModal, closeAllPanels]);

  return (
    <>
      <header ref={headerRef} className="sticky top-0 z-50 lv-hdr-shell">
        {/* ================================================================
            TẦNG 1: THANH TIỆN ÍCH (Utility Bar — căn phải, đường viền mảnh)
            ================================================================ */}
        <div
          className="border-b"
          style={{
            backgroundColor: 'var(--lv-hdr-utility-bg)',
            borderColor: 'var(--lv-hdr-hairline)',
          }}
        >
          <div className="max-w-[1180px] mx-auto px-3 sm:px-6 h-9 flex items-center justify-between min-[700px]:justify-end gap-2">
            <div className="flex items-center overflow-x-auto lv-no-scrollbar whitespace-nowrap text-[11px] sm:text-xs font-medium">
              {UTILITY_ITEMS.map((item, index) => (
                <React.Fragment key={item.id}>
                  {index > 0 && (
                    <span
                      aria-hidden="true"
                      className="mx-2 select-none"
                      style={{ color: 'var(--lv-hdr-border)' }}
                    >
                      |
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openToolModal(item.id, { costTab: item.costTab })}
                    className="lv-hdr-focus px-1.5 py-1 rounded transition cursor-pointer hover:underline shrink-0"
                    style={{ color: 'var(--lv-hdr-muted)' }}
                  >
                    {item.label}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="hidden min-[700px]:flex items-center gap-1 pl-2 border-l shrink-0" style={{ borderColor: 'var(--lv-hdr-border)' }}>
              <button
                type="button"
                onClick={() => openToolModal('search')}
                aria-label="Tìm kiếm mẫu xe"
                title="Tìm kiếm xe"
                className="lv-hdr-focus w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer"
                style={{ color: 'var(--lv-hdr-muted)' }}
              >
                <Search className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                title={theme === 'dark' ? 'Chế độ sáng' : 'Chế độ tối'}
                className="lv-hdr-focus w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer"
                style={{ color: 'var(--lv-hdr-muted)' }}
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <Link
                to={user ? '/my-orders' : '/auth'}
                onClick={closeAllPanels}
                aria-label={user ? user.fullName : 'Tài khoản'}
                title={user ? user.fullName : 'Đăng nhập / Tài khoản'}
                className="lv-hdr-focus w-7 h-7 rounded-full flex items-center justify-center transition"
                style={{ color: 'var(--lv-hdr-muted)' }}
              >
                <UserIcon className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* ================================================================
            TẦNG 2: THANH CHÍNH (Main Bar — Logo trái, Menu phải)
            ================================================================ */}
        <div className="max-w-[1180px] mx-auto px-3 sm:px-6 h-14 min-[700px]:h-16 flex items-center justify-between gap-3">
          <Link
            to="/"
            onClick={closeAllPanels}
            className="lv-hdr-focus flex items-center gap-2.5 shrink-0 rounded-xl py-1"
            aria-label="Trang chủ Lạc Việt EV"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden bg-black border border-slate-300/60 shrink-0">
              <img
                src="/assets/cars/lacviet-logo.webp"
                alt="Logo Lạc Việt EV"
                width={36}
                height={36}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex flex-col leading-none">
              <span className="text-sm sm:text-base font-extrabold tracking-[0.1em] uppercase whitespace-nowrap">
                LẠC VIỆT <span style={{ color: 'var(--lv-tool-accent-text)' }}>EV</span>
              </span>
              <span
                className="text-[9px] font-semibold tracking-[0.22em] uppercase mt-0.5"
                style={{ color: 'var(--lv-hdr-muted)' }}
              >
                THUẦN ĐIỆN VIỆT NAM
              </span>
            </div>
          </Link>

          {/* Menu chính trên màn hình >= 700px */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden min-[700px]:flex items-center gap-0.5 lg:gap-1.5 overflow-x-auto lv-no-scrollbar"
          >
            {MAIN_NAV_ITEMS.map((item) => {
              const isOpen = openMenu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`mega-panel-${item.id}`}
                  onClick={() => setOpenMenu((prev) => (prev === item.id ? null : item.id))}
                  className="lv-hdr-focus inline-flex items-center gap-1 px-2.5 lg:px-3.5 py-2 rounded-xl text-[12.5px] lg:text-[13.5px] font-semibold whitespace-nowrap transition cursor-pointer shrink-0"
                  style={
                    isOpen
                      ? {
                          backgroundColor: 'var(--lv-hdr-active-bg)',
                          color: 'var(--lv-tool-accent-text)',
                        }
                      : { color: 'var(--lv-hdr-text)' }
                  }
                >
                  <span>{item.label}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              );
            })}
          </nav>

          {/* Nút tiện ích + Hamburger trên màn hình < 700px */}
          <div className="flex min-[700px]:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openToolModal('search')}
              aria-label="Tìm kiếm mẫu xe"
              className="lv-hdr-focus w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
              style={{
                borderColor: 'var(--lv-hdr-border)',
                backgroundColor: 'var(--lv-hdr-card-bg)',
                color: 'var(--lv-hdr-text)',
              }}
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="lv-hdr-focus w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
              style={{
                borderColor: 'var(--lv-hdr-border)',
                backgroundColor: 'var(--lv-hdr-card-bg)',
                color: 'var(--lv-hdr-text)',
              }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-mega-drawer"
              aria-label={mobileMenuOpen ? 'Đóng menu' : 'Mở menu điều hướng'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lv-hdr-focus w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
              style={{
                borderColor: mobileMenuOpen ? 'var(--lv-tool-accent)' : 'var(--lv-hdr-border)',
                backgroundColor: mobileMenuOpen ? 'var(--lv-hdr-active-bg)' : 'var(--lv-hdr-card-bg)',
                color: mobileMenuOpen ? 'var(--lv-tool-accent-text)' : 'var(--lv-hdr-text)',
              }}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* ================================================================
            MEGA-MENU PANEL (>= 700px) — Overlay nổi, không gây nhảy bố cục
            ================================================================ */}
        {openMenu && (
          <div
            id={`mega-panel-${openMenu}`}
            role="region"
            aria-label={MAIN_NAV_ITEMS.find((i) => i.id === openMenu)?.label}
            className="hidden min-[700px]:block absolute left-0 right-0 top-full z-40 border-b"
            style={{
              backgroundColor: 'var(--lv-hdr-surface)',
              borderColor: 'var(--lv-hdr-border)',
              boxShadow: 'var(--lv-hdr-shadow)',
            }}
          >
            <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-6">
              {openMenu === 'san-pham' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-12 gap-5 items-start">
                    {/* Cột trái: Tab phân khúc dọc */}
                    <div
                      role="tablist"
                      aria-label="Lọc theo phân khúc xe"
                      className="col-span-12 md:col-span-3 flex flex-col gap-1"
                    >
                      {PRODUCT_FILTER_TABS.map((seg) => {
                        const active = productSegment === seg;
                        return (
                          <button
                            key={seg}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setProductSegment(seg)}
                            className="lv-hdr-focus w-full text-left px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold cursor-pointer transition"
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--lv-tool-accent)',
                                    color: 'var(--lv-tool-accent-fg)',
                                  }
                                : {
                                    color: 'var(--lv-hdr-text)',
                                    backgroundColor: 'transparent',
                                  }
                            }
                          >
                            {seg}
                          </button>
                        );
                      })}
                    </div>

                    {/* Cột phải: Lưới thẻ xe */}
                    <div className="col-span-12 md:col-span-9 grid grid-cols-2 lg:grid-cols-3 gap-3 max-h-[54vh] overflow-y-auto pr-1">
                      {filteredModels.map((car) => (
                        <button
                          key={car.slug}
                          type="button"
                          onClick={() =>
                            openToolModal('product-detail', { modelSlug: car.slug })
                          }
                          className="lv-hdr-focus group text-left rounded-2xl border p-3.5 transition cursor-pointer hover:-translate-y-0.5"
                          style={{
                            backgroundColor: 'var(--lv-hdr-card-bg)',
                            borderColor: 'var(--lv-hdr-border)',
                          }}
                        >
                          <div
                            className="aspect-[16/9] rounded-xl overflow-hidden mb-2.5 flex items-center justify-center p-2"
                            style={{ backgroundColor: 'var(--lv-hdr-surface-alt)' }}
                          >
                            {car.image ? (
                              <img
                                src={car.image}
                                alt={car.name}
                                loading="eager"
                                className="w-full h-full object-contain group-hover:scale-105 transition duration-300"
                              />
                            ) : (
                              <CarFront className="w-8 h-8 text-slate-400" />
                            )}
                          </div>
                          <div className="font-bold text-sm">{car.name}</div>
                          <div
                            className="text-xs mt-0.5"
                            style={{ color: 'var(--lv-hdr-muted)' }}
                          >
                            {car.segment} · {car.seats} chỗ
                          </div>
                          <div
                            className="text-xs font-bold mt-1"
                            style={{ color: 'var(--lv-tool-accent-text)' }}
                          >
                            {formatMillionLabel(car.basePrice)}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Hàng 4 liên kết nhanh dưới bảng Sản phẩm */}
                  <div
                    className="pt-4 border-t grid grid-cols-2 lg:grid-cols-4 gap-3"
                    style={{ borderColor: 'var(--lv-hdr-border)' }}
                  >
                    {PRODUCT_QUICK_LINKS.map((ql) => (
                      <button
                        key={ql.id}
                        type="button"
                        onClick={() =>
                          openToolModal(ql.modal, { costTab: ql.costTab })
                        }
                        className="lv-hdr-focus flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition"
                        style={{
                          backgroundColor: 'var(--lv-hdr-card-bg)',
                          borderColor: 'var(--lv-hdr-border)',
                          color: 'var(--lv-hdr-text)',
                        }}
                      >
                        <span style={{ color: 'var(--lv-tool-accent-text)' }}>
                          <QuickLinkIcon icon={ql.icon} />
                        </span>
                        <span>{ql.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {openMenu === 'cong-nghe' && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {HEADER_TECHNOLOGIES.map((tech) => (
                    <button
                      key={tech.id}
                      type="button"
                      onClick={() =>
                        openToolModal('tech-detail', { techId: tech.id })
                      }
                      className="lv-hdr-focus relative overflow-hidden rounded-2xl p-5 text-left text-white min-h-[152px] flex flex-col justify-between cursor-pointer transition hover:-translate-y-0.5"
                      style={{
                        background: `linear-gradient(135deg, ${tech.gradientFrom}, ${tech.gradientTo})`,
                      }}
                    >
                      {tech.image && (
                        <img
                          src={tech.image}
                          alt={tech.title}
                          className="absolute inset-0 w-full h-full object-cover opacity-30"
                        />
                      )}
                      <span className="relative z-10 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-100">
                        {tech.label}
                      </span>
                      <div className="relative z-10">
                        <div className="text-lg font-extrabold">{tech.title}</div>
                        <div className="text-xs text-blue-100/90 mt-1 line-clamp-2">
                          {tech.description}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {(openMenu === 'dich-vu' ||
                openMenu === 'tin-tuc' ||
                openMenu === 've-lac-viet') && (
                <div className="space-y-4">
                  <div>
                    <div
                      className="text-[11px] font-bold uppercase tracking-[0.18em]"
                      style={{ color: 'var(--lv-tool-accent-text)' }}
                    >
                      {SIMPLE_MEGA_PANELS[openMenu].eyebrow}
                    </div>
                    <div className="text-base font-bold mt-0.5">
                      {SIMPLE_MEGA_PANELS[openMenu].heading}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    {SIMPLE_MEGA_PANELS[openMenu].items.map((link) => (
                      <button
                        key={link.id}
                        type="button"
                        onClick={() => handleMegaLinkAction(link)}
                        className="lv-hdr-focus text-left rounded-2xl border p-4 cursor-pointer transition hover:-translate-y-0.5"
                        style={{
                          backgroundColor: 'var(--lv-hdr-card-bg)',
                          borderColor: 'var(--lv-hdr-border)',
                        }}
                      >
                        <span
                          className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--lv-tool-accent-tint)',
                            color: 'var(--lv-tool-accent-text)',
                          }}
                        >
                          {link.badge}
                        </span>
                        <div className="font-bold text-sm mt-2">{link.title}</div>
                        <p
                          className="text-xs mt-1 leading-relaxed"
                          style={{ color: 'var(--lv-hdr-muted)' }}
                        >
                          {link.description}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================
            MOBILE DRAWER (< 700px) — Mega-menu dạng xếp tầng toàn chiều rộng
            ================================================================ */}
        {mobileMenuOpen && (
          <nav
            id="mobile-mega-drawer"
            aria-label="Menu di động"
            className="min-[700px]:hidden absolute left-0 right-0 top-full z-40 border-b max-h-[calc(100dvh-96px)] overflow-y-auto px-4 py-4 space-y-2"
            style={{
              backgroundColor: 'var(--lv-hdr-surface)',
              borderColor: 'var(--lv-hdr-border)',
              boxShadow: 'var(--lv-hdr-shadow)',
            }}
          >
            {MAIN_NAV_ITEMS.map((nav) => {
              const expanded = mobileExpandedNav === nav.id;
              return (
                <div
                  key={nav.id}
                  className="rounded-2xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--lv-hdr-card-bg)',
                    borderColor: 'var(--lv-hdr-border)',
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setMobileExpandedNav((prev) => (prev === nav.id ? null : nav.id))
                    }
                    className="lv-hdr-focus w-full px-4 py-3 flex items-center justify-between text-sm font-bold cursor-pointer"
                    style={
                      expanded
                        ? {
                            backgroundColor: 'var(--lv-hdr-active-bg)',
                            color: 'var(--lv-tool-accent-text)',
                          }
                        : undefined
                    }
                  >
                    <span>{nav.label}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`w-4 h-4 transition-transform duration-200 ${
                        expanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {expanded && nav.id === 'san-pham' && (
                    <div
                      className="p-3 space-y-3 border-t"
                      style={{ borderColor: 'var(--lv-hdr-border)' }}
                    >
                      <div className="flex gap-1.5 overflow-x-auto lv-no-scrollbar pb-1">
                        {PRODUCT_FILTER_TABS.map((seg) => {
                          const active = productSegment === seg;
                          return (
                            <button
                              key={seg}
                              type="button"
                              onClick={() => setProductSegment(seg)}
                              className="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                              style={
                                active
                                  ? {
                                      backgroundColor: 'var(--lv-tool-accent)',
                                      color: 'var(--lv-tool-accent-fg)',
                                    }
                                  : {
                                      backgroundColor: 'var(--lv-hdr-surface-alt)',
                                      color: 'var(--lv-hdr-text)',
                                    }
                              }
                            >
                              {seg}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2">
                        {filteredModels.map((car) => (
                          <button
                            key={car.slug}
                            type="button"
                            onClick={() =>
                              openToolModal('product-detail', { modelSlug: car.slug })
                            }
                            className="w-full flex items-center gap-3 p-2.5 rounded-xl border text-left cursor-pointer"
                            style={{ borderColor: 'var(--lv-hdr-hairline)' }}
                          >
                            <div
                              className="w-16 h-10 rounded-lg flex items-center justify-center p-1 shrink-0"
                              style={{ backgroundColor: 'var(--lv-hdr-surface-alt)' }}
                            >
                              {car.image ? (
                                <img
                                  src={car.image}
                                  alt={car.name}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <CarFront className="w-5 h-5 text-slate-400" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-bold truncate">{car.name}</div>
                              <div className="text-xs" style={{ color: 'var(--lv-hdr-muted)' }}>
                                {car.segment} · {car.seats} chỗ
                              </div>
                            </div>
                            <span
                              className="text-xs font-bold shrink-0"
                              style={{ color: 'var(--lv-tool-accent-text)' }}
                            >
                              {formatMillionLabel(car.basePrice)}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {PRODUCT_QUICK_LINKS.map((ql) => (
                          <button
                            key={ql.id}
                            type="button"
                            onClick={() =>
                              openToolModal(ql.modal, { costTab: ql.costTab })
                            }
                            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-semibold cursor-pointer"
                            style={{ borderColor: 'var(--lv-hdr-border)' }}
                          >
                            <span style={{ color: 'var(--lv-tool-accent-text)' }}>
                              <QuickLinkIcon icon={ql.icon} />
                            </span>
                            <span className="truncate">{ql.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {expanded && nav.id === 'cong-nghe' && (
                    <div
                      className="p-3 grid grid-cols-1 gap-2.5 border-t"
                      style={{ borderColor: 'var(--lv-hdr-border)' }}
                    >
                      {HEADER_TECHNOLOGIES.map((tech) => (
                        <button
                          key={tech.id}
                          type="button"
                          onClick={() =>
                            openToolModal('tech-detail', { techId: tech.id })
                          }
                          className="rounded-xl p-3.5 text-left text-white cursor-pointer"
                          style={{
                            background: `linear-gradient(135deg, ${tech.gradientFrom}, ${tech.gradientTo})`,
                          }}
                        >
                          <div className="text-[10px] font-bold uppercase tracking-widest text-blue-100">
                            {tech.label}
                          </div>
                          <div className="text-sm font-extrabold mt-0.5">{tech.title}</div>
                        </button>
                      ))}
                    </div>
                  )}

                  {expanded &&
                    (nav.id === 'dich-vu' ||
                      nav.id === 'tin-tuc' ||
                      nav.id === 've-lac-viet') && (
                      <div
                        className="p-3 space-y-2 border-t"
                        style={{ borderColor: 'var(--lv-hdr-border)' }}
                      >
                        {SIMPLE_MEGA_PANELS[nav.id].items.map((link) => (
                          <button
                            key={link.id}
                            type="button"
                            onClick={() => handleMegaLinkAction(link)}
                            className="w-full text-left p-2.5 rounded-xl border cursor-pointer"
                            style={{ borderColor: 'var(--lv-hdr-hairline)' }}
                          >
                            <div className="text-xs font-bold">{link.title}</div>
                            <div
                              className="text-[11px] mt-0.5"
                              style={{ color: 'var(--lv-hdr-muted)' }}
                            >
                              {link.description}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              );
            })}

            <div className="pt-2">
              <Link
                to={user ? '/my-orders' : '/auth'}
                onClick={closeAllPanels}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl border text-xs font-semibold"
                style={{
                  borderColor: 'var(--lv-hdr-border)',
                  color: 'var(--lv-hdr-text)',
                }}
              >
                <UserIcon className="w-4 h-4" />
                <span>{user ? user.fullName : 'Tài khoản / Theo dõi đơn'}</span>
              </Link>
            </div>
          </nav>
        )}
      </header>

      <CustomerToolsDialogs
        activeModal={activeModal}
        costTab={costTab}
        selectedModelSlug={selectedModelSlug}
        selectedTechId={selectedTechId}
        selectedShowroomId={selectedShowroomId}
        onChangeCostTab={setCostTab}
        onOpenModal={openToolModal}
        onClose={() => setActiveModal(null)}
        onNavigateRoute={navigateAndClose}
      />
    </>
  );
};
