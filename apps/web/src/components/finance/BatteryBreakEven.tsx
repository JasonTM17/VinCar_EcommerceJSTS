"use client";

import { useMemo, useState } from "react";
import { Battery, BatteryCharging, Scale } from "lucide-react";
import { formatVND } from "@/lib/formatters";

type BatteryPlan = {
  code: string;
  name: string;
  monthlyFeeVnd: bigint;
  batteryValueVnd: bigint;
  rangeLabel: string;
};

// Mirrors the seeded BatteryRentalPlan rows (apps/api/prisma/seed.ts §5b).
// These are demo business figures, not committed commercial pricing.
const BATTERY_PLANS: BatteryPlan[] = [
  {
    code: "THUEPIN-TIEU-CHUAN",
    name: "Tiêu chuẩn",
    monthlyFeeVnd: 1_900_000n,
    batteryValueVnd: 120_000_000n,
    rangeLabel: "đến 350 km",
  },
  {
    code: "THUEPIN-MO-RONG",
    name: "Mở rộng",
    monthlyFeeVnd: 2_900_000n,
    batteryValueVnd: 180_000_000n,
    rangeLabel: "351–500 km",
  },
  {
    code: "THUEPIN-CAO-CAP",
    name: "Cao cấp",
    monthlyFeeVnd: 3_900_000n,
    batteryValueVnd: 240_000_000n,
    rangeLabel: "trên 500 km",
  },
];

export function BatteryBreakEven({ className = "" }: { className?: string }) {
  const [selectedCode, setSelectedCode] = useState(BATTERY_PLANS[0].code);
  const [years, setYears] = useState(5);

  const plan = useMemo(
    () => BATTERY_PLANS.find((p) => p.code === selectedCode) ?? BATTERY_PLANS[0],
    [selectedCode],
  );

  const months = years * 12;
  const totalRentalVnd = plan.monthlyFeeVnd * BigInt(months);
  const breakEvenMonths = Number(
    (plan.batteryValueVnd * 100n) / plan.monthlyFeeVnd / 100n,
  );
  const breakEvenYears = (Number(plan.batteryValueVnd) / Number(plan.monthlyFeeVnd) / 12).toFixed(1);
  const purchaseCheaper = totalRentalVnd > plan.batteryValueVnd;
  const differenceVnd =
    totalRentalVnd > plan.batteryValueVnd
      ? totalRentalVnd - plan.batteryValueVnd
      : plan.batteryValueVnd - totalRentalVnd;

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`}>
      <div className="flex items-center gap-3 mb-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50">
          <Scale className="h-5 w-5 text-blue-600" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-950">Thuê pin hay Mua đứt pin?</h3>
          <p className="text-xs text-slate-500">Phân tích điểm hòa vốn giữa hai phương án sở hữu pin</p>
        </div>
      </div>

      {/* Plan selector */}
      <div className="grid grid-cols-3 gap-2 mb-6">
        {BATTERY_PLANS.map((p) => (
          <button
            key={p.code}
            type="button"
            onClick={() => setSelectedCode(p.code)}
            className={`py-3 px-2 rounded-xl text-center border transition ${
              selectedCode === p.code
                ? "bg-[#003F87] text-white border-[#003F87]"
                : "bg-white text-slate-700 border-slate-200 hover:border-blue-400"
            }`}
          >
            <div className="text-xs font-bold">{p.name}</div>
            <div className={`text-[10px] mt-0.5 ${selectedCode === p.code ? "text-blue-200" : "text-slate-400"}`}>
              {p.rangeLabel}
            </div>
            <div className={`text-[10px] mt-1 font-semibold ${selectedCode === p.code ? "text-white" : "text-slate-600"}`}>
              {formatVND(p.monthlyFeeVnd.toString())}/tháng
            </div>
          </button>
        ))}
      </div>

      {/* Years slider */}
      <div className="mb-6">
        <div className="flex justify-between items-center mb-2">
          <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thời gian dự kiến sở hữu xe
          </label>
          <span className="text-xs font-bold text-[#003F87]">{years} năm ({months} tháng)</span>
        </div>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={years}
          onChange={(e) => setYears(Number(e.target.value))}
          className="w-full accent-[#003F87]"
        />
        <div className="flex justify-between text-[10px] text-slate-400 mt-1">
          <span>1 năm</span>
          <span>5 năm</span>
          <span>10 năm</span>
        </div>
      </div>

      {/* Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
          <div className="flex items-center gap-2 mb-2">
            <BatteryCharging className="h-4 w-4 text-blue-600" />
            <span className="text-xs font-bold text-blue-800">Thuê pin</span>
          </div>
          <div className="text-2xl font-extrabold text-blue-900">{formatVND(totalRentalVnd.toString())}</div>
          <p className="text-[11px] text-blue-600 mt-1">
            {formatVND(plan.monthlyFeeVnd.toString())} × {months} tháng
          </p>
          <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
            <li>• Giảm ngay {formatVND(plan.batteryValueVnd.toString())} giá xe</li>
            <li>• Pin suy giảm vượt ngưỡng được thay miễn phí</li>
            <li>• Không lo chi phí thay pin lớn</li>
          </ul>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="flex items-center gap-2 mb-2">
            <Battery className="h-4 w-4 text-emerald-600" />
            <span className="text-xs font-bold text-emerald-800">Mua đứt pin</span>
          </div>
          <div className="text-2xl font-extrabold text-emerald-900">{formatVND(plan.batteryValueVnd.toString())}</div>
          <p className="text-[11px] text-emerald-600 mt-1">Trả một lần khi mua xe</p>
          <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
            <li>• Sở hữu trọn vẹn, không phí định kỳ</li>
            <li>• Pin vẫn bảo hành 10 năm / 200.000 km</li>
            <li>• Tổng chi phí cố định từ đầu</li>
          </ul>
        </div>
      </div>

      {/* Break-even verdict */}
      <div
        className={`p-4 rounded-xl border ${
          purchaseCheaper
            ? "bg-emerald-50 border-emerald-200"
            : "bg-blue-50 border-blue-200"
        }`}
      >
        <p className={`text-sm font-bold ${purchaseCheaper ? "text-emerald-800" : "text-blue-800"}`}>
          {purchaseCheaper
            ? `Với ${years} năm sử dụng, MUA ĐỨT PIN tiết kiệm ${formatVND(differenceVnd.toString())} so với thuê pin.`
            : `Với ${years} năm sử dụng, THUÊ PIN tiết kiệm ${formatVND(differenceVnd.toString())} so với mua đứt.`}
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Điểm hòa vốn: khoảng <strong>{breakEvenYears} năm</strong> ({breakEvenMonths} tháng).
          {years * 12 < breakEvenMonths
            ? " Nếu bạn đổi xe trước thời điểm này, thuê pin kinh tế hơn."
            : " Nếu bạn giữ xe lâu hơn thời điểm này, mua đứt pin kinh tế hơn."}
        </p>
      </div>

      <p className="text-[11px] text-slate-400 mt-4 italic">
        Số liệu minh họa theo gói thuê pin hiện hành; phí thuê pin không nằm trong tổng chi phí lăn bánh một lần.
      </p>
    </div>
  );
}
