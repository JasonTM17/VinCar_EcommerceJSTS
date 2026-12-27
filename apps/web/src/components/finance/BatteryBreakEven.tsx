"use client";

import { useEffect, useMemo, useState } from "react";
import { Battery, BatteryCharging, Scale } from "lucide-react";
import { apiFetch, type BatteryRentalPlan } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND } from "@/lib/formatters";
import { calculateBatteryBreakEven, formatTenthsVi } from "@/lib/finance-analysis";
import { normalizeBatteryRentalPlans } from "@/components/vehicles/BatteryRentalPicker";

function rangeLabel(plan: BatteryRentalPlan): string {
  if (plan.minRangeKm === null && plan.maxRangeKm === null) return "Phạm vi linh hoạt";
  if (plan.minRangeKm === null) return `đến ${plan.maxRangeKm} km`;
  if (plan.maxRangeKm === null) return `từ ${plan.minRangeKm} km`;
  return `${plan.minRangeKm}–${plan.maxRangeKm} km`;
}

export function BatteryBreakEven({ className = "" }: { className?: string }) {
  const [plans, setPlans] = useState<BatteryRentalPlan[] | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [years, setYears] = useState(5);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setPlans(null);
    setError("");
    apiFetch<unknown>("/battery-rental/plans", { signal: controller.signal, timeoutMs: 8000 })
      .then((payload) => {
        if (controller.signal.aborted) return;
        // A meaningful rent-vs-buy comparison needs both a positive fee and a positive purchase value.
        const activePlans = normalizeBatteryRentalPlans(payload).filter(
          (item) => BigInt(item.monthlyFeeVnd) > 0n && BigInt(item.batteryValueVnd) > 0n,
        );
        setPlans(activePlans);
        setSelectedPlanId((current) =>
          activePlans.some((plan) => plan.id === current) ? current : (activePlans[0]?.id ?? ""),
        );
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setPlans([]);
        setError(apiErrorMessageVi(reason));
      });
    return () => controller.abort();
  }, [reloadToken]);

  const plan = useMemo(
    () => plans?.find((item) => item.id === selectedPlanId) ?? plans?.[0] ?? null,
    [plans, selectedPlanId],
  );
  const months = years * 12;
  const result = useMemo(
    () =>
      plan
        ? calculateBatteryBreakEven({
            monthlyFeeVnd: BigInt(plan.monthlyFeeVnd),
            batteryValueVnd: BigInt(plan.batteryValueVnd),
            months,
          })
        : null,
    [plan, months],
  );

  if (plans === null) {
    return (
      <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`} aria-live="polite">
        <div className="h-5 w-56 animate-pulse rounded bg-slate-200" />
        <p className="mt-3 text-sm text-slate-500">Đang tải các gói thuê pin hiện hành...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`rounded-2xl border border-red-200 bg-red-50 p-6 sm:p-8 ${className}`} role="alert">
        <h3 className="text-lg font-bold text-red-900">Không tải được dữ liệu gói pin</h3>
        <p className="mt-2 text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => setReloadToken((value) => value + 1)}
          className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-700"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!plan || !result) {
    return (
      <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`}>
        <h3 className="text-lg font-bold text-slate-950">Thuê pin hay Mua đứt pin?</h3>
        <p className="mt-2 text-sm text-slate-500">Chưa có gói thuê pin đang hoạt động để so sánh.</p>
      </div>
    );
  }

  const breakEvenMonths = result.breakEvenMonths;
  // breakEvenMonths is a ceiling, not necessarily an exact-equality month.
  // Derive guidance from the actual money comparison so the two messages cannot contradict.
  const timingMessage =
    result.comparison === "EQUAL"
      ? "Đây là thời điểm hai phương án có cùng chi phí."
      : result.comparison === "PURCHASE"
        ? "Bạn đang ở sau điểm hòa vốn, nên mua đứt pin kinh tế hơn."
        : "Bạn đang ở trước điểm hòa vốn, nên thuê pin kinh tế hơn.";
  const verdict =
    result.comparison === "PURCHASE"
      ? `Với ${years} năm sử dụng, MUA ĐỨT PIN tiết kiệm ${formatVND(result.differenceVnd)} so với thuê pin.`
      : result.comparison === "RENTAL"
        ? `Với ${years} năm sử dụng, THUÊ PIN tiết kiệm ${formatVND(result.differenceVnd)} so với mua đứt.`
        : `Với ${years} năm sử dụng, hai phương án có cùng chi phí.`;
  const verdictStyle =
    result.comparison === "PURCHASE"
      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
      : result.comparison === "RENTAL"
        ? "bg-blue-50 border-blue-200 text-blue-800"
        : "bg-slate-50 border-slate-200 text-slate-800";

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

      {/* Live ACTIVE plans from the API, never a second hardcoded price list. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-6" role="group" aria-label="Chọn gói thuê pin">
        {plans?.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selectedPlanId === item.id}
            onClick={() => setSelectedPlanId(item.id)}
            className={`py-3 px-2 rounded-xl text-center border transition ${
              selectedPlanId === item.id
                ? "bg-[#003F87] text-white border-[#003F87]"
                : "bg-white text-slate-700 border-slate-200 hover:border-blue-400"
            }`}
          >
            <div className="text-xs font-bold">{item.name}</div>
            <div className={`text-[10px] mt-0.5 ${selectedPlanId === item.id ? "text-blue-200" : "text-slate-500"}`}>
              {rangeLabel(item)}
            </div>
            <div className={`text-[10px] mt-1 font-semibold ${selectedPlanId === item.id ? "text-white" : "text-slate-600"}`}>
              {formatVND(item.monthlyFeeVnd)}/tháng
            </div>
          </button>
        ))}
      </div>

      {/* Years slider */}
      <div className="mb-6">
        <div className="flex justify-between items-center mb-2">
          <label htmlFor="battery-break-even-years" className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thời gian dự kiến sở hữu xe
          </label>
          <span className="text-xs font-bold text-[#003F87]">{years} năm ({months} tháng)</span>
        </div>
        <input
          id="battery-break-even-years"
          type="range"
          min={1}
          max={10}
          step={1}
          value={years}
          onChange={(e) => setYears(Number(e.target.value))}
          className="w-full accent-[#003F87]"
        />
        <div className="flex justify-between text-[10px] text-slate-500 mt-1">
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
          <div className="text-2xl font-extrabold text-blue-900">{formatVND(result.totalRentalVnd)}</div>
          <p className="text-[11px] text-blue-600 mt-1">
            {formatVND(plan.monthlyFeeVnd)} × {months} tháng
          </p>
          <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
            <li>• Giảm ngay {formatVND(plan.batteryValueVnd)} giá xe</li>
            <li>• Pin suy giảm vượt ngưỡng được thay miễn phí</li>
            <li>• Không lo chi phí thay pin lớn</li>
          </ul>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="flex items-center gap-2 mb-2">
            <Battery className="h-4 w-4 text-emerald-700" />
            <span className="text-xs font-bold text-emerald-800">Mua đứt pin</span>
          </div>
          <div className="text-2xl font-extrabold text-emerald-900">{formatVND(plan.batteryValueVnd)}</div>
          <p className="text-[11px] text-emerald-700 mt-1">Trả một lần khi mua xe</p>
          <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
            <li>• Sở hữu trọn vẹn, không phí định kỳ</li>
            <li>• Pin vẫn bảo hành 10 năm / 200.000 km</li>
            <li>• Tổng chi phí cố định từ đầu</li>
          </ul>
        </div>
      </div>

      {/* Break-even verdict */}
      <div className={`p-4 rounded-xl border ${verdictStyle}`}>
        <p className="text-sm font-bold">{verdict}</p>
        <p className="text-xs mt-1 opacity-80">
          Điểm hòa vốn: khoảng <strong>{formatTenthsVi(result.breakEvenYearsTenths)} năm</strong> ({breakEvenMonths.toString()} tháng). {timingMessage}
        </p>
      </div>

      <p className="text-[11px] text-slate-500 mt-4 italic">
        Dữ liệu lấy trực tiếp từ các gói thuê pin đang áp dụng; phí thuê pin không nằm trong tổng chi phí lăn bánh một lần. Kết quả chỉ mang tính tham khảo.
      </p>
    </div>
  );
}
