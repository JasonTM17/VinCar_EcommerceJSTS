"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronDown,
  Gauge,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import type { Vehicle } from "@/lib/api";
import {
  CAMPAIGN_ASSETS,
  getDisplayColorName,
  getDisplayVehicleName,
  getEditorialVehicle,
  getHeroBannerImage,
} from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";
import { VehicleTurntable } from "./VehicleTurntable";

interface VehicleDetailClientProps {
  vehicle: Vehicle;
}

export function VehicleDetailClient({ vehicle }: VehicleDetailClientProps) {
  const editorial = getEditorialVehicle(vehicle.slug);
  const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
  const heroImage = getHeroBannerImage(vehicle.slug);

  const [selectedTrimId, setSelectedTrimId] = useState(vehicle.trims[0]?.id ?? "");
  const [selectedColorId, setSelectedColorId] = useState(vehicle.trims[0]?.colors[0]?.id ?? "");
  const [colorChangeSeq, setColorChangeSeq] = useState(0);
  const [openSection, setOpenSection] = useState<string | null>("powertrain");

  const activeTrim = vehicle.trims.find((t) => t.id === selectedTrimId) ?? vehicle.trims[0];
  const baseTrim = vehicle.trims[0];
  const topTrim = vehicle.trims[vehicle.trims.length - 1] ?? baseTrim;
  const activeColor =
    activeTrim?.colors.find((c) => c.id === selectedColorId) ?? activeTrim?.colors[0] ?? null;

  const totalPrice =
    BigInt(activeTrim?.basePriceVnd ?? "0") + BigInt(activeColor?.surchargeVnd ?? "0");
  const maxRange = Math.max(editorial?.rangeKm ?? 0, ...vehicle.trims.map((t) => t.rangeKm || 0));
  const passengerCount = vehicle.seats || editorial?.passengerCapacity || 5;
  const payloadKg = editorial?.payloadKg ?? 450;

  const specSections = [
    {
      id: "powertrain",
      title: "Động cơ & Pin",
      rows: [
        { label: "Hệ truyền động", value: vehicle.powertrain || "Thuần điện" },
        { label: "Công suất cực đại", value: editorial ? `${editorial.powerHp} HP` : "Động cơ điện đồng bộ" },
        {
          label: "Dung lượng pin",
          value: activeTrim?.batteryKwh ? `${activeTrim.batteryKwh} kWh` : "Pin LFP mật độ cao",
        },
        { label: "Tầm vận hành (WLTP)", value: `${activeTrim?.rangeKm ?? maxRange} km / lần sạc` },
      ],
    },
    {
      id: "dimensions",
      title: "Sức chở & Tải trọng",
      rows: [
        { label: "Số chỗ ngồi", value: `${passengerCount} hành khách` },
        { label: "Khối lượng thực tải", value: `${payloadKg} kg` },
        { label: "Phân khúc", value: editorial?.posterCategoryLabel ?? vehicle.category },
      ],
    },
    {
      id: "charging",
      title: "Sạc nhanh & An toàn",
      rows: [
        { label: "Sạc nhanh DC (VIETCHARGE)", value: "10% – 80% trong 22 – 36 phút" },
        { label: "Hệ thống hỗ trợ lái", value: "ADAS Lv.2 & Camera 360°" },
        { label: "Bảo hành chính hãng", value: "10 năm hoặc 200.000 km" },
      ],
    },
  ];

  return (
    <div className="campaign-theme min-h-screen bg-[#0B0B0C] text-[#F5F3EE]">
      {/* 1. Full-bleed Seamless Automotive Campaign Hero */}
      <section className="relative w-full min-h-[84vh] lg:min-h-[89vh] max-h-[920px] flex flex-col justify-between overflow-hidden bg-[#0B0B0C] pt-20 sm:pt-24 pb-8 sm:pb-12">
        <img
          src={heroImage}
          alt={displayName}
          className="absolute inset-0 w-full h-full object-cover object-[50%_40%] scale-[1.01] select-none pointer-events-none"
        />

        {/* Multi-layered studio scrims: top navbar vignette, left editorial legibility veil, bottom seamless blend to #0B0B0C */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(to bottom, rgba(11,11,12,0.82) 0%, rgba(11,11,12,0.22) 18%, rgba(11,11,12,0.02) 42%, transparent 60%)",
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(100deg, rgba(11,11,12,0.88) 0%, rgba(11,11,12,0.56) 32%, rgba(11,11,12,0.12) 62%, rgba(11,11,12,0.28) 100%)",
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(to top, #0B0B0C 0%, rgba(11,11,12,0.92) 22%, rgba(11,11,12,0.48) 44%, transparent 66%)",
          }}
        />

        {/* Top Breadcrumb & Live Status */}
        <div className="relative z-10 max-w-[1280px] w-full mx-auto px-6 lg:px-16 pt-2 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/vehicles"
            className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9]/90 hover:text-white bg-[#0B0B0C]/55 hover:bg-[#0B0B0C]/80 backdrop-blur-md border border-white/15 px-3.5 py-1.5 rounded-sm transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Danh mục Lạc Việt EV</span>
          </Link>

          <span className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9] bg-[#0B0B0C]/55 backdrop-blur-md border border-white/15 px-3.5 py-1.5 rounded-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Đang mở đặt cọc · Bảo hành 10 năm</span>
          </span>
        </div>

        {/* Bottom Architectural Lockup & Telemetry Glass Panel */}
        <div className="relative z-10 max-w-[1280px] w-full mx-auto px-6 lg:px-16 mt-36 sm:mt-48 lg:mt-60">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-end">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-[#E5DEC9] bg-[#0B0B0C]/55 backdrop-blur-md border border-[#E5DEC9]/25 px-3 py-1 rounded-sm">
                <Sparkles className="w-3.5 h-3.5 text-[#E5DEC9]" />
                <span>{editorial?.posterCategoryLabel ?? vehicle.category}</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[58px] font-medium text-[#F5F3EE] leading-[1.06] tracking-tight drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]">
                {displayName}
              </h1>

              <p className="max-w-xl text-sm sm:text-[15px] text-[#F5F3EE]/88 font-light leading-[1.7]">
                Mẫu ô tô điện {passengerCount} chỗ với khối lượng thực tải {payloadKg} kg. Phiên bản{" "}
                {topTrim?.name ?? "cao cấp"} đạt tầm hoạt động {maxRange} km mỗi lần sạc.
              </p>

              {baseTrim && (
                <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-2 bg-[#0B0B0C]/70 backdrop-blur-md border border-white/15 px-4 py-2 rounded-sm">
                  <span className="text-[11px] uppercase tracking-[0.16em] text-[#C9C5BD]">
                    Giá niêm yết từ
                  </span>
                  <strong className="font-display text-xl sm:text-2xl font-medium text-[#F5F3EE]">
                    {formatVND(baseTrim.basePriceVnd)}
                  </strong>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-emerald-300 bg-emerald-500/15 border border-emerald-400/25 px-2 py-0.5 rounded-sm">
                    0% Lệ phí trước bạ
                  </span>
                </div>
              )}

              <div className="pt-1 flex flex-wrap items-center gap-2.5">
                <a
                  href="#configurator"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-[#E5DEC9] hover:bg-white text-[#0B0B0C] text-[11px] font-semibold uppercase tracking-[0.11em] transition-all shadow-[0_12px_32px_rgba(0,0,0,0.45)] whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Xoay 3D &amp; Chọn màu</span>
                </a>

                <Link
                  href={`/test-drive?model=${vehicle.slug}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/25 text-[#F5F3EE] text-[11px] font-medium uppercase tracking-[0.11em] transition-colors whitespace-nowrap"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#E5DEC9]" />
                  <span>Đăng ký lái thử</span>
                </Link>

                <Link
                  href={`/on-road?model=${vehicle.slug}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm border border-[#C9C5BD]/35 hover:border-[#E5DEC9] bg-[#0B0B0C]/55 backdrop-blur-sm text-[#E5DEC9] hover:text-white text-[11px] font-medium uppercase tracking-[0.11em] transition-colors whitespace-nowrap"
                >
                  <span>Dự toán lăn bánh</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="lg:max-w-[440px] lg:ml-auto bg-[#0B0B0C]/75 backdrop-blur-xl border border-white/15 rounded-sm p-4 sm:p-5 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
                <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-white/10">
                  <span className="text-[10px] uppercase tracking-[0.22em] text-[#E5DEC9] font-medium">
                    Thông số vận hành tiêu chuẩn
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.16em] text-[#C9C5BD]/80">
                    100% Thuần điện
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 py-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#C9C5BD]/80">
                      <Gauge className="w-3.5 h-3.5 text-[#E5DEC9]" />
                      <span>0–100 km/h</span>
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-medium text-[#F5F3EE]">
                      {editorial?.accelerationSec ?? "4,8 giây"}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#C9C5BD]/80">
                      <Zap className="w-3.5 h-3.5 text-[#E5DEC9]" />
                      <span>Công suất</span>
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-medium text-[#F5F3EE]">
                      {editorial ? `${editorial.powerHp} HP` : "Thuần điện"}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#C9C5BD]/80">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#E5DEC9]" />
                      <span>Tầm hoạt động</span>
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-medium text-[#F5F3EE]">
                      {maxRange} km
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#C9C5BD]/80">
                      <Users className="w-3.5 h-3.5 text-[#E5DEC9]" />
                      <span>Cấu hình chở</span>
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-medium text-[#F5F3EE]">
                      {passengerCount} chỗ · {payloadKg} kg
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#C9C5BD]">
                  <span>Pin LFP mật độ cao · Sạc nhanh DC 250kW</span>
                  <a
                    href="#configurator"
                    className="text-[#E5DEC9] hover:text-white font-medium uppercase tracking-[0.12em] inline-flex items-center gap-1 transition-colors"
                  >
                    <span>Cấu hình ngay</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Key Architectural Metrics Strip */}
      <section className="bg-[#0B0B0C] px-6 lg:px-16 py-14 sm:py-18 border-t border-white/[0.07] border-b border-[#C9C5BD]/15">
        <div className="max-w-[1280px] mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#C9C5BD]/20">
            <div className="py-5 sm:py-2 sm:pr-8">
              <div className="font-display text-[2.5rem] sm:text-[2.85rem] font-medium leading-none text-[#F5F3EE]">
                {editorial?.accelerationSec ?? "4,8 s"}
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9]">
                0–100 KM/H · PHẢN HỒI TỨC THÌ
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:px-8">
              <div className="font-display text-[2.5rem] sm:text-[2.85rem] font-medium leading-none text-[#F5F3EE]">
                {maxRange} km
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9]">
                QUÃNG ĐƯỜNG · CHUẨN WLTP
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:pl-8">
              <div className="font-display text-[2.5rem] sm:text-[2.85rem] font-medium leading-none text-[#F5F3EE]">
                22 phút
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9]">
                SẠC 10–80% · VIETCHARGE DC 250KW
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Editorial Alternating Storytelling */}
      <section className="bg-[#0B0B0C] px-6 lg:px-16 py-16 lg:py-28">
        <div className="max-w-[1280px] mx-auto space-y-16 lg:space-y-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <div className="group relative aspect-[16/10] w-full overflow-hidden rounded-sm border border-white/10 bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.charging.src}
                  alt={CAMPAIGN_ASSETS.stories.charging.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03] block"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0C]/70 via-transparent to-transparent pointer-events-none" />
                <span className="absolute bottom-4 left-4 text-[10px] uppercase tracking-[0.18em] text-[#E5DEC9] bg-[#0B0B0C]/75 backdrop-blur-md border border-white/15 px-3 py-1 rounded-sm">
                  VIETCHARGE DC · 250 KW SIÊU NHANH
                </span>
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <span className="text-[11px] uppercase tracking-[0.22em] text-[#E5DEC9]/80 block">
                01 · NĂNG LƯỢNG &amp; HẠ TẦNG
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Nạp năng lượng trong 22 phút
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.75]">
                Bộ pin LFP dung lượng cao hỗ trợ cổng sạc nhanh một chiều công suất tới 250 kW, nạp từ 10% lên 80% tại mạng lưới trạm sạc VIETCHARGE phủ khắp 63 tỉnh thành.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-5 space-y-4 order-2 lg:order-1">
              <span className="text-[11px] uppercase tracking-[0.22em] text-[#E5DEC9]/80 block">
                02 · HIỆU NĂNG VẬN HÀNH
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Truyền động điện thông minh
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.75]">
                Động cơ điện đạt công suất tối đa {editorial?.powerHp ?? 349} HP với độ bám đường cân bằng và phản hồi chân ga tức thì trên xa lộ lẫn nội đô.
              </p>
            </div>
            <div className="lg:col-span-7 order-1 lg:order-2">
              <div className="group relative aspect-[16/10] w-full overflow-hidden rounded-sm border border-white/10 bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.motion.src}
                  alt={CAMPAIGN_ASSETS.stories.motion.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03] block"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0C]/70 via-transparent to-transparent pointer-events-none" />
                <span className="absolute bottom-4 left-4 text-[10px] uppercase tracking-[0.18em] text-[#E5DEC9] bg-[#0B0B0C]/75 backdrop-blur-md border border-white/15 px-3 py-1 rounded-sm">
                  ĐỘNG CƠ ĐIỆN · {editorial?.powerHp ?? 349} HP
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <div className="group relative aspect-[16/10] w-full overflow-hidden rounded-sm border border-white/10 bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.detail.src}
                  alt={CAMPAIGN_ASSETS.stories.detail.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03] block"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0C]/70 via-transparent to-transparent pointer-events-none" />
                <span className="absolute bottom-4 left-4 text-[10px] uppercase tracking-[0.18em] text-[#E5DEC9] bg-[#0B0B0C]/75 backdrop-blur-md border border-white/15 px-3 py-1 rounded-sm">
                  KIẾN TRÚC KHÍ ĐỘNG HỌC LẠC VIỆT
                </span>
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <span className="text-[11px] uppercase tracking-[0.22em] text-[#E5DEC9]/80 block">
                03 · THẨM MỸ &amp; CHẾ TÁC
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Tỷ lệ khí động học tinh giản
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.75]">
                Cụm đèn LED định vị thanh mảnh, đường gân thân xe sắc nét kết hợp khoang cabin rộng rãi tạo nên tổng thể cân xứng và sang trọng.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Interactive 3D Studio + Trim Configurator */}
      <section id="configurator" className="bg-[#0B0B0C] border-t border-[#C9C5BD]/20 px-6 lg:px-16 pt-20 pb-20 scroll-mt-20">
        <div className="max-w-[1280px] mx-auto">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase tracking-[0.22em] text-[#E5DEC9] block mb-2">
                STUDIO 360° &amp; CẤU HÌNH
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Thiết kế cấu hình {displayName}
              </h2>
            </div>
            <p className="text-xs text-[#C9C5BD]/80 max-w-md">
              Nhấn chọn màu sơn ngoại thất để xem mô hình 3D xoay 360° đổi màu trực tiếp theo thời gian thực.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-7 lg:sticky lg:top-24">
              <VehicleTurntable
                slug={vehicle.slug}
                vehicleName={displayName}
                accentHex={activeColor?.hex}
                colorName={getDisplayColorName(activeColor?.name)}
                colorChangeSeq={colorChangeSeq}
                specs={{
                  rangeKm: activeTrim?.rangeKm ?? maxRange,
                  powerHp: editorial?.powerHp,
                  batteryKwh: activeTrim?.batteryKwh ? String(activeTrim.batteryKwh) : undefined,
                }}
              />
            </div>

            <div className="lg:col-span-5 space-y-6 bg-[#121214]/95 border border-white/15 p-6 sm:p-8 rounded-sm shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#E5DEC9] mb-3">
                  1. Chọn phiên bản ({vehicle.trims.length})
                </div>
                <div className="space-y-2.5">
                  {vehicle.trims.map((trim) => {
                    const selected = trim.id === activeTrim?.id;
                    return (
                      <button
                        key={trim.id}
                        type="button"
                        onClick={() => {
                          setSelectedTrimId(trim.id);
                          setSelectedColorId(trim.colors[0]?.id ?? "");
                        }}
                        className={`w-full text-left p-4 rounded-sm border transition-all cursor-pointer ${
                          selected
                            ? "border-[#E5DEC9] bg-white/[0.08] shadow-[inset_0_0_0_1px_rgba(229,222,201,0.2)]"
                            : "border-white/10 hover:border-[#C9C5BD]/50 bg-white/[0.02]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-[#F5F3EE]">{trim.name}</span>
                          <span className="text-sm font-semibold text-[#E5DEC9]">
                            {formatVND(trim.basePriceVnd)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#F5F3EE]/65 mt-1">
                          Quãng đường {trim.rangeKm} km/lần sạc
                          {trim.batteryKwh ? ` • Pin ${trim.batteryKwh} kWh` : ""}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeTrim && activeTrim.colors.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
                    2. Màu sơn ngoại thất:{" "}
                    <span className="text-[#F5F3EE] font-medium">{getDisplayColorName(activeColor?.name)}</span>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {activeTrim.colors.map((color) => {
                      const selected = color.id === activeColor?.id;
                      const colorLabel = getDisplayColorName(color.name);
                      const hasSurcharge = color.surchargeVnd && color.surchargeVnd !== "0";
                      return (
                        <button
                          key={color.id}
                          type="button"
                          onClick={() => {
                            setSelectedColorId(color.id);
                            setColorChangeSeq((s) => s + 1);
                          }}
                          title={`${colorLabel}${hasSurcharge ? ` (+${formatVND(color.surchargeVnd)})` : ""}`}
                          className={`flex items-center gap-2.5 px-3.5 py-2 rounded-sm border text-xs transition-all cursor-pointer ${
                            selected
                              ? "border-[#E5DEC9] bg-white/[0.12] text-[#F5F3EE] shadow-[0_0_0_1px_rgba(229,222,201,0.3)]"
                              : "border-white/15 bg-white/[0.02] text-[#C9C5BD] hover:border-[#C9C5BD]/60 hover:text-white"
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full border ${
                              selected ? "border-white ring-2 ring-[#E5DEC9]/45" : "border-white/40"
                            }`}
                            style={{ backgroundColor: color.hex }}
                          />
                          <span>{colorLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-white/15">
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                  Giá cấu hình đã chọn
                </div>
                <div className="font-display text-3xl font-medium text-[#F5F3EE] mt-1">
                  {formatVND(totalPrice.toString())}
                </div>
              </div>

              <div className="space-y-3">
                <Link
                  href={`/configurator?trimId=${activeTrim?.id ?? ""}`}
                  className="block w-full text-center px-6 py-3.5 rounded-sm bg-[#E5DEC9] hover:bg-white text-[#0B0B0C] text-xs font-semibold uppercase tracking-[0.18em] transition-colors"
                >
                  Đặt cọc giữ xe phiên bản này →
                </Link>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <Link
                    href={`/on-road?model=${vehicle.slug}`}
                    className="py-2.5 px-2 rounded-sm border border-white/15 text-[11px] text-[#F5F3EE] hover:border-[#E5DEC9]/60 hover:bg-white/5 transition"
                  >
                    Lăn bánh
                  </Link>
                  <Link
                    href={`/finance?price=${activeTrim?.basePriceVnd ?? ""}`}
                    className="py-2.5 px-2 rounded-sm border border-white/15 text-[11px] text-[#F5F3EE] hover:border-[#E5DEC9]/60 hover:bg-white/5 transition"
                  >
                    Trả góp
                  </Link>
                  <Link
                    href="/compare"
                    className="py-2.5 px-2 rounded-sm border border-white/15 text-[11px] text-[#F5F3EE] hover:border-[#E5DEC9]/60 hover:bg-white/5 transition"
                  >
                    So sánh
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Specifications Accordion */}
      <section className="bg-[#0B0B0C] border-t border-[#C9C5BD]/15 px-6 lg:px-16 py-16">
        <div className="max-w-4xl mx-auto">
          <h2 className="font-display text-3xl text-[#F5F3EE] font-medium mb-8">
            Thông số kỹ thuật {displayName}
          </h2>
          <div className="divide-y divide-[#C9C5BD]/20 border-t border-b border-[#C9C5BD]/20">
            {specSections.map((sec) => {
              const isOpen = openSection === sec.id;
              return (
                <div key={sec.id}>
                  <button
                    type="button"
                    onClick={() => setOpenSection(isOpen ? null : sec.id)}
                    className="w-full py-5 flex items-center justify-between text-left text-sm font-normal text-[#F5F3EE] hover:text-[#C9C5BD] transition-colors cursor-pointer"
                  >
                    <span>{sec.title}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#C9C5BD] transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="pb-5 space-y-2 text-xs">
                      {sec.rows.map((row) => (
                        <div
                          key={row.label}
                          className="flex flex-col sm:flex-row sm:justify-between gap-1 py-2 border-t border-[#C9C5BD]/10"
                        >
                          <span className="text-[#C9C5BD]/75">{row.label}</span>
                          <span className="text-[#F5F3EE]">{row.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. Warranty & Policy Footer Section */}
      <section className="bg-[#0B0B0C] border-t border-[#C9C5BD]/20 px-6 lg:px-16 py-20">
        <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
              Chính sách &amp; Hậu mãi
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
              Bảo hành và ưu đãi thuế
            </h2>
          </div>
          <div className="lg:col-span-7 space-y-4 text-[15px] text-[#F5F3EE]/80 font-light leading-[1.7]">
            <p>
              Xe và bộ pin cao áp được bảo hành chính hãng 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Ô tô thuần điện được áp dụng mức lệ phí trước bạ 0% theo chính sách hiện hành dành cho phương tiện không phát thải.
            </p>
            <div>
              <Link
                href="/dealers"
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors"
              >
                Tìm showroom gần nhất để tư vấn chính sách chi tiết
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
