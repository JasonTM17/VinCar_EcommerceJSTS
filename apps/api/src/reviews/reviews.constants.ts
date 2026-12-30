/** Only orders whose deposit became real money count as verified purchases. */
export const REVIEW_ELIGIBLE_ORDER_STATUSES = ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] as const;

export const REVIEW_TITLE_MAX_LENGTH = 120;
export const REVIEW_BODY_MAX_LENGTH = 2_000;
export const REVIEW_REPLY_MIN_LENGTH = 3;
export const REVIEW_REPLY_MAX_LENGTH = 1_000;
export const REVIEW_DEFAULT_PAGE_SIZE = 10;
export const REVIEW_MAX_PAGE_SIZE = 50;
/** Customer-owned reviews are capped like the other /me lists; the domain unique key already keeps this at one row per vehicle model. */
export const REVIEW_OWNED_MAX_ITEMS = 100;
/** Moderation-queue excerpt length: enough to judge tone at a glance; the full body always rides along for the expand view. */
export const REVIEW_ADMIN_EXCERPT_LENGTH = 160;
export const REVIEW_MODERATION_STATUSES = ['PUBLISHED', 'HIDDEN'] as const;
/** Batch summary cap so one public storefront request bounds the grouped query. */
export const REVIEW_SUMMARY_MAX_MODELS = 20;
/** Allowlisted model-id token: cuid/seed-style ids only, no paths, spaces or SQL metacharacters. */
export const REVIEW_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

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
  replyInvalid: `REVIEW_REPLY_INVALID: Nội dung phản hồi phải từ ${REVIEW_REPLY_MIN_LENGTH} đến ${REVIEW_REPLY_MAX_LENGTH} ký tự.`,
  paginationInvalid: `REVIEW_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${REVIEW_MAX_PAGE_SIZE} mục mỗi trang).`,
  statusFilterInvalid: 'REVIEW_STATUS_FILTER_INVALID: Bộ lọc trạng thái chỉ chấp nhận PUBLISHED hoặc HIDDEN.',
  reasonRequired: 'REVIEW_REASON_REQUIRED: Cần ghi lý do ẩn đánh giá (tối thiểu 3 ký tự) để thông báo cho người viết.',
  modelIdsInvalid: `REVIEW_MODEL_IDS_INVALID: Danh sách mã mẫu xe không hợp lệ (tối đa ${REVIEW_SUMMARY_MAX_MODELS} mã, phân tách bằng dấu phẩy).`,
} as const;
