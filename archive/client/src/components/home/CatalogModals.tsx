import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  Calendar,
  Check,
  ChevronDown,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { formatVnd } from '../../services/apiClient';
import {
  CATALOG_CARS,
  CATALOG_GROUPS,
  CatalogCar,
  DetailAccordionKey,
  getDetailAccordions,
  getDetailSpecGroups,
} from '../../data/catalogData';
import { CarStageImage } from './CarStageImage';

interface CarDetailModalProps {
  car: CatalogCar | null;
  initialColorIdx?: number;
  cars: CatalogCar[];
  onClose: () => void;
  onSelectCar: (car: CatalogCar) => void;
  onBookAction: (car: CatalogCar) => void;
}

export const CarDetailModal: React.FC<CarDetailModalProps> = ({
  car,
  initialColorIdx = 0,
  cars,
  onClose,
  onSelectCar,
  onBookAction,
}) => {
  const navigate = useNavigate();
  const [versionIdx, setVersionIdx] = useState(0);
  const [colorIdx, setColorIdx] = useState(0);
  const [openAccordion, setOpenAccordion] = useState<DetailAccordionKey | null>('Ngoại thất');
  const [depositNotice, setDepositNotice] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);

  useEffect(() => {
    if (!car) return;
    const recIdx = car.versions.findIndex((v) => v.recommended);
    setVersionIdx(recIdx >= 0 ? recIdx : 0);
    setColorIdx(Math.min(initialColorIdx, Math.max(0, car.colors.length - 1)));
    setOpenAccordion('Ngoại thất');
    setDepositNotice(null);
    setVideoPlaying(false);
  }, [car?.id, initialColorIdx]);

  useEffect(() => {
    if (!car) return;
    const currentIdx = cars.findIndex((c) => c.id === car.id);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && cars.length > 1 && currentIdx >= 0) {
        onSelectCar(cars[(currentIdx + 1) % cars.length]);
      }
      if (e.key === 'ArrowLeft' && cars.length > 1 && currentIdx >= 0) {
        onSelectCar(cars[(currentIdx - 1 + cars.length) % cars.length]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [car?.id, cars, onClose, onSelectCar]);

  if (!car) return null;

  const activeVersion = car.versions[versionIdx] || car.versions[0];
  const activeColor = car.colors[colorIdx] || car.colors[0];
  const totalPrice = activeVersion.price + (activeColor?.extraPrice || 0);
  const specGroups = getDetailSpecGroups(car, activeVersion);
  const accordions = getDetailAccordions(car);

  const currentIdx = cars.findIndex((c) => c.id === car.id);
  const switchAdjacentCar = (delta: number) => {
    if (cars.length <= 1 || currentIdx < 0) return;
    onSelectCar(cars[(currentIdx + delta + cars.length) % cars.length]);
  };

  const handleJumpCalculator = () => {
    onClose();
    window.setTimeout(() => {
      document.getElementById('calculator')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center sm:p-4 lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết cấu hình ${car.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-[1200px] sm:rounded-[24px] shadow-2xl overflow-y-auto flex flex-col relative">
        {/* Sticky Top Utility Bar */}
        <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-bold uppercase tracking-[0.14em] text-[#0066CC] shrink-0">
              {CATALOG_GROUPS.find((g) => g.id === car.group)?.label}
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-base font-extrabold text-slate-950 truncate">{car.name}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => switchAdjacentCar(-1)}
              aria-label="Mẫu xe trước"
              className="w-9 h-9 rounded-full border border-slate-200 hover:border-[#0066CC] hover:text-[#0066CC] flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-slate-600 tabular-nums px-1">
              {currentIdx + 1}/{cars.length}
            </span>
            <button
              type="button"
              onClick={() => switchAdjacentCar(1)}
              aria-label="Mẫu xe tiếp theo"
              className="w-9 h-9 rounded-full border border-slate-200 hover:border-[#0066CC] hover:text-[#0066CC] flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bảng cấu hình"
              className="ml-2 w-9 h-9 rounded-full bg-slate-100 hover:bg-[#0A1A33] hover:text-white flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-5 sm:p-8 lg:p-10 space-y-12">
          {/* 1. HEADER SPEC SHOWCASE: Centered Car Name + Big Flanking Numbers + Colors + Versions + Price */}
          <div className="space-y-8">
            <div className="text-center max-w-2xl mx-auto">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#F5F7FA] border border-slate-200 text-sm font-semibold text-slate-700 mb-3">
                <span>{car.bodyType}</span>
                {car.tag && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="font-bold text-[#0066CC]">{car.tag}</span>
                  </>
                )}
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-950 tracking-tight">
                {car.name}
              </h2>
              <p className="text-base text-slate-600 mt-2 leading-relaxed">{car.tagline}</p>
            </div>

            {/* Center Car Stage Flanked by 2 Big Numbers Left + 2 Big Numbers Right */}
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-6 bg-[#F5F7FA] rounded-[24px] p-5 sm:p-8 border border-slate-200/70">
              {/* Left Big Numbers */}
              <div className="lg:col-span-3 order-2 lg:order-1 grid grid-cols-2 lg:grid-cols-1 gap-4 lg:gap-7 text-center lg:text-left">
                <div>
                  <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                    {activeVersion.rangeKm} <span className="text-xl font-bold text-[#0066CC]">km</span>
                  </div>
                  <div className="text-sm font-medium text-slate-600 mt-1.5">Quãng đường 1 lần sạc</div>
                </div>
                <div>
                  <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                    {activeVersion.batteryKwh} <span className="text-xl font-bold text-[#0066CC]">kWh</span>
                  </div>
                  <div className="text-sm font-medium text-slate-600 mt-1.5">Dung lượng pin LFP</div>
                </div>
              </div>

              {/* Centered Standardized 3:2 Lower-Left Car + Color Dots */}
              <div className="lg:col-span-6 order-1 lg:order-2 flex flex-col items-center">
                <div className="w-full max-w-[540px]">
                  <CarStageImage
                    src={activeColor?.image || car.colors[0]?.image}
                    alt={`${car.name} - ${activeColor?.name}`}
                    colorName={activeColor?.name}
                    colorHex={activeColor?.hex}
                    missingFront34={activeColor?.missingFront34}
                    loading="eager"
                  />
                </div>

                {/* Color Dots under the Car */}
                <div className="mt-4 flex flex-col items-center gap-2">
                  <div className="flex items-center gap-3">
                    {car.colors.map((c, idx) => {
                      const selected = idx === colorIdx;
                      const isLight = ['#f8fafc', '#cbd5e1', '#6ee7b7', '#d6b88d'].includes(
                        c.hex.toLowerCase(),
                      );
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setColorIdx(idx)}
                          title={c.name}
                          aria-label={c.name}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                            selected
                              ? 'ring-2 ring-[#0066CC] ring-offset-2 scale-110'
                              : 'ring-1 ring-slate-300 hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {selected && (
                            <Check
                              className={`w-3.5 h-3.5 ${isLight ? 'text-slate-900' : 'text-white'}`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-sm font-semibold text-slate-700">
                    Màu ngoại thất: <strong className="text-slate-950">{activeColor?.name}</strong>
                  </span>
                </div>
              </div>

              {/* Right Big Numbers */}
              <div className="lg:col-span-3 order-3 grid grid-cols-2 lg:grid-cols-1 gap-4 lg:gap-7 text-center lg:text-right">
                <div>
                  <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                    {activeVersion.hp} <span className="text-xl font-bold text-[#0066CC]">HP</span>
                  </div>
                  <div className="text-sm font-medium text-slate-600 mt-1.5">Công suất tối đa</div>
                </div>
                <div>
                  {(() => {
                    const raw = activeVersion.accel;
                    const slopeMatch = raw.match(/(\d+%)/);
                    const secMatch = raw.match(/^([\d,.]+)\s*giây/i);
                    const subParen = raw.match(/\(([^)]+)\)/)?.[1];
                    if (slopeMatch) {
                      return (
                        <>
                          <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                            {slopeMatch[1]}
                          </div>
                          <div className="text-sm font-medium text-slate-600 mt-1.5">Khả năng leo dốc</div>
                        </>
                      );
                    }
                    if (secMatch) {
                      return (
                        <>
                          <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                            {secMatch[1]}{' '}
                            <span className="text-xl font-bold text-[#0066CC]">giây</span>
                          </div>
                          <div className="text-sm font-medium text-slate-600 mt-1.5">
                            {subParen ? `Tăng tốc ${subParen} km/h` : 'Tăng tốc 0–100 km/h'}
                          </div>
                        </>
                      );
                    }
                    return (
                      <>
                        <div className="text-3xl sm:text-4xl font-extrabold text-slate-950 tabular-nums leading-none">
                          {raw}
                        </div>
                        <div className="text-sm font-medium text-slate-600 mt-1.5">Hiệu năng vận hành</div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Dynamic Price + Version Cards (Standard / Plus / Max) + Action Buttons */}
            <div className="space-y-6">
              <div className="text-center">
                <span className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Giá niêm yết phiên bản đang chọn
                </span>
                <div className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-[#0066CC] tabular-nums mt-1">
                  {formatVnd(totalPrice)}
                </div>
                <p className="text-sm text-slate-600 mt-1">{car.priceNote}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {car.versions.map((v, idx) => {
                  const selected = idx === versionIdx;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVersionIdx(idx)}
                      className={`text-left p-5 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                        selected
                          ? 'bg-[#F0F6FF] border-[#0066CC] ring-2 ring-[#0066CC]'
                          : 'bg-white border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-extrabold text-slate-950">{v.name}</span>
                        {v.recommended && (
                          <span className="text-sm font-bold px-2.5 py-0.5 rounded-full bg-[#0066CC] text-white whitespace-nowrap">
                            Khuyên dùng
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-600 tabular-nums">
                        {v.rangeKm} km • {v.hp} HP • Pin {v.batteryKwh} kWh
                      </p>
                      <div className="text-lg font-extrabold text-[#0066CC] tabular-nums pt-1">
                        {formatVnd(v.price)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {depositNotice && (
                <div className="max-w-2xl mx-auto p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span>{depositNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/vehicles/${car.slug}`);
                    }}
                    className="text-sm font-bold text-[#0066CC] underline whitespace-nowrap cursor-pointer"
                  >
                    Chi tiết hồ sơ →
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onBookAction(car);
                  }}
                  className="px-7 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white text-base font-bold inline-flex items-center gap-2 cursor-pointer transition"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{car.group === 'doanh-nghiep' ? 'Nhận báo giá' : 'Đặt lái thử'}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDepositNotice(
                      `Đã giữ suất đặt cọc ${car.name} (${activeVersion.name} • ${activeColor?.name}) — Giá ${formatVnd(totalPrice)}.`,
                    )
                  }
                  className="px-7 py-3.5 rounded-full bg-[#0A1A33] hover:bg-slate-800 text-white text-base font-bold cursor-pointer transition"
                >
                  Đặt cọc
                </button>

                <button
                  type="button"
                  onClick={handleJumpCalculator}
                  className="px-7 py-3.5 rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-900 text-base font-bold inline-flex items-center gap-2 cursor-pointer transition"
                >
                  <Calculator className="w-4 h-4" />
                  <span>Tính trả góp</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. GROUPED TWO-COLUMN SPEC TABLE (Dark Navy Header + Thin Dividers + Zebra Rows) */}
          <div className="rounded-2xl overflow-hidden border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0A1A33] text-white">
                  <th colSpan={2} className="px-6 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-lg font-extrabold tracking-tight">Thông số chi tiết</span>
                      <span className="text-sm text-slate-300 font-medium">
                        {car.name} • {activeVersion.name}
                      </span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {specGroups.map((grp) => (
                  <React.Fragment key={grp.groupTitle}>
                    <tr>
                      <th
                        colSpan={2}
                        scope="colgroup"
                        className="bg-[#F0F6FF] px-6 py-2.5 text-sm font-extrabold uppercase tracking-[0.14em] text-[#0066CC] border-y border-slate-200"
                      >
                        {grp.groupTitle}
                      </th>
                    </tr>
                    {grp.rows.map((row, rIdx) => (
                      <tr
                        key={row.label}
                        className={`border-b border-slate-200/80 last:border-b-0 ${
                          rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F5F7FA]'
                        }`}
                      >
                        <th
                          scope="row"
                          className="w-5/12 px-6 py-3.5 text-sm sm:text-base font-medium text-slate-600 align-top"
                        >
                          {row.label}
                        </th>
                        <td className="w-7/12 px-6 py-3.5 text-sm sm:text-base font-bold text-slate-950 sm:text-right align-top">
                          {row.value}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* 3. COLLAPSIBLE ACCORDION SECTIONS (Only ONE open at a time + Smooth Height Transition) */}
          <div className="space-y-4">
            <h3 className="text-2xl font-extrabold text-slate-950">
              Khám phá chuyên sâu {car.name}
            </h3>

            <div className="border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-200">
              {accordions.map((item) => {
                const isOpen = openAccordion === item.key;
                return (
                  <div key={item.key} className="bg-white">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenAccordion(isOpen ? null : item.key)}
                      className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F5F7FA] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0066CC]"
                    >
                      <span className="text-base sm:text-lg font-extrabold text-slate-950">
                        {item.key}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-slate-500 shrink-0 transition-transform duration-300 motion-reduce:transition-none ${
                          isOpen ? 'rotate-180 text-[#0066CC]' : ''
                        }`}
                      />
                    </button>

                    <div
                      className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${
                        isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="px-6 pb-6 pt-2 grid grid-cols-1 md:grid-cols-12 gap-6 items-center border-t border-slate-100 bg-[#F5F7FA]/50">
                          <div className="md:col-span-7 space-y-2.5">
                            <h4 className="text-lg font-extrabold text-slate-950">{item.title}</h4>
                            <p className="text-base text-slate-600 leading-relaxed">
                              {item.description}
                            </p>
                          </div>
                          <div className="md:col-span-5">
                            <div className="aspect-[3/2] rounded-2xl overflow-hidden bg-white border border-slate-200 flex items-center justify-center">
                              <img
                                src={item.image}
                                alt={`${item.key} - ${car.name}`}
                                loading="lazy"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. VIDEO GIỚI THIỆU BLOCK */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-2xl font-extrabold text-slate-950">Video giới thiệu</h3>
              <span className="text-sm font-medium text-slate-600">{car.name} Studio Reel</span>
            </div>

            <div className="relative aspect-[16/9] max-h-[420px] w-full rounded-[20px] overflow-hidden bg-[#0A1A33] border border-slate-200">
              {videoPlaying ? (
                <video
                  src="/assets/videos/lacviet-intro.mp4"
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : (
                <>
                  <img
                    src="/assets/cars/campaign/story-motion.webp"
                    alt={`Video giới thiệu ${car.name}`}
                    className="w-full h-full object-cover opacity-85"
                  />
                  <div className="absolute inset-0 bg-[#0A1A33]/40 flex flex-col items-center justify-center gap-3 p-6 text-center">
                    <button
                      type="button"
                      onClick={() => setVideoPlaying(true)}
                      aria-label={`Phát video giới thiệu ${car.name}`}
                      className="w-16 h-16 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white flex items-center justify-center shadow-xl transition hover:scale-105 motion-reduce:hover:scale-100 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                    >
                      <Play className="w-7 h-7 fill-white ml-0.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoPlaying(true)}
                      className="text-base font-bold text-white hover:text-blue-200 transition cursor-pointer"
                    >
                      Xem video giới thiệu {car.name}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface CompareModalProps {
  isOpen: boolean;
  selectedIds: string[];
  onToggleId: (id: string) => void;
  onClose: () => void;
  onOpenDetail: (car: CatalogCar) => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({
  isOpen,
  selectedIds,
  onToggleId,
  onClose,
  onOpenDetail,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedCars = selectedIds
    .map((id) => CATALOG_CARS.find((c) => c.id === id))
    .filter((c): c is CatalogCar => Boolean(c));

  const primaryGroup = selectedCars[0]?.group;
  const peerSuggestions = CATALOG_CARS.filter(
    (c) => c.group === primaryGroup && !selectedIds.includes(c.id),
  );

  const compareRows = [
    { label: 'Phân khúc & Kiểu dáng', render: (c: CatalogCar) => `${CATALOG_GROUPS.find((g) => g.id === c.group)?.label} • ${c.bodyType}` },
    { label: 'Giá khởi điểm (Standard)', render: (c: CatalogCar) => formatVnd(c.basePrice) },
    { label: 'Quãng đường tối đa', render: (c: CatalogCar) => `${c.versions[c.versions.length - 1].rangeKm} km` },
    { label: 'Công suất tối đa', render: (c: CatalogCar) => `${c.versions[c.versions.length - 1].hp} HP` },
    { label: 'Tăng tốc / Hiệu năng', render: (c: CatalogCar) => c.versions[c.versions.length - 1].accel },
    { label: 'Số chỗ ngồi', render: (c: CatalogCar) => `${c.seats} chỗ` },
    { label: 'Sạc nhanh DC', render: (c: CatalogCar) => c.chargingTime },
    { label: 'Bảo hành chính hãng', render: (c: CatalogCar) => c.warranty },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="So sánh thông số các mẫu xe"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-[1060px] max-h-[90vh] rounded-[24px] shadow-2xl overflow-y-auto p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#0066CC]">
              BẢNG SO SÁNH TRỰC QUAN
            </p>
            <h3 className="text-2xl font-extrabold text-slate-950 mt-1">
              So sánh ({selectedCars.length}/3 mẫu xe)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng so sánh"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-[#0A1A33] hover:text-white flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {selectedCars.length < 3 && peerSuggestions.length > 0 && (
          <div className="my-4 p-4 rounded-2xl bg-[#F0F6FF] border border-[#0066CC]/25 flex flex-wrap items-center gap-2.5 text-sm">
            <span className="font-semibold text-slate-700 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#0066CC]" />
              Thêm nhanh xe cùng phân khúc để đối chiếu:
            </span>
            {peerSuggestions.map((peer) => (
              <button
                key={peer.id}
                type="button"
                onClick={() => onToggleId(peer.id)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white border border-[#0066CC]/30 text-[#0066CC] font-bold hover:bg-[#0066CC] hover:text-white transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{peer.name}</span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full min-w-[600px] text-left border-collapse">
            <thead>
              <tr className="bg-[#0A1A33] text-white">
                <th className="py-4 px-5 w-52 text-sm font-bold uppercase tracking-wider align-bottom">
                  Thông số chi tiết
                </th>
                {selectedCars.map((c) => (
                  <th key={c.id} className="py-4 px-4 align-top bg-white text-slate-950 border-l border-slate-200">
                    <div className="bg-[#F5F7FA] rounded-2xl p-2 mb-3 flex items-center justify-center aspect-[3/2] relative">
                      <CarStageImage
                        src={c.colors[0]?.image}
                        alt={c.name}
                        colorName={c.colors[0]?.name}
                        colorHex={c.colors[0]?.hex}
                        missingFront34={c.colors[0]?.missingFront34}
                      />
                      <button
                        type="button"
                        onClick={() => onToggleId(c.id)}
                        title="Bỏ khỏi so sánh"
                        aria-label={`Bỏ ${c.name} khỏi so sánh`}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white text-slate-600 hover:text-red-600 flex items-center justify-center shadow-sm cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-base font-extrabold text-slate-950">{c.name}</div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDetail(c);
                      }}
                      className="mt-1 text-sm font-bold text-[#0066CC] hover:underline cursor-pointer"
                    >
                      Xem cấu hình →
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm sm:text-base">
              {compareRows.map((row, idx) => (
                <tr key={row.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-[#F5F7FA]'}>
                  <td className="py-3.5 px-5 font-semibold text-slate-600">{row.label}</td>
                  {selectedCars.map((c) => (
                    <td key={c.id} className="py-3.5 px-4 font-bold text-slate-950 tabular-nums border-l border-slate-200">
                      {row.render(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
