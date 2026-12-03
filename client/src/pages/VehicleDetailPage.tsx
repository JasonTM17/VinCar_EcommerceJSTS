import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Bot,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Cpu,
  Gem,
  Headset,
  MapPin,
  MessageCircle,
  Package,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  chatApi,
  formatVnd,
  getInitialShowrooms,
  testDrivesApi,
  vehiclesApi,
} from '../services/apiClient';
import { ChatMessage, Showroom, VehicleModel } from '../types/api';
import { DepositModal } from '../components/booking/DepositModal';
import {
  EditorialIconKey,
  VEHICLE_EDITORIAL_PROFILES,
} from '../data/vehicleEditorialConfig';

interface VehicleDetailPageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

function renderEditorialIcon(key: EditorialIconKey, className = 'w-6 h-6 stroke-[1.7]') {
  switch (key) {
    case 'cpu':
      return <Cpu className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'route':
      return <Route className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'package':
      return <Package className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'gem':
      return <Gem className={className} />;
    case 'award':
      return <Award className={className} />;
    case 'headset':
      return <Headset className={className} />;
    case 'compass':
      return <Compass className={className} />;
  }
}

const TIME_SLOTS = ['09:00', '11:00', '14:30', '16:30'];

export const VehicleDetailPage: React.FC<VehicleDetailPageProps> = ({ onOpenTestDrive }) => {
  const { slug } = useParams<{ slug: string }>();
  const targetSlug = slug || 'lv-sport-gt';
  const showrooms: Showroom[] = useMemo(() => getInitialShowrooms(), []);

  const [vehicle, setVehicle] = useState<VehicleModel | undefined>(() =>
    vehiclesApi.getCachedBySlug(targetSlug) || vehiclesApi.getCachedBySlug('lv-sport-gt'),
  );
  const [variantIdx, setVariantIdx] = useState(0);
  const [colorIdx, setColorIdx] = useState(0);
  const [specsExpanded, setSpecsExpanded] = useState(false);

  // Test drive inline form state (Section 06)
  const [selectedShowroomId, setSelectedShowroomId] = useState<string>(
    () => showrooms[0]?.id || '',
  );
  const [preferredDate, setPreferredDate] = useState<string>(() => {
    const next = new Date(Date.now() + 86400000);
    return next.toISOString().split('T')[0];
  });
  const [preferredTime, setPreferredTime] = useState<string>('09:00');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingFeedback, setBookingFeedback] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Installment calculator state (Section 06 - default 30% down, 60m, 7.5%/yr -> 9.678.329 VNĐ on 690M)
  const [downPercent, setDownPercent] = useState<number>(30);
  const [loanMonths, setLoanMonths] = useState<number>(60);
  const [consultSent, setConsultSent] = useState<boolean>(false);

  // Deposit modal state
  const [depositOpen, setDepositOpen] = useState(false);

  // Floating AI chat widget state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    const cached =
      vehiclesApi.getCachedBySlug(targetSlug) || vehiclesApi.getCachedBySlug('lv-sport-gt');
    if (cached) {
      setVehicle(cached);
    }
    let alive = true;
    vehiclesApi.getBySlug(targetSlug).then((data) => {
      if (alive && data) setVehicle(data);
    });
    return () => {
      alive = false;
    };
  }, [targetSlug]);

  useEffect(() => {
    if (!vehicle) return;
    setVariantIdx(0);
    setColorIdx(0);
    setChatMessages([
      {
        role: 'assistant',
        content: `Xin chào! Tôi là Trợ lý AI Lạc Việt. Bạn cần tư vấn phiên bản, trả góp hay đặt lịch lái thử ${vehicle.name}?`,
      },
    ]);
  }, [vehicle?.id]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatOpen]);

  // Subtle fade-up observer for sections after initial render (keeps content always readable)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const nodes = document.querySelectorAll<HTMLElement>('[data-reveal]');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 },
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [vehicle?.id]);

  if (!vehicle) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center font-['Montserrat',sans-serif] text-[#666]">
        Đang tải thông tin xe Lạc Việt EV...
      </div>
    );
  }

  const variants = vehicle.variants ?? [];
  const colors = vehicle.colors ?? [];
  const activeVariant = variants[variantIdx] || variants[0];
  const activeColor = colors[colorIdx] || colors[0];
  const totalColors = Math.max(colors.length, 1);

  const profile =
    VEHICLE_EDITORIAL_PROFILES[vehicle.slug] || VEHICLE_EDITORIAL_PROFILES['lv-sport-gt'];

  const totalPrice =
    Number(activeVariant?.price ?? vehicle.basePrice) + Number(activeColor?.extraPrice ?? 0);

  const cutoutValues = Object.values(profile.colorCutouts);
  const activeFrontCutout =
    (activeColor && profile.colorCutouts[activeColor.id]) ||
    cutoutValues[colorIdx] ||
    cutoutValues[0] ||
    vehicle.heroImage ||
    activeColor?.imageUrl ||
    '/assets/cars/editorial/lv-sport-gt-front34.webp';

  const activeRearImage = profile.rearImage;
  const activeDetailImage = profile.detailImage;

  // Monthly installment formula: P * r * (1+r)^n / ((1+r)^n - 1), default 7.5%/yr
  const annualRate = 0.075;
  const monthlyRate = annualRate / 12;
  const principal = Math.round(totalPrice * ((100 - downPercent) / 100));
  const downPaymentAmount = totalPrice - principal;
  const factor = Math.pow(1 + monthlyRate, loanMonths);
  const monthlyInstallment = Math.round((principal * monthlyRate * factor) / (factor - 1));

  const formatShortVariantTitle = (name: string) => {
    const clean = name.split('(')[0].trim();
    if (clean.toLowerCase().includes('gt s')) return 'LV-Sport GT Sport S';
    return clean;
  };

  const formatAccelShort = (acc?: string) => {
    if (!acc) return '4,2 giây';
    return acc.replace('.', ',').split('(')[0].trim();
  };

  const thirdSpecDisplay =
    profile.thirdSpecFallback ?? formatAccelShort(activeVariant?.acceleration ?? undefined);

  const cycleColor = (delta: number) => {
    if (!colors.length) return;
    setColorIdx((prev) => (prev + delta + colors.length) % colors.length);
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError(null);
    setBookingFeedback(null);
    if (!customerName.trim() || !customerPhone.trim()) {
      setBookingError('Vui lòng nhập họ tên và số điện thoại để xác nhận lịch.');
      return;
    }
    setBookingSubmitting(true);
    try {
      await testDrivesApi.create({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: 'khachhang@lacvietev.vn',
        modelId: vehicle.id,
        showroomId: selectedShowroomId || showrooms[0]?.id || 'sr-landmark-81',
        preferredDate: `${preferredDate}T${preferredTime}:00`,
        notes: `${formatShortVariantTitle(activeVariant?.name || vehicle.name)} - Màu ${activeColor?.colorName || ''}`,
      });
      const srName = showrooms.find((s) => s.id === selectedShowroomId)?.name || 'Showroom Lạc Việt';
      setBookingFeedback(
        `Đã đặt lịch lái thử lúc ${preferredTime} ngày ${preferredDate.split('-').reverse().join('/')} tại ${srName}.`,
      );
      setCustomerName('');
      setCustomerPhone('');
    } catch {
      setBookingError('Không thể gửi yêu cầu lúc này. Vui lòng gọi 1900 26 02 88.');
    } finally {
      setBookingSubmitting(false);
    }
  };

  const handleChatSend = async (preset?: string) => {
    const trimmed = (preset ?? chatInput).trim();
    if (!trimmed || chatLoading) return;
    const nextHistory: ChatMessage[] = [...chatMessages, { role: 'user', content: trimmed }];
    setChatMessages(nextHistory);
    if (!preset) setChatInput('');
    setChatLoading(true);
    try {
      const res = await chatApi.sendMessage(trimmed, nextHistory, vehicle.slug);
      setChatMessages([...nextHistory, { role: 'assistant', content: res.reply }]);
    } catch {
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: `${vehicle.name} (${formatShortVariantTitle(activeVariant?.name || '')}) có giá ${formatVnd(totalPrice)}, trả góp từ ${formatVnd(monthlyInstallment)}/tháng và tầm hoạt động ${activeVariant?.rangePerCharge || 400} km.`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const specGroups = vehicle.specificationsGrouped
    ? Object.entries(vehicle.specificationsGrouped)
    : [];

  return (
    <div
      className="lv-editorial-page min-h-screen bg-[#FAFAFA] text-[#111111] font-['Montserrat',sans-serif] overflow-x-clip"
      style={
        {
          '--lv-bg': '#FAFAFA',
          '--lv-surface': '#FFFFFF',
          '--lv-subtle': '#F2F2F2',
          '--lv-strip': '#EBEBEB',
          '--lv-accent': '#FF1B2D',
          '--lv-text': '#111111',
          '--lv-muted': '#666666',
          '--lv-watermark': '#E2E2E2',
        } as React.CSSProperties
      }
    >
      <style>{`
        [data-reveal] {
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.65s ease;
        }
        [data-reveal].is-revealed {
          transform: translateY(0);
          opacity: 1;
        }
        .lv-watermark {
          color: var(--lv-watermark);
          font-weight: 800;
          line-height: 0.88;
          letter-spacing: -0.04em;
          user-select: none;
          pointer-events: none;
        }
      `}</style>

      {/* ===================================================================== */}
      {/* SECTION 01 – HERO                                                     */}
      {/* ===================================================================== */}
      <section className="relative bg-[#FAFAFA] pt-24 pb-12 lg:pt-28 lg:pb-16">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center relative">
            {/* Watermark 01 & Left Editorial Hairline */}
            <div className="hidden lg:flex flex-col items-start absolute -top-6 left-0 z-10 pointer-events-none select-none">
              <span className="lv-watermark text-[120px] leading-none">01</span>
              <div className="flex flex-col items-center ml-4 mt-4 gap-5">
                <span className="w-[1.5px] h-16 bg-[#FF1B2D]" />
                <span
                  className="text-[9px] font-bold uppercase tracking-[0.28em] text-[#666666] whitespace-nowrap"
                  style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                >
                  {profile.hairlineLabel}
                </span>
              </div>
            </div>

            {/* Mobile/Tablet 01 badge */}
            <div className="lg:hidden mb-1">
              <span className="lv-watermark text-7xl block">01</span>
            </div>

            {/* LEFT (cols 1-7): Tall Light-Gray Vertical Strip + Cutout Car Overflowing It */}
            <div className="lg:col-span-7 relative flex items-center justify-center py-6 lg:py-10">
              {/* Vertical Light-Gray Rectangular Backdrop Strip */}
              <div
                className="w-[70%] sm:w-[54%] max-w-[360px] h-[280px] sm:h-[380px] lg:h-[440px] bg-[#EAEAEA] relative mx-auto flex flex-col justify-start p-5 sm:p-6"
                aria-hidden="true"
              >
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#555555] text-right ml-auto leading-relaxed">
                  {profile.stripTagLine1}
                  <br />
                  {profile.stripTagLine2}
                </span>
              </div>

              {/* Transparent Car Sitting on Top and Overflowing Strip */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="relative w-full max-w-[650px] px-2 sm:px-0">
                  <img
                    src={activeFrontCutout}
                    alt={`${vehicle.name} ${activeColor?.colorName || ''}`}
                    className="w-full max-h-[370px] sm:max-h-[410px] h-auto object-contain relative z-10 transition-all duration-500 drop-shadow-[0_18px_22px_rgba(0,0,0,0.14)]"
                  />
                  {/* Soft ellipse wheel contact shadow */}
                  <div
                    className="w-[82%] h-7 mx-auto -mt-5 rounded-full bg-black/25 blur-xl"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {/* RIGHT (cols 8-12): Eyebrow, Mixed-Weight Headline, Copy & Red CTA */}
            <div className="lg:col-span-5 relative z-20 lg:pl-4">
              <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-4">
                {profile.heroEyebrow}
              </p>

              <h1 className="text-4xl sm:text-5xl xl:text-[56px] uppercase tracking-[-0.02em] leading-[1.06] text-[#111111]">
                <span className="block font-extrabold">{profile.headlineTop}</span>
                <span className="block font-light mt-1">{profile.headlineBottom}</span>
              </h1>

              <p className="mt-5 text-[15px] text-[#666666] leading-relaxed max-w-md">
                {vehicle.description}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href="#booking"
                  className="inline-flex items-center gap-4 bg-[#FF1B2D] hover:bg-[#D91122] text-white text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all shadow-[0_14px_30px_-10px_rgba(255,27,45,0.55)] hover:-translate-y-0.5"
                >
                  <span>ĐẶT LÁI THỬ</span>
                  <ArrowRight className="w-4 h-4" />
                </a>

                <span className="text-xs font-semibold text-[#666666]">
                  Màu đang xem:{' '}
                  <strong className="text-[#111111]">
                    {activeColor?.colorName || ''}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* BOTTOM HERO STRIP: Social Icons Left + 3 Specs Separated by Thin Red Lines + Color Switcher Right */}
          <div className="mt-10 lg:mt-14 pt-6 border-t border-black/[0.06] grid grid-cols-1 md:grid-cols-12 items-center gap-6">
            {/* Bottom-Left Social Icons */}
            <div className="md:col-span-3 flex items-center gap-4 text-[#111111]">
              <a
                href="#booking"
                aria-label="Instagram"
                className="w-9 h-9 rounded-full border border-black/10 bg-white hover:border-[#FF1B2D] hover:text-[#FF1B2D] flex items-center justify-center transition"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                </svg>
              </a>
              <a
                href="#booking"
                aria-label="Facebook"
                className="w-9 h-9 rounded-full border border-black/10 bg-white hover:border-[#FF1B2D] hover:text-[#FF1B2D] flex items-center justify-center transition"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.2-1.5 1.5-1.5H16.7V5a22 22 0 0 0-2.4-.1c-2.4 0-4 1.4-4 4.1V11H7.5v3h2.8v8h3.2z" />
                </svg>
              </a>
              <a
                href="#booking"
                aria-label="YouTube"
                className="w-9 h-9 rounded-full border border-black/10 bg-white hover:border-[#FF1B2D] hover:text-[#FF1B2D] flex items-center justify-center transition"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2 28.4 28.4 0 0 0 2 12a28.4 28.4 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28.4 28.4 0 0 0 22 12a28.4 28.4 0 0 0-.4-4.8zM10 15.2V8.8L15.6 12 10 15.2z" />
                </svg>
              </a>
            </div>

            {/* Center 3 Key Stats Separated by Thin Red Vertical Lines */}
            <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center justify-start md:justify-center gap-6 sm:gap-8">
              {profile.heroStats.map((st) => (
                <div key={st.label} className="flex items-center gap-4">
                  <span className="w-[1.5px] h-10 bg-[#FF1B2D]" aria-hidden="true" />
                  <div>
                    <p className="text-xl sm:text-2xl font-extrabold text-[#111111] tabular-nums leading-none">
                      {st.value}
                    </p>
                    <p className="text-[11px] font-medium text-[#666666] uppercase tracking-[0.08em] mt-1.5">
                      {st.label}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Bottom-Right Slide Counter 1/4 for Color Switching */}
            <div className="md:col-span-3 flex items-center justify-start md:justify-end gap-3">
              <button
                type="button"
                onClick={() => cycleColor(-1)}
                aria-label="Màu xe trước"
                className="w-9 h-9 rounded-full border border-black/15 bg-white hover:border-[#FF1B2D] hover:text-[#FF1B2D] flex items-center justify-center transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-bold text-[#111111] tabular-nums tracking-[0.14em] min-w-[46px] text-center">
                {colorIdx + 1}/{totalColors}
              </span>
              <button
                type="button"
                onClick={() => cycleColor(1)}
                aria-label="Màu xe tiếp theo"
                className="w-9 h-9 rounded-full border border-black/15 bg-white hover:border-[#FF1B2D] hover:text-[#FF1B2D] flex items-center justify-center transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 02 – DESIGN INTRO                                             */}
      {/* ===================================================================== */}
      <section
        id="design"
        data-reveal
        className="relative bg-white py-20 lg:py-28 overflow-x-clip border-t border-black/[0.04]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* LEFT: Watermark 02 + Heading + Description + Red CTA */}
            <div className="lg:col-span-5 relative z-10 pt-8">
              <span className="lv-watermark text-[88px] sm:text-[120px] absolute -top-4 -left-2 z-0">
                02
              </span>
              <div className="relative z-10 pl-4 sm:pl-8">
                <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-3">
                  {profile.designEyebrow}
                </p>
                <h2 className="text-2xl sm:text-3xl lg:text-[34px] uppercase tracking-[-0.015em] leading-[1.18] text-[#111111]">
                  <span className="font-extrabold block">{profile.designTitleLine1}</span>
                  <span className="font-light block mt-1">{profile.designTitleLine2}</span>
                </h2>
                <p className="mt-5 text-[15px] text-[#666666] leading-relaxed">
                  {profile.designDesc}
                </p>
                <div className="mt-8">
                  <a
                    href="#configurator"
                    className="inline-flex items-center gap-4 bg-[#FF1B2D] hover:bg-[#D91122] text-white text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all shadow-[0_14px_30px_-10px_rgba(255,27,45,0.45)]"
                  >
                    <span>TÌM HIỂU THÊM</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </div>

            {/* RIGHT: Close-up Detail Photo Bleeding Off Right Edge with Rounded Left Corner */}
            <div className="lg:col-span-7 relative lg:mr-[calc(50%-50vw)]">
              <div className="rounded-[24px] lg:rounded-r-none lg:rounded-l-[36px] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.16)] bg-[#F2F2F2]">
                <img
                  src={activeDetailImage}
                  alt={`Cận cảnh chi tiết ${vehicle.name}`}
                  className="w-full h-[300px] sm:h-[400px] lg:h-[440px] object-cover object-center"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 03 – TECHNOLOGY & PERFORMANCE                                 */}
      {/* ===================================================================== */}
      <section
        id="technology"
        data-reveal
        className="relative bg-[#FAFAFA] py-20 lg:py-28 border-t border-black/[0.04]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header with Watermark 03 */}
          <div className="relative pt-8 mb-14 max-w-2xl">
            <span className="lv-watermark text-[88px] sm:text-[120px] absolute -top-4 -left-2 z-0">
              03
            </span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-3">
                {profile.techEyebrow}
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[36px] uppercase tracking-[-0.015em] leading-[1.15] text-[#111111]">
                <span className="font-extrabold">{profile.techTitleLine1}</span>
                <span className="font-light">{profile.techTitleLine2}</span>
              </h2>
            </div>
          </div>

          {/* 4 Equal Technology Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {profile.techCards.map((card) => (
              <article
                key={card.title}
                className="group bg-white rounded-[20px] shadow-[0_12px_36px_-18px_rgba(0,0,0,0.08)] hover:-translate-y-1.5 hover:shadow-[0_24px_48px_-18px_rgba(0,0,0,0.14)] transition-all duration-300 overflow-hidden flex flex-col"
              >
                <div className="h-44 sm:h-48 w-full overflow-hidden bg-[#EBEBEB]">
                  <img
                    src={card.img}
                    alt={card.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="px-6 pb-7 flex-1 flex flex-col">
                  {/* White Rounded Icon Tile Overlapping Bottom of Image */}
                  <div className="w-14 h-14 -mt-7 mb-5 rounded-[16px] bg-white shadow-[0_10px_24px_-8px_rgba(0,0,0,0.16)] flex items-center justify-center text-[#111111] group-hover:text-[#FF1B2D] transition-colors relative z-10">
                    {renderEditorialIcon(card.icon)}
                  </div>
                  <h3 className="text-[15px] font-extrabold uppercase tracking-[0.04em] text-[#111111]">
                    {card.title}
                  </h3>
                  <p className="mt-2.5 text-[13px] text-[#666666] leading-relaxed flex-1">
                    {card.desc}
                  </p>
                  <span className="w-7 h-[2px] bg-[#FF1B2D] mt-5 block" aria-hidden="true" />
                </div>
              </article>
            ))}
          </div>

          {/* Secondary Pill CTA: XEM TẤT CẢ THÔNG SỐ */}
          <div className="mt-12 text-center">
            <button
              type="button"
              onClick={() => setSpecsExpanded((prev) => !prev)}
              className="inline-flex items-center gap-4 border border-[#111111] bg-transparent hover:bg-[#111111] hover:text-white text-[#111111] text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all cursor-pointer"
            >
              <span>{specsExpanded ? 'THU GỌN THÔNG SỐ KỸ THUẬT' : 'XEM TẤT CẢ THÔNG SỐ'}</span>
              <ArrowRight
                className={`w-4 h-4 transition-transform ${specsExpanded ? 'rotate-90' : ''}`}
              />
            </button>
          </div>

          {/* Expandable Full Specifications Panel */}
          {specsExpanded && specGroups.length > 0 && (
            <div className="mt-10 bg-white rounded-[20px] shadow-[0_18px_48px_-20px_rgba(0,0,0,0.08)] p-6 sm:p-8 lg:p-10">
              <div
                className={`grid grid-cols-1 gap-8 ${
                  specGroups.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'
                }`}
              >
                {specGroups.map(([groupTitle, rows]) => (
                  <div key={groupTitle}>
                    <h4 className="text-xs font-bold uppercase tracking-[0.16em] text-[#FF1B2D] pb-3 border-b border-black/10">
                      {groupTitle}
                    </h4>
                    <dl className="mt-4 space-y-3">
                      {rows.map((r) => (
                        <div key={r.key} className="flex justify-between gap-4 text-xs">
                          <dt className="text-[#666666]">{r.key}</dt>
                          <dd className="font-bold text-[#111111] text-right">{r.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 04 – VERSION & COLOR CONFIGURATOR                             */}
      {/* ===================================================================== */}
      <section
        id="configurator"
        data-reveal
        className="relative bg-[#F2F2F2] py-20 lg:py-28 border-t border-black/[0.04]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header with Watermark 04 */}
          <div className="relative pt-8 mb-12">
            <span className="text-[#E2E2E2] font-extrabold text-[88px] sm:text-[120px] leading-[0.88] tracking-[-0.04em] select-none pointer-events-none absolute -top-4 -left-2 z-0">
              04
            </span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-3">
                CẤU HÌNH CÁ NHÂN HÓA
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[36px] uppercase tracking-[-0.015em] leading-[1.15] text-[#111111]">
                <span className="font-extrabold">CHỌN PHIÊN BẢN </span>
                <span className="font-light">&amp; MÀU NGOẠI THẤT</span>
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* LEFT: Large Car Image Changing With Selected Color */}
            <div className="lg:col-span-6">
              <div className="bg-white rounded-[24px] p-6 sm:p-10 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] flex flex-col items-center justify-center min-h-[340px] sm:min-h-[420px]">
                <img
                  src={activeFrontCutout}
                  alt={`${vehicle.name} ${activeColor?.colorName || ''}`}
                  className="w-full max-w-[560px] h-auto object-contain transition-all duration-500 drop-shadow-[0_14px_20px_rgba(0,0,0,0.12)]"
                />
                <div
                  className="w-[75%] h-5 -mt-3 rounded-full bg-black/20 blur-lg"
                  aria-hidden="true"
                />
                <div className="mt-6 flex items-center justify-between w-full pt-4 border-t border-black/[0.06] text-xs">
                  <span className="text-[#666666] uppercase tracking-[0.12em] font-semibold">
                    Màu đang chọn
                  </span>
                  <span className="font-bold text-[#111111]">
                    {activeColor?.colorName || 'Đỏ Đua Rosso Sport'}
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT: Selectable Version Cards, 4 Color Swatches, Key Specs & Price */}
            <div className="lg:col-span-6 space-y-7">
              {/* Version Cards */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#666666] mb-3">
                  1. CHỌN PHIÊN BẢN
                </p>
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    variants.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                  }`}
                >
                  {variants.map((v, idx) => {
                    const selected = idx === variantIdx;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setVariantIdx(idx)}
                        className={`text-left p-4 rounded-[18px] transition-all cursor-pointer ${
                          selected
                            ? 'bg-white shadow-[0_14px_30px_-12px_rgba(255,27,45,0.28)] ring-2 ring-[#FF1B2D]'
                            : 'bg-white/75 hover:bg-white shadow-[0_6px_20px_-10px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#111111]">
                            {formatShortVariantTitle(v.name)}
                          </span>
                          {selected && <span className="w-2 h-2 rounded-full bg-[#FF1B2D] shrink-0" />}
                        </div>
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#FF1B2D]">
                          {v.batteryOption === 'KEM_PIN' ? 'Kèm pin LFP' : 'Thuê pin linh hoạt'}
                        </p>
                        <p className="mt-2 text-sm font-extrabold text-[#111111] tabular-nums">
                          {formatVnd(v.price)}
                        </p>
                        <p className="mt-1 text-[11px] text-[#666666] tabular-nums">
                          {v.powerHp} HP • {v.rangePerCharge} km
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Round Color Swatches */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#666666]">
                    2. MÀU NGOẠI THẤT ({colors.length})
                  </p>
                  <span className="text-xs font-semibold text-[#111111]">
                    {Number(activeColor?.extraPrice || 0) > 0
                      ? `+${formatVnd(activeColor.extraPrice)}`
                      : 'Bao gồm trong giá chuẩn'}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  {colors.map((c, idx) => {
                    const selected = idx === colorIdx;
                    const isLightSwatch = ['#cbd5e1', '#f8fafc', '#6ee7b7', '#d6b88d'].includes(
                      c.colorHex.toLowerCase(),
                    );
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setColorIdx(idx)}
                        title={c.colorName}
                        aria-label={c.colorName}
                        className={`w-11 h-11 rounded-full transition-all cursor-pointer flex items-center justify-center ${
                          selected
                            ? 'ring-2 ring-[#FF1B2D] ring-offset-4 ring-offset-[#F2F2F2] scale-110'
                            : 'ring-1 ring-black/15 hover:scale-105'
                        }`}
                        style={{ backgroundColor: c.colorHex }}
                      >
                        {selected && (
                          <Check
                            className={`w-4 h-4 ${isLightSwatch ? 'text-[#111111]' : 'text-white'}`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Version Specs Row */}
              <div className="grid grid-cols-3 gap-4 bg-white rounded-[18px] p-5 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.06)]">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#666666]">
                    CÔNG SUẤT
                  </p>
                  <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#111111] tabular-nums">
                    {activeVariant?.powerHp || 150} HP
                  </p>
                </div>
                <div className="border-l border-black/10 pl-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#666666]">
                    QUÃNG ĐƯỜNG
                  </p>
                  <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#111111] tabular-nums">
                    {activeVariant?.rangePerCharge || 400} km
                  </p>
                </div>
                <div className="border-l border-black/10 pl-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#666666]">
                    {profile.thirdSpecLabel}
                  </p>
                  <p className="mt-1 text-lg sm:text-2xl font-extrabold text-[#111111] tabular-nums">
                    {thirdSpecDisplay}
                  </p>
                </div>
              </div>

              {/* Large Price & Direct Deposit Button */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF1B2D]">
                    GIÁ NIÊM YẾT CẤU HÌNH
                  </p>
                  <p className="text-3xl sm:text-4xl font-extrabold text-[#111111] tabular-nums mt-1">
                    {formatVnd(totalPrice)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDepositOpen(true)}
                  className="inline-flex items-center gap-4 bg-[#FF1B2D] hover:bg-[#D91122] text-white text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all cursor-pointer shadow-[0_14px_30px_-10px_rgba(255,27,45,0.48)]"
                >
                  <span>ĐẶT CỌC GIỮ SUẤT</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 05 – WHY CHOOSE LẠC VIỆT                                      */}
      {/* ===================================================================== */}
      <section
        id="benefits"
        data-reveal
        className="relative bg-[#FAFAFA] py-20 lg:py-28 border-t border-black/[0.04]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header with Watermark 05 */}
          <div className="relative pt-8 mb-14 max-w-xl">
            <span className="lv-watermark text-[88px] sm:text-[120px] absolute -top-4 -left-2 z-0">
              05
            </span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-3">
                {profile.benefitsEyebrow}
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[36px] uppercase tracking-[-0.015em] leading-[1.15] text-[#111111]">
                <span className="font-extrabold block">{profile.benefitsTitleLine1}</span>
                <span className="font-light block mt-1">{profile.benefitsTitleLine2}</span>
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            {/* LEFT (cols 1-5): 4 Features with Circular White Icon Badges */}
            <div className="lg:col-span-5 space-y-7">
              {profile.benefits.map((item) => (
                <div key={item.title} className="flex items-start gap-5 group">
                  <div className="w-14 h-14 rounded-full bg-white shadow-[0_10px_24px_-8px_rgba(0,0,0,0.12)] flex items-center justify-center shrink-0 text-[#111111] group-hover:text-[#FF1B2D] transition-colors">
                    {renderEditorialIcon(item.icon, 'w-6 h-6 stroke-[1.6]')}
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold uppercase tracking-[0.06em] text-[#111111]">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-[13px] text-[#666666] leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* RIGHT (cols 6-12): Rear 3/4 Cutout Car Image */}
            <div className="lg:col-span-7 flex flex-col items-center justify-center">
              <img
                src={activeRearImage}
                alt={`Góc nhìn sau 3/4 ${vehicle.name}`}
                className="w-full max-w-[700px] max-h-[420px] h-auto object-contain drop-shadow-[0_16px_22px_rgba(0,0,0,0.12)]"
              />
              <div
                className="w-[78%] h-6 -mt-4 rounded-full bg-black/20 blur-xl"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 06 – TEST DRIVE BOOKING & INSTALLMENT ESTIMATE                */}
      {/* ===================================================================== */}
      <section
        id="booking"
        data-reveal
        className="relative bg-white py-20 lg:py-28 border-t border-black/[0.04]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header with Watermark 06 */}
          <div className="relative pt-8 mb-14 max-w-2xl">
            <span className="lv-watermark text-[88px] sm:text-[120px] absolute -top-4 -left-2 z-0">
              06
            </span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="text-[#FF1B2D] text-[11px] font-bold uppercase tracking-[0.22em] mb-3">
                TRẢI NGHIỆM &amp; TÀI CHÍNH
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[36px] uppercase tracking-[-0.015em] leading-[1.15] text-[#111111]">
                <span className="font-extrabold">ĐẶT LÁI THỬ </span>
                <span className="font-light">&amp; DỰ TOÁN TRẢ GÓP</span>
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            {/* CARD A: Test Drive Form (Showroom + Date + Time) */}
            <form
              onSubmit={handleBookingSubmit}
              className="bg-[#FAFAFA] rounded-[20px] p-7 sm:p-9 shadow-[0_14px_40px_-20px_rgba(0,0,0,0.08)] flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-4 pb-5 border-b border-black/[0.06]">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF1B2D]">
                      LỊCH HẸN SHOWROOM
                    </p>
                    <h3 className="text-lg font-extrabold uppercase tracking-[0.02em] text-[#111111] mt-1">
                      ĐĂNG KÝ LÁI THỬ {profile.headlineBottom}
                    </h3>
                  </div>
                  <Calendar className="w-6 h-6 text-[#FF1B2D] shrink-0" />
                </div>

                <div className="mt-6 space-y-5">
                  <div>
                    <label
                      htmlFor="booking-showroom"
                      className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2"
                    >
                      Showroom trải nghiệm
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-[#FF1B2D] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        id="booking-showroom"
                        value={selectedShowroomId}
                        onChange={(e) => setSelectedShowroomId(e.target.value)}
                        className="w-full pl-11 pr-4 py-3.5 rounded-[14px] bg-white border border-black/10 text-sm font-medium text-[#111111] focus:outline-none focus:border-[#FF1B2D]"
                      >
                        {showrooms.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="booking-date"
                        className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2"
                      >
                        Ngày dự kiến
                      </label>
                      <input
                        id="booking-date"
                        type="date"
                        value={preferredDate}
                        onChange={(e) => setPreferredDate(e.target.value)}
                        className="w-full px-4 py-3 rounded-[14px] bg-white border border-black/10 text-sm font-medium text-[#111111] focus:outline-none focus:border-[#FF1B2D]"
                      />
                    </div>
                    <div>
                      <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2">
                        Khung giờ đón tiếp
                      </span>
                      <div className="grid grid-cols-4 gap-2">
                        {TIME_SLOTS.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => setPreferredTime(slot)}
                            className={`py-3 rounded-[12px] text-xs font-bold tabular-nums transition cursor-pointer ${
                              preferredTime === slot
                                ? 'bg-[#111111] text-white'
                                : 'bg-white border border-black/10 text-[#666666] hover:border-[#FF1B2D]'
                            }`}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="booking-name"
                        className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2"
                      >
                        Họ và tên
                      </label>
                      <input
                        id="booking-name"
                        type="text"
                        placeholder="Nguyễn Văn A"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full px-4 py-3 rounded-[14px] bg-white border border-black/10 text-sm text-[#111111] focus:outline-none focus:border-[#FF1B2D]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="booking-phone"
                        className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2"
                      >
                        Số điện thoại
                      </label>
                      <input
                        id="booking-phone"
                        type="tel"
                        placeholder="0901 234 567"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        className="w-full px-4 py-3 rounded-[14px] bg-white border border-black/10 text-sm text-[#111111] focus:outline-none focus:border-[#FF1B2D]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-7">
                {bookingError && (
                  <p className="text-xs font-semibold text-[#FF1B2D] mb-3">{bookingError}</p>
                )}
                {bookingFeedback && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 mb-3">
                    {bookingFeedback}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={bookingSubmitting}
                  className="w-full inline-flex items-center justify-center gap-3 bg-[#FF1B2D] hover:bg-[#D91122] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all cursor-pointer shadow-[0_14px_30px_-10px_rgba(255,27,45,0.45)]"
                >
                  <span>{bookingSubmitting ? 'ĐANG XÁC NHẬN...' : 'XÁC NHẬN LỊCH LÁI THỬ'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>

            {/* CARD B: Monthly Installment Estimate + Black Button "Đăng ký tư vấn" */}
            <div className="bg-[#FAFAFA] rounded-[20px] p-7 sm:p-9 shadow-[0_14px_40px_-20px_rgba(0,0,0,0.08)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-4 pb-5 border-b border-black/[0.06]">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF1B2D]">
                      GIẢI PHÁP TÀI CHÍNH
                    </p>
                    <h3 className="text-lg font-extrabold uppercase tracking-[0.02em] text-[#111111] mt-1">
                      DỰ TOÁN TRẢ GÓP HÀNG THÁNG
                    </h3>
                  </div>
                  <Clock className="w-6 h-6 text-[#111111] shrink-0" />
                </div>

                {/* Main Monthly Estimate Callout */}
                <div className="mt-6 bg-white rounded-[18px] p-6 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.06)]">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666]">
                    GÓP HÀNG THÁNG TẠM TÍNH ({formatShortVariantTitle(activeVariant?.name || '')})
                  </p>
                  <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                    <span className="text-3xl sm:text-4xl font-extrabold text-[#111111] tabular-nums">
                      {formatVnd(monthlyInstallment)}
                    </span>
                    <span className="text-sm font-semibold text-[#666666]">/tháng</span>
                  </div>
                  <p className="mt-2 text-xs text-[#666666]">
                    Tính trên giá xe <strong className="text-[#111111]">{formatVnd(totalPrice)}</strong>{' '}
                    với lãi suất ưu đãi 7,5%/năm.
                  </p>
                </div>

                {/* Interactive Controls: Down Payment % & Loan Term */}
                <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2">
                      Trả trước ({formatVnd(downPaymentAmount)})
                    </span>
                    <div className="flex gap-2">
                      {[20, 30, 50].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            setDownPercent(pct);
                            setConsultSent(false);
                          }}
                          className={`flex-1 py-2.5 rounded-full text-xs font-bold tabular-nums transition cursor-pointer ${
                            downPercent === pct
                              ? 'bg-[#111111] text-white'
                              : 'bg-white border border-black/10 text-[#666666] hover:border-[#111111]'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#666666] mb-2">
                      Kỳ hạn vay
                    </span>
                    <div className="flex gap-2">
                      {[36, 48, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setLoanMonths(m);
                            setConsultSent(false);
                          }}
                          className={`flex-1 py-2.5 rounded-full text-xs font-bold tabular-nums transition cursor-pointer ${
                            loanMonths === m
                              ? 'bg-[#111111] text-white'
                              : 'bg-white border border-black/10 text-[#666666] hover:border-[#111111]'
                          }`}
                        >
                          {m} tháng
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <dl className="mt-5 space-y-2.5 text-xs bg-white/80 rounded-[14px] p-4">
                  <div className="flex justify-between">
                    <dt className="text-[#666666]">Số tiền vay ngân hàng ({100 - downPercent}%)</dt>
                    <dd className="font-bold text-[#111111] tabular-nums">{formatVnd(principal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#666666]">Lãi suất tham khảo cố định</dt>
                    <dd className="font-bold text-[#111111] tabular-nums">7,5% / năm</dd>
                  </div>
                </dl>
              </div>

              <div className="mt-7">
                {consultSent && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 mb-3">
                    Đã gửi hồ sơ dự toán ({formatVnd(monthlyInstallment)}/tháng). Chuyên viên tài
                    chính Lạc Việt sẽ liên hệ trong 15 phút.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConsultSent(true);
                    onOpenTestDrive(vehicle.id, selectedShowroomId);
                  }}
                  className="w-full inline-flex items-center justify-center gap-3 bg-[#111111] hover:bg-[#FF1B2D] text-white text-xs font-bold uppercase tracking-[0.14em] px-8 py-4 rounded-full transition-all cursor-pointer"
                >
                  <span>Đăng ký tư vấn</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* STICKY BOTTOM PRICE BAR                                               */}
      {/* ===================================================================== */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xl border-t border-black/10 shadow-[0_-10px_32px_-12px_rgba(0,0,0,0.12)]">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 h-[68px] sm:h-[72px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-6 min-w-0">
            <div className="hidden sm:flex items-center gap-2.5">
              <span
                className="w-3.5 h-3.5 rounded-full ring-1 ring-black/20 shrink-0"
                style={{ backgroundColor: activeColor?.colorHex || '#B91C1C' }}
              />
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#111111] truncate max-w-[260px]">
                {formatShortVariantTitle(activeVariant?.name || vehicle.name)}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 min-w-0">
              <span className="text-[15px] sm:text-xl font-extrabold text-[#111111] tabular-nums truncate">
                {formatVnd(totalPrice)}
              </span>
              <span className="text-[11px] font-medium text-[#666666] hidden md:inline">
                ({activeColor?.colorName})
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenTestDrive(vehicle.id, selectedShowroomId)}
              className="px-3 sm:px-6 py-2 sm:py-2.5 rounded-full border border-[#111111] bg-transparent hover:bg-[#111111] hover:text-white text-[#111111] text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.08em] sm:tracking-[0.12em] transition cursor-pointer whitespace-nowrap"
            >
              ĐẶT LÁI THỬ
            </button>
            <button
              type="button"
              onClick={() => setDepositOpen(true)}
              className="px-4 sm:px-7 py-2 sm:py-2.5 rounded-full bg-[#FF1B2D] hover:bg-[#D91122] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.08em] sm:tracking-[0.12em] transition cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(255,27,45,0.5)]"
            >
              ĐẶT CỌC
            </button>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* COMPACT AI ASSISTANT WIDGET ("Trợ lý AI Lạc Việt")                     */}
      {/* ===================================================================== */}
      <div className="fixed bottom-[86px] right-4 sm:right-6 z-40">
        {!chatOpen ? (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="inline-flex items-center gap-2.5 bg-[#111111] hover:bg-[#FF1B2D] text-white px-4 py-3 rounded-full shadow-[0_14px_30px_-8px_rgba(0,0,0,0.35)] transition-all cursor-pointer group"
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#FF1B2D] group-hover:bg-white opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#FF1B2D] group-hover:bg-white" />
            </span>
            <MessageCircle className="w-4 h-4" />
            <span className="text-xs font-bold tracking-[0.04em]">Trợ lý AI Lạc Việt</span>
          </button>
        ) : (
          <div className="w-[330px] sm:w-[370px] bg-white rounded-[20px] shadow-[0_24px_60px_-15px_rgba(0,0,0,0.28)] border border-black/10 overflow-hidden flex flex-col">
            <div className="bg-[#111111] text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[#FF1B2D] flex items-center justify-center">
                  <Bot className="w-4 h-4 text-white" />
                </div>
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-[0.08em]">
                    Trợ lý AI Lạc Việt
                  </p>
                  <p className="text-[10px] text-white/65">Chuyên gia tư vấn {vehicle.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                aria-label="Đóng Trợ lý AI"
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-3.5 pt-3 pb-1 flex flex-wrap gap-1.5 border-b border-black/[0.05] bg-[#FAFAFA]">
              {profile.quickQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleChatSend(q)}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-black/10 hover:border-[#FF1B2D] hover:text-[#FF1B2D] text-[#555555] transition cursor-pointer mb-1.5"
                >
                  {q}
                </button>
              ))}
            </div>

            <div
              ref={chatScrollRef}
              className="h-56 overflow-y-auto p-4 space-y-3 bg-[#FAFAFA] text-xs"
            >
              {chatMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#FF1B2D] text-white rounded-br-sm'
                        : 'bg-white text-[#111111] border border-black/[0.06] rounded-bl-sm shadow-sm'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="text-[11px] text-[#666666] italic">Trợ lý AI đang trả lời...</div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleChatSend();
              }}
              className="p-3 bg-white border-t border-black/[0.06] flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Hỏi về ${profile.headlineBottom}...`}
                className="flex-1 px-3.5 py-2 rounded-full bg-[#F2F2F2] text-xs text-[#111111] focus:outline-none focus:ring-1 focus:ring-[#FF1B2D]"
              />
              <button
                type="submit"
                disabled={chatLoading}
                aria-label="Gửi tin nhắn"
                className="w-9 h-9 rounded-full bg-[#FF1B2D] hover:bg-[#D91122] text-white flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Existing Deposit Modal */}
      {activeVariant && activeColor && (
        <DepositModal
          isOpen={depositOpen}
          onClose={() => setDepositOpen(false)}
          vehicle={vehicle}
          variant={activeVariant}
          color={activeColor}
        />
      )}
    </div>
  );
};
