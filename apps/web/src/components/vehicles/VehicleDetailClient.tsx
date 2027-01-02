"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Vehicle } from "@/lib/api";
import { getDisplayColorName, getDisplayVehicleName, getEditorialVehicle, getResponsiveImageSrcSet } from "@/lib/car-assets";
import { buildConfiguratorQuery } from "@/lib/configurator-share";
import { isDerivedColorImage } from "@/lib/color-images";
import { formatVND, toBigIntOrNull, toBigIntOrZero } from "@/lib/formatters";
import { powertrainLabelVi,
  detailHeroImage,
  detailHeroStats,
  detailReadout,
  detailStoryPower,
  detailTurntableImage,
} from "@/lib/storefront-ui";
import { LazyModuleBoundary } from "@/components/common/LazyModuleBoundary";
import { VehicleAiPanel } from "@/components/storefront/VehicleAiPanel";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { RelatedVehicles } from "@/components/vehicles/RelatedVehicles";
import { useFeatureFlag } from "@/lib/feature-flags";
import { normalizeReviewAggregate } from "@/lib/seo";
import { formatRatingVi } from "@/components/reviews/review-utils";
import { SaveVehicleButton } from "@/components/vehicles/SaveVehicleButton";
import { AddToCartButton } from "@/components/customer/CartActions";
import { swatchInk } from "@/lib/color-stage";
import { hasLocal3DModel } from "@/lib/vehicle-3d";
import { SKETCHFAB_WARM_EVENT, getSketchfabEmbed } from "@/lib/vehicle-embeds";
import { GROWTH_READY_EVENT, GROWTH_SESSION_EVENT, track } from "@/lib/growth-events";
import {
  assignmentFor,
  trackExperimentClick,
  trackExperimentImpression,
  type ExperimentAssignment,
} from "@/lib/experiments";

interface VehicleDetailClientProps {
  vehicle: Vehicle;
  initialReviewAggregate?: { averageRating: number; count: number } | null;
}

const TRANSPARENCY_LINK_CLASS =
  "inline-flex min-h-11 items-center rounded-full border border-black/10 bg-white px-4 text-xs font-semibold text-[#111111] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

function FinancingCalculatorFallback() {
  return (
    <div className="min-h-[360px] w-full overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-[0_18px_48px_-28px_rgba(15,23,42,0.28)] sm:min-h-[420px]">
      <div className="border-b border-slate-100 px-4 py-5 sm:px-6">
        <p className="text-[11px] font-bold tracking-[0.08em] text-[#D01828]">Ước tính tham khảo</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-[-0.01em] text-slate-950 sm:text-2xl">
          Tính trả góp
        </h2>
      </div>
      <div className="p-4 sm:p-6">
        <div aria-busy="true" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div
            aria-hidden="true"
            className="min-h-16 animate-pulse rounded-2xl bg-slate-50 motion-reduce:animate-none"
          />
          <div
            aria-hidden="true"
            className="min-h-16 animate-pulse rounded-2xl bg-slate-50 motion-reduce:animate-none"
          />
          <div
            aria-hidden="true"
            className="min-h-12 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"
          />
          <div
            aria-hidden="true"
            className="min-h-12 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"
          />
        </div>
        <p role="status" className="mt-4 text-xs font-medium text-slate-500">
          Đang tải công cụ tính trả góp…
        </p>
      </div>
    </div>
  );
}

function FinancingCalculatorError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="w-full overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-[0_18px_48px_-28px_rgba(15,23,42,0.28)]">
      <div className="border-b border-slate-100 px-4 py-5 sm:px-6">
        <p className="text-[11px] font-bold tracking-[0.08em] text-[#D01828]">Ước tính tham khảo</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-[-0.01em] text-slate-950 sm:text-2xl">
          Tính trả góp
        </h2>
      </div>
      <div className="p-4 sm:p-6">
        <div role="alert" className="text-sm leading-relaxed text-[#666666]">
          <p className="font-semibold text-[#111111]">Không tải được công cụ tính trả góp.</p>
          <p className="mt-1 text-xs">
            Bạn vẫn có thể xem giá niêm yết và thử lại công cụ tính khoản vay.
          </p>
        </div>
        <button
          type="button"
          aria-label="Thử lại tải công cụ tính trả góp"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-11 items-center rounded-full border border-[#111111] px-5 text-xs font-bold uppercase tracking-[0.08em] transition hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
        >
          Thử lại
        </button>
      </div>
    </div>
  );
}

function ReviewsSectionFrame({ children }: { children: ReactNode }) {
  return (
    <section
      id="reviews"
      className="scroll-mt-24 border-t border-black/[0.04] bg-[#F2F2F2] px-4 py-20 sm:px-6 lg:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-[1280px]">
        <div className="relative mb-12 pt-8">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-2 -top-4 z-0 select-none text-[88px] font-extrabold leading-[0.88] tracking-[-0.04em] text-[#E2E2E2] sm:text-[120px]"
          >
            04
          </span>
          <div className="relative z-10 pl-4 sm:pl-8">
            <p className="mb-3 text-[11px] font-bold tracking-[0.08em] text-[#D01828]">Đánh giá</p>
            <h2 className="text-2xl leading-[1.15] tracking-[-0.015em] text-[#111111] sm:text-3xl lg:text-[36px]">
              <span className="font-extrabold">Từ khách </span>
              <span className="font-light">đã mua xe</span>
            </h2>
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

function ReviewsSectionFallback() {
  return (
    <ReviewsSectionFrame>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <div
          aria-busy="true"
          className="min-h-[200px] rounded-[24px] bg-white p-5 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-6 lg:col-span-4"
        >
          <div
            aria-hidden="true"
            className="h-10 w-24 animate-pulse rounded-xl bg-black/[0.07] motion-reduce:animate-none"
          />
          <div
            aria-hidden="true"
            className="mt-4 h-4 w-32 animate-pulse rounded-full bg-black/[0.07] motion-reduce:animate-none"
          />
          <div aria-hidden="true" className="mt-6 space-y-2">
            <div className="h-3 rounded-full bg-black/[0.06]" />
            <div className="h-3 rounded-full bg-black/[0.06]" />
          </div>
        </div>
        <div
          aria-busy="true"
          className="min-h-[160px] rounded-[24px] bg-white p-5 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-6 lg:col-span-8"
        >
          <div
            aria-hidden="true"
            className="h-4 w-40 animate-pulse rounded-full bg-black/[0.07] motion-reduce:animate-none"
          />
          <div aria-hidden="true" className="mt-5 space-y-3">
            <div className="h-3 w-11/12 rounded-full bg-black/[0.06]" />
            <div className="h-3 w-4/5 rounded-full bg-black/[0.06]" />
            <div className="h-3 w-2/3 rounded-full bg-black/[0.06]" />
          </div>
        </div>
      </div>
      <p role="status" className="mt-4 text-xs font-medium text-slate-500">
        Đang tải đánh giá…
      </p>
    </ReviewsSectionFrame>
  );
}

function ReviewsSectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <ReviewsSectionFrame>
      <div className="rounded-[24px] bg-white p-5 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-6">
        <div role="alert" className="text-sm leading-relaxed text-[#666666]">
          <p className="font-semibold text-[#111111]">Không tải được đánh giá.</p>
          <p className="mt-1 text-xs">
            Bạn vẫn có thể xem thông tin xe và thử lại phần đánh giá.
          </p>
        </div>
        <button
          type="button"
          aria-label="Thử lại tải đánh giá"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-11 items-center rounded-full border border-[#111111] px-5 text-xs font-bold uppercase tracking-[0.08em] transition hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2"
        >
          Thử lại
        </button>
      </div>
    </ReviewsSectionFrame>
  );
}

function StageSkeleton() {
  return (
    <div className="relative min-h-[clamp(300px,48dvh,480px)] w-full max-w-[560px] overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B]">
      <div aria-busy="true" className="absolute inset-0 flex items-center justify-center p-6">
        <span
          aria-hidden="true"
          className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-sky-300 motion-reduce:animate-none"
        />
      </div>
      <p
        role="status"
        className="absolute inset-x-0 bottom-4 px-6 text-center text-[11px] font-medium text-[#C9C5BD]"
      >
        Đang tải mô hình 3D…
      </p>
    </div>
  );
}

function StageError({
  posterImage,
  alt,
  onRetry,
}: {
  posterImage: string;
  alt: string;
  onRetry: () => void;
}) {
  return (
    <div className="relative min-h-[clamp(300px,48dvh,480px)] w-full max-w-[560px] overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B]">
      <img
        src={posterImage}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="absolute inset-0 h-full w-full object-contain p-4 opacity-60 sm:p-6"
      />
      <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0B0B0C]/90 p-4 text-center shadow-lg backdrop-blur-md">
          <p role="alert" className="text-sm font-medium text-[#F5F3EE]">
            Không tải được trình xem 3D.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#C9C5BD]">
            Ảnh xem trước vẫn hiển thị. Thử lại để mở mô hình tương tác.
          </p>
          <button
            type="button"
            aria-label="Thử lại tải trình xem 3D"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-white/25 px-5 text-xs font-semibold text-[#F5F3EE] transition hover:border-white/50 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
          >
            Thử lại
          </button>
        </div>
      </div>
    </div>
  );
}

function GarageActionsError({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-[#666666]">
      <span role="alert">Không tải được thao tác gara.</span>
      <button
        type="button"
        aria-label="Thử lại tải thao tác gara"
        onClick={onRetry}
        className="inline-flex min-h-11 items-center rounded-full border border-black/15 px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-[#111111] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
      >
        Thử lại
      </button>
    </span>
  );
}

const FinancingCalculator = dynamic(
  () => import("@/components/vehicles/FinancingCalculator").then((mod) => mod.FinancingCalculator),
  { ssr: false, loading: () => <FinancingCalculatorFallback /> },
);

const PaintStage3D = dynamic(
  () => import("@/components/vehicles/PaintStage3D").then((mod) => mod.PaintStage3D),
  { ssr: true },
);

const subscribeToClient = () => () => {};

// next/dynamic's `loading` option wraps ssr:true in a server Suspense boundary
// and streams the skeleton into the configurator instead of the inline stage
// markup. Hydrate with the server tree, then add the client-only Suspense
// boundary so client navigation shows StageSkeleton while the chunk loads.
function StageSuspenseBoundary({ children }: { children: ReactNode }) {
  const hydrated = useSyncExternalStore(
    subscribeToClient,
    () => true,
    () => false,
  );
  if (!hydrated) return <>{children}</>;
  return <Suspense fallback={<StageSkeleton />}>{children}</Suspense>;
}

const ReviewsSection = dynamic(
  () => import("@/components/reviews/ReviewsSection").then((mod) => mod.ReviewsSection),
  { ssr: false, loading: () => <ReviewsSectionFallback /> },
);

const GarageActions = dynamic(
  () => import("@/components/customer/Garage").then((mod) => mod.GarageActions),
  { ssr: false, loading: () => null },
);

/** Reads the return source inside Suspense so hydration never misses the query param. */
function PriceAlertParam({
  onFromChange,
  onTrimChange,
}: {
  onFromChange: (fromPriceAlert: boolean) => void;
  onTrimChange: (trimId: string) => void;
}) {
  const searchParams = useSearchParams();
  useEffect(() => {
    let from = false;
    let trimId = "";
    try {
      from = searchParams?.get("from") === "price-alert";
      trimId = searchParams?.get("trim") ?? "";
    } catch {
      from = false;
    }
    if ((!from || !trimId) && typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        if (!from) from = params.get("from") === "price-alert";
        if (!trimId) trimId = params.get("trim") ?? "";
      } catch {
        // Ignore malformed query strings.
      }
    }
    onFromChange(from);
    onTrimChange(trimId);
  }, [searchParams, onFromChange, onTrimChange]);
  return null;
}

export function VehicleDetailClient({ vehicle, initialReviewAggregate = null }: VehicleDetailClientProps) {
  const editorial = getEditorialVehicle(vehicle.slug);
  const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
  const heroImage = detailHeroImage(vehicle);
  const sketchfabEmbed = getSketchfabEmbed(vehicle.slug);
  const hasInteractiveModel = hasLocal3DModel(vehicle.slug) || sketchfabEmbed !== null;

  const costPreview = useFeatureFlag("costPreview");
  const [selectedTrimId, setSelectedTrimId] = useState(vehicle.trims[0]?.id ?? "");
  const [selectedColorId, setSelectedColorId] = useState(vehicle.trims[0]?.colors[0]?.id ?? "");
  const [colorChangeSeq, setColorChangeSeq] = useState(0);
  const [specsOpen, setSpecsOpen] = useState(false);
  const [fromPriceAlert, setFromPriceAlert] = useState(false);
  const [alertTrimId, setAlertTrimId] = useState("");
  const [alertDismissed, setAlertDismissed] = useState(false);
  const alertTracked = useRef(false);
  const [pdpCta, setPdpCta] = useState<ExperimentAssignment>({
    experiment: "pdp_cta",
    group: "control",
    tracking: false,
  });
  const pdpCtaGroup = pdpCta.tracking ? pdpCta.group : null;

  // Local WebGL repaint is driven by the hex passed to PaintStage3D. Embed
  // viewers keep the author's paint and switch to the matching color photo when
  // the visitor picks a swatch.
  const selectColor = (id: string, userPicked = true) => {
    setSelectedColorId(id);
    if (userPicked) setColorChangeSeq((seq) => seq + 1);
  };

  const activeTrim = vehicle.trims.find((t) => t.id === selectedTrimId) ?? vehicle.trims[0];
  const fromPrice = vehicle.trims.reduce<string | null>((lowest, trim) => {
    const candidate = toBigIntOrNull(trim.basePriceVnd);
    if (candidate === null) return lowest;
    const current = lowest ? toBigIntOrNull(lowest) : null;
    if (current === null || candidate < current) return trim.basePriceVnd;
    return lowest;
  }, null);
  const activeColor =
    activeTrim?.colors.find((c) => c.id === selectedColorId) ?? activeTrim?.colors[0] ?? null;
  const colors = activeTrim?.colors ?? [];
  const colorIndex = Math.max(0, colors.findIndex((color) => color.id === activeColor?.id));

  const totalPrice =
    toBigIntOrZero(activeTrim?.basePriceVnd) + toBigIntOrZero(activeColor?.surchargeVnd);
  const activeColorSurchargeLabel =
    activeColor && activeColor.surchargeVnd !== "0"
      ? `Phụ phí màu này: +${formatVND(activeColor.surchargeVnd)}`
      : "Đã bao gồm";
  const maxRange = Math.max(editorial?.rangeKm ?? 0, ...vehicle.trims.map((t) => t.rangeKm || 0));
  const readout = detailReadout({ seats: vehicle.seats, trim: activeTrim, editorial });
  const cutout = detailTurntableImage(vehicle, activeColor);
  const cutoutAlt = isDerivedColorImage(cutout) ? `${displayName} — ảnh catalog minh họa màu` : displayName;
  const story = detailStoryPower(readout.powerLabel);
  const heroStats = detailHeroStats({
    powerLabel: readout.powerLabel,
    accelLabel: readout.accelLabel,
    rangeKm: maxRange,
    seats: readout.seats,
  });
  const designImage = vehicle.gallery?.[0]?.src || heroImage;
  const eyebrow = editorial?.posterCategoryLabel ?? vehicle.bodyStyle ?? vehicle.category;
  const configuratorHref = `/configurator?${buildConfiguratorQuery({
    model: vehicle.slug,
    trimId: activeTrim?.id ?? "",
    colorId: activeColor?.id,
  })}`;
  const reviewAggregate = normalizeReviewAggregate(initialReviewAggregate);
  const hasReviewBadge = reviewAggregate !== null;
  const ratingText = reviewAggregate ? `${formatRatingVi(reviewAggregate.averageRating)}/5` : "";
  const reviewCountText = reviewAggregate ? reviewAggregate.count.toLocaleString("vi-VN") : "";
  const onRoadQuery = new URLSearchParams({ model: vehicle.slug });
  if (activeTrim) onRoadQuery.set("trimId", activeTrim.id);
  if (activeColor) onRoadQuery.set("colorId", activeColor.id);
  const onRoadHref = `/on-road?${onRoadQuery.toString()}`;

  const apiSpecSections = (vehicle.specGroups ?? []).map((group, index) => ({
    id: `api-${index}`,
    title: group.title,
    rows: group.rows,
  }));
  const specSections =
    apiSpecSections.length > 0
      ? apiSpecSections
      : [
          {
            id: "powertrain",
            title: "Động cơ & Pin",
            rows: [
              { label: "Hệ truyền động", value: powertrainLabelVi(vehicle.powertrain) },
              { label: "Công suất cực đại", value: readout.powerLabel ?? "—" },
              {
                label: "Dung lượng pin",
                value: activeTrim?.batteryKwh ? `${activeTrim.batteryKwh} kWh` : "—",
              },
              { label: "Tầm vận hành", value: maxRange > 0 ? `${maxRange} km` : "—" },
            ],
          },
        ];

  useEffect(() => {
    for (const color of colors) {
      const url = detailTurntableImage(vehicle, color);
      if (!url) continue;
      const image = new Image();
      image.src = url;
    }
  }, [activeTrim?.id]);

  const alertTrim = vehicle.trims.find((trim) => trim.id === alertTrimId) ?? null;
  const alertTrackedTrimId = alertTrim?.id ?? activeTrim?.id;
  const handleTestDriveClick = () => {
    if (fromPriceAlert) {
      track("price_alert_test_drive_click", { model: vehicle.slug, trimId: alertTrackedTrimId });
    }
  };
  const handlePdpCtaClick = () => {
    if (pdpCta.tracking) {
      trackExperimentClick("pdp_cta", pdpCta.group, { model: vehicle.slug });
    }
  };
  const warmSketchfabStage = () => {
    if (!sketchfabEmbed || typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent(SKETCHFAB_WARM_EVENT, { detail: { modelUid: sketchfabEmbed.modelUid } }),
    );
  };

  useEffect(() => {
    const sync = () => setPdpCta(assignmentFor("pdp_cta"));
    sync();
    window.addEventListener(GROWTH_READY_EVENT, sync);
    window.addEventListener(GROWTH_SESSION_EVENT, sync);
    window.addEventListener("ev-preferences", sync);
    window.addEventListener("ev-reset", sync);
    return () => {
      window.removeEventListener(GROWTH_READY_EVENT, sync);
      window.removeEventListener(GROWTH_SESSION_EVENT, sync);
      window.removeEventListener("ev-preferences", sync);
      window.removeEventListener("ev-reset", sync);
    };
  }, []);

  useEffect(() => {
    if (!pdpCtaGroup) return;
    trackExperimentImpression("pdp_cta", pdpCtaGroup, { model: vehicle.slug });
  }, [pdpCtaGroup, vehicle.slug]);

  useEffect(() => {
    if (alertTrim && alertTrim.id !== selectedTrimId) setSelectedTrimId(alertTrim.id);
  }, [alertTrim, selectedTrimId]);

  useEffect(() => {
    if (!fromPriceAlert || !vehicle.slug || !alertTrackedTrimId) return;
    const send = () => {
      if (alertTracked.current) return;
      if (track("price_alert_open", { model: vehicle.slug, trimId: alertTrackedTrimId })) {
        alertTracked.current = true;
      }
    };
    send();
    window.addEventListener(GROWTH_READY_EVENT, send);
    window.addEventListener("ev-preferences", send);
    return () => {
      window.removeEventListener(GROWTH_READY_EVENT, send);
      window.removeEventListener("ev-preferences", send);
    };
  }, [fromPriceAlert, vehicle.slug, alertTrackedTrimId]);

  const cycleColor = (delta: number) => {
    if (colors.length === 0) return;
    const next = (colorIndex + delta + colors.length) % colors.length;
    selectColor(colors[next].id);
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FAFAFA] pb-[calc(6.5rem+env(safe-area-inset-bottom))] text-[#111111] lg:pb-0">
      <Suspense fallback={null}>
        <PriceAlertParam onFromChange={setFromPriceAlert} onTrimChange={setAlertTrimId} />
      </Suspense>
      <section className="relative bg-[#FAFAFA] px-4 pb-12 pt-24 sm:px-6 lg:px-8 lg:pb-16 lg:pt-28">
        <div className="mx-auto max-w-[1280px]">
          <Link href="/vehicles" className="-my-1 mb-4 inline-flex min-h-11 items-center gap-2 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#666666] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2">
            <ArrowLeft className="h-3.5 w-3.5" />
            Danh mục
          </Link>
          {fromPriceAlert && !alertDismissed && (
            <div
              role="status"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#D01828]/20 bg-[#FFF5F5] px-4 py-4 text-xs font-medium text-[#7A121C]"
            >
              <p>Bạn đến từ thông báo giảm giá — giá niêm yết hiện tại có thể đã thay đổi.</p>
              <button
                type="button"
                aria-label="Đóng thông báo giảm giá"
                onClick={() => setAlertDismissed(true)}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full hover:bg-[#D01828]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="relative grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-6">
            <div className="pointer-events-none absolute -top-6 left-0 z-10 hidden select-none lg:block">
              <span aria-hidden="true" className="text-[120px] font-extrabold leading-none tracking-[-0.04em] text-[#E2E2E2]">01</span>
            </div>
            <div className="relative flex items-center justify-center py-6 lg:col-span-7 lg:py-10">
              <div className="mx-auto flex h-[280px] w-[70%] max-w-[360px] flex-col bg-[#EAEAEA] p-5 sm:h-[380px] lg:h-[440px]" aria-hidden="true">
                <span className="ml-auto text-right text-[10px] font-bold uppercase leading-relaxed tracking-[0.2em] text-[#555555]">
                  {eyebrow}
                  <br />
                  {displayName}
                </span>
              </div>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <ColorStage
                  src={cutout}
                  alt={cutoutAlt}
                  hex={activeColor?.hex}
                  className="relative w-full max-w-[650px]"
                  imageClassName="h-auto max-h-[370px] w-full object-contain drop-shadow-[0_18px_22px_rgba(0,0,0,0.14)] sm:max-h-[410px]"
                  sizes="(max-width: 768px) 90vw, (max-width: 1280px) 55vw, 650px"
                />
              </div>
            </div>
            <div className="relative z-20 lg:col-span-5 lg:pl-4">
              <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.22em] text-[#D01828]">{eyebrow}</p>
              <h1 className="text-4xl uppercase leading-[1.06] tracking-[-0.02em] text-[#111111] sm:text-5xl xl:text-[56px]">
                <span className="block font-extrabold">{displayName}</span>
                <span className="mt-1 block font-light">{activeTrim?.name ?? vehicle.category}</span>
              </h1>
              {hasReviewBadge ? (
                <Link
                  href="#reviews"
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border border-black/10 bg-white px-4 text-xs font-semibold text-[#111111] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  <span aria-hidden="true" className="text-[#D01828]">★</span>
                  <span>
                    {ratingText} · {reviewCountText} đánh giá
                  </span>
                </Link>
              ) : null}
              <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#666666]">{story.body}</p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href={configuratorHref}
                  onClick={handlePdpCtaClick}
                  className="inline-flex min-h-12 items-center gap-3 rounded-full bg-[#D01828] px-7 py-3 text-xs font-bold uppercase tracking-[0.14em] text-white shadow-[0_14px_30px_-10px_rgba(208,24,40,0.55)] transition hover:-translate-y-0.5 hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 motion-reduce:hover:translate-y-0"
                >
                  {pdpCta.tracking && pdpCta.group === "variant" ? "Giữ chỗ & nhận báo giá" : "Đặt cọc giữ chỗ"}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href={`/test-drive?model=${vehicle.slug}`}
                  onClick={handleTestDriveClick}
                  className="inline-flex min-h-12 items-center gap-2 rounded-full border border-[#111111]/20 bg-white px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#111111] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  Đăng ký lái thử
                </Link>
                <SaveVehicleButton slug={vehicle.slug} />
                {activeTrim && (
                  <AddToCartButton key={activeTrim.id} trimId={activeTrim.id} modelName={vehicle.name + " · " + activeTrim.name} />
                )}
                {activeTrim && (
                  <LazyModuleBoundary fallback={(retry) => <GarageActionsError onRetry={retry} />}>
                    <GarageActions
                      key={activeTrim.id}
                      detail
                      returnTo={`/vehicles/${vehicle.slug}`}
                      title={vehicle.name + " · " + activeTrim.name}
                      selection={{ model: vehicle.slug, trimId: activeTrim.id }}
                    />
                  </LazyModuleBoundary>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                {activeColor ? (
                  <span className="text-xs font-semibold text-[#666666]">
                    Màu đang xem: <strong className="text-[#111111]">{getDisplayColorName(activeColor.name)}</strong>
                  </span>
                ) : null}
                <Link
                  href={`/compare?models=${vehicle.slug}`}
                  className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.1em] text-[#111111] underline-offset-4 transition hover:text-[#D01828] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  So sánh xe
                </Link>
                {hasInteractiveModel ? (
                  <a
                    href="#configurator"
                    onPointerEnter={warmSketchfabStage}
                    onFocus={warmSketchfabStage}
                    onClick={warmSketchfabStage}
                    className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.1em] text-[#D01828] underline-offset-4 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                  >
                    {sketchfabEmbed ? "Xem mô hình 3D Sketchfab" : "Xem mô hình 3D theo màu"}
                  </a>
                ) : null}
              </div>
              <nav aria-label="Chi phí và mua xe" className="mt-5 flex flex-wrap gap-2">
                <Link href={onRoadHref} className={TRANSPARENCY_LINK_CLASS}>
                  Chi phí lăn bánh
                </Link>
                {costPreview === true && activeTrim ? (
                  <Link
                    href={`/finance?model=${encodeURIComponent(vehicle.slug)}&trimId=${encodeURIComponent(activeTrim.id)}#cost`}
                    className={TRANSPARENCY_LINK_CLASS}
                  >
                    Trả góp &amp; chi phí sở hữu
                  </Link>
                ) : null}
                <Link href="/trade-in" className={TRANSPARENCY_LINK_CLASS}>
                  Thu cũ đổi mới
                </Link>
                <Link href="/dealers" className={TRANSPARENCY_LINK_CLASS}>
                  Đại lý &amp; showroom
                </Link>
              </nav>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 items-center gap-6 border-t border-black/[0.06] pt-6 md:grid-cols-12 lg:mt-14">
            <div className="md:col-span-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#666666]">
              {fromPrice ? `Từ ${formatVND(fromPrice)}` : ""}
            </div>
            <div className="flex flex-wrap items-center gap-6 md:col-span-6 md:justify-center sm:gap-8">
              {heroStats.map((stat) => (
                <div key={stat.label} className="flex items-center gap-4">
                  <span className="h-10 w-[1.5px] bg-[#D01828]" aria-hidden="true" />
                  <div>
                    <p className="text-xl font-extrabold tabular-nums leading-none text-[#111111] sm:text-2xl">{stat.value}</p>
                    <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#666666]">{stat.label}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 md:col-span-3 md:justify-end">
              <button type="button" onClick={() => cycleColor(-1)} aria-label="Màu xe trước" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-black/15 bg-white transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[46px] text-center text-sm font-bold tabular-nums tracking-[0.14em]">
                {colors.length ? colorIndex + 1 : 0}/{Math.max(colors.length, 1)}
              </span>
              <button type="button" onClick={() => cycleColor(1)} aria-label="Màu xe tiếp theo" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-black/15 bg-white transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-black/[0.04] bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="relative z-10 pt-8 lg:col-span-5">
            <span aria-hidden="true" className="absolute -left-2 -top-4 z-0 text-[88px] font-extrabold leading-none tracking-[-0.04em] text-[#E2E2E2] sm:text-[120px]">02</span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.22em] text-[#D01828]">Hiệu năng vận hành</p>
              <h2 className="text-2xl uppercase leading-[1.18] tracking-[-0.015em] text-[#111111] sm:text-3xl lg:text-[34px]">
                <span className="block font-extrabold">Truyền động</span>
                <span className="mt-1 block font-light">điện thông minh</span>
              </h2>
              <p className="mt-5 text-[15px] leading-relaxed text-[#666666]">{story.body}</p>
              <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#111111]">{story.caption}</p>
            </div>
          </div>
          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-[24px] bg-[#F2F2F2] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.16)] lg:rounded-l-[36px]">
              <img
                src={designImage}
                srcSet={designImage ? getResponsiveImageSrcSet(designImage) : undefined}
                sizes="(max-width: 1024px) 100vw, 58vw"
                alt={displayName}
                loading="lazy"
                decoding="async"
                className="h-[300px] w-full object-cover sm:h-[400px] lg:h-[440px]"
              />
            </div>
          </div>
        </div>
      </section>

      <section id="configurator" className="scroll-mt-24 border-t border-black/[0.04] bg-[#F2F2F2] px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-[1280px]">
          <div className="relative mb-12 pt-8">
            <span aria-hidden="true" className="pointer-events-none absolute -left-2 -top-4 z-0 select-none text-[88px] font-extrabold leading-[0.88] tracking-[-0.04em] text-[#E2E2E2] sm:text-[120px]">03</span>
            <div className="relative z-10 pl-4 sm:pl-8">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.22em] text-[#D01828]">Cấu hình cá nhân hóa</p>
              <h2 className="text-2xl uppercase leading-[1.15] tracking-[-0.015em] text-[#111111] sm:text-3xl lg:text-[36px]">
                <span className="font-extrabold">Chọn phiên bản </span>
                <span className="font-light">& màu ngoại thất</span>
              </h2>
            </div>
          </div>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-6">
              <div className="flex min-h-[340px] flex-col items-center justify-center rounded-[24px] bg-white p-6 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:min-h-[420px] sm:p-10">
                <LazyModuleBoundary
                  fallback={(retry) => (
                    <StageError posterImage={cutout} alt={cutoutAlt} onRetry={retry} />
                  )}
                >
                  <StageSuspenseBoundary>
                    <PaintStage3D
                      slug={vehicle.slug}
                      accentHex={activeColor?.hex}
                      colorName={activeColor ? getDisplayColorName(activeColor.name) : null}
                      colorChangeSeq={colorChangeSeq}
                      posterImage={cutout}
                      className="w-full max-w-[560px]"
                      imageClassName="h-auto w-full object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.12)]"
                    />
                  </StageSuspenseBoundary>
                </LazyModuleBoundary>
                <div className="mt-6 flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-black/[0.06] pt-4 text-xs">
                  <span className="font-semibold uppercase tracking-[0.12em] text-[#666666]">Màu đang chọn</span>
                  <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                    <span className="font-bold text-[#111111]">{getDisplayColorName(activeColor?.name)}</span>
                    <span className="text-[11px] font-semibold tabular-nums text-[#666666]">{activeColorSurchargeLabel}</span>
                  </span>
                </div>
              </div>
            </div>
            <div className="space-y-7 lg:col-span-6">
              <div>
                <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#666666]">1. Chọn phiên bản</p>
                <div className={`grid grid-cols-1 gap-3 ${vehicle.trims.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
                  {vehicle.trims.map((trim) => {
                    const selected = trim.id === activeTrim?.id;
                    return (
                      <button
                        key={trim.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedTrimId(trim.id);
                          selectColor(trim.colors[0]?.id ?? "", false);
                        }}
                        className={`rounded-[18px] p-4 text-left transition ${
                          selected
                            ? "bg-white shadow-[0_14px_30px_-12px_rgba(208,24,40,0.28)] ring-2 ring-[#D01828]"
                            : "bg-white/75 shadow-[0_6px_20px_-10px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.06] hover:bg-white"
                        }`}
                      >
                        <span className="text-[11px] font-extrabold uppercase tracking-[0.06em]">{trim.name}</span>
                        <p className="mt-2 text-sm font-extrabold tabular-nums">{formatVND(trim.basePriceVnd)}</p>
                        <p className="mt-1 text-[11px] tabular-nums text-[#666666]">
                          {trim.powerHp ? `${trim.powerHp} HP • ` : ""}
                          {trim.rangeKm} km
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
              {colors.length > 0 && (
                <div>
                  <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#666666]">2. Màu ngoại thất ({colors.length})</p>
                  <div className="flex flex-wrap items-center gap-4">
                    {colors.map((color) => {
                      const selected = color.id === activeColor?.id;
                      return (
                        <button
                          key={color.id}
                          type="button"
                          aria-label={getDisplayColorName(color.name)}
                          aria-pressed={selected}
                          title={`${getDisplayColorName(color.name)}${color.surchargeVnd !== "0" ? ` (+${formatVND(color.surchargeVnd)})` : ""}`}
                          onClick={() => selectColor(color.id)}
                          className={`flex h-11 w-11 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 ${
                            selected ? "scale-110 ring-2 ring-[#D01828] ring-offset-4 ring-offset-[#F2F2F2]" : "ring-1 ring-black/15 hover:scale-105"
                          }`}
                          style={{ backgroundColor: color.hex }}
                        >
                          {selected ? <Check className="h-4 w-4" style={{ color: swatchInk(color.hex) }} /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D01828]">Giá niêm yết cấu hình</p>
                  <p className="mt-1 text-3xl font-extrabold tabular-nums sm:text-4xl">{formatVND(totalPrice.toString())}</p>
                </div>
                <Link
                  href={configuratorHref}
                  className="inline-flex min-h-12 items-center gap-4 rounded-full bg-[#D01828] px-8 py-4 text-xs font-bold uppercase tracking-[0.14em] text-white shadow-[0_14px_30px_-10px_rgba(208,24,40,0.48)] hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  Đặt cọc giữ chỗ
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-black/[0.04] bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <LazyModuleBoundary fallback={(retry) => <FinancingCalculatorError onRetry={retry} />}>
            <FinancingCalculator priceVnd={totalPrice.toString()} accent="red" />
          </LazyModuleBoundary>
        </div>
      </section>

      <section className="border-t border-black/[0.04] bg-[#FAFAFA] px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1280px]">
          <div className="text-center">
            <button
              type="button"
              aria-expanded={specsOpen}
              onClick={() => setSpecsOpen((open) => !open)}
              className="inline-flex items-center gap-4 rounded-full border border-[#111111] px-8 py-4 text-xs font-bold uppercase tracking-[0.14em] transition hover:bg-[#111111] hover:text-white"
            >
              {specsOpen ? "Thu gọn thông số kỹ thuật" : "Xem tất cả thông số"}
              <ArrowRight className={`h-4 w-4 transition-transform ${specsOpen ? "rotate-90" : ""}`} />
            </button>
          </div>
          {specsOpen && (
            <div className="mt-10 rounded-[20px] bg-white p-6 shadow-[0_18px_48px_-20px_rgba(0,0,0,0.08)] sm:p-8 lg:p-10">
              <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
                {specSections.map((section) => (
                  <div key={section.id}>
                    <h3 className="border-b border-black/10 pb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#D01828]">{section.title}</h3>
                    <dl className="mt-4 space-y-3">
                      {section.rows.map((row) => (
                        <div key={row.label} className="flex justify-between gap-4 text-xs">
                          <dt className="text-[#666666]">{row.label}</dt>
                          <dd className="text-right font-bold">{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </div>
          )}
          {(vehicle.gallery?.length ?? 0) > 1 && (
            <div className="mt-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {vehicle.gallery?.slice(1).map((image) => (
                <figure key={image.src} className="overflow-hidden rounded-[20px] bg-white">
                  <img
                    src={image.src}
                    srcSet={getResponsiveImageSrcSet(image.src)}
                    sizes="(max-width: 640px) 50vw, 25vw"
                    alt={image.label}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[4/3] w-full object-cover"
                  />
                  <figcaption className="px-3 py-2 text-xs text-[#666666]">{image.label}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </section>
      <LazyModuleBoundary
        key={vehicle.id}
        fallback={(retry) => <ReviewsSectionError onRetry={retry} />}
      >
        <div className="[&>section]:scroll-mt-24">
          <ReviewsSection key={vehicle.id} modelId={vehicle.id} vehicleSlug={vehicle.slug} />
        </div>
      </LazyModuleBoundary>
      <RelatedVehicles slug={vehicle.slug} />
      <VehicleAiPanel name={displayName} slug={vehicle.slug} />

      <div
        role="region"
        aria-label="Thao tác nhanh đặt cọc và lái thử"
        data-mobile-sticky-cta="true"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/95 shadow-[0_-12px_30px_-18px_rgba(0,0,0,0.35)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto max-w-[1280px] pb-[calc(0.5rem+env(safe-area-inset-bottom))] pl-3 pr-[5.25rem] pt-2 sm:pl-4">
          <p className="mb-1.5 truncate text-[11px] font-semibold text-[#666666]">
            {activeTrim?.name ?? vehicle.category} ·{" "}
            <span className="tabular-nums text-[#111111]">{formatVND(totalPrice.toString())}</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href={configuratorHref}
              aria-label="Đặt cọc giữ chỗ"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[#D01828] px-3 text-xs font-bold uppercase tracking-[0.08em] text-white transition hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Đặt cọc
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              href={`/test-drive?model=${vehicle.slug}`}
              onClick={handleTestDriveClick}
              aria-label="Đăng ký lái thử"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#111111]/20 bg-white px-3 text-xs font-bold uppercase tracking-[0.08em] text-[#111111] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Lái thử
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
