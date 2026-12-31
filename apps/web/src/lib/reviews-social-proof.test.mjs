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
const catalogController = readSource("../../../api/src/catalog/catalog.controller.ts");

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

test("vehicle listing SSR fetches vehicles and summaries in one combined cached request", () => {
  assert.match(listingPage, /qs\.set\("includeReviewSummary", "1"\)/);
  assert.match(
    listingPage,
    /apiFetch<\{[\s\S]*?reviewSummaries\?: unknown;[\s\S]*?\}>\(`\/vehicles\?\$\{qs\}`, \{\s*next: \{ revalidate: 60 \},\s*\}\)/,
  );
  assert.match(listingPage, /Array\.isArray\(data\.reviewSummaries\)/);
  assert.match(listingPage, /normalizeReviewAggregate\(row\)/);
  assert.match(listingPage, /reviewAggregate=\{reviewAggregates\.get\(v\.id\) \?\? null\}/);
  // Cards still render through the normal grid when loadError is false and reviews fail.
  assert.match(listingPage, /vehicles\.map\(\(v\) => \(/);
});

test("vehicle listing SSR trusts present summaries, falls back for legacy APIs and fails closed", () => {
  // Present summaries (including an empty array) are authoritative; only a missing array falls back.
  assert.match(listingPage, /embeddedReviewSummaries !== null/);
  assert.match(
    listingPage,
    /embeddedReviewSummaries !== null\s*\?\s*buildReviewAggregates\(embeddedReviewSummaries\)\s*:\s*await fetchReviewAggregates\(vehicles\)/,
  );
  // Legacy fallback keeps the batch endpoint helper and its fail-closed clear.
  assert.match(listingPage, /\/vehicles\/reviews\/summary\?modelIds=\$\{modelIds\.map\(\(id\) => encodeURIComponent\(id\)\)\.join\(","\)\}/);
  assert.match(listingPage, /next: \{ revalidate: 60 \}/);
  assert.match(
    listingPage,
    /try \{[\s\S]*?apiFetch<[\s\S]*?\/vehicles\/reviews\/summary[\s\S]*?\} catch \{[\s\S]*?reviewAggregates\.clear\(\);[\s\S]*?\}/,
  );
  assert.match(listingPage, /if \(aggregate\) reviewAggregates\.set\(row\.modelId, aggregate\)/);
  assert.match(listingPage, /if \(!Array\.isArray\(rows\)\) return reviewAggregates;/);
  // Combined response failure still surfaces the loadError state rather than "no cars found".
  assert.match(listingPage, /\} catch \{\s*loadError = true;/);
});

test("catalog list supports opt-in combined review summaries with the service contract", () => {
  assert.match(catalogController, /@Query\('includeReviewSummary'\) includeReviewSummary\?: string/);
  assert.match(catalogController, /if \(includeReviewSummary !== '1'\) return response;/);
  assert.match(catalogController, /by: \['vehicleModelId', 'rating'\]/);
  assert.match(
    catalogController,
    /status: 'PUBLISHED',\s*vehicleModelId: \{ in: modelIds \},\s*vehicleModel: \{ status: 'PUBLISHED' \}/,
  );
  assert.match(catalogController, /\} catch \{\s*return \[\];\s*\}/);
  // Same average/count/distribution semantics as the service's grouped summaries.
  assert.match(apiService, /averageRating: count === 0 \? 0 : ratingSum \/ count/);
  assert.match(catalogController, /averageRating: ratingSum \/ count, count, distribution/);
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
