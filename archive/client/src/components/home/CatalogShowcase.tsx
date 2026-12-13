import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Building2,
  Calendar,
  Check,
  Clock,
  Gauge,
  MessageCircle,
  RotateCcw,
  Scale,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { formatVnd } from '../../services/apiClient';
import {
  CATALOG_CARS,
  CATALOG_GROUPS,
  CatalogCar,
  CatalogGroupId,
  HERO_EXTRA_CARS,
  getBodyStyleCategory,
} from '../../data/catalogData';
import { CarDetailModal, CompareModal } from './CatalogModals';
import { CarStageImage } from './CarStageImage';

interface CatalogShowcaseProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
  openDetailRequest?: { carId: string; nonce: number } | null;
}

type Stage2Tab = 'pho-bien' | 'xe-moi' | 'uu-dai';
type Stage3SortKey = 'price-asc' | 'range-desc' | 'newest';

/** Smooth number count-up animation when Stage 1 model changes (respects prefers-reduced-motion). */
function useCountUp(target: number, keyTrigger: string, decimals = 0): string {
  const [val, setVal] = useState(target);
  const prevTargetRef = useRef(target);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setVal(target);
      prevTargetRef.current = target;
      return;
    }
    const startVal = prevTargetRef.current;
    const startTime = performance.now();
    const duration = 350;
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(startVal + (target - startVal) * eased);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      } else {
        prevTargetRef.current = target;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, keyTrigger]);

  if (decimals > 0) {
    return val.toFixed(decimals).replace('.', ',');
  }
  return Math.round(val).toString();
}

function parseAccelSeconds(accelText: string): number | null {
  const m = accelText.match(/(\d+[,.]\d+|\d+)/);
  if (!m) return null;
  return parseFloat(m[1].replace(',', '.'));
}

interface GridCarCardProps {
  car: CatalogCar;
  isCompared: boolean;
  onToggleCompare: (id: string) => void;
  onOpenDetail: (car: CatalogCar, colorIdx: number) => void;
  onBookAction: (car: CatalogCar) => void;
  onMessagePage: (car: CatalogCar, colorIdx: number) => void;
}

const GridCarCard: React.FC<GridCarCardProps> = ({
  car,
  isCompared,
  onToggleCompare,
  onOpenDetail,
  onBookAction,
  onMessagePage,
}) => {
  const [activeColorIdx, setActiveColorIdx] = useState(0);
  const currentColor = car.colors[activeColorIdx] || car.colors[0];
  const topVer = car.versions[car.versions.length - 1] || car.versions[0];
  const isBusiness = car.group === 'doanh-nghiep';

  return (
    <article className="group bg-white rounded-[20px] p-5 border border-slate-200/80 shadow-sm h-full flex flex-col transition-all duration-250 motion-reduce:transition-none hover:-translate-y-1 hover:shadow-xl motion-reduce:hover:translate-y-0">
      {/* Studio Showroom Stage with Soft Radial Highlight, Tag Chip & So Sánh */}
      <div
        className="bg-gradient-to-b from-[#F4F6FA] to-[#EBEEF5] rounded-[16px] p-4 relative mb-4"
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 60%, rgba(255,255,255,0.92) 0%, rgba(238,243,250,0.75) 60%, rgba(232,238,247,1) 100%)',
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-2 min-h-[28px] relative z-10">
          {car.tag ? (
            <span
              className={`text-sm font-bold px-3 py-1 rounded-full whitespace-nowrap ${
                car.tag === 'Flagship'
                  ? 'bg-[#0A1A33] text-white'
                  : car.tag === 'Bán chạy'
                  ? 'bg-[#0066CC] text-white'
                  : 'bg-white text-[#0066CC] border border-[#0066CC]/25'
              }`}
            >
              {car.tag}
            </span>
          ) : (
            <span className="text-sm font-semibold px-3 py-1 rounded-full bg-white/85 text-slate-700 border border-slate-200/80 whitespace-nowrap">
              {isBusiness ? 'Doanh nghiệp 24/7' : 'Sẵn xe lái thử'}
            </span>
          )}

          <label
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 cursor-pointer select-none whitespace-nowrap"
            title="Chọn để so sánh tối đa 3 xe"
          >
            <input
              type="checkbox"
              checked={isCompared}
              onChange={() => onToggleCompare(car.id)}
              aria-label={`So sánh ${car.name}`}
              className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
            />
            <span>So sánh</span>
          </label>
        </div>

        <div
          onClick={() => onOpenDetail(car, activeColorIdx)}
          className="cursor-pointer py-1"
        >
          <CarStageImage
            src={currentColor?.image}
            alt={`${car.name} ${currentColor?.name || ''}`}
            colorName={currentColor?.name}
            colorHex={currentColor?.hex}
            missingFront34={currentColor?.missingFront34}
            imgClassName="group-hover:scale-[1.04] motion-reduce:group-hover:scale-100 drop-shadow-[0_12px_20px_rgba(15,23,42,0.12)]"
          />
        </div>

        {/* Vibrant Signature Swatches + Selected Color Label */}
        <div className="mt-2 flex flex-col items-center gap-1.5">
          <div className="flex items-center justify-center gap-2.5 min-h-[24px]">
            {car.colors.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                onMouseEnter={() => setActiveColorIdx(idx)}
                onClick={() => setActiveColorIdx(idx)}
                aria-label={`Chọn màu ${c.name}`}
                title={c.missingFront34 ? `${c.name} (Đang cập nhật ảnh 3/4)` : c.name}
                className={`w-5 h-5 rounded-full transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                  idx === activeColorIdx
                    ? 'ring-2 ring-[#0066CC] ring-offset-2 ring-offset-[#EEF2F7] scale-110'
                    : 'ring-1 ring-slate-300 hover:scale-110'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
          <span className="text-sm font-medium text-slate-600 truncate max-w-full">
            Màu: <strong className="text-slate-900 font-semibold">{currentColor?.name}</strong>
          </span>
        </div>
      </div>

      {/* Identity, Price, Conversion Nudge & 3 Icon Stats */}
      <div className="flex-1 flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xl font-extrabold text-slate-950 truncate" title={car.name}>
              {car.name}
            </h3>
            <p className="text-sm font-medium text-slate-600 mt-0.5 truncate">
              {car.bodyType}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenDetail(car, activeColorIdx)}
            className="text-sm font-bold text-[#0066CC] hover:underline whitespace-nowrap shrink-0 pt-1 cursor-pointer"
          >
            Chi tiết →
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-1.5">
          <div className="text-lg sm:text-xl font-extrabold text-[#0066CC] tabular-nums">
            Từ {formatVnd(car.basePrice)}
          </div>
          <span className="text-sm font-semibold text-emerald-700">
            {isBusiness ? 'Ưu đãi theo lô' : '0% lệ phí trước bạ'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 py-3 my-3.5 border-y border-slate-100 text-sm font-semibold text-slate-700 tabular-nums items-center">
          <div className="flex items-center gap-1.5 min-w-0">
            <BatteryCharging className="w-4 h-4 text-[#0066CC] shrink-0" />
            <span className="truncate">{topVer.rangeKm} km</span>
          </div>
          <div className="flex items-center justify-center gap-1.5 border-x border-slate-100 px-1 min-w-0">
            <Gauge className="w-4 h-4 text-[#0066CC] shrink-0" />
            <span className="truncate">{topVer.hp} HP</span>
          </div>
          <div className="flex items-center justify-end gap-1.5 min-w-0">
            <Users className="w-4 h-4 text-[#0066CC] shrink-0" />
            <span className="truncate">{car.seats} chỗ</span>
          </div>
        </div>

        {/* High-Conversion Showroom Action Cluster: Đặt lái thử + Nhắn tin Page + Xem cấu hình */}
        <div className="mt-auto space-y-2">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onBookAction(car)}
              className="py-2.5 px-3 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              {isBusiness ? (
                <Building2 className="w-4 h-4 shrink-0" />
              ) : (
                <Calendar className="w-4 h-4 shrink-0" />
              )}
              <span>{isBusiness ? 'Nhận báo giá' : 'Đặt lái thử'}</span>
            </button>

            <button
              type="button"
              onClick={() => onMessagePage(car, activeColorIdx)}
              className="py-2.5 px-3 rounded-full bg-[#F0F6FF] hover:bg-[#0066CC] text-[#0066CC] hover:text-white border border-[#0066CC]/35 text-sm font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Nhắn tin Page</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenDetail(car, activeColorIdx)}
            className="w-full py-2 px-3 rounded-full border border-slate-200 hover:border-slate-400 text-slate-700 hover:text-slate-950 text-sm font-semibold transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Xem cấu hình &amp; ưu đãi
          </button>
        </div>
      </div>
    </article>
  );
};

export const CatalogShowcase: React.FC<CatalogShowcaseProps> = ({
  onOpenTestDrive,
  openDetailRequest,
}) => {
  // -------------------------------------------------------------------------
  // STAGE 1 STATE: Need-based showcase tabs + active model slider inside group
  // -------------------------------------------------------------------------
  const [stage1Group, setStage1Group] = useState<CatalogGroupId>('pho-thong');
  const [stage1Idx, setStage1Idx] = useState(0);
  const [stage1ColorIdx, setStage1ColorIdx] = useState(0);
  const [stage1AnimKey, setStage1AnimKey] = useState(0);
  const [stage1Entering, setStage1Entering] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const stage1GroupMeta =
    CATALOG_GROUPS.find((g) => g.id === stage1Group) || CATALOG_GROUPS[0];
  const stage1Cars = useMemo(
    () => CATALOG_CARS.filter((c) => c.group === stage1Group),
    [stage1Group],
  );
  const safeStage1Idx = Math.min(stage1Idx, Math.max(0, stage1Cars.length - 1));
  const stage1Car = stage1Cars[safeStage1Idx] || CATALOG_CARS[0];
  const safeStage1ColorIdx = Math.min(stage1ColorIdx, Math.max(0, stage1Car.colors.length - 1));
  const stage1Color = stage1Car.colors[safeStage1ColorIdx] || stage1Car.colors[0];
  const stage1TopVer = stage1Car.versions[stage1Car.versions.length - 1] || stage1Car.versions[0];

  const switchStage1Group = (gid: CatalogGroupId) => {
    setStage1Group(gid);
    setStage1Idx(0);
    setStage1ColorIdx(0);
    setStage1Entering(true);
    setStage1AnimKey((k) => k + 1);
    window.setTimeout(() => setStage1Entering(false), 60);
  };

  const switchStage1Car = (nextIdx: number) => {
    if (stage1Cars.length <= 1) return;
    const wrapped = (nextIdx + stage1Cars.length) % stage1Cars.length;
    setStage1Entering(true);
    setStage1Idx(wrapped);
    setStage1ColorIdx(0);
    setStage1AnimKey((k) => k + 1);
    window.setTimeout(() => setStage1Entering(false), 60);
  };

  // Animated Stage 1 numbers
  const accelNumeric = parseAccelSeconds(stage1TopVer.accel);
  const accelHasDecimals = stage1TopVer.accel.includes(',') || stage1TopVer.accel.includes('.');
  const animatedRange = useCountUp(stage1TopVer.rangeKm, `${stage1Car.id}-${stage1AnimKey}`, 0);
  const animatedSeats = useCountUp(stage1Car.seats, `${stage1Car.id}-${stage1AnimKey}`, 0);
  const animatedHp = useCountUp(stage1TopVer.hp, `${stage1Car.id}-${stage1AnimKey}`, 0);
  const animatedAccel = useCountUp(
    accelNumeric ?? 0,
    `${stage1Car.id}-${stage1AnimKey}`,
    accelHasDecimals && (accelNumeric ?? 0) < 15 ? 1 : 0,
  );
  const isSlopeAccel = stage1TopVer.accel.toLowerCase().includes('dốc');

  // -------------------------------------------------------------------------
  // STAGE 2 STATE: Quick Selector ("CHỌN XE CỦA BẠN") on #F0F6FF
  // -------------------------------------------------------------------------
  const [stage2Tab, setStage2Tab] = useState<Stage2Tab>('pho-bien');
  const [stage2SelectedId, setStage2SelectedId] = useState<string>('lv-urban-c5');
  const [stage2ColorIdx, setStage2ColorIdx] = useState<number>(0);

  const stage2List = useMemo(() => {
    if (stage2Tab === 'xe-moi') {
      return CATALOG_CARS.filter((c) => c.tag === 'Mới').slice(0, 4);
    }
    if (stage2Tab === 'uu-dai') {
      return CATALOG_CARS.filter((c) =>
        ['lv-sport-gt', 'lv-urban-c5', 'lv-mini-m4', 'lv-cargo-v9'].includes(c.id),
      );
    }
    // Phổ biến
    return CATALOG_CARS.filter((c) =>
      ['lv-urban-c5', 'lv-5-suv', 'lv-7-mpv', 'lv-mini-m4'].includes(c.id),
    );
  }, [stage2Tab]);

  const stage2Car =
    stage2List.find((c) => c.id === stage2SelectedId) || stage2List[0] || CATALOG_CARS[0];
  const stage2Color = stage2Car.colors[stage2ColorIdx] || stage2Car.colors[0];
  const stage2TopVer = stage2Car.versions[stage2Car.versions.length - 1] || stage2Car.versions[0];

  const handleStage2TabChange = (tab: Stage2Tab) => {
    setStage2Tab(tab);
    setStage2ColorIdx(0);
    const nextFirst =
      tab === 'xe-moi'
        ? CATALOG_CARS.find((c) => c.tag === 'Mới')
        : tab === 'uu-dai'
        ? CATALOG_CARS.find((c) => c.id === 'lv-sport-gt')
        : CATALOG_CARS.find((c) => c.id === 'lv-urban-c5');
    if (nextFirst) setStage2SelectedId(nextFirst.id);
  };

  // -------------------------------------------------------------------------
  // STAGE 3 STATE: All Vehicles Grid & Comprehensive Filter Bar
  // -------------------------------------------------------------------------
  const [searchQuery, setSearchQuery] = useState('');
  const [filterGroup, setFilterGroup] = useState<'ALL' | CatalogGroupId>('ALL');
  const [filterBody, setFilterBody] = useState<string>('ALL');
  const [filterSeats, setFilterSeats] = useState<string>('ALL');
  const [maxPriceMillions, setMaxPriceMillions] = useState<number>(1000);
  const [sortKey, setSortKey] = useState<Stage3SortKey>('price-asc');

  const bodyOptions = useMemo(() => {
    const set = new Set(CATALOG_CARS.map((c) => getBodyStyleCategory(c.bodyType)));
    return Array.from(set);
  }, []);

  const filteredCars = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = CATALOG_CARS.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.bodyType.toLowerCase().includes(q)) {
        return false;
      }
      if (filterGroup !== 'ALL' && c.group !== filterGroup) return false;
      if (filterBody !== 'ALL' && getBodyStyleCategory(c.bodyType) !== filterBody) return false;
      if (filterSeats !== 'ALL' && String(c.seats) !== filterSeats) return false;
      if (c.basePrice > maxPriceMillions * 1000000) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'price-asc') return a.basePrice - b.basePrice;
      if (sortKey === 'range-desc') {
        const ra = a.versions[a.versions.length - 1]?.rangeKm || 0;
        const rb = b.versions[b.versions.length - 1]?.rangeKm || 0;
        return rb - ra;
      }
      // newest first ('Mới', 'Flagship', 'Bán chạy', others)
      const rank = (c: CatalogCar) =>
        c.tag === 'Mới' ? 0 : c.tag === 'Flagship' ? 1 : c.tag === 'Bán chạy' ? 2 : 3;
      return rank(a) - rank(b) || a.basePrice - b.basePrice;
    });
  }, [searchQuery, filterGroup, filterBody, filterSeats, maxPriceMillions, sortKey]);

  const resetStage3Filters = () => {
    setSearchQuery('');
    setFilterGroup('ALL');
    setFilterBody('ALL');
    setFilterSeats('ALL');
    setMaxPriceMillions(1000);
    setSortKey('price-asc');
  };

  // -------------------------------------------------------------------------
  // SHARED MODALS & COMPARE STATE
  // -------------------------------------------------------------------------
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [detailCar, setDetailCar] = useState<CatalogCar | null>(null);
  const [detailInitialColorIdx, setDetailInitialColorIdx] = useState(0);
  const [businessModalCar, setBusinessModalCar] = useState<CatalogCar | null>(null);
  const [businessSent, setBusinessSent] = useState(false);

  useEffect(() => {
    if (!openDetailRequest) return;
    const target = [...CATALOG_CARS, ...HERO_EXTRA_CARS].find(
      (c) => c.id === openDetailRequest.carId,
    );
    if (!target) return;
    document.getElementById('lineup')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setDetailCar(target);
    setDetailInitialColorIdx(0);
  }, [openDetailRequest]);

  // Subtle fade-up reveal observer respecting prefers-reduced-motion
  useEffect(() => {
    const els = document.querySelectorAll('[data-fade-up]');
    if (!els.length) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const handleBookAction = (car: CatalogCar) => {
    if (car.group === 'doanh-nghiep') {
      setBusinessSent(false);
      setBusinessModalCar(car);
      return;
    }
    onOpenTestDrive(car.slug);
  };

  const handleOpenPageChat = (car: CatalogCar, colorIdx = 0) => {
    const color = car.colors[colorIdx] || car.colors[0];
    const topVer = car.versions[car.versions.length - 1] || car.versions[0];
    window.dispatchEvent(
      new CustomEvent('lacviet:open-page-chat', {
        detail: {
          carName: car.name,
          slug: car.slug,
          colorName: color?.name || 'Mặc định',
          price: `Từ ${formatVnd(car.basePrice)}`,
          rangeKm: topVer.rangeKm,
          hp: topVer.hp,
        },
      }),
    );
  };

  const peerSameGroup = useMemo(() => {
    if (compareIds.length === 0 || compareIds.length >= 3) return [];
    const first = CATALOG_CARS.find((c) => c.id === compareIds[0]);
    if (!first) return [];
    return CATALOG_CARS.filter((c) => c.group === first.group && !compareIds.includes(c.id));
  }, [compareIds]);

  return (
    <>
      {/* =================================================================== */}
      {/* STAGE 1 – CHỌN THEO NHU CẦU (Light Canvas + Full-Width #0A1A33 Band)*/}
      {/* =================================================================== */}
      <section
        id="lineup"
        className="bg-white text-slate-950 py-12 sm:py-16 scroll-mt-[calc(var(--header-h)+12px)] overflow-x-clip"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 text-center fade-up-section" data-fade-up>
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#0066CC]">
            CHỌN DÒNG XE PHÙ HỢP
          </p>
          <h2 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-tight text-slate-950 leading-[1.06] uppercase mt-2">
            CHỌN THEO NHU CẦU
          </h2>

          {/* Centered 5 Pill Tabs */}
          <div className="mt-6 flex justify-center">
            <div
              role="tablist"
              aria-label="Phân khúc nhu cầu xe điện"
              className="inline-flex flex-wrap justify-center gap-1.5 p-1.5 rounded-full bg-[#F5F7FA] border border-slate-200/80"
              onKeyDown={(e) => {
                const i = CATALOG_GROUPS.findIndex((g) => g.id === stage1Group);
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  switchStage1Group(CATALOG_GROUPS[(i + 1) % CATALOG_GROUPS.length].id);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  switchStage1Group(
                    CATALOG_GROUPS[(i - 1 + CATALOG_GROUPS.length) % CATALOG_GROUPS.length].id,
                  );
                }
              }}
            >
              {CATALOG_GROUPS.map((g) => {
                const count = CATALOG_CARS.filter((c) => c.group === g.id).length;
                const active = stage1Group === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchStage1Group(g.id)}
                    className={`inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-full text-sm font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                      active
                        ? 'bg-[#0066CC] text-white shadow-sm'
                        : 'text-slate-700 hover:text-slate-950 hover:bg-white/70'
                    }`}
                  >
                    <span>{g.label}</span>
                    <span
                      className={`text-sm font-bold px-2.5 py-0.5 rounded-full tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                      }`}
                    >
                      {count} mẫu
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1-Line Description of Active Group */}
          <p className="mt-4 text-base sm:text-lg text-slate-600 font-normal">
            {stage1GroupMeta.description} ·{' '}
            <strong className="text-slate-900 font-bold">{stage1GroupMeta.priceRange}</strong>
          </p>
        </div>

        {/* Full-Width Stage with Horizontal Dark Navy Band (#0A1A33, ~140px) Behind Lower Half of Car */}
        {(() => {
          const leftStats = [
            { value: animatedRange, unit: 'km', label: 'Quãng đường' },
            { value: animatedSeats, unit: 'chỗ', label: 'Số chỗ' },
          ];
          const rightStats = [
            {
              value: animatedAccel,
              unit: isSlopeAccel ? '%' : 'giây',
              label: isSlopeAccel ? 'Khả năng leo dốc' : '0–100 km/h',
            },
            { value: animatedHp, unit: 'HP', label: 'Công suất' },
          ];
          const allStats = [...leftStats, ...rightStats];

          return (
            <>
              <div
                className="relative w-full mt-6 sm:mt-8"
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (touchStartXRef.current === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
                  const diff = touchStartXRef.current - endX;
                  if (Math.abs(diff) > 45) {
                    switchStage1Car(safeStage1Idx + (diff > 0 ? 1 : -1));
                  }
                  touchStartXRef.current = null;
                }}
              >
                {/* Full-Viewport-Width #0A1A33 Navy Band strictly behind lower half of the car */}
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-3 sm:bottom-5 h-[96px] sm:h-[140px] bg-[#0A1A33]"
                  aria-hidden="true"
                />

                <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                  <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-6">
                    {/* Desktop Left 2 Big Stats (Raised above band over white) */}
                    <div className="hidden lg:grid lg:col-span-3 gap-8 text-left pb-48">
                      {leftStats.map((s) => (
                        <div key={s.label}>
                          <div className="text-[44px] font-extrabold leading-none text-slate-950 tabular-nums">
                            {s.value}{' '}
                            <span className="text-2xl font-bold text-[#0066CC]">{s.unit}</span>
                          </div>
                          <div className="text-sm font-medium text-slate-600 mt-1.5">{s.label}</div>
                        </div>
                      ))}
                    </div>

                    {/* Center Large 3:2 Car Overlapping #0A1A33 Navy Band + Prev/Next Buttons */}
                    <div className="lg:col-span-6 relative flex items-center justify-center">
                      {stage1Cars.length > 1 && (
                        <button
                          type="button"
                          onClick={() => switchStage1Car(safeStage1Idx - 1)}
                          aria-label="Xem mẫu xe trước trong nhóm"
                          className="absolute left-0 sm:-left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 border border-slate-200 shadow-md hover:border-[#0066CC] hover:text-[#0066CC] flex items-center justify-center cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                        >
                          <ArrowLeft className="w-5 h-5" />
                        </button>
                      )}

                      <div
                        className={`w-full max-w-[640px] lg:min-w-[560px] transition-all duration-[350ms] motion-reduce:transition-none ${
                          stage1Entering ? 'opacity-25 translate-x-4' : 'opacity-100 translate-x-0'
                        }`}
                      >
                        <CarStageImage
                          src={stage1Color?.image}
                          alt={`${stage1Car.name} - ${stage1Color?.name || ''}`}
                          colorName={stage1Color?.name}
                          colorHex={stage1Color?.hex}
                          missingFront34={stage1Color?.missingFront34}
                          loading="eager"
                        />
                      </div>

                      {stage1Cars.length > 1 && (
                        <button
                          type="button"
                          onClick={() => switchStage1Car(safeStage1Idx + 1)}
                          aria-label="Xem mẫu xe tiếp theo trong nhóm"
                          className="absolute right-0 sm:-right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 border border-slate-200 shadow-md hover:border-[#0066CC] hover:text-[#0066CC] flex items-center justify-center cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                        >
                          <ArrowRight className="w-5 h-5" />
                        </button>
                      )}
                    </div>

                    {/* Desktop Right 2 Big Stats (Raised above band over white) */}
                    <div className="hidden lg:grid lg:col-span-3 gap-8 text-right pb-48">
                      {rightStats.map((s) => (
                        <div key={s.label}>
                          <div className="text-[44px] font-extrabold leading-none text-slate-950 tabular-nums">
                            {s.value}{' '}
                            <span className="text-2xl font-bold text-[#0066CC]">{s.unit}</span>
                          </div>
                          <div className="text-sm font-medium text-slate-600 mt-1.5">{s.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile / Tablet 2x2 Stats Rendered Cleanly BELOW the Navy Band on White */}
              <div className="lg:hidden grid grid-cols-2 gap-x-6 gap-y-5 max-w-md mx-auto px-4 mt-6 text-center">
                {allStats.map((s) => (
                  <div key={s.label}>
                    <div className="text-3xl sm:text-4xl font-extrabold leading-none text-slate-950 tabular-nums">
                      {s.value}{' '}
                      <span className="text-lg sm:text-2xl font-bold text-[#0066CC]">{s.unit}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-600 mt-1.5">{s.label}</div>
                  </div>
                ))}
              </div>
            </>
          );
        })()}

        {/* Model Dots + Name + Tag + Price + Two Pill CTA Buttons Centered Under Stage */}
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 mt-6 text-center space-y-4">
          {stage1Cars.length > 1 && (
            <div className="flex items-center justify-center gap-2" role="group" aria-label="Chọn mẫu xe">
              {stage1Cars.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => switchStage1Car(idx)}
                  aria-label={`Hiển thị ${c.name}`}
                  className={`h-2.5 rounded-full transition-all cursor-pointer ${
                    idx === safeStage1Idx ? 'w-7 bg-[#0066CC]' : 'w-2.5 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3">
            <h3 className="text-[28px] sm:text-3xl font-extrabold text-slate-950 leading-tight">
              {stage1Car.name}
            </h3>
            {stage1Car.tag && (
              <span
                className={`text-sm font-bold px-3 py-1 rounded-full ${
                  stage1Car.tag === 'Flagship'
                    ? 'bg-[#0A1A33] text-white'
                    : stage1Car.tag === 'Bán chạy'
                    ? 'bg-[#0066CC] text-white'
                    : 'bg-[#F0F6FF] text-[#0066CC] border border-[#0066CC]/25'
                }`}
              >
                {stage1Car.tag}
              </span>
            )}
          </div>

          {stage1Car.colors.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {stage1Car.colors.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setStage1ColorIdx(idx)}
                  aria-label={`Chọn màu ${c.name} cho ${stage1Car.name}`}
                  title={c.name}
                  className={`w-5 h-5 rounded-full transition cursor-pointer ${
                    idx === safeStage1ColorIdx
                      ? 'ring-2 ring-[#0066CC] ring-offset-2 scale-110'
                      : 'ring-1 ring-slate-300 hover:scale-110'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <span className="text-sm font-semibold text-slate-600 ml-1">
                {stage1Color?.name}
              </span>
            </div>
          )}

          <div className="text-xl sm:text-2xl font-extrabold text-[#0066CC] tabular-nums">
            Từ {formatVnd(stage1Car.basePrice)}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setDetailCar(stage1Car);
                setDetailInitialColorIdx(safeStage1ColorIdx);
              }}
              className="px-7 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white text-base font-bold inline-flex items-center gap-2 transition cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              <span>Xem cấu hình</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handleBookAction(stage1Car)}
              className="px-7 py-3.5 rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-900 text-base font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Đăng ký lái thử
            </button>

            <button
              type="button"
              onClick={() => handleOpenPageChat(stage1Car, safeStage1ColorIdx)}
              className="px-6 py-3.5 rounded-full bg-[#F0F6FF] hover:bg-[#0066CC] text-[#0066CC] hover:text-white border border-[#0066CC]/30 text-base font-bold inline-flex items-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Nhắn tin Page</span>
            </button>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* STAGE 2 – CHỌN XE CỦA BẠN (2 Columns on #F0F6FF Pale Blue Wash)     */}
      {/* =================================================================== */}
      <section className="bg-[#F0F6FF] text-slate-950 py-16 sm:py-24 border-y border-blue-100/80 overflow-x-clip">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 fade-up-section" data-fade-up>
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#0066CC]">
              GỢI Ý CHỌN NHANH
            </p>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] uppercase mt-2">
              CHỌN XE CỦA BẠN
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* LEFT (~55% -> 7 cols): Big Selected Car on Soft Pale-Blue Organic Blobs + Color Dots + Spec Chips */}
            <div className="lg:col-span-7 relative rounded-[28px] p-5 sm:p-8 flex flex-col items-center justify-center overflow-hidden">
              {/* Subtle Pale Blue Organic SVG Blobs */}
              <svg
                viewBox="0 0 600 420"
                className="pointer-events-none absolute inset-0 w-full h-full opacity-90"
                aria-hidden="true"
              >
                <path
                  d="M120 75 C210 15 390 20 480 95 C565 168 555 295 450 355 C345 412 160 400 85 320 C12 242 35 135 120 75 Z"
                  fill="#DFECFF"
                />
                <path
                  d="M180 120 C275 80 420 95 485 180 C535 245 485 335 370 355 C255 375 135 325 110 245 C88 175 110 148 180 120 Z"
                  fill="#D2E4FF"
                  opacity="0.7"
                />
              </svg>

              {/* Floating Small Spec Chips neatly positioned at top of stage */}
              <div className="relative z-10 w-full flex flex-wrap items-center justify-center sm:justify-between gap-2 mb-4">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/95 border border-blue-200/80 shadow-xs text-sm font-bold text-slate-800">
                  <BatteryCharging className="w-4 h-4 text-[#0066CC]" />
                  <span>{stage2TopVer.rangeKm} km</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/95 border border-blue-200/80 shadow-xs text-sm font-bold text-slate-800">
                  <Users className="w-4 h-4 text-[#0066CC]" />
                  <span>{stage2Car.seats} chỗ</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/95 border border-blue-200/80 shadow-xs text-sm font-bold text-slate-800">
                  <Clock className="w-4 h-4 text-[#0066CC]" />
                  <span>Sạc {stage2Car.chargingTime}</span>
                </span>
              </div>

              {/* Large Selected Car 3:2 */}
              <div
                onClick={() => {
                  setDetailCar(stage2Car);
                  setDetailInitialColorIdx(stage2ColorIdx);
                }}
                className="relative z-10 w-full max-w-[580px] cursor-pointer"
              >
                <CarStageImage
                  src={stage2Color?.image}
                  alt={`${stage2Car.name} - ${stage2Color?.name}`}
                  colorName={stage2Color?.name}
                  colorHex={stage2Color?.hex}
                  missingFront34={stage2Color?.missingFront34}
                />
              </div>

              {/* Color Dots Under Big Car */}
              <div className="relative z-10 mt-4 flex flex-col items-center gap-2">
                <div className="flex items-center gap-3">
                  {stage2Car.colors.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setStage2ColorIdx(idx)}
                      aria-label={`Xem màu ${c.name} của ${stage2Car.name}`}
                      title={c.name}
                      className={`w-6 h-6 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                        idx === stage2ColorIdx
                          ? 'ring-2 ring-[#0066CC] ring-offset-2 ring-offset-[#F0F6FF] scale-110'
                          : 'ring-1 ring-slate-300 hover:scale-110'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <span className="text-sm font-semibold text-slate-700">
                  {stage2Car.name} — <strong className="text-[#0066CC]">{stage2Color?.name}</strong>
                </span>
              </div>
            </div>

            {/* RIGHT (~45% -> 5 cols): Filter Tabs + Vertical 4-Car Selector List */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Mini Tabs: Phổ biến | Xe mới | Ưu đãi */}
              <div
                role="tablist"
                aria-label="Nhóm gợi ý chọn nhanh"
                className="inline-flex self-start p-1 rounded-full bg-white border border-slate-200 shadow-xs gap-1"
              >
                {[
                  { id: 'pho-bien' as const, label: 'Phổ biến' },
                  { id: 'xe-moi' as const, label: 'Xe mới' },
                  { id: 'uu-dai' as const, label: 'Ưu đãi' },
                ].map((t) => {
                  const active = stage2Tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleStage2TabChange(t.id)}
                      className={`px-4 py-2 rounded-full text-sm font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                        active
                          ? 'bg-[#0066CC] text-white'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Vertical List of 4 Selector Rows */}
              <div className="space-y-3" role="listbox" aria-label="Danh sách chọn nhanh">
                {stage2List.map((item) => {
                  const active = item.id === stage2Car.id;
                  const topVer = item.versions[item.versions.length - 1] || item.versions[0];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        setStage2SelectedId(item.id);
                        setStage2ColorIdx(0);
                      }}
                      className={`w-full text-left rounded-2xl p-3.5 sm:p-4 transition cursor-pointer flex items-center gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] ${
                        active
                          ? 'bg-white shadow-md border border-slate-200/80 border-l-4 border-l-[#0066CC]'
                          : 'bg-white/60 hover:bg-white border border-transparent'
                      }`}
                    >
                      <div className="w-24 sm:w-28 aspect-video shrink-0 flex items-center justify-center">
                        <CarStageImage
                          src={item.colors[0]?.image}
                          alt={item.name}
                          colorName={item.colors[0]?.name}
                          colorHex={item.colors[0]?.hex}
                          missingFront34={item.colors[0]?.missingFront34}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-base font-extrabold text-slate-950 truncate">
                          {item.name}
                        </div>
                        <div className="text-sm text-slate-600 truncate">
                          {item.bodyType} • {item.seats} chỗ
                        </div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-1">
                          <span className="text-sm sm:text-base font-extrabold text-[#0066CC] tabular-nums">
                            Từ {formatVnd(item.basePrice)}
                          </span>
                          <span className="text-sm font-semibold text-slate-600 tabular-nums">
                            {topVer.rangeKm} km
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <a
                  href="#all-cars"
                  className="inline-flex items-center gap-2 text-base font-extrabold text-[#0066CC] hover:underline"
                >
                  <span>Xem tất cả dòng xe</span>
                  <ArrowRight className="w-4 h-4" />
                </a>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleOpenPageChat(stage2Car, stage2ColorIdx)}
                    className="px-4 py-2.5 rounded-full bg-white hover:bg-[#0066CC] text-[#0066CC] hover:text-white border border-[#0066CC]/35 text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Nhắn tin Page</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleBookAction(stage2Car)}
                    className="px-4 py-2.5 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Calendar className="w-4 h-4" />
                    <span>{stage2Car.group === 'doanh-nghiep' ? 'Nhận báo giá' : 'Đặt lái thử'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDetailCar(stage2Car);
                      setDetailInitialColorIdx(stage2ColorIdx);
                    }}
                    className="px-4 py-2.5 rounded-full border border-slate-300 bg-white hover:border-slate-500 text-slate-900 text-sm font-bold cursor-pointer transition"
                  >
                    Xem cấu hình →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* STAGE 3 – TẤT CẢ DÒNG XE (Search, Filter Bar & 3-Col Card Grid)      */}
      {/* =================================================================== */}
      <section
        id="all-cars"
        className="bg-[#F5F7FA] text-slate-950 py-16 sm:py-24 border-b border-slate-200/80 scroll-mt-[calc(var(--header-h)+12px)]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 fade-up-section" data-fade-up>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#0066CC]">
                DANH MỤC ĐẦY ĐỦ 10 MẪU XE
              </p>
              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] uppercase mt-2">
                TẤT CẢ DÒNG XE
              </h2>
            </div>

            <div className="text-base font-bold text-[#0066CC] tabular-nums">
              {filteredCars.length} mẫu xe
            </div>
          </div>

          {/* Clean Multi-Control Filter Bar */}
          <div className="mt-7 mb-10 bg-white rounded-[20px] p-5 sm:p-6 shadow-sm border border-slate-200/80 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {/* Search Input */}
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm mẫu xe hoặc kiểu dáng..."
                  aria-label="Tìm kiếm mẫu xe"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#F5F7FA] border border-slate-200 text-sm sm:text-base text-slate-900 placeholder-slate-500 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </div>

              {/* Nhóm xe */}
              <select
                aria-label="Lọc theo nhóm xe"
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value as 'ALL' | CatalogGroupId)}
                className="px-3.5 py-2.5 rounded-xl bg-[#F5F7FA] border border-slate-200 text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0066CC] cursor-pointer"
              >
                <option value="ALL">Tất cả nhóm xe</option>
                {CATALOG_GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>

              {/* Kiểu thân xe */}
              <select
                aria-label="Lọc theo kiểu thân xe"
                value={filterBody}
                onChange={(e) => setFilterBody(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#F5F7FA] border border-slate-200 text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0066CC] cursor-pointer"
              >
                <option value="ALL">Tất cả kiểu thân xe</option>
                {bodyOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              {/* Số chỗ */}
              <select
                aria-label="Lọc theo số chỗ"
                value={filterSeats}
                onChange={(e) => setFilterSeats(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#F5F7FA] border border-slate-200 text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0066CC] cursor-pointer"
              >
                <option value="ALL">Tất cả số chỗ</option>
                <option value="2">2 chỗ</option>
                <option value="4">4 chỗ</option>
                <option value="5">5 chỗ</option>
                <option value="7">7 chỗ</option>
              </select>
            </div>

            {/* Second Bar Row: Price Slider + Sort + Clear Filters + Count */}
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap min-[480px]:flex-nowrap items-center gap-3 flex-1 min-w-[240px] max-w-md text-sm">
                <span className="font-bold text-slate-700 whitespace-nowrap">
                  Mức giá tối đa:
                </span>
                <input
                  type="range"
                  min={189}
                  max={1000}
                  step={10}
                  value={maxPriceMillions}
                  onChange={(e) => setMaxPriceMillions(Number(e.target.value))}
                  aria-label="Lọc mức giá từ 189 triệu đến 1 tỷ"
                  className="flex-1 min-w-[120px] accent-[#0066CC] cursor-pointer"
                />
                <span className="font-extrabold text-[#0066CC] tabular-nums whitespace-nowrap min-w-[78px] text-right">
                  {maxPriceMillions >= 1000 ? 'Tới 1 tỷ' : `${maxPriceMillions} triệu`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-slate-500" />
                  <select
                    aria-label="Sắp xếp danh sách"
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as Stage3SortKey)}
                    className="px-3.5 py-2 rounded-full bg-[#F5F7FA] border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:border-[#0066CC] cursor-pointer"
                  >
                    <option value="price-asc">Giá thấp → cao</option>
                    <option value="range-desc">Quãng đường dài nhất</option>
                    <option value="newest">Mới nhất</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={resetStage3Filters}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-[#0066CC] underline underline-offset-4 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Xóa bộ lọc</span>
                </button>
              </div>
            </div>
          </div>

          {/* 3-Column Desktop / 2-Column Tablet / 1-Column Mobile Card Grid */}
          {filteredCars.length === 0 ? (
            <div className="bg-white rounded-[20px] p-12 text-center border border-slate-200">
              <p className="text-base text-slate-600">
                Không tìm thấy mẫu xe phù hợp với tiêu chí đang chọn.
              </p>
              <button
                type="button"
                onClick={resetStage3Filters}
                className="mt-4 px-6 py-3 rounded-full bg-[#0066CC] text-white text-sm font-bold cursor-pointer"
              >
                Khôi phục tất cả mẫu xe
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCars.map((car) => (
                <GridCarCard
                  key={car.id}
                  car={car}
                  isCompared={compareIds.includes(car.id)}
                  onToggleCompare={toggleCompare}
                  onOpenDetail={(c, cIdx) => {
                    setDetailCar(c);
                    setDetailInitialColorIdx(cIdx);
                  }}
                  onBookAction={handleBookAction}
                  onMessagePage={handleOpenPageChat}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =================================================================== */}
      {/* STICKY COMPARE BAR                                                  */}
      {/* =================================================================== */}
      {compareIds.length >= 1 && (
        <div className="fixed bottom-[76px] xl:bottom-4 inset-x-4 max-w-[920px] mx-auto z-40 bg-[#0A1A33]/95 backdrop-blur-md text-white rounded-2xl px-4 sm:px-6 py-3.5 shadow-2xl border border-white/15 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <Scale className="w-4 h-4 text-[#60A5FA]" />
            <span className="font-bold">Đã chọn {compareIds.length}/3 xe:</span>
            {compareIds.map((id) => {
              const found = CATALOG_CARS.find((c) => c.id === id);
              return (
                found && (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 font-semibold"
                  >
                    {found.name}
                  </span>
                )
              );
            })}
            {peerSameGroup.slice(0, 1).map((peer) => (
              <button
                key={peer.id}
                type="button"
                onClick={() => toggleCompare(peer.id)}
                className="px-3 py-1 rounded-full border border-white/30 text-white hover:bg-[#0066CC] font-semibold transition cursor-pointer"
              >
                + Thêm {peer.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="px-3 py-2 rounded-full text-sm text-slate-300 hover:text-white cursor-pointer"
            >
              Xóa chọn
            </button>
            <button
              type="button"
              disabled={compareIds.length < 2}
              onClick={() => setCompareModalOpen(true)}
              className="px-5 py-2 rounded-full bg-[#0066CC] hover:bg-[#0077ED] disabled:opacity-45 text-white text-sm font-bold cursor-pointer transition"
            >
              So sánh ({compareIds.length})
            </button>
          </div>
        </div>
      )}

      {/* DETAIL MODAL */}
      <CarDetailModal
        car={detailCar}
        initialColorIdx={detailInitialColorIdx}
        cars={CATALOG_CARS}
        onClose={() => setDetailCar(null)}
        onSelectCar={(c) => {
          setDetailCar(c);
          setDetailInitialColorIdx(0);
        }}
        onBookAction={handleBookAction}
      />

      {/* SIDE-BY-SIDE COMPARE MODAL */}
      <CompareModal
        isOpen={compareModalOpen}
        selectedIds={compareIds}
        onToggleId={toggleCompare}
        onClose={() => setCompareModalOpen(false)}
        onOpenDetail={(c) => {
          setDetailCar(c);
          setDetailInitialColorIdx(0);
        }}
      />

      {/* BUSINESS QUOTE MODAL */}
      {businessModalCar && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBusinessModalCar(null);
          }}
        >
          <div className="bg-white rounded-[24px] max-w-md w-full p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#0066CC] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4" />
                  <span>KHÁCH HÀNG DOANH NGHIỆP</span>
                </p>
                <h3 className="text-2xl font-extrabold text-slate-950 mt-1">
                  Nhận báo giá {businessModalCar.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBusinessModalCar(null)}
                aria-label="Đóng"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer text-lg font-bold"
              >
                ×
              </button>
            </div>

            {businessSent ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>
                  Đã tiếp nhận yêu cầu báo giá đội xe {businessModalCar.name}. Bộ phận B2B sẽ gửi hồ sơ chiết khấu trong 30 phút.
                </span>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setBusinessSent(true);
                }}
                className="space-y-3.5 text-sm"
              >
                <input
                  type="text"
                  required
                  placeholder="Tên doanh nghiệp / Hộ kinh doanh"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0066CC]"
                />
                <input
                  type="tel"
                  required
                  placeholder="Số điện thoại liên hệ"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0066CC]"
                />
                <select className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0066CC]">
                  <option>Số lượng dự kiến: 1 – 3 xe</option>
                  <option>Số lượng dự kiến: 4 – 10 xe (Ưu đãi đội xe)</option>
                  <option>Số lượng dự kiến: Trên 10 xe</option>
                </select>
                <button
                  type="submit"
                  className="w-full py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0052A3] text-white font-bold uppercase tracking-wider cursor-pointer"
                >
                  Gửi yêu cầu báo giá
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};
