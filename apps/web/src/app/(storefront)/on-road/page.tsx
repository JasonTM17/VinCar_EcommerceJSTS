"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { BadgeCheck, Calculator, Loader2 } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { getCarImage, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";
import { apiErrorMessageVi } from "@/lib/api-error-vi";

type OnRoadResult = {
  configuration: { trimName: string; modelName: string; colorName: string | null; optionIds: string[] };
  fees: { registrationFeeVnd: string; plateFeeVnd: string; otherFeesVnd: string; ruleCount: number };
  breakdown: {
    vehicleBeforeDiscountVnd: string;
    discountVnd: string;
    vehicleAfterDiscountVnd: string;
    registrationFeeVnd: string;
    plateFeeVnd: string;
    otherFeesVnd: string;
    onRoadTotalVnd: string;
  };
  disclaimer: string;
};

const PROVINCE_LABELS: Record<string, string> = {
  "Ho Chi Minh": "TP. Hồ Chí Minh",
  "Ha Noi": "Hà Nội",
  "Hai Phong": "Hải Phòng",
  "Can Tho": "Cần Thơ",
};

export default function OnRoad({
  searchParams,
}: {
  searchParams?: Promise<{ model?: string; price?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  // Linked from the finance page as /on-road?price=<integer VND string>.
  const priceParam = typeof sp?.price === "string" && /^\d+$/.test(sp.price) && sp.price !== "" ? sp.price : null;

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [trimId, setTrimId] = useState("");
  const [colorId, setColorId] = useState("");
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [province, setProvince] = useState("Ho Chi Minh");
  const [result, setResult] = useState<OnRoadResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then(async (data) => {
        const list = data.data.filter((v) => isShowroomVehicle(v.slug));
        setVehicles(list);
        const match = sp?.model ? list.find((v) => v.slug === sp.model) : null;
        let initial = match || list.find((v) => v.slug === "vf-7") || list[0];
        let initTrimId = initial?.trims[0]?.id ?? "";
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
          const initColorId = initTrim?.colors[0]?.id ?? "";
          const finalTrimId = initTrim?.id ?? "";
          setTrimId(finalTrimId);
          setColorId(initColorId);
          setOptionIds([]);
          if (finalTrimId) {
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
              setResult(sim);
            } catch {
              // user can trigger manual calculation
            }
          }
        }
      })
      .catch((e) => setError(apiErrorMessageVi(e)));
  }, [sp?.model, priceParam]);

  const trim = vehicle?.trims.find((t) => t.id === trimId) ?? null;
  const activeColor = trim?.colors.find((c) => c.id === colorId) ?? trim?.colors[0] ?? null;

  function chooseVehicle(next: Vehicle) {
    setVehicle(next);
    setTrimId(next.trims[0]?.id ?? "");
    setColorId(next.trims[0]?.colors[0]?.id ?? "");
    setOptionIds([]);
    setResult(null);
  }

  function toggleOption(id: string) {
    setOptionIds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }

  async function calculate() {
    if (!trim) return;
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<OnRoadResult>("/on-road/simulate", {
        method: "POST",
        body: JSON.stringify({ trimId, colorId: colorId || undefined, optionIds, province }),
      });
      setResult(data);
    } catch (e) {
      setError(apiErrorMessageVi(e));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  const displayName = vehicle ? getDisplayVehicleName(vehicle.slug, vehicle.name) : "";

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
          Chính sách miễn 100% lệ phí trước bạ dành cho ô tô thuần điện giúp tiết kiệm tới hàng trăm triệu đồng.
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
              <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                1. Chọn dòng xe Lạc Việt EV
              </label>
              <select
                value={vehicle?.id ?? ""}
                onChange={(e) => {
                  const found = vehicles.find((v) => v.id === e.target.value);
                  if (found) chooseVehicle(found);
                }}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
              >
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

            {trim && trim.colors.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                  3. Màu sơn ngoại thất
                </label>
                <div className="flex flex-wrap gap-2">
                  {trim.colors.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setColorId(c.id)}
                      className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                        colorId === c.id
                          ? "border-[#0066CC] bg-blue-50/60 text-slate-950 font-bold"
                          : "border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: c.hex }} />
                      <span>{c.name}</span>
                      {c.surchargeVnd !== "0" && <span className="text-slate-400 font-normal">+{formatVND(c.surchargeVnd)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {trim && trim.options.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                  4. Phụ kiện &amp; Tiện nghi tùy chọn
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
              <label className="block text-xs font-bold text-slate-950 uppercase tracking-wider mb-2">
                5. Khu vực đăng ký lăn bánh
              </label>
              <select
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs text-slate-800 font-semibold focus:border-[#0066CC] outline-none"
              >
                <option value="Ho Chi Minh">TP. Hồ Chí Minh</option>
                <option value="Ha Noi">Hà Nội</option>
                <option value="Hai Phong">Hải Phòng</option>
                <option value="Can Tho">Cần Thơ</option>
              </select>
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

            {error && <p className="text-xs text-red-600 bg-red-50 p-3 rounded-xl border border-red-200">{error}</p>}
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6 sticky top-24">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              KẾT QUẢ DỰ TOÁN LĂN BÁNH
            </span>

            {result ? (
              <div className="space-y-6">
                <div className="flex items-center gap-4">
                  {vehicle && (
                    <div className="relative shrink-0">
                      {activeColor && (
                        <div
                          aria-hidden
                          className="pointer-events-none absolute -inset-1 rounded-2xl blur-md transition-colors duration-200 motion-reduce:transition-none"
                          style={{ backgroundColor: activeColor.hex, opacity: 0.45 }}
                        />
                      )}
                      <img
                        src={getCarImage(vehicle.slug)}
                        alt={displayName}
                        className="relative w-24 h-16 object-contain bg-white border border-slate-100 rounded-xl p-1"
                      />
                    </div>
                  )}
                  <div>
                    <h3 className="font-display text-2xl font-medium text-slate-950">
                      {displayName || result.configuration.modelName} — {result.configuration.trimName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Đăng ký tại: <strong>{PROVINCE_LABELS[province] ?? province}</strong> • Màu:{" "}
                      {result.configuration.colorName ?? "Tiêu chuẩn"}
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
                    Đã bao gồm toàn bộ lệ phí bắt buộc theo quy định hiện hành
                  </span>
                </div>

                <div className="border border-slate-200 rounded-2xl p-4 divide-y divide-slate-100 text-xs">
                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600">Giá xe niêm yết:</span>
                    <strong className="text-slate-800">{formatVND(result.breakdown.vehicleBeforeDiscountVnd)}</strong>
                  </div>

                  {result.breakdown.discountVnd !== "0" && (
                    <div className="flex justify-between py-2.5 text-emerald-600 font-semibold">
                      <span>Ưu đãi áp dụng:</span>
                      <span>-{formatVND(result.breakdown.discountVnd)}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600 flex items-center gap-1.5">
                      <span>Lệ phí trước bạ (0% EV):</span>
                      <BadgeCheck className="w-4 h-4 text-emerald-600" />
                    </span>
                    <strong className="text-emerald-600">0 ₫ (Miễn 100%)</strong>
                  </div>

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600">Lệ phí cấp biển số:</span>
                    <strong className="text-slate-800">{formatVND(result.breakdown.plateFeeVnd)}</strong>
                  </div>

                  <div className="flex justify-between py-2.5">
                    <span className="text-slate-600">Phí bảo trì đường bộ, đăng kiểm &amp; TNDS:</span>
                    <strong className="text-slate-800">{formatVND(result.breakdown.otherFeesVnd)}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <Link
                    href={`/configurator?trimId=${trimId}`}
                    className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3 rounded-full text-center shadow transition-all"
                  >
                    Đặt cọc xe ngay
                  </Link>

                  <Link
                    href={`/finance?price=${result.breakdown.onRoadTotalVnd}`}
                    className="border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold py-3 rounded-full text-center transition-all"
                  >
                    Tính tiền vay trả góp
                  </Link>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center text-slate-400 space-y-3">
                <Calculator className="w-12 h-12 mx-auto text-slate-300" />
                <p className="text-xs text-slate-500">
                  Vui lòng chọn phiên bản và bấm <strong>&ldquo;Tính chi phí lăn bánh ngay&rdquo;</strong> để xem chi tiết.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
