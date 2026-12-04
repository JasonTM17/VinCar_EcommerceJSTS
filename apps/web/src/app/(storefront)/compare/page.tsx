"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { getDisplayColorName, isShowroomVehicle } from "@/lib/car-assets";
import { apiFetch, type ExteriorColor, type Vehicle, type VehicleTrim } from "@/lib/api";
import { formatVND } from "@/lib/formatters";
import { colorAwareCarImage } from "@/lib/storefront-ui";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { ColorSwatch } from "@/components/vehicles/ColorSwatch";

interface CarSpec {
  name: string;
  slug: string;
  segment: string;
  seats: number;
  /** Editorial "battery included" figure — reference copy only, never a server price. */
  priceIncluded: string;
  dimensions: string;
  wheelbase: string;
  groundClearance: string;
  power: string;
  torque: string;
  drivetrain: string;
  batteryCapacity: string;
  rangeKm: number;
  fastChargingTime: string;
  screenSize: string;
  airbags: number;
  adasLevel: string;
}

const CAR_SPECS_DATA: Record<string, CarSpec> = {
  "lv-sport-gt": {
    name: "Lạc Việt LV-Sport GT",
    slug: "lv-sport-gt",
    segment: "Sport Coupe",
    seats: 2,
    priceIncluded: "999.000.000 ₫",
    dimensions: "4.620 x 1.910 x 1.380 mm",
    wheelbase: "2.840 mm",
    groundClearance: "145 mm",
    power: "450 HP (335 kW)",
    torque: "640 Nm",
    drivetrain: "2 Cầu toàn thời gian (AWD)",
    batteryCapacity: "82.00 kWh",
    rangeKm: 540,
    fastChargingTime: "24 phút (10-70%)",
    screenSize: "12.9 inch hướng người lái + HUD",
    airbags: 8,
    adasLevel: "ADAS Cấp độ 2 đầy đủ tính năng",
  },
  "lv-5-suv": {
    name: "Lạc Việt LV-5 SUV",
    slug: "lv-5-suv",
    segment: "SUV điện 5 chỗ",
    seats: 5,
    priceIncluded: "765.000.000 ₫",
    dimensions: "4.545 x 1.890 x 1.635 mm",
    wheelbase: "2.790 mm",
    groundClearance: "185 mm",
    power: "349 HP (260 kW)",
    torque: "500 Nm",
    drivetrain: "2 Cầu toàn thời gian (AWD)",
    batteryCapacity: "59.60 kWh",
    rangeKm: 440,
    fastChargingTime: "25 phút (10-70%)",
    screenSize: "12.9 inch Touchscreen",
    airbags: 8,
    adasLevel: "ADAS Cấp độ 2 hỗ trợ lái cao tốc",
  },
  "lv-7-mpv": {
    name: "Lạc Việt LV-7 MPV",
    slug: "lv-7-mpv",
    segment: "MPV điện 7 chỗ",
    seats: 7,
    priceIncluded: "2.114.000.000 ₫",
    dimensions: "5.118 x 2.004 x 1.720 mm",
    wheelbase: "3.150 mm",
    groundClearance: "197 mm",
    power: "402 HP (300 kW)",
    torque: "620 Nm",
    drivetrain: "2 Cầu toàn thời gian (AWD)",
    batteryCapacity: "123.00 kWh",
    rangeKm: 626,
    fastChargingTime: "26 phút (10-70%)",
    screenSize: "15.6 inch + Màn hình sau 8 inch",
    airbags: 11,
    adasLevel: "ADAS Cấp độ 2+ & Ghế cơ trưởng massage",
  },
  "lv-urban-c5": {
    name: "Lạc Việt LV-Urban C5",
    slug: "lv-urban-c5",
    segment: "Sedan đô thị",
    seats: 5,
    priceIncluded: "548.000.000 ₫",
    dimensions: "4.450 x 1.810 x 1.490 mm",
    wheelbase: "2.710 mm",
    groundClearance: "160 mm",
    power: "201 HP (150 kW)",
    torque: "310 Nm",
    drivetrain: "Cầu sau (RWD)",
    batteryCapacity: "45.00 kWh",
    rangeKm: 410,
    fastChargingTime: "28 phút (10-70%)",
    screenSize: "10.25 inch + Cụm đồng hồ 7 inch",
    airbags: 6,
    adasLevel: "Giám sát điểm mù, cảnh báo lùi",
  },
  "lv-mini-m4": {
    name: "Lạc Việt LV-Mini M4",
    slug: "lv-mini-m4",
    segment: "Xe điện đô thị mini",
    seats: 4,
    priceIncluded: "322.000.000 ₫",
    dimensions: "3.190 x 1.679 x 1.622 mm",
    wheelbase: "2.075 mm",
    groundClearance: "191 mm",
    power: "68 HP (50 kW)",
    torque: "135 Nm",
    drivetrain: "Cầu sau (RWD)",
    batteryCapacity: "18.64 kWh",
    rangeKm: 235,
    fastChargingTime: "34 phút (10-70%)",
    screenSize: "10 inch Touchscreen",
    airbags: 2,
    adasLevel: "Cảnh báo an toàn cơ bản & Camera lùi",
  },
  "lv-cargo-v9": {
    name: "Lạc Việt LV-Cargo V9",
    slug: "lv-cargo-v9",
    segment: "Xe tải điện nhẹ 900 kg",
    seats: 2,
    priceIncluded: "295.000.000 ₫",
    dimensions: "4.490 x 1.680 x 1.920 mm",
    wheelbase: "2.890 mm",
    groundClearance: "175 mm",
    power: "134 HP (100 kW)",
    torque: "250 Nm",
    drivetrain: "Cầu sau (RWD)",
    batteryCapacity: "42.00 kWh",
    rangeKm: 300,
    fastChargingTime: "32 phút (10-70%)",
    screenSize: "8 inch hỗ trợ camera hành trình",
    airbags: 2,
    adasLevel: "Phanh ABS/EBD, cảm biến tải trọng",
  },
};

/** Lowest trim base price as bigint, or null when the model has no usable trim price. */
function lowestTrimPriceVnd(trims: VehicleTrim[]): bigint | null {
  let lowest: bigint | null = null;
  for (const trim of trims) {
    try {
      const price = BigInt(trim.basePriceVnd);
      if (lowest === null || price < lowest) lowest = price;
    } catch {
      // skip trims with a non-integer price payload
    }
  }
  return lowest;
}

export default function ComparePage({
  searchParams,
}: {
  searchParams?: Promise<{ color1?: string; color2?: string }>;
}) {
  // ?color1=<colorId>&color2=<colorId> preselect the exterior color of each column.
  const sp = searchParams ? use(searchParams) : {};
  const [slug1, setSlug1] = useState("lv-5-suv");
  const [slug2, setSlug2] = useState("lv-sport-gt");
  const [colorPick1, setColorPick1] = useState("");
  const [colorPick2, setColorPick2] = useState("");
  const [liveBySlug, setLiveBySlug] = useState<Map<string, Vehicle>>(new Map());
  const [priceError, setPriceError] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        if (!Array.isArray(res?.data)) {
          setPriceError(true);
          return;
        }
        setLiveBySlug(new Map(res.data.filter((v) => isShowroomVehicle(v.slug)).map((v) => [v.slug, v])));
      })
      .catch(() => setPriceError(true));
  }, []);

  /** Live "giá từ" from the server; never a hardcoded number. */
  const livePriceLabel = (slug: string): string => {
    if (priceError) return "Đang cập nhật giá";
    const lowest = lowestTrimPriceVnd(liveBySlug.get(slug)?.trims ?? []);
    return lowest !== null ? formatVND(lowest) : "Liên hệ";
  };

  const car1 = CAR_SPECS_DATA[slug1] || CAR_SPECS_DATA["lv-5-suv"];
  const car2 = CAR_SPECS_DATA[slug2] || CAR_SPECS_DATA["lv-sport-gt"];

  const modelKeys = Object.keys(CAR_SPECS_DATA);

  // Exterior colors come from live server data — each vehicle's first trim.
  const firstTrimColors = (slug: string): ExteriorColor[] => liveBySlug.get(slug)?.trims[0]?.colors ?? [];
  const colors1 = firstTrimColors(car1.slug);
  const colors2 = firstTrimColors(car2.slug);
  const activeColor1 = colors1.find((c) => c.id === colorPick1) ?? colors1.find((c) => c.id === sp.color1) ?? colors1[0] ?? null;
  const activeColor2 = colors2.find((c) => c.id === colorPick2) ?? colors2.find((c) => c.id === sp.color2) ?? colors2[0] ?? null;
  const vehicleImage1 = colorAwareCarImage(liveBySlug.get(car1.slug) ?? { slug: car1.slug }, activeColor1);
  const vehicleImage2 = colorAwareCarImage(liveBySlug.get(car2.slug) ?? { slug: car2.slug }, activeColor2);

  useEffect(() => {
    // Warm the swatch images so a color pick can crossfade immediately.
    const imageUrls = new Set<string>();
    for (const slug of [car1.slug, car2.slug]) {
      for (const color of liveBySlug.get(slug)?.trims[0]?.colors ?? []) {
        const imageUrl = color.imageUrl?.trim();
        if (imageUrl) imageUrls.add(imageUrl);
      }
    }
    for (const imageUrl of imageUrls) {
      const image = new Image();
      image.src = imageUrl;
    }
  }, [car1.slug, car2.slug, liveBySlug]);

  function renderColorCell(colors: ExteriorColor[], activeColor: ExteriorColor | null, onPick: (id: string) => void) {
    if (colors.length === 0) {
      return <span className="text-slate-400">—</span>;
    }
    return (
      <div className="flex flex-col items-center md:items-start gap-2">
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 py-1">
          {colors.map((color) => (
            <span key={color.id} title={getDisplayColorName(color.name)} className="inline-flex">
              <ColorSwatch
                variant="dot"
                hex={color.hex}
                name={color.name}
                surchargeVnd={color.surchargeVnd}
                selected={activeColor?.id === color.id}
                onSelect={() => onPick(color.id)}
              />
            </span>
          ))}
        </div>
        {activeColor && (
          <p className="text-xs font-semibold text-[#0B0B0C]">
            {getDisplayColorName(activeColor.name)}
            {activeColor.surchargeVnd !== "0" && (
              <span className="text-slate-400 font-normal"> (+{formatVND(activeColor.surchargeVnd)})</span>
            )}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#FAF9F6] min-h-screen text-[#0B0B0C] pb-24 pt-20">
      {/* Header */}
      <section className="bg-gradient-to-b from-white to-[#FAF9F6] py-12 px-4 sm:px-6 lg:px-8 border-b border-black/5">
        <div className="max-w-7xl mx-auto text-center">
          <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em]">
            Công cụ hỗ trợ mua xe
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#0B0B0C] mt-2">
            So sánh chi tiết các mẫu ô tô điện Lạc Việt EV
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-2 max-w-xl mx-auto">
            Chọn 2 mẫu xe bạn đang phân vân để so sánh trực quan về kích thước, động cơ, pin, trang bị an toàn và chi phí.
          </p>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-6 text-xs">
            <span className="text-slate-400 font-medium">Gợi ý so sánh nhanh:</span>
            <button
              type="button"
              onClick={() => { setSlug1("lv-mini-m4"); setSlug2("lv-urban-c5"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Mini M4 vs LV-Urban C5
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-5-suv"); setSlug2("lv-sport-gt"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-5 SUV vs LV-Sport GT
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-sport-gt"); setSlug2("lv-7-mpv"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Sport GT vs LV-7 MPV
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-mini-m4"); setSlug2("lv-cargo-v9"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Mini M4 vs LV-Cargo V9
            </button>
          </div>
        </div>
      </section>

      {/* Comparison Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10">
        <div className="bg-white rounded-3xl shadow-xl border border-black/5 overflow-hidden">
          {/* Header Row: Vehicle Pickers */}
          <div className="grid grid-cols-1 md:grid-cols-12 border-b border-black/5">
            <div className="md:col-span-4 p-6 flex flex-col justify-end bg-[#FAF9F6] border-b md:border-b-0 md:border-r border-black/5">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Tiêu chí so sánh</span>
              <p className="text-base font-extrabold text-[#0B0B0C] mt-1">Thông số kỹ thuật &amp; Giá</p>
            </div>

            {/* Vehicle 1 Selector */}
            <div className="md:col-span-4 p-6 border-b md:border-b-0 md:border-r border-black/5 text-center">
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Xe thứ nhất
              </label>
              <select
                value={slug1}
                onChange={(e) => setSlug1(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] outline-none mb-4 text-center"
              >
                {modelKeys.map((k) => (
                  <option key={k} value={k}>
                    {CAR_SPECS_DATA[k].name} ({CAR_SPECS_DATA[k].segment})
                  </option>
                ))}
              </select>

              <div className="aspect-[16/9] w-full max-w-[260px] mx-auto relative mb-1">
                <ColorStage
                  src={vehicleImage1}
                  alt={car1.name}
                  hex={activeColor1?.hex}
                  className="h-full w-full"
                  imageClassName="h-full w-full object-contain"
                />
              </div>
              <Link
                href={`/configurator?model=${car1.slug}`}
                aria-label={`Xem mô hình 3D của ${car1.name}`}
                className="mb-3 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-bold text-[#0066CC] underline decoration-[#0066CC]/40 underline-offset-4 transition hover:text-[#0052A3] hover:decoration-[#0052A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                Xem mô hình 3D
              </Link>
              <h3 className="text-base font-black text-[#0B0B0C]">{car1.name}</h3>
              <p className="text-xs text-slate-500">{car1.segment}</p>
            </div>

            {/* Vehicle 2 Selector */}
            <div className="md:col-span-4 p-6 text-center">
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Xe thứ hai
              </label>
              <select
                value={slug2}
                onChange={(e) => setSlug2(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] outline-none mb-4 text-center"
              >
                {modelKeys.map((k) => (
                  <option key={k} value={k}>
                    {CAR_SPECS_DATA[k].name} ({CAR_SPECS_DATA[k].segment})
                  </option>
                ))}
              </select>

              <div className="aspect-[16/9] w-full max-w-[260px] mx-auto relative mb-1">
                <ColorStage
                  src={vehicleImage2}
                  alt={car2.name}
                  hex={activeColor2?.hex}
                  className="h-full w-full"
                  imageClassName="h-full w-full object-contain"
                />
              </div>
              <Link
                href={`/configurator?model=${car2.slug}`}
                aria-label={`Xem mô hình 3D của ${car2.name}`}
                className="mb-3 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-bold text-[#0066CC] underline decoration-[#0066CC]/40 underline-offset-4 transition hover:text-[#0052A3] hover:decoration-[#0052A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                Xem mô hình 3D
              </Link>
              <h3 className="text-base font-black text-[#0B0B0C]">{car2.name}</h3>
              <p className="text-xs text-slate-500">{car2.segment}</p>
            </div>
          </div>

          {/* Section: Pricing & Incentive */}
          <div className="bg-slate-50 px-6 py-3 border-b border-black/5">
            <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
              1. Giá niêm yết &amp; Chính sách pin
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Giá niêm yết từ hệ thống (phiên bản thấp nhất)</div>
              <div className="md:col-span-4 font-extrabold text-[#0066CC] text-center md:text-left tabular-nums">{livePriceLabel(car1.slug)}</div>
              <div className="md:col-span-4 font-extrabold text-[#0066CC] text-center md:text-left tabular-nums">{livePriceLabel(car2.slug)}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Giá xe (Kèm pin) — tham khảo</div>
              <div className="md:col-span-4 font-extrabold text-[#0B0B0C] text-center md:text-left tabular-nums">{car1.priceIncluded}</div>
              <div className="md:col-span-4 font-extrabold text-[#0B0B0C] text-center md:text-left tabular-nums">{car2.priceIncluded}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50 bg-emerald-50/30">
              <div className="md:col-span-4 font-bold text-emerald-800">Lệ phí trước bạ (Nghị định 10)</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">0 VNĐ (Miễn 100%)</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">0 VNĐ (Miễn 100%)</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600 flex items-center">Màu ngoại thất</div>
              <div className="md:col-span-4 text-center md:text-left">{renderColorCell(colors1, activeColor1, setColorPick1)}</div>
              <div className="md:col-span-4 text-center md:text-left">{renderColorCell(colors2, activeColor2, setColorPick2)}</div>
            </div>
          </div>

          {/* Section: Dimensions & Chassis */}
          <div className="bg-slate-50 px-6 py-3 border-y border-black/5">
            <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
              2. Kích thước &amp; Khung gầm
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Kích thước (Dài x Rộng x Cao)</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.dimensions}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.dimensions}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Chiều dài cơ sở</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.wheelbase}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.wheelbase}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Khoảng sáng gầm xe</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.groundClearance}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.groundClearance}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Số chỗ ngồi</div>
              <div className="md:col-span-4 font-bold text-[#0066CC] text-center md:text-left">{car1.seats} chỗ</div>
              <div className="md:col-span-4 font-bold text-[#0066CC] text-center md:text-left">{car2.seats} chỗ</div>
            </div>
          </div>

          {/* Section: Powertrain & Battery */}
          <div className="bg-slate-50 px-6 py-3 border-y border-black/5">
            <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
              3. Động cơ &amp; Khả năng vận hành
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Công suất tối đa</div>
              <div className="md:col-span-4 font-bold text-[#0B0B0C] text-center md:text-left">{car1.power}</div>
              <div className="md:col-span-4 font-bold text-[#0B0B0C] text-center md:text-left">{car2.power}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Mô-men xoắn cực đại</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.torque}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.torque}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Hệ dẫn động</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.drivetrain}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.drivetrain}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Dung lượng pin khả dụng</div>
              <div className="md:col-span-4 font-bold text-[#0066CC] text-center md:text-left">{car1.batteryCapacity}</div>
              <div className="md:col-span-4 font-bold text-[#0066CC] text-center md:text-left">{car2.batteryCapacity}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Quãng đường 1 lần sạc</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">{car1.rangeKm} km</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">{car2.rangeKm} km</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Thời gian sạc nhanh 10 - 70%</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.fastChargingTime}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.fastChargingTime}</div>
            </div>
          </div>

          {/* Section: Smart Technology & Safety */}
          <div className="bg-slate-50 px-6 py-3 border-y border-black/5">
            <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
              4. Tiện nghi &amp; Công nghệ thông minh
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Màn hình giải trí trung tâm</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.screenSize}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.screenSize}</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Số lượng túi khí an toàn</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.airbags} túi khí</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.airbags} túi khí</div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="md:col-span-4 font-semibold text-slate-600">Trợ lái thông minh ADAS</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car1.adasLevel}</div>
              <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{car2.adasLevel}</div>
            </div>
          </div>

          {/* Footer CTA Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 p-6 bg-[#FAF9F6] border-t border-black/5">
            <div className="md:col-span-4 mb-4 md:mb-0 flex items-center">
              <span className="text-xs text-slate-500">Sẵn sàng trải nghiệm thực tế?</span>
            </div>

            <div className="md:col-span-4 px-2 space-y-2">
              <Link
                href={`/configurator?model=${car1.slug}`}
                className="w-full inline-flex items-center justify-center bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-semibold py-3 rounded-full shadow transition-all"
              >
                Đặt cọc {car1.name}
              </Link>
              <Link
                href={`/test-drive?model=${car1.slug}`}
                className="w-full inline-flex items-center justify-center bg-white hover:bg-slate-100 text-[#0B0B0C] border border-black/15 text-xs font-semibold py-2.5 rounded-full transition-all"
              >
                Đăng ký lái thử
              </Link>
            </div>

            <div className="md:col-span-4 px-2 space-y-2 mt-4 md:mt-0">
              <Link
                href={`/configurator?model=${car2.slug}`}
                className="w-full inline-flex items-center justify-center bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-semibold py-3 rounded-full shadow transition-all"
              >
                Đặt cọc {car2.name}
              </Link>
              <Link
                href={`/test-drive?model=${car2.slug}`}
                className="w-full inline-flex items-center justify-center bg-white hover:bg-slate-100 text-[#0B0B0C] border border-black/15 text-xs font-semibold py-2.5 rounded-full transition-all"
              >
                Đăng ký lái thử
              </Link>
            </div>
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-400 max-w-3xl mx-auto">
          {priceError
            ? "Giá niêm yết đang được cập nhật từ hệ thống, vui lòng thử lại sau."
            : "Giá niêm yết được đồng bộ trực tiếp từ hệ thống (giá từ phiên bản thấp nhất). Các thông số kỹ thuật và giá \"kèm pin\" là nội dung tham khảo do ban biên tập cung cấp."}
        </p>
      </section>
    </div>
  );
}
