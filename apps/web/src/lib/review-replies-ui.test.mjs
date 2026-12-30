import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { ApiError } = await import("./api.ts");
const {
  REVIEW_REPLY_LABEL,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
} = await import("../components/reviews/review-types.ts");
const {
  REVIEW_REPLY_INVALID_MESSAGE,
  formatReviewDateTimeVi,
  normalizeAdminReply,
  reviewMutationErrorMessageVi,
  validateAdminReplyInput,
} = await import("../components/reviews/review-utils.ts");

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const adminPage = readSource("../app/admin/reviews/page.tsx");
const reviewList = readSource("../components/reviews/ReviewList.tsx");
const reviewTypes = readSource("../components/reviews/review-types.ts");
const adminController = readSource("../../../api/src/reviews/reviews-admin.controller.ts");
const reviewsService = readSource("../../../api/src/reviews/reviews.service.ts");

test("review types expose the official reply fields and shared label", () => {
  assert.equal(REVIEW_REPLY_LABEL, "Phản hồi từ Lạc Việt EV");
  assert.equal(REVIEW_REPLY_MIN_LENGTH, 3);
  assert.equal(REVIEW_REPLY_MAX_LENGTH, 1000);
  assert.match(reviewTypes, /adminReply: string \| null;/);
  assert.match(reviewTypes, /adminRepliedAt: string \| null;/);
  assert.match(reviewTypes, /export const REVIEW_REPLY_LABEL = "Phản hồi từ Lạc Việt EV";/);
});

test("public review list renders an official reply only when adminReply is real and preserves it as text", () => {
  assert.match(reviewList, /import \{ REVIEW_REPLY_LABEL, type VehicleReview \} from "\.\/review-types";/);
  assert.match(
    reviewList,
    /const adminReply = normalizeAdminReply\(review\.adminReply\);/,
  );
  assert.match(
    reviewList,
    /const replyDate = adminReply && review\.adminRepliedAt \? formatReviewDateTimeVi\(review\.adminRepliedAt\) : "";/,
  );
  assert.match(reviewList, /\{adminReply \? \(/);
  assert.match(reviewList, /\{REVIEW_REPLY_LABEL\}/);
  assert.match(reviewList, /<time dateTime=\{review\.adminRepliedAt \?\? undefined\}/);
  assert.match(reviewList, /\{replyDate\}/);
  assert.match(reviewList, /whitespace-pre-line break-words text-sm leading-relaxed text-\[#444444\]">\{adminReply\}/);
  // Reply text is rendered through React text nodes only, never as HTML.
  assert.doesNotMatch(reviewList, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(reviewList, /\.innerHTML\s*=/);
  // The reply block is conditional: no placeholder appears on unreplied reviews.
  assert.match(reviewList, /\{adminReply \? \([\s\S]*?\{adminReply\}[\s\S]*?\) : null\}/);
  assert.match(reviewList, /\{replyDate \? \([\s\S]*?\{replyDate\}[\s\S]*?\) : null\}/);
});

test("reply validation trims, enforces 3..1000 characters and preserves multiline plain text", () => {
  const valid = "  Cảm ơn anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.  ";
  assert.deepEqual(validateAdminReplyInput(valid), {
    value: "Cảm ơn anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.",
    error: "",
  });
  assert.equal(validateAdminReplyInput("  abc  ").error, "");
  assert.equal(validateAdminReplyInput("x".repeat(REVIEW_REPLY_MAX_LENGTH)).error, "");

  for (const invalid of [
    "",
    "   ",
    "ab",
    "  ab  ",
    "x".repeat(REVIEW_REPLY_MAX_LENGTH + 1),
    undefined,
    null,
    42,
    { reply: "abc" },
    ["abc"],
  ]) {
    const result = validateAdminReplyInput(invalid);
    assert.notEqual(result.error, "");
    assert.match(result.error, /^REVIEW_REPLY_INVALID:/);
    assert.equal(result.error, REVIEW_REPLY_INVALID_MESSAGE);
  }
});

test("reply display helpers ignore blank replies and keep raw text without stripping", () => {
  assert.equal(normalizeAdminReply(null), null);
  assert.equal(normalizeAdminReply(undefined), null);
  assert.equal(normalizeAdminReply(""), null);
  assert.equal(normalizeAdminReply("   "), null);
  assert.equal(normalizeAdminReply("  Cảm ơn anh.\nHẹn gặp lại.  "), "Cảm ơn anh.\nHẹn gặp lại.");
  // Markup is kept as plain text; the component renders it through React escaping.
  assert.equal(normalizeAdminReply("  <b>Cảm ơn</b>  "), "<b>Cảm ơn</b>");

  assert.equal(formatReviewDateTimeVi("not-a-date"), "");
  assert.match(formatReviewDateTimeVi(new Date(2026, 11, 30, 9, 5).toISOString()), /^\d{2}:\d{2} \d{2}\/\d{2}\/\d{4}$/);
});

test("machine-prefixed reply errors surface verbatim through the review error mapper", () => {
  const message = "REVIEW_REPLY_INVALID: Nội dung phản hồi phải từ 3 đến 1000 ký tự.";
  const err = new ApiError(400, "Bad Request", { message });
  assert.equal(reviewMutationErrorMessageVi(err), message);
});

test("admin reviews page manages replies through authenticated reply endpoints with the expected body", () => {
  assert.match(adminController, /@Patch\(':id\/reply'\)/);
  assert.match(adminController, /@Delete\(':id\/reply'\)/);
  assert.match(reviewsService, /action: 'REVIEW_REPLIED'/);
  assert.match(reviewsService, /action: 'REVIEW_REPLY_REMOVED'/);

  // Save/update reply: PATCH /admin/reviews/:id/reply with trimmed reply text.
  assert.match(
    adminPage,
    /apiFetch<AdminReviewRow>\(`\/admin\/reviews\/\$\{encodeURIComponent\(replyRow\.id\)\}\/reply`, \{/,
  );
  assert.match(adminPage, /method: "PATCH",\s*token: token\(\),\s*body: JSON\.stringify\(\{ reply: validation\.value \}\),/);
  // Delete reply: DELETE /admin/reviews/:id/reply with the same auth token.
  assert.match(
    adminPage,
    /apiFetch\(`\/admin\/reviews\/\$\{encodeURIComponent\(row\.id\)\}\/reply`, \{\s*method: "DELETE",\s*token: token\(\),\s*\}\)/,
  );
  // No blocking browser prompt for the operator.
  assert.doesNotMatch(adminPage, /window\.prompt|window\.confirm|window\.alert/);
});

test("admin reply UI shows existing reply, opens an accessible char-counted modal and handles loading/error/success", () => {
  assert.match(adminPage, /adminReply: string \| null;/);
  assert.match(adminPage, /adminRepliedAt: string \| null;/);
  assert.match(adminPage, /const reply = normalizeAdminReply\(row\.adminReply\);/);
  assert.match(adminPage, /"Sửa phản hồi" : "Trả lời"/);
  assert.match(adminPage, /"Xóa phản hồi"/);
  assert.match(adminPage, /title="Xóa phản hồi này\?"/);
  assert.match(adminPage, /onConfirm=\{\(\) => void removeReply\(row\)\}/);

  // Opening the modal preloads the existing reply and clears stale errors.
  assert.match(
    adminPage,
    /function openReplyModal\(row: AdminReviewRow\) \{\s*setReplyActionError\(""\);\s*setReplyModalError\(""\);\s*setReplyText\(row\.adminReply \?\? ""\);\s*setReplyRow\(row\);\s*\}/,
  );
  assert.match(adminPage, /if \(replyModalError\) setReplyModalError\(""\);/);
  assert.match(adminPage, /setReplySaving\(true\);\s*setReplyModalError\(""\);/);
  assert.match(adminPage, /setReplyModalError\(reviewMutationErrorMessageVi\(e\)\);/);
  assert.match(adminPage, /setReplyActionError\(reviewMutationErrorMessageVi\(e\)\);/);
  assert.match(adminPage, /void message\.success\(replyModalHasExisting \? "Đã sửa phản hồi\." : "Đã gửi phản hồi\."\);/);
  assert.match(adminPage, /void message\.success\("Đã xóa phản hồi\."\);/);
  assert.match(adminPage, /<ModalFormError message=\{replyModalError\} \/>/);
  assert.match(adminPage, /confirmLoading=\{replySaving\}/);

  // Accessible textarea: labelled, described, bounded and char-counted.
  assert.match(adminPage, /htmlFor="admin-review-reply-text"/);
  assert.match(adminPage, /id="admin-review-reply-text"/);
  assert.match(adminPage, /id="admin-review-reply-count" aria-live="polite"/);
  assert.match(adminPage, /\{replyText\.length\}\/\{REVIEW_REPLY_MAX_LENGTH\}/);
  assert.match(adminPage, /maxLength=\{REVIEW_REPLY_MAX_LENGTH\}/);
  assert.match(adminPage, /aria-describedby="admin-review-reply-count admin-review-reply-hint"/);
  assert.match(adminPage, /aria-invalid=\{replyText\.length > 0 && replyValidation\.error !== "" \? true : undefined\}/);
  assert.match(adminPage, /role="alert"[\s\S]*?\{replyValidation\.error\}/);
  assert.match(adminPage, /<Modal\b/);
  // New reply controls keep focus rings and 44px minimum targets.
  assert.ok((adminPage.match(/min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/g) ?? []).length >= 4);
  assert.match(adminPage, /!min-h-28 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
});

test("admin reply work preserves hide/publish moderation, psychology card, pagination and status filter", () => {
  // Psychology card still loads its read-only report.
  assert.match(adminPage, /function ReviewPsychologyCard\(\)/);
  assert.match(adminPage, /apiFetch<PsychologyReport>\("\/admin\/reviews\/psychology", \{ token: token\(\) \}\)/);
  // Moderation endpoints and confirmations are untouched.
  assert.match(adminPage, /await apiFetch\(`\/admin\/reviews\/\$\{row\.id\}\/\$\{action\}`, \{/);
  assert.match(adminPage, /method: "PATCH",\s*token: token\(\),\s*\/\/ Hiding is only accepted with an operator reason/);
  assert.match(adminPage, /body: JSON\.stringify\(action === "hide" \? \{ reason: \(reason \?\? ""\)\.trim\(\) \} : \{\}\),/);
  assert.match(adminPage, /title="Ẩn đánh giá"/);
  assert.match(adminPage, /title="Xuất bản lại đánh giá này\?"/);
  assert.match(adminPage, /onConfirm=\{\(\) => void moderate\(row, "publish"\)\}/);
  assert.match(adminPage, /<Form\.Item label="Lý do ẩn"/);
  assert.match(adminPage, /maxLength=\{200\}/);
  // Reply deletion shares the row-busy guard instead of racing moderation.
  assert.match(adminPage, /if \(busyId\) return;\s*setBusyId\(row\.id\);/);
  // Status filter and server pagination still drive the list request.
  assert.match(adminPage, /if \(status\) params\.set\("status", status\);/);
  assert.match(adminPage, /Segmented\b/);
  assert.match(adminPage, /STATUS_FILTER_OPTIONS/);
  assert.match(adminPage, /showSizeChanger: false/);
  assert.match(adminPage, /onChange: \(next\) => setPage\(next\)/);
  assert.match(adminPage, /load\(page, statusFilter\)/);
});
