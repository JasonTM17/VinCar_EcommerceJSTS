"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BatteryCharging, Calendar, Gauge, Users, Weight } from "lucide-react";
import { apiFetch, type Vehicle, type VehicleTrim } from "@/lib/api";
import {
  EDITORIAL_VEHICLES,
  FLAGSHIP_SLUGS,
  getCarImage,
  getEditorialVehicle,
  isShowroomVehicle,
} from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";

type CategoryFilter = "ALL" | "SPORT" | "URBAN_SUV" | "MPV" | "MINI_VAN";

const FILTER_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "ALL", label: "Tất cả dòng xe" },
  { id: "SPORT", label: "Coupé thể thao" },
  { id: "URBAN_SUV", label: "Sedan & SUV 5 chỗ" },
  { id: "MPV", label: "MPV 7 chỗ" },
  { id: "MINI_VAN", label: "Mini & Van tải" },
];

function matchCategory(slug: string, filter: CategoryFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "SPORT") return slug === "lv-sport-gt";
  if (filter === "URBAN_SUV") return slug === "lv-urban-c5" || slug === "lv-5-suv";
  if (filter === "MPV") return slug === "lv-7-mpv";
  if (filter === "MINI_VAN") return slug === "lv-mini-m4" || slug === "lv-cargo-v9";
  return true;
}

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

export function HomeLineup() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [priceError, setPriceError] = useState(false);
  const [filter, setFilter] = useState<CategoryFilter>("ALL");

  useEffect(() => {
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        if (Array.isArray(res?.data)) setVehicles(res.data);
        else setPriceError(true);
      })
      .catch(() => setPriceError(true));
  }, []);

  const bySlug = new Map(vehicles.filter((v) => isShowroomVehicle(v.slug)).map((v) => [v.slug, v]));

  const showcaseList = FLAGSHIP_SLUGS.map((slug) => {
    const live = bySlug.get(slug);
    const ed = getEditorialVehicle(slug)!;
    return {
      slug,
      name: ed.displayName,
      categoryLabel: ed.posterCategoryLabel,
      tagline: ed.posterSummary,
      image: getCarImage(slug),
      priceVnd: live ? lowestTrimPriceVnd(live.trims) : null,
      seats: live?.seats ?? ed.passengerCapacity,
      payloadKg: ed.payloadKg,
      rangeKm: Math.max(ed.rangeKm, ...(live?.trims.map((t) => t.rangeKm || 0) ?? [0])),
      powerHp: ed.powerHp,
    };
  }).filter((item) => matchCategory(item.slug, filter));

  return (
    <section id="lineup" className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80 scroll-mt-16">
      <div className="max-w-[1440px] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div>
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
              Danh mục Ô tô điện
            </span>
            <h2 className="font-display text-4xl sm:text-5xl text-slate-950 font-medium mt-2">
              Dải sản phẩm LẠC VIỆT EV
            </h2>
            <p className="text-sm text-slate-500 mt-2 max-w-2xl">
              Trưng bày đồng nhất trên nền studio trắng chuẩn xác, minh bạch sức chở, khối lượng thực tải và tầm di chuyển theo từng phiên bản.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-4 py-2 rounded-full text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? "bg-slate-950 text-white border-slate-950"
                      : "bg-white text-slate-700 border-slate-200 hover:border-[#0066CC] hover:text-[#0066CC]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {showcaseList.map((car) => (
            <div
              key={car.slug}
              className="group bg-white rounded-3xl border border-slate-200 hover:border-[#0066CC] shadow-sm hover:shadow-xl transition flex flex-col justify-between overflow-hidden"
            >
              <div>
                <Link
                  href={`/vehicles/${car.slug}`}
                  className="aspect-[16/9] bg-white overflow-hidden relative p-4 flex items-center justify-center border-b border-slate-100 block"
                >
                  <img
                    src={car.image}
                    alt={car.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                  />
                  <span className="absolute top-3.5 left-4 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] tracking-wide font-semibold">
                    {car.categoryLabel}
                  </span>
                  <span className="absolute top-3.5 right-4 px-3 py-1 rounded-full bg-blue-50 text-[#0066CC] text-[11px] font-semibold border border-blue-100">
                    {car.seats} chỗ • {car.payloadKg} kg
                  </span>
                  <span className="absolute bottom-3 left-4 px-2.5 py-0.5 rounded-full bg-slate-900/80 text-white text-[10px] font-medium tracking-wide">
                    3D &amp; Ảnh thực tế
                  </span>
                </Link>

                <div className="p-6">
                  <Link href={`/vehicles/${car.slug}`} className="block">
                    <h3 className="font-display text-2xl text-slate-950 font-medium group-hover:text-[#0066CC] transition">
                      {car.name}
                    </h3>
                  </Link>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{car.tagline}</p>

                  <div className="mt-4 pt-4 border-t border-slate-100 flex items-baseline justify-between">
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                      Giá định mức từ
                    </span>
                    <span className="text-xl font-bold text-[#0066CC]">
                      {priceError
                        ? "Đang cập nhật giá"
                        : car.priceVnd !== null
                          ? formatVND(car.priceVnd)
                          : "Liên hệ"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 mt-4 pt-4 border-t border-slate-100 text-xs text-slate-600">
                    <div className="flex items-center space-x-2">
                      <Users className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                      <span>{car.seats} hành khách</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Weight className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                      <span>Thực tải {car.payloadKg} kg</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <BatteryCharging className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                      <span>Cự ly {car.rangeKm} km</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Gauge className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                      <span>{car.powerHp} HP</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-6 pb-6 flex items-center gap-2.5">
                <Link
                  href={`/vehicles/${car.slug}`}
                  className="flex-1 py-3 px-4 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold tracking-wide transition flex items-center justify-center space-x-1.5"
                >
                  <span>Cấu hình xe</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href={`/test-drive?model=${car.slug}`}
                  className="py-3 px-4 rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-700 text-xs font-semibold transition flex items-center justify-center space-x-1.5"
                  title="Đặt lịch lái thử mẫu này"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Lái thử</span>
                </Link>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-10 text-center">
          <Link
            href="/vehicles"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-slate-300 hover:border-slate-950 text-xs font-semibold text-slate-800 transition"
          >
            <span>Xem toàn bộ thông số &amp; bộ lọc chi tiết</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
