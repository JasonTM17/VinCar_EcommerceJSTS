import assert from "node:assert/strict";
import test from "node:test";

const audit = await import("./seo-audit.ts");

const CODES = [
  "MISSING_SEO_TITLE",
  "SEO_TITLE_TOO_LONG",
  "MISSING_SEO_DESCRIPTION",
  "SEO_DESCRIPTION_LENGTH",
  "DUPLICATE_SEO_TITLE",
  "DUPLICATE_SEO_DESCRIPTION",
  "MISSING_SOCIAL_IMAGE",
  "SHORT_CONTENT",
  "MISSING_PUBLISHED_AT",
  "INVALID_SLUG",
  "VEHICLE_NO_TRIMS",
  "VEHICLE_TRIM_INCOMPLETE",
  "VEHICLE_NO_IMAGE",
  "VEHICLE_NO_SPECS",
];

test("every SEO audit issue code has a Vietnamese label and unknown keys pass through", () => {
  for (const code of CODES) {
    const label = audit.seoIssueLabel(code);
    assert.ok(label.length > 0, code);
    assert.notEqual(label, code, code);
  }
  assert.equal(audit.seoIssueLabel("NEW_CODE"), "NEW_CODE");
});

test("serpPreview flags good metadata as ok and truncates overlong content", () => {
  const goodTitle = "Danh sách xe điện Lạc Việt EV";
  const goodDescription =
    "Khám phá xe điện Lạc Việt EV với giá niêm yết, thông số kỹ thuật chi tiết và công cụ so sánh trực quan.";
  const preview = audit.serpPreview({ title: goodTitle, description: goodDescription });
  assert.equal(preview.title, goodTitle);
  assert.equal(preview.description, goodDescription);
  assert.equal(preview.titleLength, goodTitle.length);
  assert.equal(preview.titleTone, "ok");
  assert.equal(preview.descriptionTone, "ok");

  const longTitle = "Tiêu đề rất dài ".repeat(6);
  const longDescription = "Mô tả rất dài ".repeat(20);
  const truncated = audit.serpPreview({ title: longTitle, description: longDescription });
  assert.equal(truncated.titleTone, "warning");
  assert.equal(truncated.descriptionTone, "warning");
  assert.ok(truncated.title.endsWith("…"));
  assert.equal(Array.from(truncated.title).length, audit.SERP_TITLE_MAX);
  assert.equal(Array.from(truncated.description).length, audit.SERP_DESCRIPTION_MAX);
  assert.ok(truncated.titleLength > audit.SERP_TITLE_MAX);
  assert.ok(truncated.descriptionLength > audit.SERP_DESCRIPTION_MAX);
});

test("serpPreview marks missing or too-short description as warning", () => {
  const empty = audit.serpPreview({ title: "", description: "" });
  assert.equal(empty.titleTone, "warning");
  assert.equal(empty.descriptionTone, "warning");
  const short = audit.serpPreview({ title: "Tiêu đề", description: "Quá ngắn" });
  assert.equal(short.titleTone, "ok");
  assert.equal(short.descriptionTone, "warning");
});
