import type { Metadata } from "next";
import { LACVIET_INFO } from "./constants.ts";

export const SEO_BRAND = "Lạc Việt EV";
const BRAND_LOGO_PATH = "/assets/brand/lv-mark-512.png";

/**
 * Metadata for a static storefront route: page title/description, its own
 * canonical path, and matching OpenGraph/Twitter cards (otherwise the root
 * layout's generic social title/description would leak onto every page).
 */
export function storefrontPageMetadata(input: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const socialTitle = `${input.title} | ${SEO_BRAND}`;
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: input.path },
    openGraph: {
      title: socialTitle,
      description: input.description,
      url: input.path,
      type: "website",
      locale: "vi_VN",
      siteName: SEO_BRAND,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: input.description,
    },
  };
}

/** Resolves a site-relative asset path against the configured absolute site origin. */
export function absoluteUrl(path: string | null | undefined, siteUrl: string): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = siteUrl.replace(/\/+$/, "");
  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

function dedupeAbsoluteUrls(paths: Array<string | null | undefined>, siteUrl: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const path of paths) {
    const url = absoluteUrl(path, siteUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

/** Store-wide AutoDealer entity shared by every storefront page. */
export function organizationJsonLd(siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, "");
  const logo = absoluteUrl(BRAND_LOGO_PATH, base);
  return {
    "@context": "https://schema.org",
    "@type": "AutoDealer",
    "@id": `${base}/#organization`,
    name: SEO_BRAND,
    url: base,
    logo,
    image: logo,
    description: LACVIET_INFO.fullName,
    email: LACVIET_INFO.email,
    telephone: LACVIET_INFO.hotline.replace(/\s+/g, ""),
    address: {
      "@type": "PostalAddress",
      streetAddress: LACVIET_INFO.headquarters,
      addressLocality: "Thành phố Hồ Chí Minh",
      addressCountry: "VN",
    },
    areaServed: { "@type": "Country", name: "Việt Nam" },
    priceRange: "$$",
    sameAs: [LACVIET_INFO.zaloOaUrl],
    contactPoint: {
      "@type": "ContactPoint",
      telephone: LACVIET_INFO.hotline.replace(/\s+/g, ""),
      contactType: "customer support",
      availableLanguage: "Vietnamese",
      areaServed: "VN",
    },
  };
}

/** Site-wide WebSite entity with the vehicle search action. */
export function websiteJsonLd(siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${base}/#website`,
    name: SEO_BRAND,
    url: base,
    inLanguage: "vi-VN",
    publisher: { "@id": `${base}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: `${base}/vehicles?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function breadcrumbJsonLd(items: Array<{ name: string; url: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export type VehicleReviewAggregate = {
  averageRating: number;
  count: number;
};

/**
 * Single honesty gate for review aggregates used by JSON-LD and storefront
 * badges: a positive integer review count and a finite 1..5 average are
 * required, otherwise the aggregate is treated as absent (never a fake 0-star).
 */
export function normalizeReviewAggregate(input: unknown): VehicleReviewAggregate | null {
  if (!input || typeof input !== "object") return null;
  const { averageRating, count } = input as { averageRating?: unknown; count?: unknown };
  if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) return null;
  if (typeof averageRating !== "number" || !Number.isFinite(averageRating) || averageRating < 1 || averageRating > 5) {
    return null;
  }
  return { averageRating, count };
}

/** schema.org AggregateRating, omitted unless the aggregate is real and valid. */
function vehicleAggregateRatingJsonLd(input: unknown) {
  const aggregate = normalizeReviewAggregate(input);
  if (!aggregate) return null;
  // At most 2 decimals, rounded numerically rather than string-truncated.
  const ratingValue = Math.round(aggregate.averageRating * 100) / 100;
  if (!Number.isFinite(ratingValue) || ratingValue < 1 || ratingValue > 5) return null;
  return {
    "@type": "AggregateRating",
    ratingValue,
    reviewCount: aggregate.count,
    bestRating: 5,
    worstRating: 1,
  };
}

export type VehicleProductSeoInput = {
  name: string;
  slug: string;
  description: string;
  category?: string | null;
  imageUrls?: Array<string | null | undefined>;
  /** Integer VND digit string; anything else omits the Offer. */
  priceVnd?: string | null;
  /** Published-review aggregate; omitted from JSON-LD unless count > 0 and 1..5 average. */
  reviewAggregate?: VehicleReviewAggregate | null;
};

/**
 * Product + Offer structured data for a published vehicle detail page.
 * Availability is intentionally omitted: the public API does not expose
 * per-dealer stock, so claiming InStock would be untrue. AggregateRating is
 * likewise omitted unless real published reviews exist.
 */
export function vehicleProductJsonLd(input: VehicleProductSeoInput, siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, "");
  const url = `${base}/vehicles/${input.slug}`;
  const images = dedupeAbsoluteUrls(input.imageUrls ?? [], base).slice(0, 8);
  const price = input.priceVnd && /^\d+$/.test(input.priceVnd) && input.priceVnd !== "0" ? input.priceVnd : null;
  const aggregateRating = vehicleAggregateRatingJsonLd(input.reviewAggregate);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    sku: input.slug,
    description: input.description,
    url,
    ...(input.category ? { category: input.category } : {}),
    ...(images.length > 0 ? { image: images } : {}),
    brand: { "@type": "Brand", name: SEO_BRAND },
    ...(aggregateRating ? { aggregateRating } : {}),
    ...(price
      ? {
          offers: {
            "@type": "Offer",
            url,
            price,
            priceCurrency: "VND",
            itemCondition: "https://schema.org/NewCondition",
            seller: { "@type": "AutoDealer", name: SEO_BRAND },
          },
        }
      : {}),
  };
}

export type CmsArticleSeoInput = {
  slug: string;
  headline: string;
  description?: string | null;
  publishedAt?: string | null;
  modifiedAt?: string | null;
  imageUrls?: Array<string | null | undefined>;
};

/** Article structured data for a published CMS page. */
export function cmsArticleJsonLd(input: CmsArticleSeoInput, siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, "");
  const url = `${base}/cms/${input.slug}`;
  const images = dedupeAbsoluteUrls(input.imageUrls ?? [], base);
  const logo = absoluteUrl(BRAND_LOGO_PATH, base);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.headline,
    ...(input.description ? { description: input.description } : {}),
    ...(input.publishedAt ? { datePublished: input.publishedAt } : {}),
    ...(input.modifiedAt ? { dateModified: input.modifiedAt } : {}),
    ...(images.length > 0 ? { image: images } : {}),
    inLanguage: "vi-VN",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    author: { "@type": "Organization", name: SEO_BRAND, url: base },
    publisher: {
      "@type": "Organization",
      name: SEO_BRAND,
      url: base,
      ...(logo ? { logo: { "@type": "ImageObject", url: logo } } : {}),
    },
    isPartOf: { "@type": "WebSite", name: SEO_BRAND, url: base },
  };
}

/** CollectionPage + ItemList for any listing hub (vehicles, CMS articles...). */
export function collectionPageJsonLd(
  input: {
    name: string;
    description?: string;
    path: string;
    items: Array<{ name: string; url: string }>;
  },
  siteUrl: string,
) {
  const base = siteUrl.replace(/\/+$/, "");
  const path = input.path.startsWith("/") ? input.path : `/${input.path}`;
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    url: `${base}${path}`,
    inLanguage: "vi-VN",
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.items.length,
      itemListElement: input.items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: item.url,
        name: item.name,
      })),
    },
  };
}

/** CollectionPage + ItemList for the vehicles listing. */
export function vehicleCollectionJsonLd(
  input: { name: string; description?: string; items: Array<{ name: string; url: string }> },
  siteUrl: string,
) {
  return collectionPageJsonLd({ ...input, path: "/vehicles" }, siteUrl);
}
