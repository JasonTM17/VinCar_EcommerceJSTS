import Link from "next/link";
import { FileText } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  breadcrumbJsonLd as buildBreadcrumbJsonLd,
  collectionPageJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

type PublishedCmsPage = {
  slug: string;
  title: string;
  publishedAt: string | null;
  updatedAt?: string | null;
};

export default async function CmsHubPage() {
  let pages: PublishedCmsPage[] = [];
  let loadError = false;
  try {
    const rows = await apiFetch<PublishedCmsPage[]>("/cms/pages");
    pages = Array.isArray(rows) ? rows : [];
  } catch {
    loadError = true;
  }

  const collectionLd = collectionPageJsonLd(
    {
      name: "Tin tức & chính sách Lạc Việt EV",
      description:
        "Tin tức xe điện, khuyến mãi, chính sách bảo hành, hướng dẫn đặt cọc, thuê pin và lái thử từ Lạc Việt EV.",
      path: "/cms",
      items: pages.map((page) => ({
        name: page.title,
        url: `${SITE_URL}/cms/${page.slug}`,
      })),
    },
    SITE_URL,
  );
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Trang chủ", url: `${SITE_URL}/` },
    { name: "Tin tức & chính sách", url: `${SITE_URL}/cms` },
  ]);

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-12">
      <JsonLd data={breadcrumbLd} />
      <JsonLd data={collectionLd} />
      <div className="border-b border-slate-200 pb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-2">
          Tin tức &amp; chính sách
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Tin tức &amp; chính sách Lạc Việt EV
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
          Cập nhật chương trình ưu đãi, chính sách bảo hành, hướng dẫn đặt cọc và các dịch vụ dành cho chủ xe điện Lạc Việt EV.
        </p>
      </div>

      {loadError ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-red-200 mt-8">
          <FileText className="w-10 h-10 text-red-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tải được danh sách bài viết, vui lòng thử lại.</p>
          <Link
            href="/cms"
            className="mt-4 inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors"
          >
            Thử lại
          </Link>
        </div>
      ) : pages.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 mt-8">
          <FileText className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có bài viết được xuất bản.</p>
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {pages.map((page) => (
              <Link
                key={page.slug}
                href={`/cms/${page.slug}`}
                className="group block h-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-[#0066CC]/40 hover:shadow-lg"
              >
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center mb-4">
                  <FileText className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-medium text-slate-950 group-hover:text-[#0066CC] transition-colors">
                  {page.title}
                </h2>
                <p className="mt-3 text-xs text-slate-500">
                  {page.publishedAt ? `Cập nhật ${new Date(page.publishedAt).toLocaleDateString("vi-VN")}` : "Bài viết"}
                </p>
              </Link>
            ))}
          </div>
          <div className="mt-8 pt-4 border-t border-slate-200 text-xs text-slate-500">
            Tổng cộng {pages.length} bài viết và chính sách.
          </div>
        </>
      )}
    </main>
  );
}
