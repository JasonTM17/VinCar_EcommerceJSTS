import { ApiError } from "./api.ts";

/**
 * One Vietnamese error-message policy for the storefront (F-41): API error
 * bodies stay English for logs and contracts, but raw server strings never
 * reach the vi-VN UI. Every user-facing error setter maps the failure through
 * `apiErrorMessageVi` instead of pasting `err.message`.
 *
 * The mapping is keyed on the HTTP status, stable machine error code, or
 * failure class — never on the server message text — so the rendered copy is
 * fully controlled here.
 */

const VI_BAD_REQUEST = "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại rồi thử lại.";
const VI_UNAUTHORIZED = "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.";
const VI_FORBIDDEN = "Tài khoản hiện tại không có quyền thực hiện thao tác này.";
const VI_NOT_FOUND = "Không tìm thấy dữ liệu yêu cầu. Vui lòng tải lại trang rồi thử lại.";
const VI_CONFLICT = "Thông tin vừa gửi đã tồn tại hoặc đã thay đổi. Vui lòng tải lại trang rồi thử lại.";
// Mirrors the proven recommend/page.tsx copy for the same class of failure.
const VI_TOO_MANY_REQUESTS = "Bạn vừa gửi nhiều yêu cầu. Vui lòng đợi một phút rồi thử lại.";
const VI_SERVER_ERROR = "Máy chủ đang tạm thời gặp sự cố. Vui lòng thử lại sau ít phút.";
const VI_TIMEOUT = "Yêu cầu mất quá nhiều thời gian. Vui lòng thử lại.";
const VI_NETWORK = "Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng rồi thử lại.";
const VI_GENERIC = "Có lỗi xảy ra khi xử lý yêu cầu. Vui lòng thử lại sau.";

const STATUS_MESSAGES: Readonly<Record<number, string>> = {
  400: VI_BAD_REQUEST,
  401: VI_UNAUTHORIZED,
  403: VI_FORBIDDEN,
  404: VI_NOT_FOUND,
  409: VI_CONFLICT,
  429: VI_TOO_MANY_REQUESTS,
};

const ERROR_CODE_MESSAGES: Readonly<Record<string, string>> = {
  PAYMENT_NOT_AVAILABLE: "Thanh toán mô phỏng chưa khả dụng trên môi trường này.",
  // Pricing rules: a generic 400 hides which rule the operator actually broke.
  ONROAD_FEE_RULE_OVERLAP: "Khoảng áp dụng trùng với một quy tắc phí khác cùng loại. Sửa khoảng ngày rồi thử lại.",
  ONROAD_FEE_RULE_DUPLICATE: "Đã có quy tắc phí cho loại này ở phạm vi đã chọn.",
  // Catalog editing.
  CMS_VERSION_CONFLICT: "Trang đã được người khác lưu ở phiên bản mới hơn. Tải lại trang trước khi lưu tiếp.",
  TRIM_MODEL_MISMATCH: "Phiên bản không thuộc mẫu xe đã chọn. Chọn lại mẫu xe hoặc phiên bản khác.",
  TRIM_NOT_FOUND: "Phiên bản xe không còn tồn tại. Tải lại trang rồi thử lại.",
  COLOR_NOT_FOUND: "Màu xe không còn tồn tại. Tải lại trang rồi thử lại.",
  TRIM_OPTION_NOT_FOUND: "Tùy chọn không còn tồn tại. Tải lại trang rồi thử lại.",
  CATALOG_TRIM_NOTHING_TO_UPDATE: "Chưa có thay đổi nào để lưu.",
  CATALOG_COLOR_NOTHING_TO_UPDATE: "Chưa có thay đổi nào để lưu.",
  CATALOG_TRIM_NAME_TAKEN: "Tên phiên bản này đã tồn tại trong mẫu xe.",
  // Settlement.
  PAYOUT_PERIOD_NO_EARNINGS: "Kỳ chi trả đã chọn chưa có hoa hồng phát sinh. Chọn kỳ khác rồi thử lại.",
  // Session identity.
  AUTH_USER_NOT_FOUND: "Tài khoản không còn tồn tại. Vui lòng đăng nhập lại.",
  // Customer-side service bookings.
  SERVICE_SLOT_FULL: "Khung giờ này đã kín chỗ. Chọn khung giờ khác.",
  SERVICE_SLOT_PAST: "Khung giờ đã chọn đã trôi qua. Chọn khung giờ khác.",
  SERVICE_SLOT_DATE_INVALID: "Ngày hẹn không hợp lệ. Chọn lại ngày.",
  SERVICE_BOOKING_CANCEL_TOO_LATE: "Đã quá mốc được phép huỷ lịch hẹn này. Vui lòng liên hệ đại lý.",
  REVIEW_NOT_ELIGIBLE: "Chỉ khách đã nhận xe mới được đánh giá mẫu xe này.",
  // Garage drafts + price watches.
  GARAGE_SELECTION_INVALID: "Cấu hình không còn phù hợp. Hãy chọn lại xe và tùy chọn.",
  GARAGE_NAME_INVALID: "Tên cấu hình cần từ 1 đến 60 ký tự.",
  GARAGE_DRAFT_LIMIT: "Gara đã đủ 20 cấu hình. Hãy xóa bớt trước khi lưu thêm.",
  GARAGE_VERSION_CONFLICT: "Cấu hình đã thay đổi ở nơi khác. Hãy tải lại gara rồi thử lại.",
  PRICE_WATCH_TRIM_UNAVAILABLE: "Mẫu xe này hiện không bán hoặc chưa có giá niêm yết.",
  PRICE_WATCH_LIMIT: "Bạn đã theo dõi tối đa 100 phiên bản.",
  // Loyalty voucher redemption.
  LOYALTY_REWARD_INVALID: "Mã quà tặng không hợp lệ. Vui lòng chọn lại.",
  LOYALTY_INSUFFICIENT_POINTS: "Bạn không đủ điểm để đổi quà này.",
  LOYALTY_CODE_CONFLICT: "Không tạo được voucher, vui lòng thử lại.",
  LOYALTY_USER_NOT_FOUND: "Không tìm thấy tài khoản. Vui lòng đăng nhập lại.",
  // Chat callback leads.
  LEAD_NAME_INVALID: "Họ tên cần từ 2 đến 100 ký tự.",
  LEAD_PHONE_INVALID: "Số điện thoại cần từ 8 đến 15 chữ số, chỉ gồm số và ký tự + ( ) . -.",
  LEAD_EMAIL_INVALID: "Email không hợp lệ. Vui lòng kiểm tra lại.",
  LEAD_MESSAGE_INVALID: "Nội dung tư vấn tối đa 1000 ký tự.",
  LEAD_CONSENT_REQUIRED: "Bạn cần đồng ý để Lạc Việt EV liên hệ tư vấn.",
  LEAD_MODEL_INVALID: "Mẫu xe quan tâm không hợp lệ. Vui lòng chọn lại.",
  LEAD_SESSION_INVALID: "Phiên trò chuyện không hợp lệ. Vui lòng mở lại cửa sổ tư vấn.",
  LEAD_NOTE_INVALID: "Ghi chú tối đa 1000 ký tự.",
  LEAD_STATUS_INVALID: "Trạng thái lead không hợp lệ.",
  LEAD_QUERY_INVALID: "Từ khóa tìm kiếm không hợp lệ.",
  LEAD_PAGINATION_INVALID: "Tham số phân trang không hợp lệ.",
  LEAD_UPDATE_EMPTY: "Chưa có thay đổi nào để lưu.",
  LEAD_DEALER_INVALID: "Showroom đã chọn không hợp lệ hoặc đã ngừng hoạt động.",
  LEAD_NOT_FOUND: "Không tìm thấy lead này. Vui lòng tải lại danh sách.",
  // Cart & guest cart.
  CART_LIMIT: "Giỏ hàng đã đủ 50 xe. Hãy xóa bớt trước khi thêm.",
  CART_TRIM_INVALID: "Mã phiên bản xe không hợp lệ.",
  CART_TRIM_UNAVAILABLE: "Mẫu xe này hiện không bán hoặc chưa có giá niêm yết.",
  CART_ITEM_NOT_FOUND: "Không tìm thấy xe trong giỏ hàng.",
  CART_PREFERENCE_INVALID: "Thiết lập email ưu đãi giỏ hàng không hợp lệ.",
  CART_PREVIEW_INVALID: "Danh sách phiên bản xe không hợp lệ (tối đa 50).",
  CART_USER_NOT_FOUND: "Không tìm thấy tài khoản. Vui lòng đăng nhập lại.",
  // CRM offers.
  CRM_USER_NOT_FOUND: "Không tìm thấy khách hàng cần gửi ưu đãi.",
  CRM_TARGET_NOT_CUSTOMER: "Chỉ có thể gửi ưu đãi cho tài khoản khách hàng.",
  CRM_USER_INVALID: "Mã khách hàng không hợp lệ.",
  CRM_MESSAGE_INVALID: "Lời nhắn phải từ 3 đến 280 ký tự.",
  CRM_COUPON_INVALID: "Mã giảm giá không hợp lệ, đã tắt, hết hạn hoặc hết lượt.",
};

/**
 * Per-status copy overrides for call sites with more specific context (e.g.
 * the login page knows a 401 there means wrong credentials). Overrides must
 * be written in Vietnamese — interpolating `err.message` or any server string
 * into them defeats the policy this module enforces.
 */
export type ApiErrorViOverrides = Readonly<Partial<Record<number, string>>>;

/**
 * Reads the HTTP status off an error produced by the api client. Accepts both
 * real `ApiError` instances and structurally matching objects so a duplicated
 * module instance in the bundle cannot slip past the mapping.
 */
function apiStatusOf(err: unknown): number | null {
  if (err instanceof ApiError) return err.status;
  if (!err || typeof err !== "object") return null;
  const candidate = err as { name?: unknown; status?: unknown };
  if (candidate.name === "ApiError" && typeof candidate.status === "number") {
    return candidate.status;
  }
  return null;
}

/** Reads a stable machine code from the parsed API error body, when present. */
function apiErrorCodeOf(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const details = (err as { details?: unknown }).details;
  if (details && typeof details === "object") {
    const code = (details as { code?: unknown }).code;
    if (typeof code === "string" && code.trim().length > 0) return code.trim();
    // Nest's HttpException carries the code as a "<CODE>: <text>" prefix inside
    // the message field (e.g. "ONROAD_FEE_RULE_OVERLAP: ..."), so the machine
    // code is still recoverable without reading the server's wording. Only the
    // leading token is taken; the rest is never rendered.
    const message = (details as { message?: unknown }).message;
    const fromBody = typeof message === "string" ? leadingCodeOf(message) : null;
    if (fromBody) return fromBody;
  }
  // Structurally shaped errors (and the "API <status>: <message>" envelope)
  // still expose the same prefix.
  const ownMessage = (err as { message?: unknown }).message;
  if (typeof ownMessage === "string") {
    return leadingCodeOf(ownMessage.replace(/^API\s+\d{3}\s*:\s*/, ""));
  }
  return null;
}

/** Leading machine-code token of a server message, or null when there is none. */
function leadingCodeOf(text: string): string | null {
  const match = /^([A-Z][A-Z0-9_]{4,})\s*:/.exec(text.trim());
  return match ? match[1] : null;
}

function isTimeoutMessage(message: string): boolean {
  // createApiFetch throws plain Errors shaped like "API timeout after 15000ms".
  return /timeout|timed out/i.test(message);
}

function isNetworkMessage(message: string): boolean {
  // fetch() rejection wording differs per engine: "Failed to fetch" (Chromium),
  // "NetworkError when attempting to fetch resource." (Firefox), "Load failed"
  // (WebKit), "fetch failed" (Node/undici). Matched on the message, not on
  // TypeError alone, so client-side bugs are not mislabelled as connectivity.
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(message);
}

/**
 * Maps any failure caught around an apiFetch call to a Vietnamese sentence
 * suitable for direct rendering. The raw server message is NEVER concatenated
 * or returned — it stays in `err.message` for logs only. Anything unrecognized
 * (including non-Error values) falls back to a generic Vietnamese line.
 */
export function apiErrorMessageVi(err: unknown, overrides?: ApiErrorViOverrides): string {
  const status = apiStatusOf(err);
  if (status !== null) {
    // A stable machine code is more specific than the HTTP status bucket.
    const code = apiErrorCodeOf(err);
    if (code) {
      const codeMapped = ERROR_CODE_MESSAGES[code];
      if (codeMapped) return codeMapped;
    }
    const override = overrides?.[status];
    if (override) return override;
    const mapped = STATUS_MESSAGES[status];
    if (mapped) return mapped;
    if (status >= 500 && status <= 599) return VI_SERVER_ERROR;
    return VI_GENERIC;
  }

  const message = err instanceof Error ? err.message : "";
  if (message) {
    if (isTimeoutMessage(message)) return VI_TIMEOUT;
    if (isNetworkMessage(message)) return VI_NETWORK;
  }
  return VI_GENERIC;
}
