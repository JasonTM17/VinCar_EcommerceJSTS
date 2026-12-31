import Link from "next/link";
import { Car, Search } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { VehicleCard } from "@/components/vehicles/VehicleCard";
import { JsonLd } from "@/components/seo/JsonLd";
import { getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import {
  breadcrumbJsonLd as buildBreadcrumbJsonLd,
  normalizeReviewAggregate,
  vehicleCollectionJsonLd,
  type VehicleReviewAggregate,
} from "@/lib/seo";

const REVIEW_SUMMARY_MAX_MODELS = 20;

export const revalidate = 60;

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

type ReviewSummaryRow = { modelId?: unknown; averageRating?: unknown; count?: unknown };

/** Validated card badges from summary rows; invalid/missing entries are omitted, never 0 stars. */
function buildReviewAggregates(rows: unknown): Map<string, VehicleReviewAggregate> {
  const reviewAggregates = new Map<string, VehicleReviewAggregate>();
  if (!Array.isArray(rows)) return reviewAggregates;
  for (const row of rows as ReviewSummaryRow[]) {
    if (typeof row?.modelId !== "string") continue;
    const aggregate = normalizeReviewAggregate(row);
    if (aggregate) reviewAggregates.set(row.modelId, aggregate);
  }
  return reviewAggregates;
}

/**
 * Legacy/rolling-deploy fallback for APIs that predate the combined
 * `includeReviewSummary=1` response. Fail-closed: a summary failure leaves
 * every card without a rating badge, never at 0 stars.
 */
async function fetchReviewAggregates(vehicles: Vehicle[]): Promise<Map<string, VehicleReviewAggregate>> {
  const reviewAggregates = new Map<string, VehicleReviewAggregate>();
  try {
    const modelIds = vehicles.map((vehicle) => vehicle.id).filter(Boolean).slice(0, REVIEW_SUMMARY_MAX_MODELS);
    if (modelIds.length > 0) {
      const payload = await apiFetch<{ data?: ReviewSummaryRow[] }>(
        `/vehicles/reviews/summary?modelIds=${modelIds.map((id) => encodeURIComponent(id)).join(",")}`,
        { next: { revalidate: 60 } },
      );
      return buildReviewAggregates(payload?.data);
    }
  } catch {
    reviewAggregates.clear();
  }
  return reviewAggregates;
}

export default async function Vehicles({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.q) qs.set("q", sp.q);
  if (sp.category) qs.set("category", sp.category);
  qs.set("limit", "50");
  qs.set("includeReviewSummary", "1");

  let vehicles: Vehicle[] = [];
  // A failed API call must not render as "no cars found" — track it separately.
  let loadError = false;
  // Present (even empty) means the combined response is authoritative; null = legacy API fallback.
  let embeddedReviewSummaries: unknown[] | null = null;

  try {
    const data = await apiFetch<{
      data: Vehicle[];
      meta: { total: number };
      reviewSummaries?: unknown;
    }>(`/vehicles?${qs}`, {
      next: { revalidate: 60 },
    });
    vehicles = data.data.filter((v) => isShowroomVehicle(v.slug));
    if (Array.isArray(data.reviewSummaries)) embeddedReviewSummaries = data.reviewSummaries;
  } catch {
    loadError = true;
  }

  // Published-review summaries for the showroom cards, from the single combined
  // response or the legacy batch endpoint during rolling deploys.
  const reviewAggregates =
    vehicles.length > 0
      ? embeddedReviewSummaries !== null
        ? buildReviewAggregates(embeddedReviewSummaries)
        : await fetchReviewAggregates(vehicles)
      : new Map<string, VehicleReviewAggregate>();

  const retryParams = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.category ? { category: sp.category } : {}) });
  const retryHref = `/vehicles${retryParams.toString() ? `?${retryParams.toString()}` : ""}`;

  const collectionLd = vehicleCollectionJsonLd(
    {
      name: "Danh sách xe điện Lạc Việt EV",
      description:
        "Danh sách xe điện Lạc Việt EV với giá niêm yết, thông số kỹ thuật theo từng phiên bản và công cụ so sánh.",
      items: vehicles.map((vehicle) => ({
        name: getDisplayVehicleName(vehicle.slug, vehicle.name),
        url: `${SITE_URL}/vehicles/${vehicle.slug}`,
      })),
    },
    SITE_URL,
  );
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Trang chủ", url: `${SITE_URL}/` },
    { name: "Danh sách xe", url: `${SITE_URL}/vehicles` },
  ]);

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-12">
      <JsonLd data={breadcrumbLd} />
      <JsonLd data={collectionLd} />
      <div className="border-b border-slate-200 pb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-2">
          BỘ SƯU TẬP Ô TÔ ĐIỆN LẠC VIỆT EV
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Danh Sách Dòng Xe LẠC VIỆT EV
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
          Toàn bộ dải sản phẩm xe thuần điện thiết kế cho đường phố Việt Nam — minh bạch sức chở, thực tải, cự ly vận hành và đặt cọc trực tuyến.
        </p>

        <form className="mt-6 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              name="q"
              aria-label="Tìm theo tên xe"
              defaultValue={sp.q ?? ""}
              placeholder="Tìm theo tên xe (Sport GT, 5 SUV, 7 MPV, Mini M4...)"
              className="w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder:text-slate-500 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            />
          </div>

          <select
            name="category"
            aria-label="Lọc theo phân khúc xe"
            defaultValue={sp.category ?? ""}
            className="rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs text-slate-700 font-medium focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
          >
            <option value="">Tất cả phân khúc</option>
            <option value="SUV">SUV điện</option>
            <option value="Sedan">Sedan điện</option>
            <option value="Hatchback">Hatchback đô thị</option>
            <option value="Coupe">Coupé thể thao</option>
            <option value="MPV">MPV 7 chỗ</option>
            <option value="Pickup">Bán tải điện</option>
            <option value="Mini">Xe mini đô thị</option>
            <option value="Van">Van tải điện</option>
          </select>

          <button
            type="submit"
            className="rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
          >
            Lọc kết quả
          </button>

          {(sp.q || sp.category) && (
            <Link
              href="/vehicles"
              className="rounded-full border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Xóa bộ lọc
            </Link>
          )}
        </form>
      </div>

      {loadError ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-red-200 mt-8">
          <Car className="w-10 h-10 text-red-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tải được dữ liệu, vui lòng thử lại.</p>
          <a
            href={retryHref}
            className="mt-4 inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors"
          >
            Thử lại
          </a>
        </div>
      ) : vehicles.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 mt-8">
          <Car className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tìm thấy dòng xe phù hợp.</p>
          <Link href="/vehicles" className="mt-4 inline-block text-xs text-[#0066CC] font-semibold hover:underline">
            Xem toàn bộ xe
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((v) => (
            <VehicleCard key={v.id} vehicle={v} reviewAggregate={reviewAggregates.get(v.id) ?? null} />
          ))}
        </div>
      )}

      <div className="mt-8 pt-4 border-t border-slate-200 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>{loadError ? "Dữ liệu đang được cập nhật" : `Tổng cộng ${vehicles.length} dòng xe đang niêm yết`}</span>
        <span>Hưởng trọn ưu đãi lệ phí trước bạ 0% cho xe thuần điện</span>
      </div>
    </main>
  );
}
