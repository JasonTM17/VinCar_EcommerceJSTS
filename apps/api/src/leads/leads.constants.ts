export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CLOSED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** A repeated request within the window is absorbed while the lead is still open. */
export const LEAD_ACTIVE_DEDUPE_STATUSES = ['NEW', 'CONTACTED'] as const;
export const LEAD_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Canonical digits-only dedupe key: Vietnamese domestic `0...` and `+84...`
 * forms collapse to the same `84...` key; other country codes keep their digits.
 */
export function canonicalLeadPhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) return `84${digits.slice(1)}`;
  return digits;
}

export const LEAD_RATE_LIMIT = 10;
export const LEAD_RATE_TTL_MS = 60_000;

export const LEAD_DEFAULT_PAGE = 1;
export const LEAD_MAX_PAGE = 1_000_000;
export const LEAD_DEFAULT_LIMIT = 25;
export const LEAD_MIN_LIMIT = 1;
export const LEAD_MAX_LIMIT = 100;

export const LEAD_NAME_MIN_LENGTH = 2;
export const LEAD_NAME_MAX_LENGTH = 100;
export const LEAD_PHONE_MAX_LENGTH = 30;
export const LEAD_PHONE_MIN_DIGITS = 8;
export const LEAD_PHONE_MAX_DIGITS = 15;
export const LEAD_EMAIL_MAX_LENGTH = 320;
export const LEAD_MESSAGE_MAX_LENGTH = 1000;
export const LEAD_NOTE_MAX_LENGTH = 1000;
export const LEAD_QUERY_MAX_LENGTH = 80;

export const LEAD_MODEL_SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;
export const LEAD_SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
export const LEAD_DEALER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const LEAD_PHONE_ALLOWED_PATTERN = /^[0-9+() .-]+$/;

export const LEAD_ERRORS = {
  nameInvalid: `LEAD_NAME_INVALID: Họ tên phải từ ${LEAD_NAME_MIN_LENGTH} đến ${LEAD_NAME_MAX_LENGTH} ký tự.`,
  phoneInvalid:
    `LEAD_PHONE_INVALID: Số điện thoại chỉ gồm chữ số và ký tự + ( ) . -, có ${LEAD_PHONE_MIN_DIGITS}-${LEAD_PHONE_MAX_DIGITS} chữ số, tối đa ${LEAD_PHONE_MAX_LENGTH} ký tự.`,
  emailInvalid: `LEAD_EMAIL_INVALID: Email không hợp lệ (tối đa ${LEAD_EMAIL_MAX_LENGTH} ký tự).`,
  messageInvalid: `LEAD_MESSAGE_INVALID: Nội dung tư vấn tối đa ${LEAD_MESSAGE_MAX_LENGTH} ký tự.`,
  modelInvalid: 'LEAD_MODEL_INVALID: Mẫu xe quan tâm không hợp lệ.',
  sessionInvalid: 'LEAD_SESSION_INVALID: Phiên trò chuyện không hợp lệ.',
  consentRequired: 'LEAD_CONSENT_REQUIRED: Bạn cần đồng ý để Lạc Việt EV liên hệ tư vấn.',
  statusInvalid: 'LEAD_STATUS_INVALID: Trạng thái chỉ chấp nhận NEW, CONTACTED, QUALIFIED hoặc CLOSED.',
  queryInvalid: `LEAD_QUERY_INVALID: Từ khóa tìm kiếm tối đa ${LEAD_QUERY_MAX_LENGTH} ký tự.`,
  paginationInvalid: `LEAD_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${LEAD_MAX_LIMIT} mục mỗi trang).`,
  updateEmpty: 'LEAD_UPDATE_EMPTY: Cần cung cấp ít nhất một trường để cập nhật.',
  noteInvalid: `LEAD_NOTE_INVALID: Ghi chú tối đa ${LEAD_NOTE_MAX_LENGTH} ký tự.`,
  dealerInvalid: 'LEAD_DEALER_INVALID: Đại lý không hợp lệ.',
  notFound: 'LEAD_NOT_FOUND: Không tìm thấy yêu cầu tư vấn.',
} as const;
