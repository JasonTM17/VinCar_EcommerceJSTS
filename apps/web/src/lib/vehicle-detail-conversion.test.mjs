import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildConfiguratorQuery } from "./configurator-share.ts";
import { normalizeReviewAggregate } from "./seo.ts";
import { formatRatingVi } from "../components/reviews/review-utils.ts";

const source = readFileSync(
  new URL("../components/vehicles/VehicleDetailClient.tsx", import.meta.url),
  "utf8",
);
const onRoadSource = readFileSync(
  new URL("../app/(storefront)/on-road/page.tsx", import.meta.url),
  "utf8",
);
const globalsCss = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("review aggregate prop is optional/nullable and badge renders only for real reviews", () => {
  assert.match(
    source,
    /initialReviewAggregate\?:\s*\{\s*averageRating:\s*number;\s*count:\s*number\s*\}\s*\|\s*null/,
  );
  assert.match(source, /initialReviewAggregate\s*=\s*null/);
  assert.match(source, /const reviewAggregate = normalizeReviewAggregate\(initialReviewAggregate\)/);
  assert.match(source, /const hasReviewBadge = reviewAggregate !== null/);
  assert.match(source, /formatRatingVi\(reviewAggregate\.averageRating\)\}\/5/);
  assert.match(source, /toLocaleString\("vi-VN"\)/);
  assert.doesNotMatch(source, /\.toFixed\(1\)/);

  // vi-VN decimal comma (same as VehicleCard) and 1..5 validity gate.
  assert.equal(formatRatingVi(4.5), "4,5");
  assert.deepEqual(normalizeReviewAggregate({ averageRating: 4.5, count: 12 }), {
    averageRating: 4.5,
    count: 12,
  });
  assert.equal(normalizeReviewAggregate({ averageRating: 0, count: 12 }), null);
  assert.equal(normalizeReviewAggregate({ averageRating: 6, count: 12 }), null);
  assert.equal(normalizeReviewAggregate({ averageRating: 4.5, count: 0 }), null);

  const conditionalStart = source.indexOf("{hasReviewBadge ? (");
  assert.ok(conditionalStart > 0, "review badge must be gated by hasReviewBadge");
  const conditionalEnd = source.indexOf(") : null}", conditionalStart);
  assert.ok(conditionalEnd > conditionalStart, "review badge conditional must render nothing when count is 0");
  const badgeBlock = source.slice(conditionalStart, conditionalEnd);
  assert.match(badgeBlock, /href="#reviews"/);
  assert.match(badgeBlock, /\{ratingText\} · \{reviewCountText\} đánh giá/);
  assert.match(badgeBlock, /min-h-11/);
  assert.match(badgeBlock, /focus-visible:ring-2/);
});

test("hero primary CTA deposits with the active configuration query and keeps secondary test-drive", () => {
  assert.match(
    source,
    /const configuratorHref = `\/configurator\?\$\{buildConfiguratorQuery\(\{\s*model: vehicle\.slug,\s*trimId: activeTrim\?\.id \?\? "",\s*colorId: activeColor\?\.id,\s*\}\)\}`/,
  );
  assert.equal(
    `/configurator?${buildConfiguratorQuery({ model: "lv-5-suv", trimId: "trim-1", colorId: "color-1" })}`,
    "/configurator?model=lv-5-suv&trim=trim-1&color=color-1",
  );

  const heroStart = source.indexOf('<div className="mt-8 flex flex-wrap items-center gap-3">');
  const heroEnd = source.indexOf('<div className="mt-4 flex flex-wrap', heroStart);
  assert.ok(heroStart > 0 && heroEnd > heroStart, "hero action block must exist");
  const hero = source.slice(heroStart, heroEnd);

  assert.match(
    hero,
    /href=\{configuratorHref\}[\s\S]*?bg-\[#D01828\][\s\S]*?Đặt cọc giữ chỗ/,
  );
  assert.match(
    hero,
    /href=\{`\/test-drive\?model=\$\{vehicle\.slug\}`\}[\s\S]*?onClick=\{handleTestDriveClick\}[\s\S]*?Đăng ký lái thử/,
  );
  assert.match(hero, /<SaveVehicleButton slug=\{vehicle\.slug\} \/>/);
  assert.match(hero, /<GarageActions/);
  assert.match(source, /track\("price_alert_test_drive_click", \{ model: vehicle\.slug, trimId: alertTrackedTrimId \}\)/);

  assert.match(source, /href=\{`\/compare\?models=\$\{vehicle\.slug\}`\}/);
  assert.match(source, /href="#configurator"/);
});

test("hero pdp_cta experiment keeps the control label and only swaps the measured variant", () => {
  assert.match(source, /assignmentFor\("pdp_cta"\)/);
  assert.match(source, /trackExperimentImpression\("pdp_cta", pdpCtaGroup, \{ model: vehicle\.slug \}\)/);
  assert.match(source, /trackExperimentClick\("pdp_cta", pdpCta\.group, \{ model: vehicle\.slug \}\)/);
  assert.match(
    source,
    /pdpCta\.tracking && pdpCta\.group === "variant" \? "Giữ chỗ & nhận báo giá" : "Đặt cọc giữ chỗ"/,
  );
  // Both labels share the exact same configurator href, and the sticky bar stays unchanged.
  assert.match(source, /href=\{configuratorHref\}\s*onClick=\{handlePdpCtaClick\}/);
  assert.match(source, /aria-label="Đặt cọc giữ chỗ"/);
});

test("transparency links use real routes with 44px targets and focus rings", () => {
  assert.match(source, /<nav aria-label="Chi phí và mua xe"/);
  assert.match(source, /const onRoadQuery = new URLSearchParams\(\{ model: vehicle\.slug \}\)/);
  assert.match(source, /onRoadQuery\.set\("trimId", activeTrim\.id\)/);
  assert.match(source, /onRoadQuery\.set\("colorId", activeColor\.id\)/);
  assert.match(source, /const onRoadHref = `\/on-road\?\$\{onRoadQuery\.toString\(\)\}`/);
  assert.match(source, /href=\{onRoadHref\}[\s\S]{0,120}Chi phí lăn bánh/);
  assert.match(source, /href="\/trade-in"/);
  assert.match(source, /href="\/dealers"/);

  for (const label of ["Chi phí lăn bánh", "Thu cũ đổi mới", "Đại lý &amp; showroom"]) {
    assert.ok(source.includes(label), `missing transparency link: ${label}`);
  }

  const linkClass = source.match(/const TRANSPARENCY_LINK_CLASS =\s*([\s\S]*?);/);
  assert.ok(linkClass, "transparency link class constant must exist");
  assert.match(linkClass[1], /min-h-11/);
  assert.match(linkClass[1], /focus-visible:outline-none/);
  assert.match(linkClass[1], /focus-visible:ring-2/);
  assert.match(linkClass[1], /focus-visible:ring-\[#0066CC\]/);
});

test("finance transparency link stays gated behind the costPreview flag", () => {
  assert.match(source, /import \{ useFeatureFlag \} from "@\/lib\/feature-flags"/);
  assert.match(source, /const costPreview = useFeatureFlag\("costPreview"\)/);

  const gateStart = source.indexOf("{costPreview === true && activeTrim ? (");
  assert.ok(gateStart > 0, "finance link must require costPreview === true");
  const gateEnd = source.indexOf(") : null}", gateStart);
  assert.ok(gateEnd > gateStart);
  const financeBlock = source.slice(gateStart, gateEnd);
  assert.match(financeBlock, /<Link/);
  assert.match(financeBlock, /href=\{`\/finance\?model=\$\{encodeURIComponent\(vehicle\.slug\)\}&trimId=\$\{encodeURIComponent\(activeTrim\.id\)\}#cost`\}/);
  assert.match(financeBlock, /Trả góp &amp; chi phí sở hữu/);
  assert.doesNotMatch(source, /\{costPreview && activeTrim/);
});

test("on-road preselects valid model/trim/color params and falls back safely", () => {
  assert.match(
    onRoadSource,
    /searchParams\?: Promise<\{ model\?: string; trimId\?: string; colorId\?: string; price\?: string \}>/,
  );
  assert.match(onRoadSource, /const modelParam = typeof sp\?\.model === "string"/);
  assert.match(onRoadSource, /const trimIdParam = typeof sp\?\.trimId === "string"/);
  assert.match(onRoadSource, /const colorIdParam = typeof sp\?\.colorId === "string"/);
  assert.match(onRoadSource, /const match = modelParam \? list\.find\(\(v\) => v\.slug === modelParam\) : null/);
  assert.match(
    onRoadSource,
    /if \(match && trimIdParam\) \{\s*const requestedTrim = initial\?\.trims\.find\(\(t\) => t\.id === trimIdParam\);\s*if \(requestedTrim\) initTrimId = requestedTrim\.id;/,
  );
  assert.match(
    onRoadSource,
    /const initTrim = initial\.trims\.find\(\(t\) => t\.id === initTrimId\) \?\? initial\.trims\[0\]/,
  );
  assert.match(
    onRoadSource,
    /const requestedColor = colorIdParam\s*\?\s*initTrim\?\.colors\.find\(\(c\) => c\.id === colorIdParam\)\s*:\s*null;/,
  );
  assert.match(onRoadSource, /requestedColor\?\.id \?\? initTrim\?\.colors\[0\]\?\.id \?\? ""/);
  assert.match(onRoadSource, /\}, \[modelParam, trimIdParam, colorIdParam, priceParam\]\);/);
});

test("mobile sticky bar stays below FABs, avoids their corner, and has accessible actions", () => {
  const barStart = source.indexOf('role="region"');
  assert.ok(barStart > 0, "sticky bar region must exist");
  const bar = source.slice(barStart - 200, source.length);

  assert.match(bar, /aria-label="Thao tác nhanh đặt cọc và lái thử"/);
  assert.match(bar, /data-mobile-sticky-cta="true"/);
  assert.match(bar, /fixed inset-x-0 bottom-0 z-30/);
  assert.match(bar, /lg:hidden/);
  assert.match(bar, /pr-\[5\.25rem\]/);
  assert.match(bar, /safe-area-inset-bottom/);
  assert.match(bar, /grid grid-cols-2/);

  assert.match(bar, /href=\{configuratorHref\}/);
  assert.match(bar, /aria-label="Đặt cọc giữ chỗ"/);
  assert.match(bar, /href=\{`\/test-drive\?model=\$\{vehicle\.slug\}`\}/);
  assert.match(bar, /onClick=\{handleTestDriveClick\}/);
  assert.match(bar, /aria-label="Đăng ký lái thử"/);
  assert.ok(bar.includes("Đặt cọc") && bar.includes("Lái thử"));
  assert.equal((bar.match(/min-h-11/g) ?? []).length >= 2, true, "sticky actions need 44px targets");
  assert.equal((bar.match(/focus-visible:ring-2/g) ?? []).length >= 2, true, "sticky actions need focus rings");

  // The chat FAB is z-[70]: the bar must stay lower so the FAB floats above it.
  const chatWidget = readFileSync(
    new URL("../components/chat/ChatWidget.tsx", import.meta.url),
    "utf8",
  );
  assert.match(chatWidget, /z-\[70\]/);
  assert.doesNotMatch(source, /z-\[(?:7\d|[89]\d)\]/, "bar must not outrank the chat/Zalo FABs");
});

test("page reserves bottom space and anchor scroll margins for the sticky bar", () => {
  assert.match(
    source,
    /<div className="min-h-screen overflow-x-clip bg-\[#FAFAFA\] pb-\[calc\(6\.5rem\+env\(safe-area-inset-bottom\)\)\] text-\[#111111\] lg:pb-0">/,
  );
  assert.match(source, /overflow-x-clip/);
  assert.match(source, /id="configurator" className="scroll-mt-24/);
  assert.match(source, /className="\[&>section\]:scroll-mt-24"[\s\S]{0,80}<ReviewsSection/);
  assert.match(source, /href="#reviews"/);

  assert.match(
    globalsCss,
    /@media \(max-width: 1023px\) \{[\s\S]*?body:has\(\[data-mobile-sticky-cta\]\) footer \{[\s\S]*?padding-bottom: calc\(6\.5rem \+ env\(safe-area-inset-bottom\)\);[\s\S]*?html:has\(\[data-mobile-sticky-cta\]\) \{[\s\S]*?scroll-padding-bottom: calc\(6\.5rem \+ env\(safe-area-inset-bottom\)\);/,
  );
});
