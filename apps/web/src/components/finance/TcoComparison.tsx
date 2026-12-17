"use client";

import { useMemo, useState } from "react";
import { Car, Fuel, Zap, TrendingDown, Calculator } from "lucide-react";
import { formatVND } from "@/lib/formatters";

type TcoInputs = {
  evPriceVnd: bigint;
  gasPriceVnd: bigint;
  annualKm: number;
  years: number;
  electricityVndPerKwh: number;
  evKwhPer100Km: number;
  gasolineVndPerLiter: number;
  gasLitersPer100Km: number;
  evMaintenanceVndPerYear: bigint;
  gasMaintenanceVndPerYear: bigint;
  evInsuranceRateBps: number;
  gasInsuranceRateBps: number;
  evResaleRateBps: number;
  gasResaleRateBps: number;
  financingInterestVnd: bigint;
};

const DEFAULTS: TcoInputs = {
  evPriceVnd: 548_000_000n,
  gasPriceVnd: 620_000_000n,
  annualKm: 20_000,
  years: 5,
  electricityVndPerKwh: 3_000,
  evKwhPer100Km: 15,
  gasolineVndPerLiter: 25_000,
  gasLitersPer100Km: 7,
  evMaintenanceVndPerYear: 2_000_000n,
  gasMaintenanceVndPerYear: 5_000_000n,
  evInsuranceRateBps: 150,
  gasInsuranceRateBps: 150,
  evResaleRateBps: 5_000,
  gasResaleRateBps: 4_000,
  financingInterestVnd: 0n,
};

function computeTco(inputs: TcoInputs) {
  const totalKm = BigInt(inputs.annualKm * inputs.years);

  // Energy costs
  const evEnergyVnd =
    (totalKm * BigInt(inputs.evKwhPer100Km) * BigInt(inputs.electricityVndPerKwh)) / 100n;
  const gasEnergyVnd =
    (totalKm * BigInt(inputs.gasLitersPer100Km) * BigInt(inputs.gasolineVndPerLiter)) / 100n;

  // Maintenance
  const evMaintenanceVnd = inputs.evMaintenanceVndPerYear * BigInt(inputs.years);
  const gasMaintenanceVnd = inputs.gasMaintenanceVndPerYear * BigInt(inputs.years);

  // Insurance (rate in bps of vehicle price per year)
  const evInsuranceVnd =
    (inputs.evPriceVnd * BigInt(inputs.evInsuranceRateBps) * BigInt(inputs.years)) / 10_000n;
  const gasInsuranceVnd =
    (inputs.gasPriceVnd * BigInt(inputs.gasInsuranceRateBps) * BigInt(inputs.years)) / 10_000n;

  // Resale value (rate in bps of original price)
  const evResaleVnd = (inputs.evPriceVnd * BigInt(inputs.evResaleRateBps)) / 10_000n;
  const gasResaleVnd = (inputs.gasPriceVnd * BigInt(inputs.gasResaleRateBps)) / 10_000n;

  // Total cost of ownership = price + financing + energy + maintenance + insurance - resale
  const evTco =
    inputs.evPriceVnd +
    inputs.financingInterestVnd +
    evEnergyVnd +
    evMaintenanceVnd +
    evInsuranceVnd -
    evResaleVnd;
  const gasTco =
    inputs.gasPriceVnd +
    inputs.financingInterestVnd +
    gasEnergyVnd +
    gasMaintenanceVnd +
    gasInsuranceVnd -
    gasResaleVnd;

  return {
    ev: {
      priceVnd: inputs.evPriceVnd,
      energyVnd: evEnergyVnd,
      maintenanceVnd: evMaintenanceVnd,
      insuranceVnd: evInsuranceVnd,
      resaleVnd: evResaleVnd,
      financingVnd: inputs.financingInterestVnd,
      tcoVnd: evTco,
    },
    gas: {
      priceVnd: inputs.gasPriceVnd,
      energyVnd: gasEnergyVnd,
      maintenanceVnd: gasMaintenanceVnd,
      insuranceVnd: gasInsuranceVnd,
      resaleVnd: gasResaleVnd,
      financingVnd: inputs.financingInterestVnd,
      tcoVnd: gasTco,
    },
    savingsVnd: gasTco - evTco,
    totalKm,
  };
}

export function TcoComparison({
  evPriceVnd,
  financingInterestVnd,
  className = "",
}: {
  evPriceVnd: bigint;
  financingInterestVnd?: bigint;
  className?: string;
}) {
  const [annualKm, setAnnualKm] = useState(DEFAULTS.annualKm);
  const [years, setYears] = useState(DEFAULTS.years);
  const [gasPriceVnd, setGasPriceVnd] = useState(DEFAULTS.gasPriceVnd);

  const inputs: TcoInputs = useMemo(
    () => ({
      ...DEFAULTS,
      evPriceVnd,
      gasPriceVnd,
      annualKm,
      years,
      financingInterestVnd: financingInterestVnd ?? 0n,
    }),
    [evPriceVnd, gasPriceVnd, annualKm, years, financingInterestVnd],
  );

  const result = useMemo(() => computeTco(inputs), [inputs]);
  const savingsPositive = result.savingsVnd >= 0n;

  // Cost per km
  const evCostPerKm = result.totalKm > 0n ? result.ev.tcoVnd / result.totalKm : 0n;
  const gasCostPerKm = result.totalKm > 0n ? result.gas.tcoVnd / result.totalKm : 0n;

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`}>
      <div className="flex items-center gap-3 mb-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50">
          <TrendingDown className="h-5 w-5 text-emerald-600" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-950">Tổng chi phí sở hữu (TCO) — Xe điện vs Xe xăng</h3>
          <p className="text-xs text-slate-500">So sánh chi phí thực tế sau {years} năm sử dụng</p>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Km mỗi năm
          </label>
          <input
            type="range"
            min={10_000}
            max={40_000}
            step={5_000}
            value={annualKm}
            onChange={(e) => setAnnualKm(Number(e.target.value))}
            className="w-full accent-emerald-600"
          />
          <span className="text-xs font-semibold text-slate-700">{annualKm.toLocaleString("vi-VN")} km/năm</span>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Thời gian sở hữu
          </label>
          <div className="flex gap-1.5">
            {[3, 5, 7, 10].map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYears(y)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition ${
                  years === y
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-emerald-400"
                }`}
              >
                {y} năm
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Giá xe xăng tương đương
          </label>
          <input
            type="number"
            step={10_000_000}
            value={Number(gasPriceVnd)}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isSafeInteger(v) && v > 0) setGasPriceVnd(BigInt(v));
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Comparison table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="py-3 px-4 text-slate-500 font-semibold">Hạng mục</th>
              <th className="py-3 px-4 text-emerald-700 font-bold">
                <span className="flex items-center gap-1.5"><Zap className="h-3.5 w-3.5" /> Xe điện</span>
              </th>
              <th className="py-3 px-4 text-orange-700 font-bold">
                <span className="flex items-center gap-1.5"><Fuel className="h-3.5 w-3.5" /> Xe xăng</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-2.5 px-4 text-slate-600">Giá mua xe</td>
              <td className="py-2.5 px-4 font-semibold text-slate-800">{formatVND(result.ev.priceVnd.toString())}</td>
              <td className="py-2.5 px-4 font-semibold text-slate-800">{formatVND(result.gas.priceVnd.toString())}</td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 text-slate-600">Lãi vay (nếu có)</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.financingVnd.toString())}</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.financingVnd.toString())}</td>
            </tr>
            <tr className="bg-emerald-50/40">
              <td className="py-2.5 px-4 text-slate-600 font-medium">Nhiên liệu / Điện ({result.totalKm.toLocaleString("vi-VN")} km)</td>
              <td className="py-2.5 px-4 font-bold text-emerald-700">{formatVND(result.ev.energyVnd.toString())}</td>
              <td className="py-2.5 px-4 font-bold text-orange-700">{formatVND(result.gas.energyVnd.toString())}</td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 text-slate-600">Bảo dưỡng định kỳ</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.maintenanceVnd.toString())}</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.maintenanceVnd.toString())}</td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 text-slate-600">Bảo hiểm thân vỏ</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.insuranceVnd.toString())}</td>
              <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.insuranceVnd.toString())}</td>
            </tr>
            <tr>
              <td className="py-2.5 px-4 text-slate-600">Giá trị bán lại (sau {years} năm)</td>
              <td className="py-2.5 px-4 text-emerald-600">−{formatVND(result.ev.resaleVnd.toString())}</td>
              <td className="py-2.5 px-4 text-orange-600">−{formatVND(result.gas.resaleVnd.toString())}</td>
            </tr>
            <tr className="bg-slate-950 text-white">
              <td className="py-3 px-4 font-bold">TỔNG CHI PHÍ SỞ HỮU</td>
              <td className="py-3 px-4 font-extrabold text-emerald-400">{formatVND(result.ev.tcoVnd.toString())}</td>
              <td className="py-3 px-4 font-extrabold text-orange-400">{formatVND(result.gas.tcoVnd.toString())}</td>
            </tr>
            <tr className="bg-slate-50">
              <td className="py-2.5 px-4 text-slate-600">Chi phí mỗi km</td>
              <td className="py-2.5 px-4 font-bold text-emerald-700">{formatVND(evCostPerKm.toString())} ₫/km</td>
              <td className="py-2.5 px-4 font-bold text-orange-700">{formatVND(gasCostPerKm.toString())} ₫/km</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Savings highlight */}
      <div
        className={`mt-4 p-4 rounded-xl flex items-center gap-4 ${
          savingsPositive ? "bg-emerald-50 border border-emerald-200" : "bg-orange-50 border border-orange-200"
        }`}
      >
        <Car className={`h-8 w-8 shrink-0 ${savingsPositive ? "text-emerald-600" : "text-orange-600"}`} />
        <div>
          <p className={`text-sm font-bold ${savingsPositive ? "text-emerald-800" : "text-orange-800"}`}>
            {savingsPositive
              ? `Tiết kiệm ${formatVND(result.savingsVnd.toString())} sau ${years} năm khi chọn xe điện`
              : `Xe xăng rẻ hơn ${formatVND((-result.savingsVnd).toString())} trong kịch bản này`}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Giả định: điện {DEFAULTS.electricityVndPerKwh.toLocaleString("vi-VN")} ₫/kWh, xăng {DEFAULTS.gasolineVndPerLiter.toLocaleString("vi-VN")} ₫/lít, xe điện tiêu thụ {DEFAULTS.evKwhPer100Km} kWh/100km, xe xăng {DEFAULTS.gasLitersPer100Km} lít/100km.
          </p>
        </div>
      </div>
    </div>
  );
}
