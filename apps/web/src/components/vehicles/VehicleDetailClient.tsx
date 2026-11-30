"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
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
    <div className="campaign-theme min-h-screen pt-16 bg-[#0B0B0C] text-[#F5F3EE]">
      {/* 1. Full-bleed Campaign Hero fading into solid #000000 */}
      <section className="relative w-full overflow-hidden bg-black">
        <div className="relative w-full h-[60vh] sm:h-[70vh] min-h-[420px] max-h-[720px]">
          <img
            src={heroImage}
            alt={displayName}
            className="w-full h-full object-cover object-center block"
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "linear-gradient(to bottom, rgba(11,11,12,0.32) 0%, rgba(0,0,0,0.08) 40%, rgba(0,0,0,0.82) 78%, #000000 100%)",
            }}
          />
        </div>

        <div className="relative bg-black px-6 lg:px-16 pb-16 -mt-20 sm:-mt-28 z-10">
          <div className="max-w-[1280px] mx-auto pt-4">
            <span className="text-[11px] uppercase tracking-[0.22em] text-[#C9C5BD] block mb-2">
              {editorial?.posterCategoryLabel ?? vehicle.category}
            </span>
            <h1 className="font-display text-3xl sm:text-5xl lg:text-[54px] font-medium text-[#F5F3EE] leading-[1.2] tracking-tight py-1">
              {displayName}
            </h1>

            <p className="mt-4 max-w-2xl text-[15px] text-[#F5F3EE]/85 font-light leading-[1.7]">
              Mẫu ô tô điện {passengerCount} chỗ với khối lượng thực tải {payloadKg} kg. Phiên bản{" "}
              {topTrim?.name ?? "cao cấp"} đạt tầm hoạt động {maxRange} km mỗi lần sạc.
            </p>

            {baseTrim && (
              <p className="mt-4 text-xs tracking-wide text-[#C9C5BD]">
                Giá bán lẻ khuyến nghị từ: <strong className="text-[#F5F3EE]">{formatVND(baseTrim.basePriceVnd)}</strong>
              </p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-6">
              <Link
                href={`/test-drive?model=${vehicle.slug}`}
                className="px-7 py-3.5 rounded-[2px] bg-[#C9C5BD] hover:bg-[#F5F3EE] text-[#0B0B0C] text-xs font-medium uppercase tracking-[0.18em] transition-colors"
              >
                Đăng ký lái thử
              </Link>

              <a
                href="#configurator"
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors"
              >
                Xoay mô hình 3D &amp; Cấu hình
              </a>

              <Link
                href={`/on-road?model=${vehicle.slug}`}
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors"
              >
                Dự toán lăn bánh
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Exactly 3 Key Metrics with Vertical Hairline Dividers */}
      <section className="bg-[#0B0B0C] px-6 lg:px-16 py-16 sm:py-20 border-b border-[#C9C5BD]/15">
        <div className="max-w-[1280px] mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#C9C5BD]/20">
            <div className="py-5 sm:py-2 sm:pr-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                {editorial?.accelerationSec ?? "4,8 s"}
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                0–100 KM/H · PHẢN HỒI TỨC THÌ
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:px-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                {maxRange} km
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                QUÃNG ĐƯỜNG · CHUẨN WLTP
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:pl-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                22 phút
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                SẠC 10–80% · VIETCHARGE DC 250KW
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Editorial Alternating Storytelling */}
      <section className="bg-[#0B0B0C] px-6 lg:px-16 py-16 lg:py-28">
        <div className="max-w-[1280px] mx-auto space-y-16 lg:space-y-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.charging.src}
                  alt={CAMPAIGN_ASSETS.stories.charging.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Nạp năng lượng trong 22 phút
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Bộ pin LFP dung lượng cao hỗ trợ cổng sạc nhanh một chiều công suất tới 250 kW, nạp từ 10% lên 80% tại mạng lưới trạm sạc VIETCHARGE phủ khắp 63 tỉnh thành.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-5 space-y-4 order-2 lg:order-1">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Truyền động điện thông minh
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Động cơ điện đạt công suất tối đa {editorial?.powerHp ?? 349} HP với độ bám đường cân bằng và phản hồi chân ga tức thì trên xa lộ lẫn nội đô.
              </p>
            </div>
            <div className="lg:col-span-7 order-1 lg:order-2">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.motion.src}
                  alt={CAMPAIGN_ASSETS.stories.motion.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src={CAMPAIGN_ASSETS.stories.detail.src}
                  alt={CAMPAIGN_ASSETS.stories.detail.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Tỷ lệ khí động học tinh giản
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Cụm đèn LED định vị thanh mảnh, đường gân thân xe sắc nét kết hợp khoang cabin rộng rãi tạo nên tổng thể cân xứng và sang trọng.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Interactive 3D Studio + Trim Configurator */}
      <section id="configurator" className="bg-[#0B0B0C] border-t border-[#C9C5BD]/20 px-6 lg:px-16 pt-20 pb-20 scroll-mt-20">
        <div className="max-w-[1280px] mx-auto">
          <div className="mb-10">
            <span className="text-[11px] uppercase tracking-[0.2em] text-[#C9C5BD] block mb-2">
              STUDIO 360° &amp; CẤU HÌNH
            </span>
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
              Thiết kế cấu hình {displayName}
            </h2>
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

            <div className="lg:col-span-5 space-y-6 bg-[#121214] border border-[#C9C5BD]/20 p-6 sm:p-8 rounded-[2px]">
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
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
                        className={`w-full text-left p-4 rounded-[2px] border transition-colors cursor-pointer ${
                          selected
                            ? "border-[#C9C5BD] bg-white/10"
                            : "border-[#C9C5BD]/20 hover:border-[#C9C5BD]/60 bg-transparent"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-[#F5F3EE]">{trim.name}</span>
                          <span className="text-sm font-semibold text-[#C9C5BD]">
                            {formatVND(trim.basePriceVnd)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#F5F3EE]/60 mt-1">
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
                    <span className="text-[#F5F3EE]">{getDisplayColorName(activeColor?.name)}</span>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {activeTrim.colors.map((color) => {
                      const selected = color.id === activeColor?.id;
                      const colorLabel = getDisplayColorName(color.name);
                      return (
                        <button
                          key={color.id}
                          type="button"
                          onClick={() => {
                            setSelectedColorId(color.id);
                            setColorChangeSeq((s) => s + 1);
                          }}
                          title={`${colorLabel}${color.surchargeVnd !== "0" ? ` (+${formatVND(color.surchargeVnd)})` : ""}`}
                          className={`flex items-center gap-2 px-3 py-2 rounded-[2px] border text-xs transition cursor-pointer ${
                            selected
                              ? "border-[#F5F3EE] bg-white/10 text-[#F5F3EE]"
                              : "border-[#C9C5BD]/25 text-[#C9C5BD] hover:border-[#C9C5BD]"
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full border border-white/40"
                            style={{ backgroundColor: color.hex }}
                          />
                          <span>{colorLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#C9C5BD]/20">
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
                  className="block w-full text-center px-6 py-3.5 rounded-[2px] bg-[#C9C5BD] hover:bg-[#F5F3EE] text-[#0B0B0C] text-xs font-medium uppercase tracking-[0.18em] transition-colors"
                >
                  Đặt cọc giữ xe phiên bản này →
                </Link>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <Link
                    href={`/on-road?model=${vehicle.slug}`}
                    className="py-2.5 px-2 rounded-[2px] border border-[#C9C5BD]/25 text-[11px] text-[#F5F3EE] hover:bg-white/5 transition"
                  >
                    Lăn bánh
                  </Link>
                  <Link
                    href={`/finance?price=${activeTrim?.basePriceVnd ?? ""}`}
                    className="py-2.5 px-2 rounded-[2px] border border-[#C9C5BD]/25 text-[11px] text-[#F5F3EE] hover:bg-white/5 transition"
                  >
                    Trả góp
                  </Link>
                  <Link
                    href="/compare"
                    className="py-2.5 px-2 rounded-[2px] border border-[#C9C5BD]/25 text-[11px] text-[#F5F3EE] hover:bg-white/5 transition"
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
