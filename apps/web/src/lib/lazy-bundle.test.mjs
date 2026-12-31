import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const home3d = readSource("../components/home/Home3DShowcase.tsx");
const detail = readSource("../components/vehicles/VehicleDetailClient.tsx");
const paintStage = readSource("../components/vehicles/PaintStage3D.tsx");
const campaign = readSource("../components/home/HomeCampaignSection.tsx");
const boundary = readSource("../components/common/LazyModuleBoundary.tsx");

function dynamicBlock(source, modulePath) {
  const marker = `import("${modulePath}")`;
  const index = source.indexOf(marker);
  assert.ok(index > 0, `missing dynamic import for ${modulePath}`);
  return source.slice(Math.max(0, index - 180), index + 420);
}

function functionBlock(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `missing ${name}`);
  const next = source.indexOf("\nfunction ", start + marker.length);
  const nextConst = source.indexOf("\nconst ", start + marker.length);
  const candidates = [next, nextConst].filter((value) => value > start);
  const end = candidates.length > 0 ? Math.min(...candidates) : source.length;
  return source.slice(start, end);
}

function busyOpeningTag(block) {
  const match = block.match(/<[a-z]+\b[^>]*aria-busy="true"[^>]*>/);
  assert.ok(match, "missing aria-busy visual container");
  return match[0];
}

test("LazyModuleBoundary is a lightweight, retryable client error boundary", () => {
  assert.match(boundary, /^"use client";/);
  const imports = [...boundary.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
  assert.deepEqual(imports, ["react"]);
  assert.match(boundary, /import \{ Component, Fragment, type ReactNode \} from "react";/);
  assert.match(boundary, /export class LazyModuleBoundary extends Component/);
  assert.match(boundary, /static getDerivedStateFromError\(\): Partial<LazyModuleBoundaryState>/);
  assert.match(boundary, /return \{ hasError: true \};/);
  assert.match(boundary, /this\.setState\(\(current\) => \(\{ hasError: false, attempt: current\.attempt \+ 1 \}\)\);/);
  assert.match(boundary, /typeof fallback === "function" \? fallback\(this\.retry\) : fallback/);
  assert.match(boundary, /<Fragment key=\{this\.state\.attempt\}>\{this\.props\.children\}<\/Fragment>/);
  assert.doesNotMatch(boundary, /window\.(?:alert|confirm|prompt)\(/);
});

test("home 3D showcase dynamically loads PaintStage3D in view with poster, retryable error fallback and cleanup", () => {
  assert.doesNotMatch(
    home3d,
    /import\s*\{\s*PaintStage3D\s*\}\s*from\s*["']@\/components\/vehicles\/PaintStage3D["']/,
  );
  const block = dynamicBlock(home3d, "@/components/vehicles/PaintStage3D");
  assert.match(block, /\.then\(\(mod\) => mod\.PaintStage3D\)/);
  assert.match(block, /ssr:\s*false/);
  assert.match(block, /loading:\s*\(\)\s*=>\s*<ShowcaseStageFallback\s*\/>/);

  assert.match(home3d, /import \{ LazyModuleBoundary \} from "@\/components\/common\/LazyModuleBoundary";/);
  assert.match(home3d, /if \(!\("IntersectionObserver" in window\)\) \{\s*setStageRequested\(true\);\s*return;\s*\}/);
  assert.match(home3d, /rootMargin:\s*"320px 0px"/);
  assert.equal((home3d.match(/observer\.disconnect\(\)/g) ?? []).length >= 2, true, "observer must disconnect on trigger and cleanup");
  assert.match(home3d, /return \(\) => observer\.disconnect\(\);/);
  assert.match(home3d, /const posterAlt = `\$\{displayName\} — ảnh xem trước mô hình 3D`;/);
  assert.match(home3d, /<ShowcaseStageFallback posterImage=\{posterImage\} alt=\{posterAlt\} \/>/);

  const fallback = functionBlock(home3d, "ShowcaseStageFallback");
  assert.match(fallback, /posterImage\?: string/);
  assert.match(fallback, /<img\s+src=\{posterImage\}\s+alt=\{alt\}\s+loading="lazy"\s+decoding="async"/);
  assert.match(fallback, /aria-busy="true"/);
  assert.match(fallback, /role="status"/);
  assert.match(fallback, /Đang tải mô hình 3D…/);
  assert.match(fallback, /motion-reduce:animate-none/);
  assert.match(fallback, /min-h-\[clamp\(300px,48dvh,480px\)\]/);
  assert.match(fallback, /sm:min-h-\[480px\]/);
  assert.doesNotMatch(busyOpeningTag(fallback), /role="status"/, "role=status must not sit inside the busy element");
  assert.match(fallback, /<\/div>\s*<div role="status"/, "status copy must be a sibling outside the busy visual container");

  const error = functionBlock(home3d, "ShowcaseStageError");
  assert.match(error, /<img\s+src=\{posterImage\}\s+alt=\{alt\}\s+loading="lazy"\s+decoding="async"/);
  assert.match(error, /role="alert"/);
  assert.match(error, /Không tải được trình xem 3D\./);
  assert.match(error, /onClick=\{onRetry\}/);
  assert.match(error, /min-h-11/);
  assert.match(error, /aria-label="Thử lại tải trình xem 3D"/);
  assert.doesNotMatch(error, /aria-busy/);

  assert.match(
    home3d,
    /<LazyModuleBoundary\s+key=\{activeSlug\}\s+fallback=\{\(retry\) => \(\s*<ShowcaseStageError posterImage=\{posterImage\} alt=\{posterAlt\} onRetry=\{retry\} \/>\s*\)\}\s*>\s*<PaintStage3D/,
  );

  // Section copy, controls and SSR content stay in the parent component.
  assert.match(home3d, /id="showroom-3d"/);
  assert.match(home3d, /Showroom 3D tương tác/);
  assert.match(home3d, /Xoay 360° · Đổi màu trực tiếp/);
  assert.match(home3d, /Xoay 360° · Viewer Sketchfab/);
  assert.match(home3d, /track\("showroom_3d_open"/);
  assert.match(home3d, /aria-pressed=\{active\}/);
  assert.match(home3d, /Cấu hình chi tiết/);
  assert.match(home3d, /Đăng ký lái thử/);
  assert.match(home3d, /\{stageRequested \? \(/);
  assert.match(home3d, /key=\{activeSlug\}/);
  assert.match(home3d, /posterImage=\{posterImage\}/);
});

test("vehicle detail splits heavy modules with loading skeletons, boundaries and preserved SSR contracts", () => {
  for (const spec of [
    { path: "@/components/vehicles/FinancingCalculator", name: "FinancingCalculator", ssr: "false" },
    { path: "@/components/vehicles/PaintStage3D", name: "PaintStage3D", ssr: "true" },
    { path: "@/components/reviews/ReviewsSection", name: "ReviewsSection", ssr: "false" },
    { path: "@/components/customer/Garage", name: "GarageActions", ssr: "false" },
  ]) {
    assert.doesNotMatch(
      detail,
      new RegExp(`import\\s*\\{[^}]*\\b${spec.name}\\b[^}]*\\}\\s*from\\s*["']${spec.path}["']`),
      `${spec.name} must be dynamically imported`,
    );
    const block = dynamicBlock(detail, spec.path);
    assert.match(block, new RegExp(`\\.then\\(\\(mod\\) => mod\\.${spec.name}\\)`));
    assert.match(block, new RegExp(`ssr:\\s*${spec.ssr}`));
  }
  assert.match(detail, /import \{ LazyModuleBoundary \} from "@\/components\/common\/LazyModuleBoundary";/);

  // Financing fallback: visible card label + compact skeleton, busy only on the visual grid.
  const financingFallback = functionBlock(detail, "FinancingCalculatorFallback");
  assert.match(financingFallback, /Ước tính tham khảo/);
  assert.match(financingFallback, /Tính trả góp/);
  assert.match(financingFallback, /min-h-\[360px\][^"]*sm:min-h-\[420px\]/);
  assert.doesNotMatch(financingFallback, /820px/);
  assert.match(financingFallback, /motion-reduce:animate-none/);
  assert.match(financingFallback, /Đang tải công cụ tính trả góp…/);
  assert.match(financingFallback, /role="status"/);
  assert.doesNotMatch(busyOpeningTag(financingFallback), /role="status"/);
  assert.match(financingFallback, /<\/div>\s*<p role="status"/);

  // Reviews fallback: short skeletons under the real section shell/heading; status outside busy cards.
  assert.match(detail, /function ReviewsSectionFrame\(\{ children \}: \{ children: ReactNode \}\)/);
  const reviewsFrame = functionBlock(detail, "ReviewsSectionFrame");
  assert.match(reviewsFrame, /id="reviews"/);
  assert.match(reviewsFrame, /scroll-mt-24/);
  assert.match(reviewsFrame, /Đánh giá/);
  assert.match(reviewsFrame, /Từ khách /);
  assert.match(reviewsFrame, /đã mua xe/);
  const reviewsFallback = functionBlock(detail, "ReviewsSectionFallback");
  assert.match(reviewsFallback, /<ReviewsSectionFrame>/);
  assert.match(reviewsFallback, /min-h-\[200px\]/);
  assert.match(reviewsFallback, /min-h-\[160px\]/);
  assert.doesNotMatch(reviewsFallback, /min-h-\[(?:420|320)px\]/);
  assert.match(reviewsFallback, /motion-reduce:animate-none/);
  assert.match(reviewsFallback, /Đang tải đánh giá…/);
  assert.equal((reviewsFallback.match(/aria-busy="true"/g) ?? []).length, 2);
  assert.doesNotMatch(busyOpeningTag(reviewsFallback), /role="status"/);
  assert.match(reviewsFallback, /<\/div>\s*<p role="status"/);

  // PaintStage3D loading skeleton keeps stage dimensions; SSR keeps the inline stage contract.
  assert.match(
    detail,
    /const PaintStage3D = dynamic\(\s*\(\) => import\("@\/components\/vehicles\/PaintStage3D"\)\.then\(\(mod\) => mod\.PaintStage3D\),\s*\{ ssr: true \},\s*\);/,
  );
  const stageBoundary = functionBlock(detail, "StageSuspenseBoundary");
  assert.match(stageBoundary, /useSyncExternalStore\(/);
  assert.match(stageBoundary, /\(\) => true,\s*\(\) => false/);
  assert.match(stageBoundary, /if \(!hydrated\) return <>\{children\}<\/>;/);
  assert.match(stageBoundary, /return <Suspense fallback=\{<StageSkeleton \/>\}>\{children\}<\/Suspense>;/);
  const stageSkeleton = functionBlock(detail, "StageSkeleton");
  assert.match(stageSkeleton, /min-h-\[clamp\(300px,48dvh,480px\)\]/);
  assert.match(stageSkeleton, /max-w-\[560px\]/);
  assert.match(stageSkeleton, /aria-busy="true"/);
  assert.match(stageSkeleton, /role="status"/);
  assert.match(stageSkeleton, /Đang tải mô hình 3D…/);
  assert.match(stageSkeleton, /motion-reduce:animate-none/);
  assert.doesNotMatch(busyOpeningTag(stageSkeleton), /role="status"/);
  assert.match(stageSkeleton, /<\/div>\s*<p\b[\s\S]{0,40}role="status"/);
  assert.doesNotMatch(stageSkeleton, /aria-busy="true"[^>]*>[\s\S]*role="status"[\s\S]*<\/div>\s*<\/div>/, "status must not be inside busy visual");

  assert.match(detail, /<PaintStage3D[\s\S]*?slug=\{vehicle\.slug\}[\s\S]*?posterImage=\{cutout\}/);
  assert.match(paintStage, /role="group"/);
  assert.match(paintStage, /tabIndex=\{0\}/);
  assert.match(paintStage, /min-h-\[clamp\(300px,48dvh,480px\)\]/);
  assert.match(paintStage, /focus-visible:ring-2/);

  // Error fallbacks are honest, alert-based and retryable; no native dialogs.
  const financingError = functionBlock(detail, "FinancingCalculatorError");
  assert.match(financingError, /role="alert"/);
  assert.match(financingError, /Không tải được công cụ tính trả góp\./);
  assert.match(financingError, /onClick=\{onRetry\}/);
  assert.match(financingError, /min-h-11/);
  assert.match(financingError, /aria-label="Thử lại tải công cụ tính trả góp"/);

  const reviewsError = functionBlock(detail, "ReviewsSectionError");
  assert.match(reviewsError, /<ReviewsSectionFrame>/);
  assert.match(reviewsError, /role="alert"/);
  assert.match(reviewsError, /Không tải được đánh giá\./);
  assert.match(reviewsError, /onClick=\{onRetry\}/);
  assert.match(reviewsError, /min-h-11/);
  assert.match(reviewsError, /aria-label="Thử lại tải đánh giá"/);

  const stageError = functionBlock(detail, "StageError");
  assert.match(stageError, /<img\s+src=\{posterImage\}\s+alt=\{alt\}\s+loading="lazy"\s+decoding="async"/);
  assert.match(stageError, /role="alert"/);
  assert.match(stageError, /Không tải được trình xem 3D\./);
  assert.match(stageError, /onClick=\{onRetry\}/);
  assert.match(stageError, /min-h-11/);

  const garageError = functionBlock(detail, "GarageActionsError");
  assert.match(garageError, /role="alert"/);
  assert.match(garageError, /Không tải được thao tác gara\./);
  assert.match(garageError, /onClick=\{onRetry\}/);
  assert.match(garageError, /min-h-11/);
  assert.doesNotMatch(detail, /window\.(?:alert|confirm|prompt)\(/);

  // Every heavy dynamic module is wrapped in the retryable boundary.
  assert.match(
    detail,
    /<LazyModuleBoundary fallback=\{\(retry\) => <GarageActionsError onRetry=\{retry\} \/>\}>\s*<GarageActions/,
  );
  assert.match(
    detail,
    /<LazyModuleBoundary\s+fallback=\{\(retry\) => \(\s*<StageError posterImage=\{cutout\} alt=\{cutoutAlt\} onRetry=\{retry\} \/>\s*\)\}\s*>\s*<StageSuspenseBoundary>\s*<PaintStage3D/,
  );
  assert.match(
    detail,
    /<LazyModuleBoundary fallback=\{\(retry\) => <FinancingCalculatorError onRetry=\{retry\} \/>\}>\s*<FinancingCalculator/,
  );
  assert.match(
    detail,
    /<LazyModuleBoundary\s+key=\{vehicle\.id\}\s+fallback=\{\(retry\) => <ReviewsSectionError onRetry=\{retry\} \/>\}\s*>\s*<div className="\[&>section\]:scroll-mt-24">\s*<ReviewsSection/,
  );

  assert.match(detail, /mod\.GarageActions\)[\s\S]{0,120}loading:\s*\(\)\s*=>\s*null/);

  // Existing hero, configurator and reviews anchors remain untouched.
  assert.match(detail, /<SaveVehicleButton slug=\{vehicle\.slug\} \/>/);
  assert.match(detail, /<GarageActions/);
  assert.match(detail, /id="configurator" className="scroll-mt-24/);
  assert.match(detail, /className="\[&>section\]:scroll-mt-24"[\s\S]{0,80}<ReviewsSection/);
  assert.match(detail, /Chọn phiên bản /);
});

test("campaign film keeps Save-Data, reduced-motion and keyboard controls", () => {
  assert.match(campaign, /preload="none"/);
  assert.match(campaign, /IntersectionObserver/);
  assert.match(campaign, /prefers-reduced-motion: reduce/);
  assert.match(campaign, /saveData/);
  assert.match(campaign, /userPausedRef/);
  assert.doesNotMatch(campaign, /\sautoPlay(?:\s|=|>)/);
  assert.match(campaign, /onClick=\{togglePlay\}/);
  assert.match(campaign, /onKeyDown=\{handleFilmKeyDown\}/);
  assert.match(campaign, /aria-keyshortcuts="Enter Space M"/);
});
