import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ApiError, apiFetch, type Vehicle } from "@/lib/api";
import { VehicleDetailClient } from "@/components/vehicles/VehicleDetailClient";
import { WaitlistCard } from "@/components/vehicles/WaitlistCard";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import { VehiclePromotions, type VehiclePromotion } from "@/components/vehicles/VehiclePromotions";
import { JsonLd } from "@/components/seo/JsonLd";
import { getCarImage, getDisplayVehicleName, getHeroImage, getRealGalleryViews } from "@/lib/car-assets";
import { schemaPrice } from "@/lib/commerce";
import { formatVND, toBigIntOrNull } from "@/lib/formatters";
import {
  absoluteUrl,
  breadcrumbJsonLd as buildBreadcrumbJsonLd,
  normalizeReviewAggregate,
  vehicleProductJsonLd,
  type VehicleReviewAggregate,
} from "@/lib/seo";

export const revalidate = 60;

type VehicleListResponse = { data?: Vehicle[] };

/**
 * Prerender every published model at build time so vehicle pages are served
 * from Vercel's CDN with ISR (revalidate 60s) instead of paying an origin/API
 * round-trip per request. A build-time API outage must not fail the build:
 * returning [] keeps the route dynamic-on-demand as before.
 */
export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  try {
    const payload = await apiFetch<VehicleListResponse>("/vehicles?limit=50", {
      timeoutMs: 20_000,
      next: { revalidate: 3600 },
    });
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    return rows
      .map((vehicle) => vehicle?.slug)
      .filter((slug): slug is string => typeof slug === "string" && /^[a-z0-9-]{1,80}$/.test(slug))
      .map((slug) => ({ slug }));
  } catch {
    return [];
  }
}

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

function trimHighlights(vehicle: Vehicle): { lowestPriceVnd: string | null; maxRangeKm: number } {
  let lowestPrice: bigint | null = null;
  let lowestPriceRaw: string | null = null;
  let maxRangeKm = 0;
  for (const trim of vehicle.trims) {
    const parsed = toBigIntOrNull(trim.basePriceVnd);
    if (parsed !== null && (lowestPrice === null || parsed < lowestPrice)) {
      lowestPrice = parsed;
      lowestPriceRaw = trim.basePriceVnd;
    }
    if (trim.rangeKm > maxRangeKm) maxRangeKm = trim.rangeKm;
  }
  return { lowestPriceVnd: lowestPriceRaw, maxRangeKm: maxRangeKm || 400 };
}

// generateMetadata and the page render share one request-scoped vehicle fetch.
// React cache does not share data between visitors or retain it across requests.
const getVehicle = cache(async (slug: string) =>
  apiFetch<Vehicle>(`/vehicles/${slug}`, { next: { revalidate: 60 } }),
);

type ReviewSummaryResponse = {
  data?: Array<{ modelId?: unknown; averageRating?: unknown; count?: unknown }>;
};

/**
 * Server-side published-review aggregate for Product JSON-LD and the hero badge.
 * Fail-closed: any API/parse failure or invalid aggregate returns null so the
 * detail page still renders without reviews and never fabricates a rating.
 */
async function fetchReviewAggregate(modelId: string): Promise<VehicleReviewAggregate | null> {
  try {
    const payload = await apiFetch<ReviewSummaryResponse>(
      `/vehicles/reviews/summary?modelIds=${encodeURIComponent(modelId)}`,
      { next: { revalidate: 60 } },
    );
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const match = rows.find((row) => row?.modelId === modelId);
    return normalizeReviewAggregate(match);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const canonical = `/vehicles/${slug}`;
  try {
    const vehicle = await getVehicle(slug);
    const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
    const { lowestPriceVnd, maxRangeKm } = trimHighlights(vehicle);
    const priceText = lowestPriceVnd
      ? `giá từ ${formatVND(lowestPriceVnd)}`
      : "ưu đãi chuyển đổi xanh";
    const description = `${displayName} (${vehicle.category} ${vehicle.seats} chỗ), ${priceText}, tầm di chuyển đến ${maxRangeKm} km/lần sạc. Đặt cọc trực tuyến hoặc đăng ký lái thử tại Lạc Việt EV.`;
    const heroImage = getHeroImage(vehicle.slug)?.src;
    // Social crawlers prefer opaque JPGs over the transparent webp cutouts:
    // prefer a real gallery photo, then the hero cutout, then the API-provided
    // card/hero image, then the brand mark fallback from getCarImage.
    const realPhoto = getRealGalleryViews(vehicle.slug)?.[0];
    const apiGallery = vehicle.gallery?.[0] ?? null;
    const apiImage = apiGallery?.src ?? vehicle.cardImage ?? vehicle.heroImage ?? null;
    const fallbackCardImage = getCarImage(vehicle.slug);
    const ogImage = realPhoto
      ? {
          url: absoluteUrl(realPhoto.src, SITE_URL) ?? SITE_URL,
          width: realPhoto.width,
          height: realPhoto.height,
          alt: realPhoto.label || displayName,
        }
      : heroImage
        ? { url: absoluteUrl(heroImage, SITE_URL) ?? SITE_URL, alt: displayName }
        : apiImage
          ? { url: absoluteUrl(apiImage, SITE_URL) ?? SITE_URL, alt: apiGallery?.label || displayName }
          : { url: absoluteUrl(fallbackCardImage, SITE_URL) ?? SITE_URL, alt: displayName };
    const socialTitle = `${displayName} — Giá bán, thông số & đặt cọc | Lạc Việt EV`;
    return {
      title: `${displayName} — Giá bán, thông số & đặt cọc`,
      description,
      keywords: [
        displayName,
        `${vehicle.category} điện`,
        `${vehicle.seats} chỗ`,
        "xe điện Lạc Việt EV",
        "giá xe điện",
        "đặt cọc xe điện",
      ],
      // Self-canonical overrides the /vehicles listing canonical inherited from
      // the parent layout — without this every detail page would collapse into /vehicles.
      alternates: { canonical },
      openGraph: {
        title: socialTitle,
        description,
        url: canonical,
        type: "website",
        images: [ogImage],
      },
      twitter: {
        card: "summary_large_image",
        title: socialTitle,
        description,
        images: [ogImage.url],
      },
    };
  } catch {
    return {
      title: "Chi tiết xe điện Lạc Việt EV",
      description: "Xem thông số kỹ thuật, giá bán và các phiên bản xe điện Lạc Việt EV.",
      alternates: { canonical },
    };
  }
}

export default async function Detail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let vehicle: Vehicle | null = null;

  try {
    vehicle = await getVehicle(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  if (!vehicle) {
    // Real 404 (not a soft-200 "not found" block) so crawlers drop dead URLs.
    notFound();
  }

  // Active promotions and review aggregate for this model; either fetch failing
  // must not break the page or invent ratings.
  const reviewAggregatePromise = fetchReviewAggregate(vehicle.id);
  let promotions: VehiclePromotion[] = [];
  try {
    const rows = await apiFetch<VehiclePromotion[]>(`/promotions?modelId=${vehicle.id}`, {
      next: { revalidate: 60 },
    });
    promotions = Array.isArray(rows) ? rows : [];
  } catch {
    promotions = [];
  }
  const reviewAggregate = await reviewAggregatePromise;

  const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
  const heroImage = vehicle.heroImage || vehicle.cardImage || getHeroImage(vehicle.slug)?.src;
  const { lowestPriceVnd, maxRangeKm } = trimHighlights(vehicle);
  const offerPrice = schemaPrice(lowestPriceVnd ?? undefined);
  const galleryImages = (vehicle.gallery ?? []).map((image) => image.src);
  const realGalleryImages = (getRealGalleryViews(vehicle.slug) ?? []).map((image) => image.src);
  const productDescription = `${displayName} là mẫu xe điện ${vehicle.category} ${vehicle.seats} chỗ của Lạc Việt EV, tầm di chuyển đến ${maxRangeKm} km mỗi lần sạc.`;
  const productJsonLd = vehicleProductJsonLd(
    {
      name: displayName,
      slug: vehicle.slug,
      description: productDescription,
      category: `${vehicle.category} ${vehicle.seats} chỗ`,
      imageUrls: [...realGalleryImages, heroImage, vehicle.heroImage, vehicle.cardImage, ...galleryImages],
      priceVnd: offerPrice,
      reviewAggregate,
    },
    SITE_URL,
  );
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Trang chủ", url: `${SITE_URL}/` },
    { name: "Danh sách xe", url: `${SITE_URL}/vehicles` },
    { name: displayName, url: `${SITE_URL}/vehicles/${vehicle.slug}` },
  ]);

  return (
    <main>
      <JsonLd data={productJsonLd} />
      <JsonLd data={breadcrumbLd} />
      <VehiclePromotions promotions={promotions} />
      <MarketingBannerStrip placement="VEHICLE_DETAIL" heading="Ưu đãi dành cho dòng xe này" showSkeleton={false} />
      <VehicleDetailClient vehicle={vehicle} initialReviewAggregate={reviewAggregate} />
      <WaitlistCard
        id="waitlist"
        model={{ id: vehicle.id, slug: vehicle.slug, name: vehicle.name }}
        trims={vehicle.trims.map((trim) => ({ id: trim.id, name: trim.name }))}
      />
    </main>
  );
}
