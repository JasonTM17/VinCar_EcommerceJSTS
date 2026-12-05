import assert from "node:assert/strict";
import test from "node:test";

const { ApiError } = await import("./api.ts");
const {
  formatRatingVi,
  formatReviewDateVi,
  reviewMutationErrorMessageVi,
} = await import("../components/reviews/review-utils.ts");

test("review ratings use compact vi-VN decimal formatting", () => {
  assert.equal(formatRatingVi(18 / 7), "2,6");
  assert.equal(formatRatingVi(5), "5");
});

test("review dates render as vi-VN calendar dates and invalid input is hidden", () => {
  assert.equal(formatReviewDateVi(new Date(2026, 0, 10).toISOString()), "10/01/2026");
  assert.equal(formatReviewDateVi("not-a-date"), "");
});

test("review domain rejections surface the server's Vietnamese message verbatim", () => {
  const serverMessage = "REVIEW_NOT_ELIGIBLE: Bạn chỉ có thể đánh giá mẫu xe sau khi đơn hàng đã thanh toán đặt cọc.";
  const err = new ApiError(403, "Forbidden", { message: serverMessage });
  assert.equal(reviewMutationErrorMessageVi(err), serverMessage);
});

test("non-review server messages still use the controlled vi-VN status mapping", () => {
  const err = new ApiError(403, "Forbidden", { message: "distinctive english ownership failure" });
  assert.equal(
    reviewMutationErrorMessageVi(err),
    "Tài khoản hiện tại không có quyền thực hiện thao tác này.",
  );
});

test("network failures still use the network fallback for review mutations", () => {
  assert.equal(
    reviewMutationErrorMessageVi(new TypeError("Failed to fetch")),
    "Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng rồi thử lại.",
  );
});
