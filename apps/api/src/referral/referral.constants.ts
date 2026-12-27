/**
 * Fixed program configuration for this slice: once qualified, each side is
 * promised a 5.000.000đ CREDIT note. This is deliberately not money movement:
 * no wallet, payment, payout, or dealer ledger row is created here. Operations
 * can later fulfil the promise manually and mark the row REWARDED.
 */
export const REFERRAL_REWARD_VND = 5_000_000n;

/** Canonical stored format. Input validation uses the case-insensitive variant below. */
export const REFERRAL_CODE_PATTERN = /^LV-[A-Z0-9]{6}$/;
/** Trust-boundary input accepts lowercase for paste convenience; services canonicalize it. */
export const REFERRAL_CODE_INPUT_PATTERN = /^LV-[A-Za-z0-9]{6}$/i;

export const REFERRAL_STATUSES = ['PENDING', 'QUALIFIED', 'REWARDED', 'CANCELLED'] as const;

export const REFERRAL_ERRORS = {
  invalidFormat: 'REFERRAL_CODE_FORMAT_INVALID: Mã giới thiệu phải có dạng LV-XXXXXX.',
  invalid: 'REFERRAL_CODE_INVALID: Mã giới thiệu không tồn tại hoặc không còn hiệu lực.',
  selfReferral: 'REFERRAL_SELF_FORBIDDEN: Bạn không thể sử dụng mã giới thiệu của chính mình.',
  alreadyReferred: 'REFERRAL_ALREADY_EXISTS: Tài khoản này đã sử dụng một mã giới thiệu.',
  generationFailed: 'REFERRAL_CODE_GENERATION_FAILED: Không thể tạo mã giới thiệu, vui lòng thử lại.',
  userNotFound: 'REFERRAL_USER_NOT_FOUND: Không tìm thấy tài khoản.',
  statusInvalid: 'REFERRAL_STATUS_INVALID: Trạng thái lọc giới thiệu không hợp lệ.',
  notFound: 'REFERRAL_NOT_FOUND: Không tìm thấy lượt giới thiệu.',
  notQualified: 'REFERRAL_NOT_QUALIFIED: Chỉ lượt giới thiệu đã đủ điều kiện (QUALIFIED) mới có thể đánh dấu đã thưởng.',
  fulfilmentRefRequired: 'REFERRAL_FULFILMENT_REF_INVALID: Cần ghi mã chứng từ đã chi thưởng (3-120 ký tự).',
} as const;
