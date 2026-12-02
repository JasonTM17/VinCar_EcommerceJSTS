import type { Metadata } from "next";
import Link from "next/link";
import { apiFetch, type Vehicle } from "@/lib/api";
import { VehicleDetailClient } from "@/components/vehicles/VehicleDetailClient";
import { JsonLd } from "@/components/seo/JsonLd";
import { getDisplayVehicleName, getHeroImage, getRealGalleryViews } from "@/lib/car-assets";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const canonical = `/vehicles/${slug}`;
  try {
    const vehicle = await apiFetch<Vehicle>(`/vehicles/${slug}`);
    const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
    const baseTrim = vehicle.trims[0];
    const priceText = baseTrim
      ? `giá từ ${Number(baseTrim.basePriceVnd).toLocaleString("vi-VN")} ₫`
      : "ưu đãi chuyển đổi xanh";
    const description = `${displayName} (${vehicle.category} ${vehicle.seats} chỗ), ${priceText}, tầm di chuyển đến ${baseTrim?.rangeKm ?? 400} km/lần sạc. Đặt cọc trực tuyến hoặc đăng ký lái thử tại Lạc Việt EV.`;
    const heroImage = getHeroImage(vehicle.slug)?.src;
    // Social crawlers prefer opaque JPGs over the transparent webp cutouts:
    // prefer a real gallery photo, then the hero cutout.
    const realPhoto = getRealGalleryViews(vehicle.slug)?.[0];
    const ogImage = realPhoto
      ? { url: `${SITE_URL}${realPhoto.src}`, width: realPhoto.width, height: realPhoto.height, alt: realPhoto.label || displayName }
      : heroImage
        ? { url: `${SITE_URL}${heroImage}`, alt: displayName }
        : null;
    return {
      title: `${displayName} — Giá bán, thông số & đặt cọc`,
      description,
      // Self-canonical overrides the /vehicles listing canonical inherited from
      // the parent layout — without this every detail page would collapse into /vehicles.
      alternates: { canonical },
      openGraph: {
        title: `${displayName} — Giá bán, thông số & đặt cọc | Lạc Việt EV`,
        description,
        url: canonical,
        type: "website",
        ...(ogImage ? { images: [ogImage] } : {}),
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
    vehicle = await apiFetch<Vehicle>(`/vehicles/${slug}`);
  } catch {
    vehicle = null;
  }

  if (!vehicle) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-24 text-center">
        <h1 className="font-display text-3xl font-medium text-slate-900">Không tìm thấy mẫu xe này</h1>
        <p className="mt-2 text-sm text-slate-500">Mẫu xe không tồn tại hoặc đã ngừng kinh doanh.</p>
        <Link
          href="/vehicles"
          className="mt-6 inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-6 py-3 transition"
        >
          Về danh sách xe
        </Link>
      </main>
    );
  }

  const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
  const heroImage = getHeroImage(vehicle.slug)?.src;
  const baseTrim = vehicle.trims[0];
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: displayName,
    ...(heroImage ? { image: `${SITE_URL}${heroImage}` } : {}),
    description: `${displayName} là mẫu xe điện ${vehicle.category} ${vehicle.seats} chỗ của Lạc Việt EV, tầm di chuyển đến ${baseTrim?.rangeKm ?? 400} km mỗi lần sạc.`,
    url: `${SITE_URL}/vehicles/${vehicle.slug}`,
    brand: { "@type": "Brand", name: "Lạc Việt EV" },
    ...(baseTrim
      ? {
          offers: {
            "@type": "Offer",
            price: Number(baseTrim.basePriceVnd),
            priceCurrency: "VND",
            availability: "https://schema.org/InStock",
          },
        }
      : {}),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Danh sách xe", item: `${SITE_URL}/vehicles` },
      { "@type": "ListItem", position: 3, name: displayName, item: `${SITE_URL}/vehicles/${vehicle.slug}` },
    ],
  };

  return (
    <main>
      <JsonLd data={productJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <VehicleDetailClient vehicle={vehicle} />
    </main>
  );
}
