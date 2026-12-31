import { apiFetch, type Vehicle } from "@/lib/api";
import { VehiclesCatalog } from "@/components/vehicles/VehiclesCatalog";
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

export default async function Vehicles() {
  // Static/ISR page: only the fixed catalog query is fetched once. Search and
  // category filtering happens client-side from the prerendered catalog.
  const qs = new URLSearchParams();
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
  const reviewAggregateRecord: Record<string, VehicleReviewAggregate> = Object.fromEntries(reviewAggregates);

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
      <div>
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-2">
          BỘ SƯU TẬP Ô TÔ ĐIỆN LẠC VIỆT EV
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Danh Sách Dòng Xe LẠC VIỆT EV
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
          Toàn bộ dải sản phẩm xe thuần điện thiết kế cho đường phố Việt Nam — minh bạch sức chở, thực tải, cự ly vận hành và đặt cọc trực tuyến.
        </p>
      </div>

      <VehiclesCatalog vehicles={vehicles} reviewAggregates={reviewAggregateRecord} loadError={loadError} />
    </main>
  );
}
