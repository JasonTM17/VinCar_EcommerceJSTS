import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { cache } from "react";
import { apiFetch, type Vehicle } from "@/lib/api";
import type { CmsPage } from "@/lib/cms";
import { CmsBlocksRenderer } from "@/components/cms/CmsBlocksRenderer";
import { CmsLiveRefresher } from "@/components/cms/CmsLiveRefresher";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  absoluteUrl,
  breadcrumbJsonLd as buildBreadcrumbJsonLd,
  cmsArticleJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

type PageParams = { params: Promise<{ slug: string }> };

type FaqItem = { question: string; answer: string };

/**
 * FAQ blocks are read defensively: the base CmsBlock union does not list "faq"
 * yet, so any published page that carries one (items/faqs of question/answer
 * or q/a pairs) still gets its FAQPage JSON-LD instead of being ignored.
 */
function extractFaqItems(blocks: CmsPage["blocks"]): FaqItem[] {
  const items: FaqItem[] = [];
  for (const block of blocks as unknown[]) {
    if (typeof block !== "object" || block === null) continue;
    const raw = block as { type?: unknown; items?: unknown; faqs?: unknown };
    if (raw.type !== "faq") continue;
    const list = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.faqs) ? raw.faqs : [];
    for (const entry of list) {
      if (typeof entry !== "object" || entry === null) continue;
      const record = entry as { question?: unknown; q?: unknown; answer?: unknown; a?: unknown };
      const question = record.question ?? record.q;
      const answer = record.answer ?? record.a;
      if (typeof question === "string" && question.trim() !== "" && typeof answer === "string" && answer.trim() !== "") {
        items.push({ question, answer });
      }
    }
  }
  return items;
}

/** The public page payload may grow an updatedAt; read it defensively for og:article:modified_time. */
function pageModifiedAt(page: CmsPage): string | null {
  const value = (page as { updatedAt?: unknown }).updatedAt;
  return typeof value === "string" && value !== "" ? value : null;
}

// Metadata and the page body share one request-scoped CMS fetch. The cache is
// deliberately request-local; published content is not retained between users.
const getCmsPage = cache(async (slug: string): Promise<CmsPage | null> => {
  try {
    return await apiFetch<CmsPage>(`/cms/pages/${slug}`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("API 404")) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: PageParams): Promise<Metadata> {
  const { slug } = await params;
  const page = await getCmsPage(slug);
  if (!page) return { title: "Không tìm thấy trang" };
  const title = page.seoTitle || page.title;

  // Meta description fallback chain: seoDescription → hero description →
  // first rich-text/faq content (truncated) → generic title-based fallback.
  // Without this, pages with null seoDescription emit no meta description at all.
  const heroBlock = page.blocks.find((b) => b.type === "hero") as { description?: string; image?: string } | undefined;
  const firstRichText = page.blocks.find((b) => b.type === "rich-text") as { text?: string } | undefined;
  const firstFaq = page.blocks.find((b) => b.type === "faq") as { items?: Array<{ answer: string }> } | undefined;
  const contentFallback = firstRichText?.text ?? firstFaq?.items?.[0]?.answer ?? "";
  const truncated = contentFallback.length > 160 ? `${contentFallback.slice(0, 157)}...` : contentFallback;
  const description = page.seoDescription || heroBlock?.description || truncated || `${title} — Thông tin chi tiết từ Lạc Việt EV.`;

  // Extract the first available image from blocks for social sharing:
  // hero block image → first image block → site-wide OG image fallback.
  const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const imageBlock = page.blocks.find((b) => b.type === "image") as { url?: string; alt?: string } | undefined;
  const ogImageSrc = heroBlock?.image ?? imageBlock?.url ?? null;
  const ogImageUrl = absoluteUrl(ogImageSrc, SITE_URL);
  const ogImageAlt = imageBlock?.alt ?? title;
  // Self-canonical per article: the parent /cms layout has no index page, so
  // inheriting its "./" would canonicalize every article onto a 404 URL.
  return {
    title,
    description,
    alternates: { canonical: `/cms/${slug}` },
    openGraph: {
      title,
      description,
      type: "article",
      url: `/cms/${slug}`,
      ...(ogImageUrl ? { images: [{ url: ogImageUrl, alt: ogImageAlt }] } : {}),
      ...(page.publishedAt ? { publishedTime: page.publishedAt } : {}),
      ...(pageModifiedAt(page) ? { modifiedTime: pageModifiedAt(page) } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(ogImageUrl ? { images: [ogImageUrl] } : {}),
    },
  };
}

export default async function CmsPublicPage({ params }: PageParams) {
  const { slug } = await params;
  const page = await getCmsPage(slug);
  if (!page) notFound();

  let vehicles: Vehicle[] = [];
  if (page.blocks.some((block) => block.type === "vehicle-grid")) {
    try {
      vehicles = (await apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")).data;
    } catch {
      vehicles = [];
    }
  }

  const modifiedAt = pageModifiedAt(page);
  const heroBlock = page.blocks.find((b) => b.type === "hero") as { image?: string } | undefined;
  const imageBlock = page.blocks.find((b) => b.type === "image") as { url?: string } | undefined;
  // A hero block renders its own h1. Pages built only from rich-text/faq/cta
  // (every article created through the admin CMS) had no h1 at all, which
  // broke the one-h1-per-page contract and left screen readers without a
  // document heading.
  const hasHeroBlock = page.blocks.some((block) => block.type === "hero");
  const articleJsonLd = cmsArticleJsonLd(
    {
      slug: page.slug,
      headline: page.seoTitle || page.title,
      description: page.seoDescription,
      publishedAt: page.publishedAt,
      modifiedAt,
      imageUrls: [heroBlock?.image, imageBlock?.url],
    },
    SITE_URL,
  );
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Trang chủ", url: `${SITE_URL}/` },
    { name: page.seoTitle || page.title, url: `${SITE_URL}/cms/${page.slug}` },
  ]);

  // FAQPage structured data only when the published page actually carries FAQ blocks.
  const faqItems = extractFaqItems(page.blocks);
  const faqJsonLd =
    faqItems.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqItems.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: { "@type": "Answer", text: item.answer },
          })),
        }
      : null;

  return (
    <main className="min-h-screen bg-white">
      <JsonLd data={articleJsonLd} />
      <JsonLd data={breadcrumbLd} />
      {faqJsonLd ? <JsonLd data={faqJsonLd} /> : null}
      {hasHeroBlock ? null : (
        <header className="mx-auto max-w-4xl px-4 pt-16 sm:px-6 lg:px-8">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B0B0C] sm:text-4xl">{page.title}</h1>
          {page.seoDescription ? <p className="mt-3 text-sm leading-7 text-slate-600">{page.seoDescription}</p> : null}
        </header>
      )}
      <CmsBlocksRenderer blocks={page.blocks} vehicles={vehicles} />
      <CmsLiveRefresher slug={page.slug} />
    </main>
  );
}
