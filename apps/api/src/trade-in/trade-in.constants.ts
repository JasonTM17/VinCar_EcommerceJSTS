export const TRADE_IN_STATUSES = ['SUBMITTED', 'REVIEWING', 'OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'] as const;
export type TradeInRequestStatus = (typeof TRADE_IN_STATUSES)[number];

export const TRADE_IN_STAFF_ACTIONS = ['ASSIGN_DEALER', 'START_REVIEW', 'MAKE_OFFER', 'REJECT'] as const;
export type TradeInStaffAction = (typeof TRADE_IN_STAFF_ACTIONS)[number];

export const TRADE_IN_MIN_VEHICLE_YEAR = 1990;
/** Current model year plus one covers legitimate early registrations without accepting far-future input. */
export const TRADE_IN_MAX_VEHICLE_YEAR = new Date().getUTCFullYear() + 1;
/** High enough for real high-use vehicles while keeping the Int column safe from nonsensical overflow input. */
export const TRADE_IN_MAX_MILEAGE_KM = 2_000_000;
export const TRADE_IN_MAX_PHOTOS = 12;
/** PostgreSQL signed BIGINT ceiling; offers are validated before persistence so money never becomes a driver error. */
export const TRADE_IN_MAX_OFFER_VND = 9_223_372_036_854_775_807n;

/**
 * Honest scope boundary for this slice: an ACCEPTED trade-in offer is an
 * audited promise of credit, not money movement. Applying that credit to
 * order/checkout pricing is a deliberate follow-up because it needs a careful
 * BigInt ledger and order-money design; OrdersService/Payments are untouched here.
 */
export const TRADE_IN_CREDIT_APPLICATION_AT_CHECKOUT = 'FOLLOW_UP_NOT_IMPLEMENTED' as const;

export const TRADE_IN_ERRORS = {
  notFound: 'TRADE_IN_NOT_FOUND: Không tìm thấy yêu cầu xe cũ đổi xe mới.',
  forbidden: 'TRADE_IN_FORBIDDEN: Bạn không có quyền thao tác yêu cầu xe cũ đổi xe mới này.',
  invalidState: 'TRADE_IN_INVALID_STATE: Trạng thái yêu cầu xe cũ đổi xe mới không cho phép thao tác này.',
  offerInvalid: 'TRADE_IN_OFFER_INVALID: Giá đề xuất phải là số nguyên dương tính bằng VND.',
  dealerInvalid: 'TRADE_IN_DEALER_INVALID: Đại lý không tồn tại hoặc đang ngừng hoạt động.',
  actionInvalid: 'TRADE_IN_ACTION_INVALID: Thao tác hoặc dữ liệu đi kèm không hợp lệ.',
  reasonRequired: 'TRADE_IN_REASON_REQUIRED: Vui lòng nhập lý do từ chối.',
} as const;
