const API = (process.env.API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const WEB = (process.env.WEB_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? WEB).replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

async function fetchText(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const text = await res.text();
    return { status: res.status, text, headers: res.headers, json: null };
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: GET ${url} (timeout ${REQUEST_TIMEOUT_MS}ms): ${reason}`);
  }
}

async function callApi(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

function canonicalOf(html) {
  return /rel="canonical" href="([^"]+)"/.exec(html)?.[1] ?? "";
}

function metaContent(html, attr, key) {
  const re = new RegExp(`${attr}="${key}" content="([^"]*)"`, "i");
  return re.exec(html)?.[1] ?? "";
}

// 1. robots.txt + sitemap.xml
const robots = await fetchText(`${WEB}/robots.txt`);
check("robots.txt responds 200", robots.status === 200, String(robots.status));
check("robots.txt points at the sitemap", robots.text.includes(`Sitemap: ${SITE}/sitemap.xml`), robots.text.slice(0, 120));
for (const privatePath of ["/admin", "/seller", "/me", "/checkout", "/api", "/vr", "/login"]) {
  check(`robots.txt disallows ${privatePath}`, robots.text.includes(`Disallow: ${privatePath}`), robots.text.slice(0, 200));
}

const sitemap = await fetchText(`${WEB}/sitemap.xml`);
check("sitemap.xml responds 200", sitemap.status === 200, String(sitemap.status));
for (const loc of ["/", "/vehicles", "/cms", "/trade-in", "/service", "/vehicles/lv-5-suv", "/cms/chinh-sach-bao-hanh"]) {
  check(`sitemap.xml lists ${loc}`, sitemap.text.includes(`<loc>${SITE}${loc === "/" ? "/" : loc}</loc>`), loc);
}
check("sitemap.xml omits private admin/checkout routes", !sitemap.text.includes("/admin") && !sitemap.text.includes("/checkout"));

// 2. Homepage metadata + structured data
const home = await fetchText(`${WEB}/`);
check("homepage responds 200", home.status === 200, String(home.status));
check("homepage renders exactly one h1", (home.text.match(/<h1\b/g) ?? []).length === 1, String((home.text.match(/<h1\b/g) ?? []).length));
check("homepage AutoDealer JSON-LD has logo/address/contact", ["\"@type\":\"AutoDealer\"", "lv-mark-512.png", "PostalAddress", "ContactPoint"].every((needle) => home.text.includes(needle)));
check("homepage WebSite JSON-LD has SearchAction", home.text.includes("\"@type\":\"WebSite\"") && home.text.includes("SearchAction"));
check("homepage VideoObject JSON-LD present", home.text.includes("\"@type\":\"VideoObject\""));
check("homepage canonical points at the site root", [SITE, `${SITE}/`].includes(canonicalOf(home.text)), canonicalOf(home.text));
check("homepage has page-specific OG + Twitter cards", metaContent(home.text, "property", "og:title").length > 0 && metaContent(home.text, "name", "twitter:card") === "summary_large_image");
check("homepage preloads the hero LCP image", home.text.includes('rel="preload"') && home.text.includes("cover-offer-1920w.webp"));

// 3. Vehicles listing
const vehicles = await fetchText(`${WEB}/vehicles`);
check("vehicles listing responds 200", vehicles.status === 200, String(vehicles.status));
check("vehicles listing has CollectionPage + ItemList + BreadcrumbList", ["\"@type\":\"CollectionPage\"", "\"@type\":\"ItemList\"", "\"@type\":\"BreadcrumbList\""].every((needle) => vehicles.text.includes(needle)));
check("vehicles listing canonical is self", canonicalOf(vehicles.text) === `${SITE}/vehicles`, canonicalOf(vehicles.text));
check("vehicles listing has its own OG title", metaContent(vehicles.text, "property", "og:title").includes("Danh sách xe"), metaContent(vehicles.text, "property", "og:title"));

// 4. Vehicle detail
const detail = await fetchText(`${WEB}/vehicles/lv-5-suv`);
check("vehicle detail responds 200", detail.status === 200, String(detail.status));
check("vehicle detail Product JSON-LD has sku/image/Offer", ["\"@type\":\"Product\"", "\"sku\":\"lv-5-suv\"", "\"image\":[\"", "\"priceCurrency\":\"VND\"", "\"itemCondition\":\"https://schema.org/NewCondition\""].every((needle) => detail.text.includes(needle)));
check("vehicle detail never claims stock availability", !detail.text.includes("schema.org/InStock"));
check("vehicle detail canonical is self", canonicalOf(detail.text) === `${SITE}/vehicles/lv-5-suv`, canonicalOf(detail.text));
check("vehicle detail has OG image + Twitter card", metaContent(detail.text, "property", "og:image").startsWith("http") && metaContent(detail.text, "name", "twitter:card") === "summary_large_image");

// 4b. Public batch review summary + honest SSR aggregate wiring (no fabricated ratings)
const summaryEmpty = await callApi("/vehicles/reviews/summary?modelIds=");
check("batch review summary rejects empty modelIds with 400", summaryEmpty.status === 400, String(summaryEmpty.status));
const detailModel = await callApi("/vehicles/lv-5-suv");
const detailModelId = detailModel.json?.id;
if (typeof detailModelId === "string") {
  const summary = await callApi(`/vehicles/reviews/summary?modelIds=${encodeURIComponent(detailModelId)}`);
  const summaryRow =
    summary.status === 200 && Array.isArray(summary.json?.data)
      ? summary.json.data.find((row) => row.modelId === detailModelId)
      : null;
  check("batch review summary returns a data array", summary.status === 200 && Array.isArray(summary.json?.data), JSON.stringify(summary.json).slice(0, 120));
  if (summaryRow && summaryRow.count > 0) {
    check(
      "vehicle detail JSON-LD includes real AggregateRating",
      detail.text.includes('"@type":"AggregateRating"') && detail.text.includes(`"reviewCount":${summaryRow.count}`),
      detail.text.match(/"aggregateRating":\{[^}]+\}/)?.[0] ?? "",
    );
  } else {
    check("vehicle detail omits AggregateRating without published reviews", !detail.text.includes('"@type":"AggregateRating"'));
  }
} else {
  check("vehicle detail API exposes an id for review summaries", false, String(detailModel.status));
}

const listingApi = await callApi("/vehicles?limit=50");
const showroomIds = Array.isArray(listingApi.json?.data)
  ? listingApi.json.data.filter((v) => v.slug !== "lv-sedan-s8").map((v) => v.id).slice(0, 20)
  : [];
if (showroomIds.length > 0) {
  const listingSummary = await callApi(`/vehicles/reviews/summary?modelIds=${showroomIds.map((id) => encodeURIComponent(id)).join(",")}`);
  const hasListingReviews =
    listingSummary.status === 200 &&
    Array.isArray(listingSummary.json?.data) &&
    listingSummary.json.data.some((row) => row.count > 0);
  const listingHasBadge = /aria-label="Đánh giá [^"]* nhận xét"/.test(vehicles.text);
  check("vehicles listing rating badge matches real review data", hasListingReviews ? listingHasBadge : !listingHasBadge);
}

// 5. CMS hub + article
const cmsHub = await fetchText(`${WEB}/cms`);
check("CMS hub responds 200", cmsHub.status === 200, String(cmsHub.status));
check("CMS hub has CollectionPage + ItemList + BreadcrumbList", ["\"@type\":\"CollectionPage\"", "\"@type\":\"ItemList\"", "\"@type\":\"BreadcrumbList\""].every((needle) => cmsHub.text.includes(needle)));
check("CMS hub canonical is self", canonicalOf(cmsHub.text) === `${SITE}/cms`, canonicalOf(cmsHub.text));
const articleLinks = [...cmsHub.text.matchAll(/href="(\/cms\/[a-z0-9-]+)"/g)].map((match) => match[1]);
check("CMS hub links to published articles", articleLinks.length >= 5, String(articleLinks.length));
const articlePath = articleLinks[0] ?? "/cms/chinh-sach-bao-hanh";
const articleSlug = articlePath.replace(/^\/cms\//, "");

const article = await fetchText(`${WEB}${articlePath}`);
check("CMS article responds 200", article.status === 200, `${articlePath} ${article.status}`);
check("CMS article has Article + BreadcrumbList JSON-LD", article.text.includes("\"@type\":\"Article\"") && article.text.includes("\"@type\":\"BreadcrumbList\""));
check("CMS article has publisher logo, author and inLanguage", ["\"inLanguage\":\"vi-VN\"", "\"@type\":\"Organization\"", "\"@type\":\"ImageObject\"", "\"author\""].every((needle) => article.text.includes(needle)));
check("CMS article canonical is self", canonicalOf(article.text) === `${SITE}${articlePath}`, canonicalOf(article.text));
check("CMS article has page-specific Twitter title", metaContent(article.text, "name", "twitter:title").length > 0);
const articleApi = await callApi(`/cms/pages/${articleSlug}`);
check("CMS API exposes updatedAt for dateModified/og:modified_time", articleApi.status === 200 && articleApi.json && typeof articleApi.json.updatedAt === "string");
if (articleApi.status === 200 && articleApi.json?.updatedAt) {
  check("CMS article JSON-LD carries dateModified from updatedAt", article.text.includes(`"dateModified":"${articleApi.json.updatedAt}"`), article.text.match(/"dateModified":"[^"]+"/)?.[0] ?? "");
}

// 6. Newly-covered static routes
const tradeIn = await fetchText(`${WEB}/trade-in`);
check(
  "trade-in has its own title/canonical/OG",
  tradeIn.status === 200 &&
    /<title>[^<]*Thu cũ đổi mới/.test(tradeIn.text) &&
    canonicalOf(tradeIn.text) === `${SITE}/trade-in` &&
    metaContent(tradeIn.text, "property", "og:title").includes("Thu cũ đổi mới"),
  `title=${/<title>([^<]*)<\/title>/.exec(tradeIn.text)?.[1] ?? ""}`,
);
const service = await fetchText(`${WEB}/service`);
check(
  "service has its own title/canonical/OG",
  service.status === 200 &&
    /<title>[^<]*bảo dưỡng/.test(service.text) &&
    canonicalOf(service.text) === `${SITE}/service` &&
    metaContent(service.text, "property", "og:title").includes("bảo dưỡng"),
);

// 7. Private routes stay noindex; unknown pages return real 404s; legacy redirects work
for (const privatePath of ["/login", "/checkout", "/me", "/unsubscribe"]) {
  const page = await fetchText(`${WEB}${privatePath}`);
  check(`${privatePath} is noindex`, page.status === 200 && /<meta name="robots" content="noindex/i.test(page.text), `${page.status}`);
}
const missingCms = await fetchText(`${WEB}/cms/khong-ton-tai-seo-check`);
check("unknown CMS slug returns real 404", missingCms.status === 404, String(missingCms.status));
const missingVehicle = await fetchText(`${WEB}/vehicles/khong-ton-tai-seo-check`);
check("unknown vehicle slug returns real 404", missingVehicle.status === 404, String(missingVehicle.status));
const legacy = await fetch(`${WEB}/vehicles/vf-9`, { redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
check(
  "legacy vehicle slug permanently redirects",
  [301, 308].includes(legacy.status) && (legacy.headers.get("location") ?? "").endsWith("/vehicles/lv-7-mpv"),
  `${legacy.status} ${legacy.headers.get("location")}`,
);

// 8. Admin SEO audit API (ADMIN-only)
const adminLogin = await callApi("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const adminToken = adminLogin.json?.token;
const customerLogin = await callApi("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
const customerToken = customerLogin.json?.token;
check("admin/customer login for SEO audit", Boolean(adminToken) && Boolean(customerToken));
const audit = await callApi("/admin/seo/audit", { token: adminToken });
check(
  "admin SEO audit responds with scores and findings",
  audit.status === 200 &&
    typeof audit.json?.score === "number" &&
    Array.isArray(audit.json?.pages) &&
    audit.json.pages.length > 0 &&
    Array.isArray(audit.json?.vehicles) &&
    typeof audit.json?.issueCounts?.total === "number",
  JSON.stringify(audit.json).slice(0, 200),
);
const auditForbidden = await callApi("/admin/seo/audit", { token: customerToken });
check("admin SEO audit rejects non-admin callers", auditForbidden.status === 403, String(auditForbidden.status));

console.log(`\ne2e-seo: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
