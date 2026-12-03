import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, Calendar, MapPin, Pause, Play, RotateCw } from 'lucide-react';
import { VehicleCategory } from '../../types/api';

interface HeroStageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
  onSelectCategory?: (category: 'ALL' | VehicleCategory) => void;
}

const CAMPAIGN_SLIDES = [
  {
    id: 'sport',
    pillLabel: 'Lạc Việt Sport',
    category: 'SPORT_2P' as VehicleCategory,
    modelId: 'lv-sport-gt',
    slug: 'lv-sport-gt',
    kicker: 'LV-SPORT GT • COUPE THUẦN ĐIỆN 2 CHỖ',
    headline: 'Kiệt tác tốc độ trong kỷ nguyên thuần điện',
    subline:
      'Bứt tốc 0–100 km/h trong 3.1 giây với hệ dẫn động AWD 450 mã lực, quãng đường 540 km và mức giá định chuẩn chỉ từ 690 triệu đồng.',
    ctaPrimary: 'Xoay mô hình 3D & Cấu hình',
  },
  {
    id: 'urban',
    pillLabel: 'Urban & Mini',
    category: 'PERSONAL_CUV' as VehicleCategory,
    modelId: 'lv-urban-c5',
    slug: 'lv-urban-c5',
    kicker: 'LV-URBAN C5 & LV-MINI M4 • ĐÔ THỊ THÔNG MINH',
    headline: 'Chuẩn mực mới cho di chuyển cá nhân hằng ngày',
    subline:
      'Từ Mini 4 chỗ thực tải 300 kg (từ 189 triệu) đến CUV 5 chỗ thực tải 420 kg (từ 415 triệu) — miễn 100% lệ phí trước bạ.',
    ctaPrimary: 'Khám phá & Quay 3D',
  },
  {
    id: 'family',
    pillLabel: 'SUV • MPV • Van',
    category: 'EV_5P' as VehicleCategory,
    modelId: 'lv-5-suv',
    slug: 'lv-5-suv',
    kicker: 'LV-5 SUV • LV-7 MPV • LV-CARGO V9',
    headline: 'Sức chở 5–7 hành khách & Thực tải tới 900 kg',
    subline:
      'Không gian rộng rãi chuẩn thương gia cùng mạng lưới sạc nhanh VIETCHARGE 250kW phủ khắp toàn quốc.',
    ctaPrimary: 'Khám phá & Quay 3D',
  },
];

export const HeroStage: React.FC<HeroStageProps> = ({
  onOpenTestDrive,
  onSelectCategory,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const navigate = useNavigate();

  const slide = CAMPAIGN_SLIDES[activeIdx];

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
      setIsPlaying(true);
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  };

  const handleSelectPill = (idx: number) => {
    setActiveIdx(idx);
    onSelectCategory?.(CAMPAIGN_SLIDES[idx].category);
  };

  return (
    <section className="relative w-full h-[88vh] min-h-[600px] max-h-[880px] bg-black overflow-hidden select-none pt-16">
      {/* REAL CINEMATIC CAMPAIGN VIDEO BACKGROUND */}
      <video
        ref={videoRef}
        src="/assets/videos/lacviet-intro.mp4"
        autoPlay
        loop
        muted
        playsInline
        className="absolute inset-0 w-full h-full object-cover object-center"
      />

      {/* MERCEDES-STYLE CONTRAST OVERLAYS */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/45 to-transparent pointer-events-none z-10" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/50 pointer-events-none z-10" />

      {/* FOREGROUND EDITORIAL CAMPAIGN CONTENT */}
      <div className="relative z-20 max-w-[1440px] mx-auto px-6 lg:px-16 h-full flex flex-col justify-center pb-14">
        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3 }}
            className="max-w-2xl"
          >
            <span className="inline-block text-[11px] uppercase tracking-[0.28em] text-blue-400 font-semibold mb-3">
              {slide.kicker}
            </span>

            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[64px] font-normal text-white leading-[1.06] tracking-tight mb-4">
              {slide.headline}
            </h1>

            <p className="text-slate-200 text-sm sm:text-base font-light leading-relaxed mb-8 max-w-xl">
              {slide.subline}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate(`/vehicles/${slide.slug}`)}
                className="px-7 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-white text-[13px] font-semibold tracking-wide shadow-lg shadow-[#0066CC]/35 transition inline-flex items-center space-x-2 cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
                <span>{slide.ctaPrimary}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenTestDrive(slide.modelId)}
                className="px-6 py-3.5 rounded-full bg-white text-slate-950 hover:bg-slate-100 text-[13px] font-semibold tracking-wide transition inline-flex items-center space-x-2 cursor-pointer"
              >
                <Calendar className="w-4 h-4 text-[#0066CC]" />
                <span>Đặt lịch lái thử miễn phí</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  document.getElementById('lineup')?.scrollIntoView({ behavior: 'smooth' })
                }
                className="px-5 py-3.5 rounded-full border border-white/35 hover:border-white text-white text-[13px] font-medium backdrop-blur-sm hover:bg-white/10 transition inline-flex items-center space-x-1.5 cursor-pointer"
              >
                <span>Chọn xe nền trắng</span>
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* BOTTOM-LEFT: VIDEO PLAY / PAUSE CONTROL */}
      <button
        type="button"
        onClick={togglePlay}
        className="absolute bottom-7 left-6 lg:left-16 z-30 w-10 h-10 rounded-full border border-white/35 bg-black/50 hover:bg-white/20 backdrop-blur-md flex items-center justify-center text-white transition cursor-pointer"
        aria-label={isPlaying ? 'Tạm dừng video giới thiệu' : 'Phát tiếp video giới thiệu'}
        title={isPlaying ? 'Tạm dừng video' : 'Phát video'}
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      {/* BOTTOM-CENTER: MERCEDES-STYLE FLOATING WHITE PILL SWITCHER */}
      <div className="hidden sm:flex absolute bottom-6 left-1/2 -translate-x-1/2 z-30 bg-white rounded-full p-1 shadow-[0_12px_35px_rgba(0,0,0,0.65)] items-center">
        {CAMPAIGN_SLIDES.map((item, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPill(idx)}
              className={`relative px-6 py-2 rounded-full text-xs font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
                isActive ? 'text-white' : 'text-slate-700 hover:text-black'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="campaignHeroPill"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute inset-0 bg-black rounded-full z-0"
                />
              )}
              <span className="relative z-10">{item.pillLabel}</span>
            </button>
          );
        })}
      </div>

      {/* BOTTOM-RIGHT DESKTOP SHORTCUT TO NEAREST STORE (kept clear of chat widget) */}
      <button
        type="button"
        onClick={() =>
          document.getElementById('nearest-store')?.scrollIntoView({ behavior: 'smooth' })
        }
        className="hidden lg:inline-flex items-center space-x-1.5 absolute bottom-20 right-6 z-30 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md text-xs text-white font-medium transition cursor-pointer"
      >
        <MapPin className="w-3.5 h-3.5 text-blue-400" />
        <span>Tìm cửa hàng gần nhất</span>
      </button>
    </section>
  );
};
