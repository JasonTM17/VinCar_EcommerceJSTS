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
  if (!details || typeof details !== "object") return null;
  const code = (details as { code?: unknown }).code;
  return typeof code === "string" && code.trim().length > 0 ? code : null;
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
