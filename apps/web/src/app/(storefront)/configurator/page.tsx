"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { getDisplayColorName, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { detailTurntableImage } from "@/lib/storefront-ui";
import { formatVND } from "@/lib/formatters";
import { VehicleTurntable } from "@/components/vehicles/VehicleTurntable";

export default function Configurator({
  searchParams,
}: {
  searchParams: Promise<{ trimId?: string; model?: string }>;
}) {
  const router = useRouter();
  const sp = use(searchParams);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [selectedTrimId, setSelectedTrimId] = useState("");
  const [selectedColorId, setSelectedColorId] = useState("");
  const [colorChangeSeq, setColorChangeSeq] = useState(0);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [province, setProvince] = useState("Ho Chi Minh");

  const [loading, setLoading] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        const list = res.data.filter((v) => isShowroomVehicle(v.slug));
        setVehicles(list);
        let initialVehicle = list.find((v) => v.slug === sp.model);
        if (!initialVehicle && sp.trimId) {
          initialVehicle = list.find((v) => v.trims.some((t) => t.id === sp.trimId));
        }
        if (!initialVehicle) {
          initialVehicle = list.find((v) => v.slug === "vf-7") || list[0];
        }

        if (initialVehicle) {
          setSelectedVehicle(initialVehicle);
          const initialTrim =
            initialVehicle.trims.find((t) => t.id === sp.trimId) || initialVehicle.trims[0];
          if (initialTrim) {
            setSelectedTrimId(initialTrim.id);
            setSelectedColorId(initialTrim.colors[0]?.id || "");
          }
        }
      })
      .catch((e) => setError(apiErrorMessageVi(e)))
      .finally(() => setLoading(false));
  }, [sp.model, sp.trimId]);

  const currentTrim = selectedVehicle?.trims.find((t) => t.id === selectedTrimId) || null;
  const currentColor = currentTrim?.colors.find((c) => c.id === selectedColorId) || null;

  function handleVehicleChange(slug: string) {
    const v = vehicles.find((x) => x.slug === slug);
    if (!v) return;
    setSelectedVehicle(v);
    const firstTrim = v.trims[0];
    if (firstTrim) {
      setSelectedTrimId(firstTrim.id);
      setSelectedColorId(firstTrim.colors[0]?.id || "");
    } else {
      setSelectedTrimId("");
      setSelectedColorId("");
    }
    setSelectedOptionIds([]);
  }

  function handleTrimChange(trimId: string) {
    setSelectedTrimId(trimId);
    const t = selectedVehicle?.trims.find((x) => x.id === trimId);
    setSelectedColorId(t?.colors[0]?.id || "");
    setSelectedOptionIds([]);
  }

  function toggleOption(optId: string) {
    setSelectedOptionIds((curr) =>
      curr.includes(optId) ? curr.filter((id) => id !== optId) : [...curr, optId],
    );
  }

  const basePrice = currentTrim ? BigInt(currentTrim.basePriceVnd) : 0n;
  const colorSurcharge = currentColor ? BigInt(currentColor.surchargeVnd) : 0n;
  const optionsSurcharge = (currentTrim?.options || [])
    .filter((o) => selectedOptionIds.includes(o.id))
    .reduce((sum, o) => sum + BigInt(o.priceVnd), 0n);

  const estimatedTotal = basePrice + colorSurcharge + optionsSurcharge;
  const requiredDeposit = (estimatedTotal * 10n) / 100n;
  const displayName = selectedVehicle
    ? getDisplayVehicleName(selectedVehicle.slug, selectedVehicle.name)
    : "Lạc Việt EV";

  async function handleCreateQuoteAndProceed() {
    if (!selectedTrimId) return;
    setQuoting(true);
    setError("");

    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("autonova_token") : null;

      if (!token) {
        router.push("/login?next=/configurator");
        return;
      }

      const quoteRes = await apiFetch<{ id: string; totalVnd: string }>("/quotes", {
        method: "POST",
        token,
        body: JSON.stringify({
          trimId: selectedTrimId,
          colorId: selectedColorId || undefined,
          optionIds: selectedOptionIds,
          province,
        }),
      });

      localStorage.setItem("autonova_quote", quoteRes.id);
      localStorage.setItem(
        "autonova_configured_car",
        JSON.stringify({
          vehicleName: displayName,
          trimName: currentTrim?.name,
          colorName: getDisplayColorName(currentColor?.name),
          totalVnd: quoteRes.totalVnd,
          depositVnd: String((BigInt(quoteRes.totalVnd) * 10n) / 100n),
          slug: selectedVehicle?.slug,
        }),
      );

      router.push("/checkout");
    } catch (err) {
      setError(
        apiErrorMessageVi(err, {
          // Quote creation rejects with 400 when the trim/color/option
          // selection is no longer valid server-side.
          400: "Cấu hình xe hiện tại chưa hợp lệ. Vui lòng kiểm tra lại phiên bản, màu sơn và phụ kiện rồi thử lại.",
        }),
      );
      setQuoting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center">
        <Loader2 className="w-10 h-10 text-[#0066CC] animate-spin mx-auto" />
        <p className="mt-3 text-sm text-slate-500 font-medium">Đang tải cấu hình xe Lạc Việt EV...</p>
      </div>
    );
  }

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          CẤU HÌNH TRỰC TUYẾN
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Cá Nhân Hóa Chiếc Xe Lạc Việt EV Của Bạn
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Lựa chọn phiên bản, màu sơn ngoại thất, phụ kiện chính hãng và nhận báo giá đặt cọc tức thì.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-3">
            {selectedVehicle && (
              <VehicleTurntable
                slug={selectedVehicle.slug}
                vehicleName={displayName}
                posterImage={detailTurntableImage(selectedVehicle, currentColor)}
                accentHex={currentColor?.hex}
                colorName={getDisplayColorName(currentColor?.name)}
                colorChangeSeq={colorChangeSeq}
                specs={{
                  rangeKm: currentTrim?.rangeKm,
                  batteryKwh: currentTrim?.batteryKwh ? String(currentTrim.batteryKwh) : undefined,
                }}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {displayName} — {currentTrim?.name}
              </span>
              <span className="inline-flex items-center gap-2">
                <span
                  className="w-4 h-4 rounded-full border border-slate-300 inline-block"
                  style={{ backgroundColor: currentColor?.hex || "#ffffff" }}
                />
                Màu ngoại thất: <strong>{getDisplayColorName(currentColor?.name)}</strong>
              </span>
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                1
              </span>
              Chọn dòng xe Lạc Việt EV
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {vehicles.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleVehicleChange(v.slug)}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    selectedVehicle?.id === v.id
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <span className="text-sm font-bold text-slate-800 block">
                    {getDisplayVehicleName(v.slug, v.name)}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {v.category} • {v.seats} chỗ
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                2
              </span>
              Chọn phiên bản &amp; Gói pin
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {selectedVehicle?.trims.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleTrimChange(t.id)}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    selectedTrimId === t.id
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="flex justify-between items-center mb-1 gap-2">
                    <span className="text-sm font-bold text-slate-900">{t.name}</span>
                    <span className="text-xs font-extrabold text-[#0066CC]">{formatVND(t.basePriceVnd)}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 block">
                    Tầm di chuyển: {t.rangeKm} km / 1 lần sạc
                  </span>
                </button>
              ))}
            </div>
          </div>

          {currentTrim && currentTrim.colors.length > 0 && (
            <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  3
                </span>
                Chọn màu sơn ngoại thất
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentTrim.colors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedColorId(c.id);
                      setColorChangeSeq((s) => s + 1);
                    }}
                    className={`p-3 rounded-2xl border flex items-center gap-3 transition-all cursor-pointer ${
                      selectedColorId === c.id
                        ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-full border border-slate-300 shadow-inner shrink-0"
                      style={{ backgroundColor: c.hex }}
                    />
                    <div className="text-left text-xs">
                      <span className="text-slate-900 block font-semibold">{getDisplayColorName(c.name)}</span>
                      <span className="text-[11px] text-slate-500">
                        {c.surchargeVnd !== "0" ? `+${formatVND(c.surchargeVnd)}` : "Đã bao gồm"}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {currentTrim && currentTrim.options.length > 0 && (
            <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  4
                </span>
                Gói phụ kiện &amp; Tiện nghi thông minh
              </h3>

              <div className="space-y-2">
                {currentTrim.options.map((opt) => {
                  const isChecked = selectedOptionIds.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition-all ${
                        isChecked ? "border-[#0066CC] bg-blue-50/40" : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleOption(opt.id)}
                          className="w-4 h-4 rounded text-[#0066CC] focus:ring-[#0066CC] accent-[#0066CC]"
                        />
                        <span className="text-xs font-semibold text-slate-800">{opt.name}</span>
                      </div>
                      <span className="text-xs font-bold text-[#0066CC]">+{formatVND(opt.priceVnd)}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                5
              </span>
              Tỉnh/Thành phố nhận xe &amp; đăng ký
            </h3>

            <select
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 font-semibold focus:border-[#0066CC] outline-none"
            >
              <option value="Ho Chi Minh">TP. Hồ Chí Minh (Showroom Lạc Việt Flagship)</option>
              <option value="Ha Noi">Hà Nội (Showroom Hồ Tây / Mỹ Đình)</option>
              <option value="Hai Phong">Hải Phòng (Showroom Lê Hồng Phong)</option>
              <option value="Can Tho">Cần Thơ (Showroom Ninh Kiều)</option>
            </select>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-lg sticky top-24 space-y-6">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              TỔNG KẾT BÁO GIÁ CẤU HÌNH
            </span>

            <div>
              <h2 className="font-display text-3xl font-medium text-slate-950">{displayName}</h2>
              <p className="text-xs text-slate-500">
                Phiên bản {currentTrim?.name} • Màu {getDisplayColorName(currentColor?.name)}
              </p>
            </div>

            <div className="border-y border-slate-100 py-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Giá niêm yết phiên bản:</span>
                <strong className="text-slate-800">{formatVND(basePrice)}</strong>
              </div>

              {colorSurcharge > 0n && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Phụ phí màu sơn ({getDisplayColorName(currentColor?.name)}):</span>
                  <strong className="text-slate-800">+{formatVND(colorSurcharge)}</strong>
                </div>
              )}

              {optionsSurcharge > 0n && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Tùy chọn phụ kiện ({selectedOptionIds.length}):</span>
                  <strong className="text-slate-800">+{formatVND(optionsSurcharge)}</strong>
                </div>
              )}

              <div className="flex justify-between text-emerald-600 font-semibold pt-1">
                <span>Lệ phí trước bạ xe điện (0%):</span>
                <span>0 ₫ (Miễn phí)</span>
              </div>
            </div>

            <div>
              <span className="text-xs text-slate-500 block mb-1">Tổng giá trị cấu hình ước tính:</span>
              <div className="font-display text-3xl font-semibold text-[#0066CC]">{formatVND(estimatedTotal)}</div>
              <span className="text-[11px] text-slate-400 mt-1 block">
                Phí đăng ký biển số sẽ được tính tự động theo tỉnh khi tạo báo giá
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200">
              <span className="text-[11px] font-bold text-[#0066CC] uppercase tracking-wider block">
                Số tiền đặt cọc giữ chỗ dự kiến (10%):
              </span>
              <div className="text-2xl font-extrabold text-slate-950 mt-1">{formatVND(requiredDeposit)}</div>
              <p className="text-[11px] text-slate-500 mt-1">
                Ưu tiên bàn giao đợt xe đầu tiên tại Showroom khu vực {province}.
              </p>
            </div>

            {error && (
              <p className="text-xs text-red-600 bg-red-50 p-3 rounded-xl border border-red-200">{error}</p>
            )}

            <button
              type="button"
              onClick={handleCreateQuoteAndProceed}
              disabled={quoting || !currentTrim}
              className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-sm font-semibold py-4 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {quoting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang khởi tạo đơn hàng...</span>
                </>
              ) : (
                <>
                  <span>Tiến hành đặt cọc trực tuyến</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="text-center text-[11px] text-slate-400 space-y-1">
              <p>✓ Bảo mật thông tin chuẩn mã hóa SSL 256-bit</p>
              <p>✓ Hoàn trả tiền cọc minh bạch theo điều khoản Lạc Việt EV</p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
