"use client";

import { useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import { BadgeCheck, Calculator, Loader2 } from "lucide-react";
import { apiFetch, type BatteryRentalBreakdown, type Vehicle } from "@/lib/api";
import { getDisplayColorName, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { detailTurntableImage } from "@/lib/storefront-ui";
import { formatVND } from "@/lib/formatters";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import {
  BatteryRentalPicker,
  isRentalPricedTrimName,
  type BatteryRentalSelection,
} from "@/components/vehicles/BatteryRentalPicker";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { ColorSwatch } from "@/components/vehicles/ColorSwatch";
import { FinancingCalculator } from "@/components/vehicles/FinancingCalculator";

type OnRoadFeeLine = { feeType: string; category: string; amountVnd: string };

type OnRoadResult = {
  configuration: { trimName: string; modelName: string; colorName: string | null; optionIds: string[] };
  fees: {
    registrationFeeVnd: string;
    plateFeeVnd: string;
    otherFeesVnd: string;
    totalFeeVnd?: string;
    ruleCount: number;
    lines?: OnRoadFeeLine[];
  };
  breakdown: {
    vehicleBeforeDiscountVnd: string;
    discountVnd: string;
    vehicleAfterDiscountVnd: string;
    registrationFeeVnd: string;
    plateFeeVnd: string;
    otherFeesVnd: string;
    onRoadTotalVnd: string;
    batteryRental?: BatteryRentalBreakdown;
  };
  disclaimer: string;
};

type ProvinceFee = {
  province: string;
  registrationFeeVnd: string;
  plateFeeVnd: string;
  otherFeesVnd: string;
  totalFeeVnd: string;
  ruleCount: number;
};

const FEE_TYPE_LABELS: Record<string, string> = {
  REGISTRATION: "Lệ phí trước bạ",
  PLATE: "Lệ phí cấp biển số",
  OTHER: "Phí bảo trì đường bộ, đăng kiểm & TNDS",
};

const PROVINCE_LABELS: Record<string, string> = {
  "Ho Chi Minh": "TP. Hồ Chí Minh",
  "Ha Noi": "Hà Nội",
  "Hai Phong": "Hải Phòng",
  "Can Tho": "Cần Thơ",
};

/** Parses server VND strings without ever going through a float. */
function toBigIntOrNull(value: unknown): bigint | null {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export default function OnRoad({
  searchParams,
}: {
  searchParams?: Promise<{ model?: string; trimId?: string; colorId?: string; price?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  // Linked from the finance page as /on-road?price=<integer VND string>.
  const priceParam = typeof sp?.price === "string" && /^\d+$/.test(sp.price) && sp.price !== "" ? sp.price : null;
  const modelParam = typeof sp?.model === "string" && sp.model.trim() !== "" ? sp.model.trim() : null;
  const trimIdParam = typeof sp?.trimId === "string" && sp.trimId.trim() !== "" ? sp.trimId.trim() : null;
  const colorIdParam = typeof sp?.colorId === "string" && sp.colorId.trim() !== "" ? sp.colorId.trim() : null;

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [trimId, setTrimId] = useState("");
  const [colorId, setColorId] = useState("");
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [province, setProvince] = useState("Ho Chi Minh");
  const [provinces, setProvinces] = useState<ProvinceFee[]>([]);
  const [batterySelection, setBatterySelection] = useState<BatteryRentalSelection>({ mode: "PURCHASE", planId: "" });
  const [result, setResult] = useState<OnRoadResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const simReqRef = useRef(0);

  useEffect(() => {
    apiFetch<ProvinceFee[]>("/on-road/provinces")
      .then((list) => {
        if (!Array.isArray(list)) return;
        setProvinces(list);
        setProvince((current) => {
          if (list.some((entry) => entry.province === current)) return current;
          return list.some((entry) => entry.province === "Ho Chi Minh") ? "Ho Chi Minh" : (list[0]?.province ?? current);
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then(async (data) => {
        const list = data.data.filter((v) => isShowroomVehicle(v.slug));
        setVehicles(list);
        const match = modelParam ? list.find((v) => v.slug === modelParam) : null;
        let initial = match || list.find((v) => v.slug === "lv-sport-gt") || list[0];
        let initTrimId = initial?.trims[0]?.id ?? "";
        if (match && trimIdParam) {
          const requestedTrim = initial?.trims.find((t) => t.id === trimIdParam);
          if (requestedTrim) initTrimId = requestedTrim.id;
        }
        // ?price= preselects the showroom vehicle/trim whose base price is closest to the given amount.
        if (!match && priceParam !== null) {
          const target = BigInt(priceParam);
          let best: { v: Vehicle; trimId: string; diff: bigint } | null = null;
          for (const v of list) {
            for (const t of v.trims) {
              let price: bigint;
              try {
                price = BigInt(t.basePriceVnd);
              } catch {
                continue;
              }
              const diff = price >= target ? price - target : target - price;
              if (best === null || diff < best.diff) best = { v, trimId: t.id, diff };
            }
          }
          if (best) {
            initial = best.v;
            initTrimId = best.trimId;
          }
        }
        if (initial) {
          setVehicle(initial);
          const initTrim = initial.trims.find((t) => t.id === initTrimId) ?? initial.trims[0];
          const requestedColor = colorIdParam
            ? initTrim?.colors.find((c) => c.id === colorIdParam)
            : null;
          const initColorId = requestedColor?.id ?? initTrim?.colors[0]?.id ?? "";
          const finalTrimId = initTrim?.id ?? "";
          setTrimId(finalTrimId);
          setColorId(initColorId);
          setOptionIds([]);
          if (finalTrimId) {
            const requestId = ++simReqRef.current;
            try {
              const sim = await apiFetch<OnRoadResult>("/on-road/simulate", {
                method: "POST",
                body: JSON.stringify({
                  trimId: finalTrimId,
                  colorId: initColorId || undefined,
                  optionIds: [],
                  province: "Ho Chi Minh",
                }),
              });
              if (requestId === simReqRef.current) setResult(sim);
            } catch {
              // user can trigger manual calculation
            }
          }
        }
      })
      .catch((e) => setError(apiErrorMessageVi(e)));
  }, [modelParam, trimIdParam, colorIdParam, priceParam]);

  const trim = vehicle?.trims.find((t) => t.id === trimId) ?? null;
  const activeColor = trim?.colors.find((c) => c.id === colorId) ?? trim?.colors[0] ?? null;
  const hasColors = Boolean(trim && trim.colors.length > 0);
  const hasOptions = Boolean(trim && trim.options.length > 0);
  const colorStep = 3;
  const optionStep = hasColors ? 4 : 3;
  const provinceStep = 2 + (hasColors ? 1 : 0) + (hasOptions ? 1 : 0) + 1;

  function cancelSimulation() {
    // Invalidate any in-flight response so stale inputs can never overwrite
    // the freshly cleared result.
    simReqRef.current += 1;
    setLoading(false);
    setError("");
    setResult(null);
  }

  function resetBatterySelection() {
    setBatterySelection({ mode: "PURCHASE", planId: "" });
  }

  function handleBatterySelectionChange(selection: BatteryRentalSelection) {
    setBatterySelection(selection);
    cancelSimulation();
  }

  function chooseVehicle(next: Vehicle) {
    setVehicle(next);
    setTrimId(next.trims[0]?.id ?? "");
    setColorId(next.trims[0]?.colors[0]?.id ?? "");
    setOptionIds([]);
    resetBatterySelection();
    cancelSimulation();
  }

  function toggleOption(id: string) {
    const clicked = trim?.options.find((o) => o.id === id);
    setOptionIds((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (clicked?.category === "INSURANCE") {
        const insuranceIds = new Set(
          (trim?.options ?? []).filter((o) => o.category === "INSURANCE").map((o) => o.id),
        );
        return [...current.filter((x) => !insuranceIds.has(x)), id];
      }
      return [...current, id];
    });
    cancelSimulation();
  }

  async function runSimulate(overrides?: { colorId?: string }) {
    if (!trim) return;
    const reqId = ++simReqRef.current;
    setLoading(true);
    setError("");
    const effectiveColorId = overrides?.colorId !== undefined ? overrides.colorId : colorId;
    try {
      const rentalActive =
        batterySelection.mode === "RENTAL" &&
        Boolean(batterySelection.planId) &&
        !isRentalPricedTrimName(trim.name);
      const data = await apiFetch<OnRoadResult>("/on-road/simulate", {
        method: "POST",
        body: JSON.stringify({
          trimId,
          colorId: effectiveColorId || undefined,
          optionIds,
          province,
          ...(rentalActive
            ? {
                batteryMode: "RENTAL",
                batteryRentalPlanId: batterySelection.planId,
              }
            : {}),
        }),
      });
      if (reqId !== simReqRef.current) return;
      setResult(data);
    } catch (e) {
      if (reqId !== simReqRef.current) return;
      setError(apiErrorMessageVi(e));
      setResult(null);
    } finally {
      if (reqId === simReqRef.current) setLoading(false);
    }
  }

  async function calculate() {
    await runSimulate();
  }

  const displayName = vehicle ? getDisplayVehicleName(vehicle.slug, vehicle.name) : "";
  const rentalBreakdown = result?.breakdown.batteryRental ?? null;
  const reducedVehicleVnd = toBigIntOrNull(result?.breakdown.vehicleBeforeDiscountVnd);
  const rentalDeductedVnd = toBigIntOrNull(rentalBreakdown?.deductedVnd);
  const vehicleBeforeBatteryDeductionVnd =
    reducedVehicleVnd !== null && rentalDeductedVnd !== null ? reducedVehicleVnd + rentalDeductedVnd : null;
  const selectedProvinceFee = provinces.find((entry) => entry.province === province) ?? null;
  const resultFeeLines = Array.isArray(result?.fees.lines) ? result.fees.lines : [];
  const registrationFeeIsZero = result !== null && toBigIntOrNull(result.breakdown.registrationFeeVnd) === 0n;

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          DỰ TOÁN CHI PHÍ TRỌN GÓI
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Ước Tính Chi Phí Lăn Bánh Lạc Việt EV
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Chi phí lăn bánh được tính từ bảng phí đang hiệu lực của từng địa phương — gồm lệ phí trước bạ, lệ phí cấp biển số
          và các khoản phí bắt buộc, kèm ưu đãi hiện hành.
        </p>
        {priceParam !== null && (
          <p className="mt-1 text-xs font-semibold text-[#0066CC]">
            Mức giá tham chiếu từ trang trả góp: {formatVND(priceParam)} — đã chọn mẫu xe &amp; phiên bản gần nhất.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4 shadow-sm">
            <div>
              <label htmlFor="on-road-vehicle" className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                1. Chọn dòng xe Lạc Việt EV
              </label>
              <select
                id="on-road-vehicle"
                value={vehicle?.id ?? ""}
                onChange={(e) => {
                  const found = vehicles.find((v) => v.id === e.target.value);
                  if (found) chooseVehicle(found);
                }}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              >
                {vehicles.length === 0 ? <option value="">Đang tải danh sách xe...</option> : null}
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {getDisplayVehicleName(v.slug, v.name)} ({v.category} • {v.seats} chỗ)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                2. Phiên bản xe
              </label>
              <div className="space-y-2">
                {vehicle?.trims.map((t) => (
                  <label
                    key={t.id}
                    className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      trimId === t.id ? "border-[#0066CC] bg-blue-50/50 shadow-sm" : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="trim"
                        checked={trimId === t.id}
                        onChange={() => {
                          setTrimId(t.id);
                          setColorId(t.colors[0]?.id ?? "");
                          setOptionIds([]);
                          resetBatterySelection();
                          cancelSimulation();
                        }}
                        className="text-[#0066CC] focus:ring-[#0066CC] accent-[#0066CC]"
                      />
                      <span className="text-xs font-bold text-slate-900">{t.name}</span>
                    </div>
                    <span className="text-xs font-extrabold text-[#0066CC]">{formatVND(t.basePriceVnd)}</span>
                  </label>
                ))}
              </div>
            </div>

            {trim && (
              <BatteryRentalPicker
                trimName={trim.name}
                trimRangeKm={trim.rangeKm}
                value={batterySelection}
                onSelectionChange={handleBatterySelectionChange}
              />
            )}

            {trim && trim.colors.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                  3. Màu sơn ngoại thất
                </label>
                <div className="flex flex-wrap gap-2">
                  {trim.colors.map((c) => (
                    <ColorSwatch
                      key={c.id}
                      variant="row"
                      hex={c.hex}
                      name={c.name}
                      surchargeVnd={c.surchargeVnd}
                      selected={colorId === c.id}
                      onSelect={() => {
                        setColorId(c.id);
                        if (result || loading) {
                          void runSimulate({ colorId: c.id });
                        } else {
                          // Cancel a silently in-flight initial simulation so it
                          // cannot paint a result for the previous color.
                          simReqRef.current += 1;
                          setError("");
                        }
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {trim && trim.options.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                  {optionStep}. Phụ kiện &amp; Tiện nghi tùy chọn
                </label>
                <div className="space-y-2">
                  {trim.options.map((o) => (
                    <label
                      key={o.id}
                      className="flex items-center justify-between rounded-2xl border border-slate-200 p-3 text-xs cursor-pointer hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={optionIds.includes(o.id)}
                          onChange={() => toggleOption(o.id)}
                          className="accent-[#0066CC]"
                        />
                        <span className="font-medium text-slate-800">{o.name}</span>
                      </span>
                      <span className="text-slate-500 font-semibold">+{formatVND(o.priceVnd)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="on-road-province" className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                {provinceStep}. Khu vực đăng ký lăn bánh
              </label>
              <select
                id="on-road-province"
                value={province}
                onChange={(e) => {
                  setProvince(e.target.value);
                  cancelSimulation();
                }}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs text-slate-800 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              >
                {(provinces.length > 0 ? provinces.map((entry) => entry.province) : ["Ho Chi Minh", "Ha Noi", "Hai Phong", "Can Tho"]).map(
                  (value) => (
                    <option key={value} value={value}>
                      {PROVINCE_LABELS[value] ?? value}
                    </option>
                  ),
                )}
              </select>
              {selectedProvinceFee && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 space-y-1">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>Bảng phí hiện hành ({selectedProvinceFee.ruleCount} khoản)</span>
                    <span>{formatVND(selectedProvinceFee.totalFeeVnd)}</span>
                  </div>
                  <div>
                    Trước bạ {formatVND(selectedProvinceFee.registrationFeeVnd)} · Biển số{" "}
                    {formatVND(selectedProvinceFee.plateFeeVnd)} · Phí khác {formatVND(selectedProvinceFee.otherFeesVnd)}
                  </div>
                  <div className="text-slate-500">Số liệu tham khảo theo quy tắc phí đang hiệu lực tại địa phương.</div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={calculate}
              disabled={loading || !trim}
              className="w-full rounded-full bg-slate-950 hover:bg-[#0066CC] py-3.5 text-white text-xs font-semibold shadow transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang tính toán...</span>
                </>
              ) : (
                <>
                  <Calculator className="w-4 h-4" />
                  <span>Tính chi phí lăn bánh ngay</span>
                </>
              )}
            </button>

            {error && <p role="alert" className="text-xs text-red-700 bg-red-50 p-3 rounded-xl border border-red-200">{error}</p>}
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6 sticky top-24">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              KẾT QUẢ DỰ TOÁN LĂN BÁNH
            </span>

            {result ? (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  {vehicle && (
                    <ColorStage
                      src={detailTurntableImage(vehicle, activeColor)}
                      alt={activeColor ? `${displayName} — ${getDisplayColorName(activeColor.name)}` : displayName}
                      hex={activeColor?.hex}
                      className="aspect-[16/9] w-full sm:w-52 shrink-0 rounded-2xl bg-white border border-slate-100 p-2 overflow-hidden"
                      imageClassName="h-full w-full object-contain"
                    />
                  )}
                  <div>
                    <h2 className="font-display text-2xl font-medium text-slate-950">
                      {displayName || result.configuration.modelName} — {result.configuration.trimName}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Đăng ký tại: <strong>{PROVINCE_LABELS[province] ?? province}</strong> • Màu:{" "}
                      {activeColor
                        ? getDisplayColorName(activeColor.name)
                        : result.configuration.colorName
                          ? getDisplayColorName(result.configuration.colorName)
                          : "Tiêu chuẩn"}
                    </p>
                  </div>
                </div>

                <div className="p-6 rounded-2xl bg-[#0B0B0C] text-[#F5F3EE]">
                  <span className="text-[10px] text-[#C9C5BD] font-semibold uppercase tracking-[0.2em] block">
                    TỔNG CHI PHÍ LĂN BÁNH DỰ KIẾN:
                  </span>
                  <div className="font-display text-4xl font-medium mt-1 text-white">
                    {formatVND(result.breakdown.onRoadTotalVnd)}
                  </div>
                  <span className="text-xs text-[#C9C5BD]/80 mt-1 block">
                    {rentalBreakdown
                      ? "Đã bao gồm lệ phí bắt buộc; chưa gồm phí thuê pin hàng tháng"
                      : "Đã bao gồm toàn bộ lệ phí bắt buộc theo quy định hiện hành"}
                  </span>
                </div>

                <div className="border border-slate-200 rounded-2xl p-4 divide-y divide-slate-100 text-xs">
                  {rentalBreakdown ? (
                    <>
                      {vehicleBeforeBatteryDeductionVnd !== null && (
                        <div className="flex justify-between py-2.5">
                          <span className="text-slate-600">Giá xe trước khi trừ pin:</span>
                          <strong className="text-slate-800">{formatVND(vehicleBeforeBatteryDeductionVnd)}</strong>
                        </div>
                      )}
                      <div className="flex justify-between py-2.5 text-[#0066CC] font-semibold">
                        <span>Trừ giá pin (thuê pin):</span>
                        <span>-{formatVND(rentalBreakdown.deductedVnd)}</span>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <span className="text-slate-600">Giá xe sau khi trừ pin:</span>
                        <strong className="text-slate-800">{formatVND(result.breakdown.vehicleBeforeDiscountVnd)}</strong>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between py-2.5">
                      <span className="text-slate-600">Giá xe niêm yết:</span>
                      <strong className="text-slate-800">{formatVND(result.breakdown.vehicleBeforeDiscountVnd)}</strong>
                    </div>
                  )}

                  {result.breakdown.discountVnd !== "0" && (
                    <div className="flex justify-between py-2.5 text-emerald-700 font-semibold">
                      <span>Ưu đãi áp dụng:</span>
                      <span>-{formatVND(result.breakdown.discountVnd)}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600 flex items-center gap-1.5">
                      <span>Lệ phí trước bạ:</span>
                      {registrationFeeIsZero && <BadgeCheck className="w-4 h-4 text-emerald-700" />}
                    </span>
                    <strong className={registrationFeeIsZero ? "text-emerald-700" : "text-slate-800"}>
                      {formatVND(result.breakdown.registrationFeeVnd)}
                      {registrationFeeIsZero ? " (Miễn theo quy định)" : ""}
                    </strong>
                  </div>

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600">Lệ phí cấp biển số:</span>
                    <strong className="text-slate-800">{formatVND(result.breakdown.plateFeeVnd)}</strong>
                  </div>

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600">Phí bảo trì đường bộ, đăng kiểm &amp; TNDS:</span>
                    <strong className="text-slate-800">{formatVND(result.breakdown.otherFeesVnd)}</strong>
                  </div>
                  {resultFeeLines.length > 0 && (
                    <div className="py-2.5 text-[11px] text-slate-500">
                      <div className="flex justify-between font-medium text-slate-600">
                        <span>Tổng phí theo {result.fees.ruleCount} quy tắc hiệu lực:</span>
                        <span>{formatVND(result.fees.totalFeeVnd ?? result.breakdown.registrationFeeVnd)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        {resultFeeLines.map((line, index) => (
                          <span key={`${line.feeType}-${line.category}-${index}`}>
                            {FEE_TYPE_LABELS[line.feeType] ?? line.feeType}: {formatVND(line.amountVnd)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 italic">{result.disclaimer}</p>

                {rentalBreakdown && (
                  <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 text-xs leading-relaxed text-slate-700">
                    <strong className="font-semibold text-slate-950">
                      Phí thuê pin: {formatVND(rentalBreakdown.monthlyFeeVnd)}/tháng
                    </strong>{" "}
                    — thanh toán hàng tháng, không tính trong giá xe
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <Link
                    href={`/configurator?model=${encodeURIComponent(vehicle?.slug ?? "")}&trimId=${encodeURIComponent(trimId)}${colorId ? `&color=${encodeURIComponent(colorId)}` : ""}`}
                    className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3 rounded-full text-center shadow transition-all"
                  >
                    Đặt cọc giữ chỗ
                  </Link>

                  <a
                    href="#tra-gop"
                    className="border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold py-3 rounded-full text-center transition-all"
                  >
                    Tính tiền vay trả góp
                  </a>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center text-slate-500 space-y-3">
                <Calculator className="w-12 h-12 mx-auto text-slate-300" />
                <p className="text-xs text-slate-500">
                  Vui lòng chọn phiên bản và bấm <strong>&ldquo;Tính chi phí lăn bánh ngay&rdquo;</strong> để xem chi tiết.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {result ? (
        <FinancingCalculator
          id="tra-gop"
          priceVnd={result.breakdown.onRoadTotalVnd}
          title="Trả góp theo giá lăn bánh"
          className="mt-10 scroll-mt-24"
        />
      ) : null}
    </main>
  );
}
