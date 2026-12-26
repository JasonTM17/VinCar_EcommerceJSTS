"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MapPin, Navigation, PiggyBank, Zap } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { CHARGING_MAP_IMAGE, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { LACVIET_INFO } from "@/lib/constants";

type ChargingModelOption = {
  slug: string;
  label: string;
  kwhPer100Km: number;
};

const CURATED_KWH_PER_100KM: Record<string, number> = {
  "lv-mini-m4": 11,
  "lv-urban-c5": 13,
  "lv-5-suv": 15,
  "lv-sport-gt": 17,
  "lv-7-mpv": 21,
  "lv-cargo-v9": 18,
  "lv-city-h3": 12,
  "lv-sedan-s3": 14,
  "lv-pickup-p6": 19,
  "lv-7-prestige": 20,
  "lv-trail-x7": 19,
};

const CHARGING_MODELS: ChargingModelOption[] = [
  { slug: "lv-mini-m4", label: "Lạc Việt LV-Mini M4 (Tiêu thụ ~11 kWh/100km)", kwhPer100Km: 11 },
  { slug: "lv-urban-c5", label: "Lạc Việt LV-Urban C5 (Tiêu thụ ~13 kWh/100km)", kwhPer100Km: 13 },
  { slug: "lv-5-suv", label: "Lạc Việt LV-5 SUV (Tiêu thụ ~15 kWh/100km)", kwhPer100Km: 15 },
  { slug: "lv-sport-gt", label: "Lạc Việt LV-Sport GT (Tiêu thụ ~17 kWh/100km)", kwhPer100Km: 17 },
  { slug: "lv-7-mpv", label: "Lạc Việt LV-7 MPV (Tiêu thụ ~21 kWh/100km)", kwhPer100Km: 21 },
  { slug: "lv-cargo-v9", label: "Lạc Việt LV-Cargo V9 (Tiêu thụ ~18 kWh/100km)", kwhPer100Km: 18 },
];

function estimateKwhPer100Km(vehicle: Vehicle): number {
  const curated = CURATED_KWH_PER_100KM[vehicle.slug];
  if (curated) return curated;
  const trim = vehicle.trims[0];
  const battery = trim?.batteryKwh ? Number(trim.batteryKwh) : NaN;
  const range = trim?.rangeKm ?? 0;
  if (Number.isFinite(battery) && battery > 0 && range > 0) {
    return Math.max(9, Math.min(28, Math.round((battery / range) * 100)));
  }
  return 16;
}

export default function ChargingPage() {
  const [models, setModels] = useState<ChargingModelOption[]>(CHARGING_MODELS);
  const [carModel, setCarModel] = useState("lv-sport-gt");
  const [kmPerMonth, setKmPerMonth] = useState(1500);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        if (cancelled || !Array.isArray(res?.data)) return;
        const live = res.data.filter((v) => isShowroomVehicle(v.slug));
        if (live.length === 0) return;
        setModels(
          live.map((v) => {
            const kwh = estimateKwhPer100Km(v);
            return {
              slug: v.slug,
              label: `${getDisplayVehicleName(v.slug, v.name)} (Tiêu thụ ~${kwh} kWh/100km)`,
              kwhPer100Km: kwh,
            };
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedModel = models.find((m) => m.slug === carModel) ?? models[0];
  const evCost = Math.round((kmPerMonth * selectedModel.kwhPer100Km * 3858) / 100);
  const gasCost = Math.round((kmPerMonth * 8.5 * 24000) / 100);
  const savings = gasCost - evCost;

  return (
    <main className="bg-[#FAF9F6] min-h-screen text-[#0B0B0C] pb-24">
      {/* Dark Luxury Hero Banner */}
      <section className="relative bg-gradient-to-br from-[#0B0B0C] via-[#111927] to-[#0B2A4A] text-white pt-28 pb-20 px-4 sm:px-6 lg:px-8 overflow-hidden">
        <div className="max-w-7xl mx-auto relative z-10 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 bg-white/10 text-sky-300 text-[11px] font-semibold uppercase tracking-[0.18em] px-4 py-1.5 rounded-full border border-white/15 mb-5">
              <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
              Mạng lưới trạm sạc {LACVIET_INFO.chargingNetwork} toàn quốc
            </span>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-tight mb-4">
              Hệ sinh thái Pin &amp; Trạm sạc phủ khắp 63 Tỉnh Thành
            </h1>
            <p className="text-slate-300 text-sm sm:text-base leading-relaxed mb-8">
              Với hơn <strong className="text-white">{LACVIET_INFO.chargingPortsCount} cổng sạc</strong> trên toàn quốc, khoảng cách trung bình chỉ dưới 3,5 km trong đô thị
              và dưới 65 km trên các tuyến quốc lộ, cao tốc huyết mạch. {LACVIET_INFO.brandName} đảm bảo bạn luôn an tâm trên mọi hành trình.
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/dealers"
                className="bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs sm:text-sm font-semibold px-6 py-3.5 rounded-full shadow-lg transition-all inline-flex items-center gap-2"
              >
                <Navigation className="w-4 h-4" />
                <span>Tìm trạm sạc gần bạn nhất</span>
              </Link>
              <a
                href="#calculator"
                className="bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold px-6 py-3.5 rounded-full border border-white/20 transition-all inline-flex items-center gap-2"
              >
                <PiggyBank className="w-4 h-4" />
                <span>Tính chi phí sạc pin</span>
              </a>
            </div>
          </div>

          <div className="relative">
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-white/15 bg-black/50 min-h-[280px] flex items-center justify-center">
              {!mapFailed ? (
                <img
                  src={CHARGING_MAP_IMAGE}
                  alt={`Bản đồ mạng lưới trạm sạc ${LACVIET_INFO.chargingNetwork}`}
                  onError={() => setMapFailed(true)}
                  className="w-full h-auto object-cover hover:scale-105 transition-transform duration-500"
                />
              ) : (
                <div className="p-10 text-center space-y-2">
                  <Zap className="w-12 h-12 text-sky-400 mx-auto" />
                  <p className="text-sm font-bold text-white">Hạ tầng {LACVIET_INFO.chargingPortsCount} cổng sạc {LACVIET_INFO.chargingNetwork}</p>
                  <p className="text-xs text-slate-300">Phủ kín cao tốc Bắc – Nam và 63 tỉnh thành</p>
                </div>
              )}
            </div>
            <div className="absolute -bottom-6 -left-6 bg-white p-4 rounded-2xl shadow-xl border border-black/10 text-[#0B0B0C] hidden sm:flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black">
                63
              </span>
              <div>
                <p className="text-xs font-extrabold text-[#0B0B0C]">Phủ kín 63 tỉnh thành</p>
                <p className="text-[11px] text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-emerald-600" />
                  100% các tuyến cao tốc Bắc - Nam
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Levels of Charging Ports */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em]">Đa dạng công suất</span>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0B0C] mt-2">
            Hệ thống trụ sạc chuẩn quốc tế {LACVIET_INFO.chargingNetwork}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-2">
            Áp dụng chuẩn sạc kết hợp CCS2 và Type 2 phổ biến toàn cầu, tương thích hoàn hảo và an toàn tuyệt đối với mọi dòng xe {LACVIET_INFO.brandName}.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-white rounded-2xl p-6 border border-black/5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#0B0B0C] flex items-center justify-center mb-4 font-black">
                AC
              </div>
              <h3 className="text-base font-extrabold text-[#0B0B0C]">Trụ sạc chậm 11 kW</h3>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Phù hợp cho bãi đỗ xe chung cư, cơ quan, khách sạn sạc qua đêm hoặc đỗ xe thời gian dài.
              </p>
              <ul className="text-xs text-slate-700 space-y-2 mb-6">
                <li>• Thời gian sạc: 6 - 8 giờ (đầy 100%)</li>
                <li>• Chuẩn cổng: Type 2 AC</li>
                <li>• Công suất: 11 kW 3 pha</li>
              </ul>
            </div>
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Vị trí</span>
              <span className="font-bold text-slate-800">Hầm chung cư, văn phòng</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-black/5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-sky-50 text-[#0066CC] flex items-center justify-center mb-4 font-black">
                DC
              </div>
              <h3 className="text-base font-extrabold text-[#0B0B0C]">Trụ sạc nhanh 30 kW</h3>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Phù hợp điểm dừng chân công cộng, trung tâm mua sắm vừa đỗ xe giải trí vừa sạc pin.
              </p>
              <ul className="text-xs text-slate-700 space-y-2 mb-6">
                <li>• Thời gian sạc 10 - 70%: ~45 - 60 phút</li>
                <li>• Chuẩn cổng: CCS2 DC</li>
                <li>• Tự động ngắt khi pin đầy</li>
              </ul>
            </div>
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Vị trí</span>
              <span className="font-bold text-slate-800">TTTM, bãi đỗ xe đô thị</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-black/5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-4 font-black">
                DC
              </div>
              <h3 className="text-base font-extrabold text-[#0B0B0C]">Trụ sạc nhanh 60 kW</h3>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Tốc độ sạc nhanh chóng tại trạm dừng chân, nhà hàng phục vụ xe dịch vụ và gia đình.
              </p>
              <ul className="text-xs text-slate-700 space-y-2 mb-6">
                <li>• Thời gian sạc 10 - 70%: ~30 - 40 phút</li>
                <li>• Chuẩn cổng: 2 súng CCS2</li>
                <li>• Tích hợp tính năng Autocharge</li>
              </ul>
            </div>
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Vị trí</span>
              <span className="font-bold text-slate-800">Trạm dịch vụ, bến xe</span>
            </div>
          </div>

          <div className="bg-gradient-to-br from-sky-50 to-white rounded-2xl p-6 border-2 border-[#0066CC] shadow-lg flex flex-col justify-between relative">
            <span className="absolute -top-3 right-4 bg-[#0066CC] text-white text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">
              Siêu nhanh
            </span>
            <div>
              <div className="w-12 h-12 rounded-xl bg-[#0066CC] text-white flex items-center justify-center mb-4 font-black gap-1">
                <Zap className="w-4 h-4" />
                <span>DC</span>
              </div>
              <h3 className="text-base font-extrabold text-[#0B0B0C]">Trụ sạc siêu nhanh 150 - 250 kW</h3>
              <p className="text-xs text-slate-600 mt-1 mb-4">
                Công suất cao bố trí trên các trục cao tốc Bắc - Nam, nạp năng lượng trong chớp mắt.
              </p>
              <ul className="text-xs text-slate-700 space-y-2 mb-6">
                <li className="font-bold text-[#0066CC]">• Sạc 10 - 70%: Chỉ ~20 - 25 phút</li>
                <li>• Cung cấp thêm 200 - 250 km tầm hoạt động</li>
                <li>• Hệ thống làm mát bằng dung dịch tiên tiến</li>
              </ul>
            </div>
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Vị trí</span>
              <span className="font-extrabold text-[#0066CC]">Trạm dừng nghỉ cao tốc</span>
            </div>
          </div>
        </div>
      </section>

      {/* Energy Cost Calculator Widget */}
      <section id="calculator" className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 mt-20">
        <div className="bg-white rounded-3xl p-8 sm:p-12 shadow-xl border border-black/5">
          <div className="text-center max-w-xl mx-auto mb-10">
            <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em]">Tiết kiệm chi phí vận hành</span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0B0C] mt-1">
              Ước tính chi phí sạc pin vs Đổ xăng hàng tháng
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-2">
              Kéo thanh trượt để xem bạn tiết kiệm được bao nhiêu triệu đồng mỗi tháng khi chuyển sang xe điện {LACVIET_INFO.brandName}.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div>
                <label htmlFor="charging-car-model" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Dòng xe {LACVIET_INFO.brandName} quan tâm
                </label>
                <select
                  id="charging-car-model"
                  value={carModel}
                  onChange={(e) => setCarModel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                >
                  {models.map((m) => (
                    <option key={m.slug} value={m.slug}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Quãng đường di chuyển mỗi tháng
                  </span>
                  <span className="text-sm font-extrabold text-[#0066CC] tabular-nums">{kmPerMonth.toLocaleString("vi-VN")} km</span>
                </div>
                <input
                  type="range"
                  aria-label="Quãng đường di chuyển mỗi tháng (km)"
                  min={500}
                  max={5000}
                  step={100}
                  value={kmPerMonth}
                  onChange={(e) => setKmPerMonth(Number(e.target.value))}
                  className="w-full accent-[#0066CC] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>500 km</span>
                  <span>2.000 km</span>
                  <span>5.000 km</span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-black/5 text-xs text-slate-600 space-y-1.5">
                <p>• Đơn giá sạc công cộng {LACVIET_INFO.chargingNetwork}: <strong>3.858 ₫ / kWh</strong> (đã gồm VAT).</p>
                <p>• Giá xăng RON 95 tham chiếu: <strong>24.000 ₫ / lít</strong>.</p>
                <p>• Nếu sạc tại nhà (giá điện sinh hoạt bậc 3-4), chi phí còn rẻ hơn từ <strong>30% đến 45%</strong>!</p>
              </div>
            </div>

            <div className="lg:col-span-5 bg-gradient-to-br from-[#0B0B0C] to-[#0B2A4A] text-white p-6 sm:p-8 rounded-3xl shadow-2xl flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300 bg-white/10 px-3 py-1 rounded-full">
                  Khoản tiền tiết kiệm mỗi tháng
                </span>
                <p className="font-display text-3xl sm:text-4xl font-bold text-white mt-3 tabular-nums">
                  +{savings.toLocaleString("vi-VN")} ₫
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  Tiết kiệm tương đương <strong>{((savings * 12) / 1_000_000).toFixed(1)} triệu đồng</strong> mỗi năm!
                </p>
              </div>

              <div className="space-y-3 mt-8 pt-6 border-t border-white/10 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-300">Chi phí sạc {selectedModel.label.split(" (")[0]}:</span>
                  <span className="font-extrabold text-sky-300 tabular-nums">{evCost.toLocaleString("vi-VN")} ₫</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-300">Chi phí đổ xăng xe cùng cỡ:</span>
                  <span className="font-bold line-through text-slate-500 tabular-nums">{gasCost.toLocaleString("vi-VN")} ₫</span>
                </div>
              </div>

              <Link
                href={`/configurator?model=${carModel}`}
                className="mt-6 w-full bg-[#0066CC] hover:bg-[#0052A3] text-white font-semibold text-xs py-3 rounded-full transition-all text-center"
              >
                Chuyển đổi sang xe điện ngay
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Official Home Chargers Portfolio */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em]">Tiện nghi tại gia</span>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0B0C] mt-2">
            Bộ sạc chính hãng {LACVIET_INFO.brandName} tại nhà
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-2">
            Cắm sạc qua đêm tại nhà với chi phí tiết kiệm tối đa, sẵn sàng 100% năng lượng mỗi sáng thức dậy.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white rounded-2xl p-6 border border-black/5 shadow-sm hover:border-[#0066CC]/40 transition-all">
            <span className="text-[10px] font-bold uppercase bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full">
              Di động 2.2 kW - 3.5 kW
            </span>
            <h3 className="text-base font-extrabold text-[#0B0B0C] mt-3 mb-1">Bộ sạc di động cầm tay</h3>
            <p className="text-xs text-slate-500 mb-4">
              Cắm trực tiếp vào ổ cắm điện gia dụng 220V tiêu chuẩn, mang theo cốp xe tiện lợi khi đi xa.
            </p>
            <p className="text-lg font-black text-[#0066CC] mb-4 tabular-nums">Từ 4.000.000 ₫</p>
            <ul className="text-xs text-slate-600 space-y-1.5 pt-4 border-t border-slate-100">
              <li>• Nguồn điện: 220V 1 pha</li>
              <li>• Chống nước chuẩn IP67</li>
              <li>• Có tích hợp bảo vệ quá nhiệt</li>
            </ul>
          </div>

          <div className="bg-white rounded-2xl p-6 border-2 border-[#0066CC] shadow-md hover:shadow-lg transition-all relative">
            <span className="absolute -top-3 right-4 bg-[#0066CC] text-white text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">
              Khuyên dùng
            </span>
            <span className="text-[10px] font-bold uppercase bg-sky-100 text-[#0066CC] px-2.5 py-1 rounded-full">
              Treo tường 7.4 kW
            </span>
            <h3 className="text-base font-extrabold text-[#0B0B0C] mt-3 mb-1">Bộ sạc treo tường thông minh</h3>
            <p className="text-xs text-slate-500 mb-4">
              Lắp đặt gọn gàng tại garage gia đình, sạc đầy xe trong khoảng 5 - 8 tiếng qua đêm an toàn tuyệt đối.
            </p>
            <p className="text-lg font-black text-[#0066CC] mb-4 tabular-nums">9.500.000 ₫</p>
            <ul className="text-xs text-slate-600 space-y-1.5 pt-4 border-t border-slate-100">
              <li>• Nguồn điện: 220V 1 pha 32A</li>
              <li>• Kết nối ứng dụng {LACVIET_INFO.brandName} quản lý sạc từ xa</li>
              <li>• Cáp sạc dài 5m linh hoạt</li>
            </ul>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-black/5 shadow-sm hover:border-[#0066CC]/40 transition-all">
            <span className="text-[10px] font-bold uppercase bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full">
              Treo tường 11 kW
            </span>
            <h3 className="text-base font-extrabold text-[#0B0B0C] mt-3 mb-1">Bộ sạc công suất cao 11 kW</h3>
            <p className="text-xs text-slate-500 mb-4">
              Dành cho biệt thự, nhà riêng có nguồn điện 3 pha, rút ngắn thời gian sạc đầy xe cỡ lớn như LV-5 SUV, LV-7 MPV.
            </p>
            <p className="text-lg font-black text-[#0066CC] mb-4 tabular-nums">12.000.000 ₫</p>
            <ul className="text-xs text-slate-600 space-y-1.5 pt-4 border-t border-slate-100">
              <li>• Nguồn điện: 380V 3 pha 16A</li>
              <li>• Quản lý sạc thông minh theo lịch hẹn</li>
              <li>• Chuẩn an toàn chống giật RCD Type B</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
