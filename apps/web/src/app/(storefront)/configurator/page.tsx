"use client";

import { use, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Link2, Loader2 } from "lucide-react";
import { apiFetch, type BatteryRentalBreakdown, type BatteryRentalPlan, type Vehicle } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { getDisplayColorName, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { detailTurntableImage } from "@/lib/storefront-ui";
import {GarageActions} from "@/components/customer/Garage";
import {AddToCartButton} from "@/components/customer/CartActions";
import { buildConfiguratorQuery, parseConfiguratorLink } from "@/lib/configurator-share";
import { formatVND, toBigIntOrZero } from "@/lib/formatters";
import { getSketchfabEmbed } from "@/lib/vehicle-embeds";
import {
  BatteryRentalPicker,
  batteryRentalDeductionVnd,
  isRentalPricedTrimName,
  normalizeBatteryRentalPlans,
  preferredBatteryRentalPlan,
  type BatteryRentalSelection,
} from "@/components/vehicles/BatteryRentalPicker";
import { ColorSwatch } from "@/components/vehicles/ColorSwatch";
import { VehicleTurntable } from "@/components/vehicles/VehicleTurntable";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const PROVINCE_LABELS: Record<string, string> = {
  "Ho Chi Minh": "TP. Hồ Chí Minh",
  "Ha Noi": "Hà Nội",
  "Hai Phong": "Hải Phòng",
  "Can Tho": "Cần Thơ",
};

type ConfiguratorStepProps = {
  step: string;
  title: string;
  children: ReactNode;
};

function ConfiguratorStep({ step, title, children }: ConfiguratorStepProps) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_18px_48px_-28px_rgba(15,23,42,0.16)] sm:p-8">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-4 -top-7 select-none font-display text-[88px] font-extrabold leading-none tracking-[-0.05em] text-slate-100 sm:text-[112px]"
      >
        {step}
      </span>
      <div className="relative z-10 space-y-5 sm:space-y-6">
        <h2 className="pr-16 font-display text-xl font-medium tracking-tight text-slate-950 sm:pr-20 sm:text-2xl">
          <span className="sr-only">{`Bước ${Number(step)} — `}</span>
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

type QuoteCreateResult = {
  id: string;
  totalVnd: string;
  breakdown?: {
    batteryRental?: BatteryRentalBreakdown;
    vehicleBeforeDiscountVnd?: string;
    discountVnd?: string;
    registrationFeeVnd?: string;
    plateFeeVnd?: string;
    otherFeesVnd?: string;
  };
};

export default function Configurator({
  searchParams,
}: {
  searchParams: Promise<{
    trimId?: string;
    trim?: string;
    model?: string;
    color?: string;
    options?: string;
    battery?: string;
    plan?: string;
    province?: string;
  }>;
}) {
  const router = useRouter();
  const sp = use(searchParams);
  // The shareable state of this page, parsed once per navigation. Anything
  // malformed or unknown is already dropped inside parseConfiguratorLink.
  const shareLink = parseConfiguratorLink(sp);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [selectedTrimId, setSelectedTrimId] = useState("");
  const [selectedColorId, setSelectedColorId] = useState("");
  const [colorChangeSeq, setColorChangeSeq] = useState(0);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [province, setProvince] = useState(
    shareLink.province && PROVINCE_LABELS[shareLink.province] ? shareLink.province : "Ho Chi Minh",
  );
  const [batterySelection, setBatterySelection] = useState<BatteryRentalSelection>({ mode: "PURCHASE", planId: "" });
  const [selectedRentalPlan, setSelectedRentalPlan] = useState<BatteryRentalPlan | null>(null);
  // null = plan list still loading; [] = unavailable (picker stays hidden, fail-closed).
  const [rentalPlans, setRentalPlans] = useState<BatteryRentalPlan[] | null>(null);
  // The battery deep-link applies exactly once per catalog load, and never
  // overrides a selection the customer already touched.
  const batteryRestoredRef = useRef(false);
  const batteryTouchedRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);

  function loadVehicles() {
    setLoading(true);
    setError("");
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        // Editorial listings hide the legacy-alias sedan, but an explicit
        // deep link (including accessory CTAs) must still resolve its exact
        // model/trim instead of silently falling back to another vehicle.
        const list = res.data.filter((v) =>
          isShowroomVehicle(v.slug) ||
          v.slug === shareLink.model ||
          (shareLink.trimId ? v.trims.some((trim) => trim.id === shareLink.trimId) : false),
        );
        setVehicles(list);
        let initialVehicle = list.find((v) => v.slug === shareLink.model);
        if (!initialVehicle && shareLink.trimId) {
          initialVehicle = list.find((v) => v.trims.some((t) => t.id === shareLink.trimId));
        }
        if (!initialVehicle) {
          initialVehicle = list.find((v) => v.slug === "lv-sport-gt") || list[0];
        }

        if (initialVehicle) {
          setSelectedVehicle(initialVehicle);
          const initialTrim =
            initialVehicle.trims.find((t) => t.id === shareLink.trimId) || initialVehicle.trims[0];
          if (initialTrim) {
            setSelectedTrimId(initialTrim.id);
            // Shared-link restoration: only values that still exist server-side
            // survive — a stale color or option id is silently dropped.
            const sharedColor = shareLink.colorId
              ? initialTrim.colors.find((color) => color.id === shareLink.colorId)
              : null;
            setSelectedColorId(sharedColor?.id || initialTrim.colors[0]?.id || "");
            const sharedOptionIds = shareLink.optionIds.filter((id) =>
              initialTrim.options.some((option) => option.id === id),
            );
            setSelectedOptionIds(sharedOptionIds);
          }
          // A fresh navigation re-arms the one-shot battery restore.
          batteryRestoredRef.current = false;
          batteryTouchedRef.current = false;
        }
      })
      .catch((e) => setError(apiErrorMessageVi(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadVehicles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp.model, sp.trim, sp.trimId]);

  useEffect(() => {
    apiFetch<unknown>("/battery-rental/plans", { timeoutMs: 8000 })
      .then((payload) => setRentalPlans(normalizeBatteryRentalPlans(payload)))
      .catch(() => setRentalPlans([]));
  }, []);

  // Restore `battery=rent&plan=…` from a shared link exactly once, when both
  // the catalog selection and the plan list are ready. A missing or unknown
  // plan falls back to the same preferred tier the picker itself would pick.
  useEffect(() => {
    if (batteryRestoredRef.current || batteryTouchedRef.current) return;
    if (rentalPlans === null || !selectedVehicle || !selectedTrimId) return;
    batteryRestoredRef.current = true;
    if (!shareLink.batteryRental) return;
    const trim = selectedVehicle.trims.find((t) => t.id === selectedTrimId);
    if (!trim || isRentalPricedTrimName(trim.name)) return;
    const planKey = shareLink.planKey;
    const matched = planKey
      ? rentalPlans.find((plan) => plan.code.toLowerCase() === planKey.toLowerCase()) ??
        rentalPlans.find((plan) => plan.id === planKey)
      : null;
    const plan = matched ?? preferredBatteryRentalPlan(rentalPlans, trim.rangeKm);
    if (!plan) return;
    setBatterySelection({ mode: "RENTAL", planId: plan.id });
    setSelectedRentalPlan(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rentalPlans, selectedVehicle, selectedTrimId]);

  const currentTrim = selectedVehicle?.trims.find((t) => t.id === selectedTrimId) || null;
  const currentColor = currentTrim?.colors.find((c) => c.id === selectedColorId) || null;
  const selectedEmbed = selectedVehicle ? getSketchfabEmbed(selectedVehicle.slug) : null;

  function resetBatterySelection() {
    setBatterySelection({ mode: "PURCHASE", planId: "" });
    setSelectedRentalPlan(null);
  }

  function handleBatterySelectionChange(selection: BatteryRentalSelection, plan: BatteryRentalPlan | null) {
    batteryTouchedRef.current = true;
    setBatterySelection(selection);
    setSelectedRentalPlan(selection.mode === "RENTAL" ? plan : null);
  }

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
    resetBatterySelection();
  }

  function handleTrimChange(trimId: string) {
    setSelectedTrimId(trimId);
    const t = selectedVehicle?.trims.find((x) => x.id === trimId);
    setSelectedColorId(t?.colors[0]?.id || "");
    setSelectedOptionIds([]);
    resetBatterySelection();
  }

  function toggleOption(optId: string) {
    const clicked = currentTrim?.options.find((o) => o.id === optId);
    setSelectedOptionIds((curr) => {
      if (curr.includes(optId)) return curr.filter((id) => id !== optId);
      if (clicked?.category === "INSURANCE") {
        const insuranceIds = new Set(
          (currentTrim?.options ?? []).filter((o) => o.category === "INSURANCE").map((o) => o.id),
        );
        return [...curr.filter((id) => !insuranceIds.has(id)), optId];
      }
      return [...curr, optId];
    });
  }

  const basePrice = currentTrim ? toBigIntOrZero(currentTrim.basePriceVnd) : 0n;
  const colorSurcharge = currentColor ? toBigIntOrZero(currentColor.surchargeVnd) : 0n;
  const optionsSurcharge = (currentTrim?.options || [])
    .filter((o) => selectedOptionIds.includes(o.id))
    .reduce((sum, o) => sum + toBigIntOrZero(o.priceVnd), 0n);

  const vehicleBeforeBatteryDeduction = basePrice + colorSurcharge + optionsSurcharge;
  const rentalSelectionActive =
    batterySelection.mode === "RENTAL" &&
    selectedRentalPlan !== null &&
    !isRentalPricedTrimName(currentTrim?.name);
  const batteryDeduction = rentalSelectionActive && selectedRentalPlan
    ? batteryRentalDeductionVnd(selectedRentalPlan, vehicleBeforeBatteryDeduction)
    : 0n;
  const estimatedTotal = vehicleBeforeBatteryDeduction - batteryDeduction;
  const requiredDeposit = (estimatedTotal * 10n) / 100n;
  const displayName = selectedVehicle
    ? getDisplayVehicleName(selectedVehicle.slug, selectedVehicle.name)
    : "Lạc Việt EV";

  /** Canonical share query for the current selection — ids only, never prices or personal data. */
  function currentShareQuery(): string {
    if (!selectedVehicle || !selectedTrimId) return "";
    return buildConfiguratorQuery({
      model: selectedVehicle.slug,
      trimId: selectedTrimId,
      colorId: selectedColorId,
      optionIds: selectedOptionIds,
      batteryMode: rentalSelectionActive ? "RENTAL" : "PURCHASE",
      rentalPlanKey: rentalSelectionActive ? selectedRentalPlan?.code || selectedRentalPlan?.id : null,
      province,
    });
  }

  // Keep the address bar in sync with the selection (shallowly — no
  // navigation, no re-render) so copying the URL shares the exact
  // configuration. Invalid pieces simply never make it into the query.
  useEffect(() => {
    const query = currentShareQuery();
    if (!query) return;
    window.history.replaceState(null, "", `/configurator?${query}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVehicle, selectedTrimId, selectedColorId, selectedOptionIds, rentalSelectionActive, selectedRentalPlan, province]);

  async function handleCopyConfigurationLink() {
    try {
      const href = window.location.href;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(href);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = href;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) throw new Error("copy failed");
      }
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2200);
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCreateQuoteAndProceed() {
    if (!selectedTrimId) return;
    setQuoting(true);
    setError("");

    try {
      const token = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEYS.token) : null;

      if (!token) {
        // Carry the configuration through the login round-trip.
        const query = currentShareQuery();
        const next = `/configurator${query ? `?${query}` : ""}`;
        setQuoting(false);
        router.push(`/login?next=${encodeURIComponent(next)}`);
        return;
      }

      const quoteRes = await apiFetch<QuoteCreateResult>("/quotes", {
        method: "POST",
        token,
        body: JSON.stringify({
          trimId: selectedTrimId,
          colorId: selectedColorId || undefined,
          optionIds: selectedOptionIds,
          province,
          ...(rentalSelectionActive && batterySelection.planId
            ? {
                batteryMode: "RENTAL",
                batteryRentalPlanId: batterySelection.planId,
              }
            : {}),
        }),
      });

      const serverRental = quoteRes.breakdown?.batteryRental ?? null;
      localStorage.setItem(STORAGE_KEYS.quote, quoteRes.id);
      localStorage.setItem(
        STORAGE_KEYS.configuredCar,
        JSON.stringify({
          vehicleName: displayName,
          trimName: currentTrim?.name,
          colorName: getDisplayColorName(currentColor?.name),
          totalVnd: quoteRes.totalVnd,
          depositVnd: String((toBigIntOrZero(quoteRes.totalVnd) * 10n) / 100n),
          slug: selectedVehicle?.slug,
          trimId: selectedTrimId,
          colorHex: currentColor?.hex,
          ...(quoteRes.breakdown
            ? {
                vehicleBeforeDiscountVnd: quoteRes.breakdown.vehicleBeforeDiscountVnd,
                promotionDiscountVnd: quoteRes.breakdown.discountVnd,
                registrationFeeVnd: quoteRes.breakdown.registrationFeeVnd,
                plateFeeVnd: quoteRes.breakdown.plateFeeVnd,
                otherFeesVnd: quoteRes.breakdown.otherFeesVnd,
              }
            : {}),
          ...(serverRental
            ? {
                batteryMode: "RENTAL",
                batteryRentalPlanId: batterySelection.planId,
                batteryRentalPlanName: serverRental.planName,
                batteryRentalMonthlyFeeVnd: serverRental.monthlyFeeVnd,
                batteryRentalDeductedVnd: serverRental.deductedVnd,
              }
            : { batteryMode: "PURCHASE" }),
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
      <div className="min-h-screen bg-[#FAFAFA] px-4 py-20 text-center">
        <Loader2 className="w-10 h-10 text-[#0066CC] animate-spin mx-auto" />
        <p className="mt-3 text-sm text-slate-500 font-medium">Đang tải cấu hình xe Lạc Việt EV...</p>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[#FAFAFA]">
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-10 lg:px-16 lg:py-12">
        <header className="mb-8 border-b border-black/[0.06] pb-8 sm:mb-10">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.22em] text-[#0066CC]">
            Cấu hình trực tuyến
          </p>
          <h1 className="font-display max-w-4xl text-4xl font-medium leading-[1.08] tracking-[-0.02em] text-slate-950 sm:text-5xl xl:text-[56px]">
            <span className="block font-extrabold">Cá nhân hóa</span>
            <span className="mt-1 block font-light">chiếc xe Lạc Việt EV của bạn</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-[15px]">
            Lựa chọn phiên bản, màu sơn ngoại thất, phụ kiện chính hãng và nhận báo giá đặt cọc tức thì.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="space-y-6 sm:space-y-8 lg:col-span-7">
            <div className="space-y-3">
              {selectedVehicle && (
                <VehicleTurntable
                  slug={selectedVehicle.slug}
                  vehicleName={displayName}
                  autoSpinDefault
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
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-xs text-slate-600">
                <span className="font-semibold text-slate-950">
                  {displayName} — {currentTrim?.name}
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="inline-block h-4 w-4 rounded-full border border-slate-300"
                    style={{ backgroundColor: currentColor?.hex || "#ffffff" }}
                  />
                  <span>
                    Màu ngoại thất: <strong className="font-semibold text-slate-950">{getDisplayColorName(currentColor?.name)}</strong>
                  </span>
                </span>
              </div>
              {selectedEmbed ? (
                <p className="px-1 text-[11px] leading-relaxed text-slate-500">
                  Khi chọn màu sơn, khung xem sẽ hiển thị ảnh đúng màu hoặc đổi màu trực tiếp trong chế độ “3D đổi màu”. Viewer Sketchfab giữ màu gốc của tác giả.
                </p>
              ) : null}
            </div>

            <ConfiguratorStep step="01" title="Chọn dòng xe Lạc Việt EV">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {vehicles.length === 0 && (
                  <div className="col-span-full rounded-[18px] border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                    {error ? (
                      <>
                        <p role="alert" className="text-sm font-semibold text-red-700">Không tải được danh sách xe, vui lòng thử lại.</p>
                        <button
                          type="button"
                          onClick={loadVehicles}
                          className="mt-3 rounded-full bg-slate-950 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer"
                        >
                          Thử lại
                        </button>
                      </>
                    ) : (
                      <p className="text-sm text-slate-500">Hiện chưa có mẫu xe nào khả dụng. Vui lòng quay lại sau.</p>
                    )}
                  </div>
                )}
                {vehicles.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={selectedVehicle?.id === v.id}
                    onClick={() => handleVehicleChange(v.slug)}
                    className={`rounded-[18px] border p-4 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 ${
                      selectedVehicle?.id === v.id
                        ? "border-[#0066CC] bg-blue-50/60 shadow-[0_14px_30px_-18px_rgba(0,102,204,0.45)] ring-1 ring-[#0066CC]"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-slate-950">
                      {getDisplayVehicleName(v.slug, v.name)}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                      {v.category} • {v.seats} chỗ
                    </span>
                  </button>
                ))}
              </div>
            </ConfiguratorStep>

            <ConfiguratorStep step="02" title="Chọn phiên bản & gói pin">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!selectedVehicle && vehicles.length === 0 && (
                  <p className="col-span-full rounded-[18px] border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    Chưa có phiên bản nào để lựa chọn.
                  </p>
                )}
                {selectedVehicle && selectedVehicle.trims.length === 0 && (
                  <p className="col-span-full rounded-[18px] border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    Mẫu xe này chưa có phiên bản nào đang mở bán.
                  </p>
                )}
                {selectedVehicle?.trims.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={selectedTrimId === t.id}
                    onClick={() => handleTrimChange(t.id)}
                    className={`rounded-[18px] border p-4 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 ${
                      selectedTrimId === t.id
                        ? "border-[#0066CC] bg-blue-50/60 shadow-[0_14px_30px_-18px_rgba(0,102,204,0.45)] ring-1 ring-[#0066CC]"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-slate-950">{t.name}</span>
                    <span className="mt-2 block text-sm font-extrabold tabular-nums text-[#0066CC]">
                      {formatVND(t.basePriceVnd)}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                      Tầm di chuyển: {t.rangeKm} km / 1 lần sạc
                    </span>
                  </button>
                ))}
              </div>

              {currentTrim && (
                <BatteryRentalPicker
                  trimName={currentTrim.name}
                  trimRangeKm={currentTrim.rangeKm}
                  value={batterySelection}
                  onSelectionChange={handleBatterySelectionChange}
                  plans={rentalPlans}
                />
              )}
            </ConfiguratorStep>

            {currentTrim && currentTrim.colors.length > 0 && (
              <ConfiguratorStep step="03" title="Chọn màu sơn ngoại thất">
                <div className="flex flex-wrap gap-2.5 [&>button]:min-h-11">
                  {currentTrim.colors.map((c) => (
                    <ColorSwatch
                      key={c.id}
                      variant="row"
                      hex={c.hex}
                      name={c.name}
                      surchargeVnd={c.surchargeVnd}
                      selected={selectedColorId === c.id}
                      onSelect={() => {
                        setSelectedColorId(c.id);
                        setColorChangeSeq((s) => s + 1);
                      }}
                    />
                  ))}
                </div>
              </ConfiguratorStep>
            )}

            {currentTrim && currentTrim.options.length > 0 && (
              <ConfiguratorStep step="04" title="Gói phụ kiện & tiện nghi thông minh">
                <div className="grid gap-2.5">
                  {currentTrim.options.map((opt) => {
                    const isChecked = selectedOptionIds.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex flex-col gap-2 rounded-[18px] border p-4 cursor-pointer transition-all sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${
                          isChecked
                            ? "border-[#0066CC] bg-blue-50/50 shadow-[0_10px_24px_-16px_rgba(0,102,204,0.35)]"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleOption(opt.id)}
                            className="h-4 w-4 shrink-0 rounded text-[#0066CC] accent-[#0066CC] focus:ring-[#0066CC]"
                          />
                          <span className="text-sm font-semibold leading-relaxed text-slate-800">{opt.name}</span>
                        </span>
                        <span className="whitespace-nowrap pl-7 text-sm font-bold tabular-nums text-[#0066CC] sm:pl-0">
                          +{formatVND(opt.priceVnd)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </ConfiguratorStep>
            )}

            <ConfiguratorStep step="05" title="Tỉnh/Thành phố nhận xe & đăng ký">
              <select
                value={province}
                aria-label="Tỉnh/Thành phố nhận xe và đăng ký"
                onChange={(e) => setProvince(e.target.value)}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 transition focus:border-[#0066CC] focus:ring-2 focus:ring-[#0066CC]/20"
              >
                <option value="Ho Chi Minh">TP. Hồ Chí Minh (Showroom Lạc Việt Flagship)</option>
                <option value="Ha Noi">Hà Nội (Showroom Hồ Tây / Mỹ Đình)</option>
                <option value="Hai Phong">Hải Phòng (Showroom Lê Hồng Phong)</option>
                <option value="Can Tho">Cần Thơ (Showroom Ninh Kiều)</option>
              </select>
            </ConfiguratorStep>
          </div>

          <div className="lg:col-span-5">
            <aside className="sticky top-24 space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_24px_60px_-30px_rgba(15,23,42,0.22)] sm:p-8">
              <div className="border-b border-slate-100 pb-5">
                <span className="block text-[11px] font-bold uppercase tracking-[0.18em] text-[#0066CC]">
                  Tổng kết báo giá cấu hình
                </span>
                <h2 className="mt-3 font-display text-3xl font-medium tracking-tight text-slate-950">{displayName}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm leading-relaxed text-slate-500">
                  <span>Phiên bản {currentTrim?.name}</span>
                  <span aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1.5">
                    {currentColor?.hex ? (
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 rounded-full border border-slate-300 shadow-inner"
                        style={{ backgroundColor: currentColor.hex }}
                      />
                    ) : null}
                    <span>Màu {getDisplayColorName(currentColor?.name)}</span>
                  </span>
                </p>
              </div>

              <dl className="space-y-3 border-b border-slate-100 pb-5 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="min-w-0 text-slate-600">Giá niêm yết phiên bản</dt>
                  <dd className="shrink-0 text-right font-semibold tabular-nums text-slate-950">{formatVND(basePrice)}</dd>
                </div>

                {colorSurcharge > 0n && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="min-w-0 text-slate-600">Phụ phí màu sơn ({getDisplayColorName(currentColor?.name)})</dt>
                    <dd className="shrink-0 text-right font-semibold tabular-nums text-slate-950">+{formatVND(colorSurcharge)}</dd>
                  </div>
                )}

                {optionsSurcharge > 0n && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="min-w-0 text-slate-600">Tùy chọn phụ kiện ({selectedOptionIds.length})</dt>
                    <dd className="shrink-0 text-right font-semibold tabular-nums text-slate-950">+{formatVND(optionsSurcharge)}</dd>
                  </div>
                )}

                {rentalSelectionActive && (
                  <>
                    <div className="flex items-baseline justify-between gap-4 text-[#0066CC]">
                      <dt className="min-w-0">Trừ giá pin (thuê pin)</dt>
                      <dd className="shrink-0 text-right font-semibold tabular-nums">-{formatVND(batteryDeduction)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-4 font-semibold text-slate-950">
                      <dt className="min-w-0">Giá xe sau khi trừ pin</dt>
                      <dd className="shrink-0 text-right tabular-nums">{formatVND(estimatedTotal)}</dd>
                    </div>
                  </>
                )}

                <div className="flex items-baseline justify-between gap-4 pt-1 font-semibold text-emerald-700">
                  <dt className="min-w-0">Lệ phí trước bạ xe điện (0%)</dt>
                  <dd className="shrink-0 text-right">0 ₫ (Miễn phí)</dd>
                </div>
              </dl>

              {rentalSelectionActive && selectedRentalPlan && (
                <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 text-xs leading-relaxed text-slate-700">
                  <strong className="font-semibold text-slate-950">
                    Phí thuê pin: {formatVND(selectedRentalPlan.monthlyFeeVnd)}/tháng
                  </strong>{" "}
                  — thanh toán hàng tháng, không tính trong giá xe
                </div>
              )}

              <div>
                <span className="block text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
                  {rentalSelectionActive ? "Tổng giá trị cấu hình sau khi trừ pin" : "Tổng giá trị cấu hình ước tính"}
                </span>
                <div className="mt-2 font-display text-3xl font-medium tabular-nums text-[#0066CC]">
                  {formatVND(estimatedTotal)}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  Phí đăng ký biển số sẽ được tính tự động theo tỉnh khi tạo báo giá
                </p>
              </div>

              <div className="rounded-[24px] bg-gradient-to-br from-[#0066CC] to-[#004C99] p-5 text-white shadow-[0_14px_30px_-10px_rgba(0,102,204,0.48)] sm:p-6">
                <span className="block text-[11px] font-bold uppercase tracking-[0.18em] text-blue-50/90">
                  Số tiền đặt cọc giữ chỗ dự kiến (10%)
                </span>
                <div className="mt-2 font-display text-3xl font-medium tabular-nums">{formatVND(requiredDeposit)}</div>
                <p className="mt-2 text-xs leading-relaxed text-blue-50/90">
                  Ưu tiên bàn giao đợt xe đầu tiên tại Showroom khu vực {PROVINCE_LABELS[province] ?? province}.
                </p>
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={handleCreateQuoteAndProceed}
                disabled={quoting || !currentTrim}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-slate-950 py-4 text-sm font-semibold text-white shadow-[0_14px_30px_-12px_rgba(15,23,42,0.35)] transition-all hover:bg-[#0066CC] hover:shadow-[0_14px_30px_-10px_rgba(0,102,204,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {quoting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang khởi tạo đơn hàng...</span>
                  </>
                ) : (
                  <>
                    <span>Đặt cọc giữ chỗ</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {selectedVehicle&&<GarageActions key={selectedTrimId} title={selectedVehicle.name+" · "+(selectedVehicle.trims.find(t=>t.id===selectedTrimId)?.name??"")} selection={{model:selectedVehicle.slug,trimId:selectedTrimId,colorId:selectedColorId,optionIds:selectedOptionIds,batteryMode:rentalSelectionActive?"RENTAL":"PURCHASE",rentalPlanKey:rentalSelectionActive?selectedRentalPlan?.code||selectedRentalPlan?.id:null}}/>}
              {selectedVehicle&&currentTrim&&<div className="mt-3"><AddToCartButton key={selectedTrimId} trimId={selectedTrimId} modelName={selectedVehicle.name+" · "+currentTrim.name}/></div>}
              <button
                type="button"
                onClick={() => void handleCopyConfigurationLink()}
                disabled={!currentTrim}
                className={`flex w-full items-center justify-center gap-2 rounded-full border py-3 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  copyState === "copied"
                    ? "border-emerald-500 bg-emerald-50/60 text-emerald-700"
                    : copyState === "failed"
                      ? "border-red-300 bg-red-50/60 text-red-700"
                      : "border-slate-300 text-slate-700 hover:border-[#0066CC] hover:text-[#0066CC]"
                }`}
              >
                {copyState === "copied" ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                <span aria-live="polite">
                  {copyState === "copied"
                    ? "Đã sao chép liên kết cấu hình"
                    : copyState === "failed"
                      ? "Không sao chép được, vui lòng thử lại"
                      : "Sao chép liên kết"}
                </span>
              </button>

              <div className="space-y-1.5 text-center text-[11px] leading-relaxed text-slate-500">
                <p>✓ Cam kết bảo mật thông tin theo chuẩn mã hoá SSL 256-bit</p>
                <p>✓ Hoàn trả tiền cọc minh bạch theo chính sách Lạc Việt EV</p>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </main>
  );
}
