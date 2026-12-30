import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const seo = await import("./seo.ts");

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("absoluteUrl resolves relative paths and keeps absolute http(s) URLs", () => {
  assert.equal(seo.absoluteUrl("/vehicles/x", "https://autonova.vn/"), "https://autonova.vn/vehicles/x");
  assert.equal(seo.absoluteUrl("assets/a.webp", "https://autonova.vn"), "https://autonova.vn/assets/a.webp");
  assert.equal(seo.absoluteUrl("https://cdn.example.com/a.webp", "https://autonova.vn"), "https://cdn.example.com/a.webp");
  assert.equal(seo.absoluteUrl(null, "https://autonova.vn"), null);
  assert.equal(seo.absoluteUrl("", "https://autonova.vn"), null);
});

test("organization and website JSON-LD expose brand identity, address, contact and search action", () => {
  const site = "https://autonova.vn/";
  const org = seo.organizationJsonLd(site);
  assert.equal(org["@type"], "AutoDealer");
  assert.equal(org["@id"], "https://autonova.vn/#organization");
  assert.equal(org.url, "https://autonova.vn");
  assert.equal(org.logo, "https://autonova.vn/assets/brand/lv-mark-512.png");
  assert.equal(org.address["@type"], "PostalAddress");
  assert.equal(org.address.addressCountry, "VN");
  assert.equal(org.telephone, "1900260288");
  assert.deepEqual(org.sameAs, ["https://zalo.me/1900260288"]);
  assert.equal(org.contactPoint["@type"], "ContactPoint");

  const website = seo.websiteJsonLd(site);
  assert.equal(website["@type"], "WebSite");
  assert.equal(website["@id"], "https://autonova.vn/#website");
  assert.equal(website.inLanguage, "vi-VN");
  assert.equal(website.publisher["@id"], "https://autonova.vn/#organization");
  assert.equal(website.potentialAction["@type"], "SearchAction");
  assert.equal(website.potentialAction.target, "https://autonova.vn/vehicles?q={search_term_string}");
});

test("vehicleProductJsonLd publishes absolute deduped images and an honest Offer", () => {
  const product = seo.vehicleProductJsonLd(
    {
      name: "Lạc Việt LV-5 SUV",
      slug: "lv-5-suv",
      description: "Mô tả",
      category: "SUV 5 chỗ",
      imageUrls: ["/a.webp", "https://cdn.example.com/a.webp", "/b.webp", "/a.webp"],
      priceVnd: "900000000",
    },
    "https://autonova.vn",
  );
  assert.equal(product["@type"], "Product");
  assert.equal(product.sku, "lv-5-suv");
  assert.equal(product.url, "https://autonova.vn/vehicles/lv-5-suv");
  assert.deepEqual(product.image, [
    "https://autonova.vn/a.webp",
    "https://cdn.example.com/a.webp",
    "https://autonova.vn/b.webp",
  ]);
  assert.equal(product.offers.price, "900000000");
  assert.equal(product.offers.priceCurrency, "VND");
  assert.equal(product.offers.url, "https://autonova.vn/vehicles/lv-5-suv");
  assert.equal(product.offers.itemCondition, "https://schema.org/NewCondition");
  assert.equal(product.offers.availability, undefined, "must not claim stock availability the API does not expose");

  const noPrice = seo.vehicleProductJsonLd(
    { name: "X", slug: "x", description: "d", priceVnd: "0" },
    "https://autonova.vn",
  );
  assert.equal(noPrice.offers, undefined);
  assert.equal(noPrice.image, undefined);
});

test("vehicleProductJsonLd emits AggregateRating only for real published reviews and rounds safely", () => {
  const base = { name: "Lạc Việt LV-5 SUV", slug: "lv-5-suv", description: "Mô tả" };
  const withReviews = seo.vehicleProductJsonLd(
    { ...base, reviewAggregate: { averageRating: 4.256789, count: 12 } },
    "https://autonova.vn",
  );
  assert.deepEqual(withReviews.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.26,
    reviewCount: 12,
    bestRating: 5,
    worstRating: 1,
  });

  const roundedEdge = seo.vehicleProductJsonLd(
    { ...base, reviewAggregate: { averageRating: 4.999, count: 3 } },
    "https://autonova.vn",
  );
  assert.equal(roundedEdge.aggregateRating.ratingValue, 5);

  for (const reviewAggregate of [
    null,
    undefined,
    { averageRating: 0, count: 0 },
    { averageRating: 4.5, count: 0 },
    { averageRating: 0, count: 5 },
    { averageRating: 5.4, count: 5 },
    { averageRating: Number.NaN, count: 5 },
    { averageRating: 4.5, count: -1 },
    { averageRating: 4.5, count: 1.5 },
  ]) {
    const product = seo.vehicleProductJsonLd({ ...base, reviewAggregate }, "https://autonova.vn");
    assert.equal(product.aggregateRating, undefined, JSON.stringify(reviewAggregate));
  }
});

test("normalizeReviewAggregate rejects fabricated or malformed aggregates", () => {
  assert.deepEqual(seo.normalizeReviewAggregate({ averageRating: 4.5, count: 2 }), { averageRating: 4.5, count: 2 });
  assert.equal(seo.normalizeReviewAggregate({ averageRating: 4, count: 0 }), null);
  assert.equal(seo.normalizeReviewAggregate({ averageRating: 0, count: 0 }), null);
  assert.equal(seo.normalizeReviewAggregate({ averageRating: 6, count: 2 }), null);
  assert.equal(seo.normalizeReviewAggregate({ averageRating: Number.POSITIVE_INFINITY, count: 2 }), null);
  assert.equal(seo.normalizeReviewAggregate(undefined), null);
});

test("breadcrumbJsonLd numbers items in order", () => {
  const ld = seo.breadcrumbJsonLd([
    { name: "Trang chủ", url: "https://autonova.vn/" },
    { name: "Danh sách xe", url: "https://autonova.vn/vehicles" },
  ]);
  assert.equal(ld["@type"], "BreadcrumbList");
  assert.deepEqual(
    ld.itemListElement.map((item) => [item.position, item.name, item.item]),
    [
      [1, "Trang chủ", "https://autonova.vn/"],
      [2, "Danh sách xe", "https://autonova.vn/vehicles"],
    ],
  );
});

test("cmsArticleJsonLd includes article metadata, publisher logo, images and dates", () => {
  const article = seo.cmsArticleJsonLd(
    {
      slug: "chinh-sach-bao-hanh",
      headline: "Chính sách bảo hành",
      description: "Mô tả",
      publishedAt: "2026-01-01T00:00:00.000Z",
      modifiedAt: "2026-02-01T00:00:00.000Z",
      imageUrls: ["/assets/a.webp", "/assets/a.webp"],
    },
    "https://autonova.vn",
  );
  assert.equal(article["@type"], "Article");
  assert.equal(article.headline, "Chính sách bảo hành");
  assert.equal(article.datePublished, "2026-01-01T00:00:00.000Z");
  assert.equal(article.dateModified, "2026-02-01T00:00:00.000Z");
  assert.equal(article.inLanguage, "vi-VN");
  assert.deepEqual(article.image, ["https://autonova.vn/assets/a.webp"]);
  assert.equal(article.mainEntityOfPage["@id"], "https://autonova.vn/cms/chinh-sach-bao-hanh");
  assert.equal(article.publisher.logo["@type"], "ImageObject");
  assert.equal(article.publisher.logo.url, "https://autonova.vn/assets/brand/lv-mark-512.png");
});

test("vehicleCollectionJsonLd builds a CollectionPage ItemList", () => {
  const ld = seo.vehicleCollectionJsonLd(
    {
      name: "Danh sách xe",
      description: "Mô tả",
      items: [
        { name: "LV-5 SUV", url: "https://autonova.vn/vehicles/lv-5-suv" },
        { name: "LV-7 MPV", url: "https://autonova.vn/vehicles/lv-7-mpv" },
      ],
    },
    "https://autonova.vn",
  );
  assert.equal(ld["@type"], "CollectionPage");
  assert.equal(ld.url, "https://autonova.vn/vehicles");
  assert.equal(ld.mainEntity["@type"], "ItemList");
  assert.equal(ld.mainEntity.numberOfItems, 2);
  assert.deepEqual(
    ld.mainEntity.itemListElement.map((item) => [item.position, item.name, item.url]),
    [
      [1, "LV-5 SUV", "https://autonova.vn/vehicles/lv-5-suv"],
      [2, "LV-7 MPV", "https://autonova.vn/vehicles/lv-7-mpv"],
    ],
  );
});

test("collectionPageJsonLd supports the CMS hub and validates its path", () => {
  const ld = seo.collectionPageJsonLd(
    {
      name: "Tin tức",
      path: "cms",
      items: [{ name: "Bài 1", url: "https://autonova.vn/cms/bai-1" }],
    },
    "https://autonova.vn/",
  );
  assert.equal(ld.url, "https://autonova.vn/cms");
  assert.equal(ld.mainEntity.numberOfItems, 1);
});

test("storefrontPageMetadata emits page-specific social cards and canonical", () => {
  const meta = seo.storefrontPageMetadata({
    title: "So sánh các dòng xe",
    description: "Mô tả",
    path: "/compare",
  });
  assert.equal(meta.title, "So sánh các dòng xe");
  assert.equal(meta.description, "Mô tả");
  assert.equal(meta.alternates.canonical, "/compare");
  assert.equal(meta.openGraph.title, "So sánh các dòng xe | Lạc Việt EV");
  assert.equal(meta.openGraph.description, "Mô tả");
  assert.equal(meta.openGraph.url, "/compare");
  assert.equal(meta.openGraph.locale, "vi_VN");
  assert.equal(meta.twitter.card, "summary_large_image");
  assert.equal(meta.twitter.title, "So sánh các dòng xe | Lạc Việt EV");
});

test("every indexable storefront route has its own metadata and private routes stay noindex", () => {
  const indexable = [
    "accessories",
    "charging",
    "compare",
    "configurator",
    "dealers",
    "finance",
    "on-road",
    "recommend",
    "services",
    "test-drive",
    "trade-in",
    "service",
    "vehicles",
    "cms",
  ];
  for (const route of indexable) {
    const layout = `../app/(storefront)/${route}/layout.tsx`;
    assert.ok(existsSync(new URL(layout, import.meta.url)), `${route} needs a metadata layout`);
    const source = readSource(layout);
    assert.match(source, /storefrontPageMetadata\(\{/, `${route} layout must use the shared metadata builder`);
    assert.ok(source.includes(`path: "/${route}"`), `${route} layout must declare its canonical path`);
  }
  for (const route of ["checkout", "login", "me"]) {
    assert.match(readSource(`../app/(storefront)/${route}/layout.tsx`), /index:\s*false/, `${route} must stay noindex`);
  }
  assert.match(readSource("../app/(storefront)/register/layout.tsx"), /index:\s*false/);
  assert.match(readSource("../app/(storefront)/unsubscribe/page.tsx"), /index:\s*false/);
  assert.match(readSource("../app/vr/[dealerId]/layout.tsx"), /index:\s*false/);
  assert.match(readSource("../app/admin/layout.tsx"), /index:\s*false/);
  assert.match(readSource("../app/seller/layout.tsx"), /index:\s*false/);
});

test("SEO builders are wired into the rendered pages", () => {
  const root = readSource("../app/layout.tsx");
  assert.match(root, /metadataBase: new URL\(SITE_URL\)/);
  assert.match(root, /template: "%s \| Lạc Việt EV"/);
  assert.match(root, /formatDetection:/);

  const storefront = readSource("../app/(storefront)/layout.tsx");
  assert.match(storefront, /organizationJsonLd\(SITE_URL\)/);
  assert.match(storefront, /websiteJsonLd\(SITE_URL\)/);

  const vehicles = readSource("../app/(storefront)/vehicles/page.tsx");
  assert.match(vehicles, /vehicleCollectionJsonLd\(/);
  assert.match(vehicles, /<JsonLd data=\{collectionLd\}/);
  assert.match(vehicles, /<JsonLd data=\{breadcrumbLd\}/);

  const vehicleDetail = readSource("../app/(storefront)/vehicles/[slug]/page.tsx");
  assert.match(vehicleDetail, /vehicleProductJsonLd\(/);
  assert.match(vehicleDetail, /twitter:/);

  const cms = readSource("../app/(storefront)/cms/[slug]/page.tsx");
  assert.match(cms, /cmsArticleJsonLd\(/);
  assert.match(cms, /breadcrumbLd/);
  assert.match(cms, /twitter:/);

  const cmsHub = readSource("../app/(storefront)/cms/page.tsx");
  assert.match(cmsHub, /collectionPageJsonLd\(/);
  assert.match(cmsHub, /<JsonLd data=\{collectionLd\}/);
  assert.match(cmsHub, /href=\{`\/cms\/\$\{page\.slug\}`\}/);

  const hero = readSource("../components/storefront/CampaignHero.tsx");
  assert.match(hero, /visible \? \(/);
  assert.match(hero, /role="tablist"/);
  assert.match(hero, /h2 className/);

  const home = readSource("../app/(storefront)/page.tsx");
  assert.match(home, /rel="preload"/);
  assert.match(home, /href=\{hero\.image\}/);
  assert.match(home, /imageSrcSet=\{hero\.srcSet\}/);
  assert.match(home, /fetchPriority="high"/);

  const cmsEditor = readSource("../app/admin/cms/[id]/page.tsx");
  assert.match(cmsEditor, /serpPreview\(/);
  assert.match(cmsEditor, /Xem trước trên Google/);
});

test("every published CMS article renders a document h1", () => {
  const article = readSource("../app/(storefront)/cms/[slug]/page.tsx");
  // Hero blocks already render their own h1; rich-text/faq/cta-only articles
  // (everything created through the admin CMS) need this fallback header.
  assert.match(article, /hasHeroBlock/);
  assert.match(article, /<h1[^>]*>\{page\.title\}<\/h1>/);
});

test("storefront route group has no loading.tsx that would turn notFound() into soft 404s", () => {
  assert.equal(existsSync(new URL("../app/(storefront)/loading.tsx", import.meta.url)), false);
});

test("sitemap and robots expose the public storefront surface and hide private routes", () => {
  const sitemap = readSource("../app/sitemap.ts");
  for (const path of [
    "/accessories",
    "/cms",
    "/dealers",
    "/finance",
    "/on-road",
    "/test-drive",
    "/charging",
    "/services",
    "/service",
    "/compare",
    "/configurator",
    "/recommend",
    "/trade-in",
  ]) {
    assert.ok(sitemap.includes(`\${SITE_URL}${path}`), `sitemap is missing ${path}`);
  }
  assert.match(sitemap, /updatedAt \?\? p\.publishedAt/);
  const robots = readSource("../app/robots.ts");
  for (const disallowed of ["/admin", "/seller", "/me", "/checkout", "/api", "/vr", "/login"]) {
    assert.ok(robots.includes(`"${disallowed}"`), `robots must disallow ${disallowed}`);
  }
  assert.match(robots, /sitemap: `\$\{SITE_URL\}\/sitemap\.xml`/);
});
