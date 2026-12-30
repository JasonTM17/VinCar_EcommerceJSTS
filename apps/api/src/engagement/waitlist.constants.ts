export const WAITLIST_STATUSES = ['WAITING', 'NOTIFIED', 'FULFILLED', 'CANCELLED'] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

/** Active entries deduplicate a repeated join for the same email/model/trim. */
export const WAITLIST_ACTIVE_STATUSES = ['WAITING', 'NOTIFIED'] as const;

/** Manual status edges exposed by PATCH /admin/waitlist/:id (NOTIFIED is reserved for /notify). */
export const WAITLIST_MANUAL_STATUSES = ['WAITING', 'FULFILLED', 'CANCELLED'] as const;
export type WaitlistManualStatus = (typeof WAITLIST_MANUAL_STATUSES)[number];

export const WAITLIST_RATE_LIMIT = 20;
export const WAITLIST_RATE_TTL_MS = 60_000;

export const WAITLIST_DEFAULT_PAGE = 1;
export const WAITLIST_MAX_PAGE = 1_000_000;
export const WAITLIST_DEFAULT_LIMIT = 25;
export const WAITLIST_MIN_LIMIT = 1;
export const WAITLIST_MAX_LIMIT = 100;
export const WAITLIST_OWN_MAX_ITEMS = 50;

export const WAITLIST_EMAIL_MAX_LENGTH = 320;
export const WAITLIST_NAME_MAX_LENGTH = 120;
export const WAITLIST_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export const WAITLIST_ERRORS = {
  emailInvalid: `WAITLIST_EMAIL_INVALID: Email không hợp lệ (tối đa ${WAITLIST_EMAIL_MAX_LENGTH} ký tự).`,
  nameInvalid: `WAITLIST_NAME_INVALID: Họ tên phải từ 1 đến ${WAITLIST_NAME_MAX_LENGTH} ký tự.`,
  modelIdInvalid: 'WAITLIST_MODEL_ID_INVALID: Mã mẫu xe không hợp lệ.',
  trimIdInvalid: 'WAITLIST_TRIM_ID_INVALID: Mã phiên bản không hợp lệ.',
  modelNotFound: 'WAITLIST_MODEL_NOT_FOUND: Không tìm thấy mẫu xe đang mở bán.',
  trimInvalid: 'WAITLIST_TRIM_INVALID: Phiên bản không thuộc mẫu xe đã chọn.',
  statusFilterInvalid: 'WAITLIST_STATUS_FILTER_INVALID: Bộ lọc trạng thái chỉ chấp nhận WAITING, NOTIFIED, FULFILLED hoặc CANCELLED.',
  modelIdQueryInvalid: 'WAITLIST_MODEL_FILTER_INVALID: Bộ lọc mã mẫu xe không hợp lệ.',
  paginationInvalid: `WAITLIST_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${WAITLIST_MAX_LIMIT} mục mỗi trang).`,
  notFound: 'WAITLIST_NOT_FOUND: Không tìm thấy lượt chờ.',
  guestNoInbox: 'WAITLIST_GUEST_NO_INBOX: Khách để lại email chưa có tài khoản; không thể gửi thông báo trong hộp thư. Hãy đánh dấu đã xử lý (FULFILLED).',
  invalidState: 'WAITLIST_INVALID_STATE: Chỉ lượt chờ đang ở trạng thái WAITING mới có thể gửi thông báo.',
  statusInvalid: 'WAITLIST_STATUS_INVALID: Trạng thái chỉ có thể là WAITING, FULFILLED hoặc CANCELLED (dùng thao tác gửi thông báo cho NOTIFIED).',
  statusConflict: 'WAITLIST_STATUS_CONFLICT: Lượt chờ vừa được thay đổi bởi thao tác khác, vui lòng tải lại.',
} as const;
