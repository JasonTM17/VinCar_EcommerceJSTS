import type { MetadataRoute } from "next";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  // Static storefront routes only. Personal/transactional pages (/me, /checkout,
  // /login) are excluded on purpose, and /cms is excluded because only the
  // dynamic /cms/[slug] pages exist.
  return [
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
}
