/** Only orders whose deposit became real money count as verified purchases. */
export const REVIEW_ELIGIBLE_ORDER_STATUSES = ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] as const;

export const REVIEW_TITLE_MAX_LENGTH = 120;
export const REVIEW_BODY_MAX_LENGTH = 2_000;
export const REVIEW_DEFAULT_PAGE_SIZE = 10;
export const REVIEW_MAX_PAGE_SIZE = 50;

export const REVIEW_ERRORS = {
  vehicleNotFound: 'REVIEW_VEHICLE_NOT_FOUND: Không tìm thấy mẫu xe.',
  notEligible: 'REVIEW_NOT_ELIGIBLE: Bạn chỉ có thể đánh giá mẫu xe sau khi đơn hàng đã thanh toán đặt cọc.',
  alreadyExists: 'REVIEW_ALREADY_EXISTS: Bạn đã đánh giá mẫu xe này.',
  notFound: 'REVIEW_NOT_FOUND: Không tìm thấy đánh giá.',
  forbidden: 'REVIEW_FORBIDDEN: Bạn không có quyền thao tác đánh giá này.',
  invalidState: 'REVIEW_INVALID_STATE: Trạng thái đánh giá không cho phép thao tác này.',
  nothingToUpdate: 'REVIEW_NOTHING_TO_UPDATE: Vui lòng cung cấp ít nhất một nội dung cần cập nhật.',
  ratingInvalid: 'REVIEW_RATING_INVALID: Điểm đánh giá phải là số nguyên từ 1 đến 5.',
  titleInvalid: `REVIEW_TITLE_INVALID: Tiêu đề đánh giá phải từ 1 đến ${REVIEW_TITLE_MAX_LENGTH} ký tự.`,
  bodyInvalid: `REVIEW_BODY_INVALID: Nội dung đánh giá phải từ 1 đến ${REVIEW_BODY_MAX_LENGTH} ký tự.`,
  paginationInvalid: `REVIEW_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${REVIEW_MAX_PAGE_SIZE} mục mỗi trang).`,
} as const;
