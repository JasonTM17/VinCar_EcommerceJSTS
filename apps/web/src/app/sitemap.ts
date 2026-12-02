import type { MetadataRoute } from "next";
import { isShowroomVehicle } from "@/lib/car-assets";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const API_BASE = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1").replace(
  /\/+$/,
  "",
);

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/vehicles`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/dealers`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/finance`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/on-road`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/test-drive`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/charging`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/services`, lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/compare`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/configurator`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/recommend`, lastModified, changeFrequency: "monthly", priority: 0.6 },
  ];

  const [vehicleEntries, cmsEntries] = await Promise.all([
    fetch(`${API_BASE}/vehicles?limit=50`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return [] as MetadataRoute.Sitemap;
        const json = (await res.json()) as { data?: Array<{ slug: string; updatedAt?: string }> };
        return (json.data ?? [])
          .filter((v) => isShowroomVehicle(v.slug))
          .map((v) => ({
            url: `${SITE_URL}/vehicles/${v.slug}`,
            lastModified: v.updatedAt ? new Date(v.updatedAt) : lastModified,
            changeFrequency: "weekly" as const,
            priority: 0.85,
          }));
      })
      .catch(() => [] as MetadataRoute.Sitemap),
    fetch(`${API_BASE}/cms/pages`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return [] as MetadataRoute.Sitemap;
        const pages = (await res.json()) as Array<{ slug: string; publishedAt?: string | null }>;
        return pages.map((p) => ({
          url: `${SITE_URL}/cms/${p.slug}`,
          lastModified: p.publishedAt ? new Date(p.publishedAt) : lastModified,
          changeFrequency: "weekly" as const,
          priority: 0.7,
        }));
      })
      .catch(() => [] as MetadataRoute.Sitemap),
  ]);

  return [...staticEntries, ...vehicleEntries, ...cmsEntries];
}
