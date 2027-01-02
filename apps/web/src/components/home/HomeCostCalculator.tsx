"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EDITORIAL_VEHICLES, FLAGSHIP_SLUGS, isShowroomVehicle } from "@/lib/car-assets";
import { apiFetch } from "@/lib/api";
import { installmentLabel } from "@/lib/storefront-ui";
import { formatVND } from "@/lib/formatters";
import {useFeatureFlag} from "@/lib/feature-flags";
import {TcoComparison} from "@/components/finance/TcoComparison";
import { useStorefront } from "@/components/storefront/storefront-context";

const CITY_FEES = [
  { id: "HCM", name: "TP. Hồ Chí Minh", plateFee: 11_500_000 },
  { id: "HN", name: "Hà Nội", plateFee: 20_000_000 },
  { id: "HP", name: "Hải Phòng", plateFee: 1_000_000 },
  { id: "CT", name: "Cần Thơ", plateFee: 1_000_000 },
];

/** Lowest trim base price as bigint, or null when the model has no usable trim price. */
function lowestTrimPriceVnd(trims: ReadonlyArray<{ basePriceVnd: string }>): bigint | null {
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

export function HomeCostCalculator() {
  const { vehicles, vehiclesStatus } = useStorefront();
  const [selectedSlug, setSelectedSlug] = useState("lv-sport-gt");
  const [cityId, setCityId] = useState("HCM");
  const [prepaidPercent, setPrepaidPercent] = useState(30);
  const [years, setYears] = useState(5);
  const priceError = vehiclesStatus === "error";
  const livePrices = useMemo(() => {
    if (vehiclesStatus !== "ready") return null;
    const prices = new Map<string, bigint>();
    for (const vehicle of vehicles) {
      if (!isShowroomVehicle(vehicle.slug)) continue;
      const lowest = lowestTrimPriceVnd(vehicle.trims);
      if (lowest !== null) prices.set(vehicle.slug, lowest);
    }
    return prices;
  }, [vehicles, vehiclesStatus]);

  const selectedModel = EDITORIAL_VEHICLES[selectedSlug as keyof typeof EDITORIAL_VEHICLES] ?? EDITORIAL_VEHICLES["lv-sport-gt"];
  const effectivePrice = livePrices?.get(selectedSlug) ?? null;
  const selectedCity = CITY_FEES.find((c) => c.id === cityId) ?? CITY_FEES[0];

  const registrationTax = 0n; // Miễn 100% lệ phí trước bạ cho xe điện
  const onRoadTotal = effectivePrice !== null ? effectivePrice + BigInt(selectedCity.plateFee) + registrationTax : null;

  const prepaidAmount = effectivePrice !== null ? (effectivePrice * BigInt(prepaidPercent)) / 100n : null;
  const loanVnd = effectivePrice !== null ? (effectivePrice * BigInt(100 - prepaidPercent)) / 100n : 0n;
  const [paymentLabel, setPaymentLabel] = useState<string | null>(null);

  useEffect(() => {
    if (effectivePrice === null) {
      setPaymentLabel(priceError ? "Đang cập nhật giá" : "Liên hệ");
      return;
    }
    if (loanVnd <= 0n) {
      setPaymentLabel(formatVND(0));
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiFetch<{ monthlyPaymentVnd: string }>("/finance/simulate", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          principalVnd: loanVnd.toString(),
          annualRateBps: 750,
          termMonths: years * 12,
          method: "EQUAL_PAYMENT",
        }),
      })
        .then((result) => {
          if (!controller.signal.aborted) setPaymentLabel(installmentLabel(result));
        })
        .catch(() => {
          if (!controller.signal.aborted) setPaymentLabel("Chưa có số trả góp");
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loanVnd, years, effectivePrice, priceError]);

  const preview=useFeatureFlag("costPreview");
  const trim=vehicles.find(v=>v.slug===selectedSlug)?.trims.find(t=>t.basePriceVnd===String(effectivePrice));
  const priceLabel = priceError ? "Đang cập nhật giá" : effectivePrice !== null ? formatVND(effectivePrice) : "Liên hệ";
  const onRoadLabel = priceError ? "Đang cập nhật giá" : onRoadTotal !== null ? formatVND(onRoadTotal) : "Liên hệ";

  return (
    <section id="calculator" className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-t border-slate-200 scroll-mt-16 lg:scroll-mt-[7rem]">
      <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-5">
          <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
            Tài chính minh bạch
          </span>
          <h2 className="font-display text-4xl lg:text-5xl text-slate-950 font-medium mt-2 leading-tight">
            Dự toán lăn bánh &amp; Trả góp
          </h2>
          <p className="text-sm text-slate-700 font-light leading-relaxed mt-4">
            Tính toán tức thì tổng chi phí lăn bánh theo khu vực đăng ký biển số và phương án trả góp ưu đãi từ các ngân hàng đối tác.
          </p>

          <div className="mt-8 bg-[#F7F7F7] rounded-2xl p-6 border border-slate-200 space-y-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-700">Mẫu xe đang chọn:</span>
              <span className="font-semibold text-slate-950">{selectedModel.displayName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Giá xe niêm yết (VAT):</span>
              <span className="font-semibold text-slate-950">{priceLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Lệ phí trước bạ (Xe điện):</span>
              <span className="font-semibold text-emerald-700">0 VNĐ (Miễn 100%)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Phí đăng ký &amp; lưu hành ({selectedCity.name}):</span>
              <span className="font-semibold text-slate-950">{formatVND(selectedCity.plateFee)}</span>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-200 text-sm">
              <span className="font-semibold text-slate-950">Tổng giá lăn bánh dự kiến:</span>
              <span className="font-bold text-[#0066CC]">{onRoadLabel}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#FAFAFA] text-slate-900 rounded-3xl p-8 lg:p-10 shadow-sm border border-slate-200 space-y-7">
          <div>
            <label className="block text-xs uppercase tracking-wider text-slate-700 font-semibold mb-2.5">
              Chọn dòng xe điện dự toán
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {FLAGSHIP_SLUGS.map((slug) => {
                const ed = EDITORIAL_VEHICLES[slug];
                const active = selectedSlug === slug;
                return (
                  <button
                    key={slug}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedSlug(slug)}
                    className={`py-2.5 px-3 rounded-xl text-left text-xs border transition cursor-pointer ${
                      active
                        ? "bg-[#0066CC] text-white border-[#0066CC]"
                        : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
                    }`}
                  >
                    <div className="font-semibold truncate">{ed.displayName.replace("Lạc Việt ", "")}</div>
                    <div className="text-[10px] opacity-80">
                      {ed.passengerCapacity} chỗ • {ed.payloadKg} kg
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cost-city" className="block text-xs uppercase tracking-wider text-slate-700 font-semibold mb-2">
                Khu vực đăng ký biển số
              </label>
              <select
                id="cost-city"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#0066CC]"
              >
                {CITY_FEES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs uppercase tracking-wider text-slate-700 font-semibold mb-2">
                <span>Thời hạn vay</span>
                <span className="text-[#0066CC]">{years} năm ({years * 12} tháng)</span>
              </div>
              <input
                type="range"
                aria-label="Thời hạn vay (năm)"
                min={2}
                max={8}
                step={1}
                value={years}
                onChange={(e) => setYears(Number(e.target.value))}
                className="w-full accent-[#0066CC] cursor-pointer mt-2"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs uppercase tracking-wider text-slate-700 font-semibold mb-2">
              <span>Tỷ lệ trả trước</span>
              <span className="text-[#0066CC] font-bold">
                {prepaidPercent}% ({prepaidAmount !== null ? formatVND(prepaidAmount) : "—"})
              </span>
            </div>
            <input
              type="range"
              aria-label="Tỷ lệ trả trước (%)"
              min={20}
              max={70}
              step={10}
              value={prepaidPercent}
              onChange={(e) => setPrepaidPercent(Number(e.target.value))}
              className="w-full accent-[#0066CC] cursor-pointer"
            />
          </div>

          <div className="rounded-2xl bg-slate-950 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase tracking-[0.2em] text-[#C9C5BD] block">
                Ước tính trả góp mỗi tháng (~7.5%/năm)
              </span>
              <div className="font-display text-3xl font-semibold text-white mt-1">
                {paymentLabel ?? "Đang lấy số trả góp"}
                <span className="text-xs font-normal text-slate-400"> / tháng</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link
                href={`/on-road?model=${selectedSlug}`}
                className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition"
              >
                Chi tiết lăn bánh
              </Link>
              <Link
                href={`/configurator?model=${selectedSlug}`}
                className="px-5 py-2.5 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <span>Cấu hình &amp; Đặt cọc</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    {preview&&trim&&effectivePrice&&<details className="mx-auto mt-5 max-w-6xl rounded-2xl bg-white p-5 text-slate-900"><summary className="cursor-pointer font-bold">So tiền điện và xăng · {trim.name}</summary><TcoComparison enhanced quick model={selectedSlug} trimId={trim.id} evPriceVnd={effectivePrice}/></details>}
    </section>
  );
}
