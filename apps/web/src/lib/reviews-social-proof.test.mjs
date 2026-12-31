import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const seo = await import("./seo.ts");

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const detailPage = readSource("../app/(storefront)/vehicles/[slug]/page.tsx");
const listingPage = readSource("../app/(storefront)/vehicles/page.tsx");
const vehiclesCatalog = readSource("../components/vehicles/VehiclesCatalog.tsx");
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
  // Aggregates cross to the client component as plain serializable records.
  assert.match(listingPage, /Object\.fromEntries\(reviewAggregates\)/);
  assert.match(
    listingPage,
    /<VehiclesCatalog vehicles=\{vehicles\} reviewAggregates=\{reviewAggregateRecord\} loadError=\{loadError\} \/>/,
  );
  assert.match(
    vehiclesCatalog,
    /reviewAggregate=\{reviewAggregates\[vehicle\.id\] \?\? null\}/,
  );
  // Cards still render through the normal grid when loadError is false and reviews fail.
  assert.match(vehiclesCatalog, /filteredVehicles\.map\(\(vehicle\) => \(/);
  assert.match(vehiclesCatalog, /<VehicleCard[\s\S]*?vehicle=\{vehicle\}/);
});

test("vehicle listing is static/ISR: no searchParams or dynamic APIs, fixed catalog fetch", () => {
  assert.match(listingPage, /export const revalidate = 60;/);
  assert.doesNotMatch(listingPage, /force-dynamic/);
  assert.doesNotMatch(listingPage, /searchParams/);
  assert.doesNotMatch(listingPage, /await\s+searchParams/);
  assert.doesNotMatch(listingPage, /\bcookies\s*\(/);
  assert.doesNotMatch(listingPage, /\bheaders\s*\(/);
  assert.doesNotMatch(listingPage, /dynamic\s*=/);
  // The single SSR fetch always requests the full showroom catalog, never q/category.
  assert.match(listingPage, /qs\.set\("limit", "50"\)/);
  assert.doesNotMatch(listingPage, /qs\.set\("q"/);
  assert.doesNotMatch(listingPage, /qs\.set\("category"/);
  assert.match(listingPage, /vehicles = data\.data\.filter\(\(v\) => isShowroomVehicle\(v\.slug\)\)/);
});

test("vehicle listing client filter syncs the URL after mount and preserves search UX", () => {
  assert.match(vehiclesCatalog, /^"use client";/);
  // Initial state is unfiltered so SSR/hydration output matches and contains every card.
  assert.match(vehiclesCatalog, /useState<VehicleFilter>\(EMPTY_VEHICLE_FILTER\)/);
  // URL query is applied after mount and kept in sync with back/forward navigation.
  assert.match(vehiclesCatalog, /syncFromSearch\(window\.location\.search\)/);
  assert.match(vehiclesCatalog, /window\.addEventListener\("popstate", syncFromLocation\)/);
  assert.match(vehiclesCatalog, /window\.removeEventListener\("popstate", syncFromLocation\)/);
  assert.match(vehiclesCatalog, /vehiclesHistoryAction\(currentHref, targetHref\)/);
  assert.match(vehiclesCatalog, /window\.history\.pushState\(window\.history\.state, "", targetHref\)/);
  assert.match(vehiclesCatalog, /window\.history\.replaceState\(window\.history\.state, "", targetHref\)/);
  // Filtering uses the shared pure helper and updates submit/clear state.
  assert.match(vehiclesCatalog, /filterVehicles\(vehicles, filter\)/);
  assert.match(vehiclesCatalog, /parseVehicleFilter/);
  assert.match(vehiclesCatalog, /vehiclesHref/);
  // Same accessible search form controls and copy.
  assert.match(vehiclesCatalog, /<form[\s\S]*?method="get"[\s\S]*?action="\/vehicles"/);
  assert.match(vehiclesCatalog, /name="q"/);
  assert.match(vehiclesCatalog, /aria-label="Tìm theo tên xe"/);
  assert.match(vehiclesCatalog, /name="category"/);
  assert.match(vehiclesCatalog, /aria-label="Lọc theo phân khúc xe"/);
  assert.match(vehiclesCatalog, /<option value="">Tất cả phân khúc<\/option>/);
  assert.match(vehiclesCatalog, /<option value="SUV">SUV điện<\/option>/);
  assert.match(vehiclesCatalog, /Lọc kết quả/);
  assert.match(vehiclesCatalog, /Xóa bộ lọc/);
  assert.match(vehiclesCatalog, /hasActiveFilter/);
  // Empty state, retry link and footer count reflect the filtered list; loadError stays distinct.
  assert.match(vehiclesCatalog, /Không tìm thấy dòng xe phù hợp\./);
  assert.match(vehiclesCatalog, /Xem toàn bộ xe/);
  assert.match(vehiclesCatalog, /loadError \? \([\s\S]*?Không tải được dữ liệu, vui lòng thử lại\./);
  assert.match(vehiclesCatalog, /href=\{retryHref\}/);
  assert.match(vehiclesCatalog, /setRetryHref\(vehiclesHref\(next\)\)/);
  assert.match(vehiclesCatalog, /setRetryHref\(targetHref\)/);
  assert.match(vehiclesCatalog, /Tổng cộng \$\{filteredVehicles\.length\} dòng xe đang niêm yết/);
  // Review badges remain fail-closed on the client: only validated records reach the card.
  assert.doesNotMatch(vehiclesCatalog, /averageRating:\s*0/);
  assert.doesNotMatch(vehiclesCatalog, /normalizeReviewAggregate\(/);
  assert.match(vehiclesCatalog, /reviewAggregates\[vehicle\.id\] \?\? null/);
});

test("vehicle listing client follows same-route searchParams, avoids duplicate history, guards modifier clicks and announces results", () => {
  // Tiny Suspense-wrapped child subscribes to App Router searchParams so the parent
  // still renders the form and every card into the static prerendered HTML.
  assert.match(vehiclesCatalog, /import \{[\s\S]*?\bSuspense\b[\s\S]*?\} from "react";/);
  assert.match(vehiclesCatalog, /import \{ useSearchParams \} from "next\/navigation";/);
  assert.match(vehiclesCatalog, /useSearchParams\(\)/);
  assert.match(vehiclesCatalog, /function SearchParamsSync\(/);
  assert.match(vehiclesCatalog, /onParamsChange\(search\)/);
  assert.match(vehiclesCatalog, /<Suspense fallback=\{null\}>\s*<SearchParamsSync onParamsChange=\{syncFromSearch\} \/>\s*<\/Suspense>/);
  // Parent's card grid and form remain outside the Suspense boundary.
  assert.match(vehiclesCatalog, /parseVehicleFilter\(search\)/);
  // Retry href always tracks the latest filter (search sync, submit/clear apply, popstate).
  assert.match(vehiclesCatalog, /setRetryHref\(vehiclesHref\(next\)\)/);
  assert.match(vehiclesCatalog, /setRetryHref\(targetHref\)/);
  // Duplicate history pushes are skipped/canonicalized via shared helper.
  assert.match(vehiclesCatalog, /if \(historyAction === "push"\)/);
  assert.match(vehiclesCatalog, /else if \(historyAction === "replace"\)/);
  // Only unmodified primary left clicks on reset links are intercepted.
  assert.match(
    vehiclesCatalog,
    /event\.button === 0 && !event\.metaKey && !event\.ctrlKey && !event\.shiftKey && !event\.altKey/,
  );
  assert.match(vehiclesCatalog, /if \(!isPlainPrimaryClick\(event\)\) return;/);
  // Focus moves to the search input after clear / show-all reset.
  assert.match(vehiclesCatalog, /useRef<HTMLInputElement>\(null\)/);
  assert.match(vehiclesCatalog, /ref=\{searchInputRef\}/);
  assert.match(vehiclesCatalog, /searchInputRef\.current\?\.focus\(\)/);
  // Result count and empty state are announced politely.
  assert.match(vehiclesCatalog, /role="status"[\s\S]*?aria-live="polite"/);
  assert.match(vehiclesCatalog, /aria-atomic="true"/);
  assert.match(vehiclesCatalog, /<span role="status" aria-live="polite" aria-atomic="true">/);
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
