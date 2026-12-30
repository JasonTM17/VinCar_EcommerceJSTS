export const EMAIL_SENDER = 'EMAIL_SENDER';
export const NOTIFICATION_DEFAULT_PAGE_SIZE = 20;
export const NOTIFICATION_MAX_PAGE_SIZE = 50;

export const NOTIFICATION_ERRORS = {
  notFound: 'NOTIFICATION_NOT_FOUND: Không tìm thấy thông báo.',
  paginationInvalid: `NOTIFICATION_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${NOTIFICATION_MAX_PAGE_SIZE} mục mỗi trang).`,
  preferenceInvalid: 'NOTIFICATION_PREFERENCE_INVALID: Trường priceAlertEmail phải là giá trị boolean (true hoặc false).',
} as const;
