import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const seo = await import("./seo.ts");

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const detailPage = readSource("../app/(storefront)/vehicles/[slug]/page.tsx");
const listingPage = readSource("../app/(storefront)/vehicles/page.tsx");
const vehicleCard = readSource("../components/vehicles/VehicleCard.tsx");
const apiController = readSource("../../../api/src/reviews/reviews.controller.ts");
const apiService = readSource("../../../api/src/reviews/reviews.service.ts");

test("batch review summary endpoint is public and uses one bounded grouped query", () => {
  assert.match(apiController, /@Get\('vehicles\/reviews\/summary'\)/);
  assert.match(apiController, /return this\.reviews\.modelSummaries\(query\.modelIds\)/);
  assert.match(apiService, /async modelSummaries\(modelIds: string\[\]\)/);
  assert.match(apiService, /by: \['vehicleModelId', 'rating'\]/);
  assert.match(apiService, /status: 'PUBLISHED',\s*vehicleModelId: \{ in: normalized \},\s*vehicleModel: \{ status: 'PUBLISHED' \}/);
  // The batch endpoint is declared before the existing per-model review list.
  assert.ok(
    apiController.indexOf("@Get('vehicles/reviews/summary')") <
      apiController.indexOf("@Get('vehicles/:modelId/reviews')"),
  );
});

test("vehicle detail SSR fetches the aggregate server-side with revalidate 60 and fails closed", () => {
  assert.match(detailPage, /\/vehicles\/reviews\/summary\?modelIds=\$\{encodeURIComponent\(modelId\)\}/);
  assert.match(detailPage, /next: \{ revalidate: 60 \}/);
  assert.match(
    detailPage,
    /async function fetchReviewAggregate\([\s\S]*?try \{[\s\S]*?\} catch \{[\s\S]*?return null;[\s\S]*?\n\}/,
  );
  // No fabricated fallback rating: the fetch function only returns a validated aggregate or null.
  assert.match(detailPage, /return normalizeReviewAggregate\(match\);/);
  assert.match(detailPage, /const reviewAggregate = await reviewAggregatePromise;/);
  assert.match(detailPage, /<VehicleDetailClient vehicle=\{vehicle\} initialReviewAggregate=\{reviewAggregate\} \/>/);
  assert.match(detailPage, /reviewAggregate,\s*\}\s*,?\s*SITE_URL/s);
});

test("vehicle listing SSR batch-fetches summaries for showroom cards and fails closed", () => {
  assert.match(listingPage, /\/vehicles\/reviews\/summary\?modelIds=\$\{modelIds\.map\(\(id\) => encodeURIComponent\(id\)\)\.join\(","\)\}/);
  assert.match(listingPage, /next: \{ revalidate: 60 \}/);
  assert.match(
    listingPage,
    /try \{[\s\S]*?apiFetch<[\s\S]*?\/vehicles\/reviews\/summary[\s\S]*?\} catch \{[\s\S]*?reviewAggregates\.clear\(\);[\s\S]*?\}/,
  );
  assert.match(listingPage, /reviewAggregate=\{reviewAggregates\.get\(v\.id\) \?\? null\}/);
  assert.match(listingPage, /normalizeReviewAggregate\(row\)/);
  // Cards still render through the normal grid when loadError is false and reviews fail.
  assert.match(listingPage, /vehicles\.map\(\(v\) => \(/);
});

test("Product JSON-LD omits AggregateRating when there are no real reviews", () => {
  const base = { name: "Lạc Việt LV-5 SUV", slug: "lv-5-suv", description: "Mô tả" };
  for (const reviewAggregate of [null, undefined, { averageRating: 0, count: 0 }, { averageRating: 0, count: 0, distribution: {} }]) {
    const product = seo.vehicleProductJsonLd({ ...base, reviewAggregate }, "https://autonova.vn");
    assert.equal(product.aggregateRating, undefined);
  }

  const real = seo.vehicleProductJsonLd(
    { ...base, reviewAggregate: { averageRating: 4.333333, count: 3 } },
    "https://autonova.vn",
  );
  assert.deepEqual(real.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.33,
    reviewCount: 3,
    bestRating: 5,
    worstRating: 1,
  });
});

test("vehicle card renders a rating badge only when count > 0 and keeps imagery/CTA unchanged", () => {
  assert.match(vehicleCard, /reviewAggregate\?: VehicleReviewAggregate \| null;/);
  assert.match(vehicleCard, /const rating = normalizeReviewAggregate\(reviewAggregate\);/);
  assert.match(vehicleCard, /\{rating && \(/);
  assert.match(vehicleCard, /aria-label=\{`Đánh giá \$\{ratingText\} trên 5 từ \$\{reviewCountText\} nhận xét`\}/);
  assert.match(vehicleCard, /\(\{reviewCountText\} đánh giá\)/);
  assert.match(vehicleCard, /text-amber-900/);
  assert.equal(seo.normalizeReviewAggregate({ averageRating: 0, count: 0 }), null);
  assert.equal(seo.normalizeReviewAggregate({ averageRating: 4.5, count: 0 }), null);
  assert.deepEqual(seo.normalizeReviewAggregate({ averageRating: 4.5, count: 2 }), { averageRating: 4.5, count: 2 });

  // Existing card imagery, links and CTAs stay intact alongside the optional badge.
  assert.match(vehicleCard, /const cardImage = getVehicleCardImage\(vehicle\)/);
  assert.match(vehicleCard, /src=\{cardImage\}/);
  assert.match(vehicleCard, /srcSet=\{cardSrcSet\}/);
  assert.match(vehicleCard, /href=\{`\/vehicles\/\$\{vehicle\.slug\}`\}/);
  assert.match(vehicleCard, /href=\{`\/configurator\?model=\$\{vehicle\.slug\}`\}/);
  assert.match(vehicleCard, /href=\{`\/compare\?models=\$\{vehicle\.slug\}`\}/);
  assert.match(vehicleCard, /Chi tiết xe/);
  assert.match(vehicleCard, /Cấu hình/);
  assert.match(vehicleCard, /So sánh xe/);
});
