import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { apiFetch, type Vehicle } from "@/lib/api";
import type { CmsPage } from "@/lib/cms";
import { CmsBlocksRenderer } from "@/components/cms/CmsBlocksRenderer";
import { CmsLiveRefresher } from "@/components/cms/CmsLiveRefresher";

export const dynamic = "force-dynamic";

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
  return {
    title: page.seoTitle || page.title,
    description: page.seoDescription || undefined,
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

  return (
    <main className="min-h-screen bg-white">
      <CmsBlocksRenderer blocks={page.blocks} vehicles={vehicles} />
      <CmsLiveRefresher slug={page.slug} />
    </main>
  );
}
