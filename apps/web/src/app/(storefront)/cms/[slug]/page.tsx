import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { apiFetch, type Vehicle } from "@/lib/api";
import type { CmsPage } from "@/lib/cms";
import { CmsBlocksRenderer } from "@/components/cms/CmsBlocksRenderer";
import { CmsLiveRefresher } from "@/components/cms/CmsLiveRefresher";
import { JsonLd } from "@/components/seo/JsonLd";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

type PageParams = { params: Promise<{ slug: string }> };

async function getCmsPage(slug: string): Promise<CmsPage | null> {
  try {
    return await apiFetch<CmsPage>(`/cms/pages/${slug}`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("API 404")) return null;
    throw error;
  }
}

export async function generateMetadata({ params }: PageParams): Promise<Metadata> {
  const { slug } = await params;
  const page = await getCmsPage(slug);
  if (!page) return { title: "Không tìm thấy trang" };
  const title = page.seoTitle || page.title;
  const description = page.seoDescription || undefined;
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

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: page.seoTitle || page.title,
    ...(page.seoDescription ? { description: page.seoDescription } : {}),
    ...(page.publishedAt ? { datePublished: page.publishedAt } : {}),
    mainEntityOfPage: `${SITE_URL}/cms/${page.slug}`,
    publisher: { "@type": "Organization", name: "Lạc Việt EV", url: SITE_URL },
  };

  return (
    <main className="min-h-screen bg-white">
      <JsonLd data={articleJsonLd} />
      <CmsBlocksRenderer blocks={page.blocks} vehicles={vehicles} />
      <CmsLiveRefresher slug={page.slug} />
    </main>
  );
}
