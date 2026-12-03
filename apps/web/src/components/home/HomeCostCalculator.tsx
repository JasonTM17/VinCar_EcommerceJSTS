"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EDITORIAL_VEHICLES, FLAGSHIP_SLUGS } from "@/lib/car-assets";
import { apiFetch } from "@/lib/api";
import { installmentLabel } from "@/lib/storefront-ui";
import { formatVND } from "@/lib/formatters";

const BASE_PRICES: Record<string, number> = {
  "vf-7": 850_000_000,
  "vf-5-plus": 468_000_000,
  "vf-3": 240_000_000,
  "vf-6": 675_000_000,
  "vf-9": 1_566_000_000,
  "vf-cargo": 245_000_000,
};

const CITY_FEES = [
  { id: "HCM", name: "TP. Hồ Chí Minh", plateFee: 11_500_000 },
  { id: "HN", name: "Hà Nội", plateFee: 20_000_000 },
  { id: "HP", name: "Hải Phòng", plateFee: 1_000_000 },
  { id: "CT", name: "Cần Thơ", plateFee: 1_000_000 },
];

const formatVnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} ₫`;

export function HomeCostCalculator() {
  const [selectedSlug, setSelectedSlug] = useState("vf-7");
  const [cityId, setCityId] = useState("HCM");
  const [prepaidPercent, setPrepaidPercent] = useState(30);
  const [years, setYears] = useState(5);

  const selectedModel = EDITORIAL_VEHICLES[selectedSlug as keyof typeof EDITORIAL_VEHICLES] ?? EDITORIAL_VEHICLES["vf-7"];
  const effectivePrice = BASE_PRICES[selectedSlug] ?? 850_000_000;
  const selectedCity = CITY_FEES.find((c) => c.id === cityId) ?? CITY_FEES[0];

  const registrationTax = 0; // Miễn 100% lệ phí trước bạ cho xe điện
  const onRoadTotal = effectivePrice + selectedCity.plateFee + registrationTax;

  const prepaidAmount = Math.round((effectivePrice * prepaidPercent) / 100);
  const loanVnd = (BigInt(effectivePrice) * BigInt(100 - prepaidPercent)) / 100n;
  const [paymentLabel, setPaymentLabel] = useState<string | null>(null);

  useEffect(() => {
    if (loanVnd <= 0n) {
      setPaymentLabel(formatVND(0));
      return;
    }
    let cancelled = false;
    apiFetch<{ monthlyPaymentVnd: string }>("/finance/simulate", {
      method: "POST",
      body: JSON.stringify({
        principalVnd: loanVnd.toString(),
        annualRateBps: 750,
        termMonths: years * 12,
        method: "EQUAL_PAYMENT",
      }),
    })
      .then((result) => {
        if (!cancelled) setPaymentLabel(installmentLabel(result));
      })
      .catch(() => {
        if (!cancelled) setPaymentLabel("Chưa có số trả góp");
      });
    return () => {
      cancelled = true;
    };
  }, [loanVnd, years]);

  return (
    <section id="calculator" className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-t border-slate-200 scroll-mt-16">
      <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-5">
          <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
            Tài chính minh bạch
          </span>
          <h2 className="font-display text-4xl lg:text-5xl text-slate-950 font-medium mt-2 leading-tight">
            Dự toán lăn bánh &amp; Trả góp
          </h2>
          <p className="text-sm text-slate-600 font-light leading-relaxed mt-4">
            Tính toán tức thì tổng chi phí lăn bánh theo khu vực đăng ký biển số và phương án trả góp ưu đãi từ các ngân hàng đối tác.
          </p>

          <div className="mt-8 bg-[#F7F7F7] rounded-2xl p-6 border border-slate-200 space-y-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Mẫu xe đang chọn:</span>
              <span className="font-semibold text-slate-950">{selectedModel.displayName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Giá xe niêm yết (VAT):</span>
              <span className="font-semibold text-slate-950">{formatVnd(effectivePrice)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Lệ phí trước bạ (Xe điện):</span>
              <span className="font-semibold text-emerald-600">0 VNĐ (Miễn 100%)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Phí đăng ký &amp; lưu hành ({selectedCity.name}):</span>
              <span className="font-semibold text-slate-950">{formatVnd(selectedCity.plateFee)}</span>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-200 text-sm">
              <span className="font-semibold text-slate-950">Tổng giá lăn bánh dự kiến:</span>
              <span className="font-bold text-[#0066CC]">{formatVnd(onRoadTotal)}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#FAFAFA] text-slate-900 rounded-3xl p-8 lg:p-10 shadow-sm border border-slate-200 space-y-7">
          <div>
            <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2.5">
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
              <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">
                Khu vực đăng ký biển số
              </label>
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-[#0066CC]"
              >
                {CITY_FEES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">
                <span>Thời hạn vay</span>
                <span className="text-[#0066CC]">{years} năm ({years * 12} tháng)</span>
              </div>
              <input
                type="range"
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
            <div className="flex justify-between text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">
              <span>Tỷ lệ trả trước</span>
              <span className="text-[#0066CC] font-bold">
                {prepaidPercent}% ({formatVnd(prepaidAmount)})
              </span>
            </div>
            <input
              type="range"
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
    </section>
  );
}
