import type { MetadataRoute } from "next";
import { isShowroomVehicle } from "@/lib/car-assets";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const API_BASE = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1").replace(
  /\/+$/,
  "",
);

// Cached route handler: rebuilt at most once per hour (ISR) instead of on
// every request. The API fetches below opt into the same 3600s revalidation.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Static storefront routes: no lastModified (a fixed build date would lie
  // about freshness; omitting it lets crawlers rely on changeFrequency).
  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/vehicles`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/accessories`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/dealers`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/finance`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/on-road`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/test-drive`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/charging`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/services`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/service`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/compare`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/configurator`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/recommend`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/trade-in`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/cms`, changeFrequency: "weekly", priority: 0.7 },
  ];

  const [vehicleEntries, cmsEntries] = await Promise.all([
    fetch(`${API_BASE}/vehicles?limit=50`, { next: { revalidate: 3600 } })
      .then(async (res) => {
        if (!res.ok) return [] as MetadataRoute.Sitemap;
        const json = (await res.json()) as { data?: Array<{ slug: string; updatedAt?: string }> };
        return (json.data ?? [])
          .filter((v) => isShowroomVehicle(v.slug))
          .map((v) => ({
            url: `${SITE_URL}/vehicles/${v.slug}`,
            lastModified: v.updatedAt ? new Date(v.updatedAt) : undefined,
            changeFrequency: "weekly" as const,
            priority: 0.85,
          }));
      })
      .catch(() => [] as MetadataRoute.Sitemap),
    fetch(`${API_BASE}/cms/pages`, { next: { revalidate: 3600 } })
      .then(async (res) => {
        if (!res.ok) return [] as MetadataRoute.Sitemap;
        const pages = (await res.json()) as Array<{ slug: string; publishedAt?: string | null; updatedAt?: string | null }>;
        return pages.map((p) => {
          const modified = p.updatedAt ?? p.publishedAt ?? null;
          return {
            url: `${SITE_URL}/cms/${p.slug}`,
            lastModified: modified ? new Date(modified) : undefined,
            changeFrequency: "weekly" as const,
            priority: 0.7,
          };
        });
      })
      .catch(() => [] as MetadataRoute.Sitemap),
  ]);

  return [...staticEntries, ...vehicleEntries, ...cmsEntries];
}
