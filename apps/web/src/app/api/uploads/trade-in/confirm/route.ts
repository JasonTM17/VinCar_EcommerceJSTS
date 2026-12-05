import { del } from "@vercel/blob";
import {
  detectImageTypeFromMagicBytes,
  extensionForImageType,
  parseTradeInBlobUrl,
  storeIdFromReadWriteToken,
} from "@/lib/trade-in-upload.ts";
import { apiBaseUrl, bearerTokenFrom, readBlobLeadingBytes, validateCustomerToken } from "@/lib/trade-in-upload-server.ts";

/**
 * Trade-in upload confirmation — the server-side magic-byte validation step.
 *
 * Client-direct uploads mean this server never sees the bytes before they land
 * in blob storage, so the honest validation order is: blob infra enforces the
 * signed token constraints (declared content type, size ceiling) at write time,
 * then THIS endpoint reads the stored leading bytes back and verifies the
 * content really is a JPEG/PNG/WebP before the URL may enter the form. Failing
 * blobs are deleted best-effort with the read-write token. Because tokens are
 * minted with allowOverwrite: false for a single uuid pathname, the validated
 * object cannot be swapped afterwards — no TOCTOU.
 *
 * The blob URL must pin to our own store (exact host match derived from the
 * read-write token), so the server-side fetch can never be aimed at arbitrary
 * internet hosts or at blobs in someone else's store.
 */

export const dynamic = "force-dynamic";

const VI_UNAVAILABLE = "Tải ảnh trực tiếp tạm thời chưa khả dụng. Vui lòng dán đường dẫn ảnh hoặc thử lại sau.";
const VI_UNAUTHORIZED = "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.";
const VI_BAD_URL = "Đường dẫn ảnh tải lên không hợp lệ. Vui lòng thử lại.";
const VI_UNREADABLE = "Không đọc được ảnh vừa tải lên để kiểm tra. Vui lòng thử lại.";
const VI_NOT_IMAGE = "Nội dung tệp không phải ảnh JPEG, PNG hoặc WebP hợp lệ.";
const VI_TOO_LARGE = "Ảnh vượt quá 5MB. Vui lòng chọn ảnh nhỏ hơn.";

function errorResponse(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return errorResponse(503, VI_UNAVAILABLE);
  const storeId = storeIdFromReadWriteToken(token);
  if (!storeId) return errorResponse(503, VI_UNAVAILABLE);

  const bearer = bearerTokenFrom(request);
  if (!bearer) return errorResponse(401, VI_UNAUTHORIZED);
  const verdict = await validateCustomerToken(apiBaseUrl(), bearer);
  if (verdict === "invalid") return errorResponse(401, VI_UNAUTHORIZED);
  if (verdict === "unavailable") return errorResponse(503, VI_UNAVAILABLE);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, VI_BAD_URL);
  }
  const url = body && typeof body === "object" ? (body as { url?: unknown }).url : undefined;
  const parsed = parseTradeInBlobUrl(url, storeId);
  if (!parsed) return errorResponse(400, VI_BAD_URL);

  const fetched = await readBlobLeadingBytes(parsed.url, 32);
  if (!fetched.ok) return errorResponse(502, VI_UNREADABLE);

  const reject = async (status: number, message: string): Promise<Response> => {
    // Best-effort cleanup: an invalid blob must not linger in the store, but a
    // deletion failure must never mask the rejection itself.
    try {
      await del(parsed.url, { token });
    } catch {
      // Orphaned invalid blobs are a storage-cost nuisance, not a correctness issue.
    }
    return errorResponse(status, message);
  };

  if (fetched.oversized) return reject(422, VI_TOO_LARGE);

  const detected = detectImageTypeFromMagicBytes(fetched.bytes);
  if (!detected) return reject(422, VI_NOT_IMAGE);

  // The client derives both extension and content type from its own magic-byte
  // read, so a mismatch here means a hand-crafted upload; reject it the same way.
  const extension = parsed.pathname.split(".").pop();
  if (extension !== extensionForImageType(detected)) return reject(422, VI_NOT_IMAGE);

  return Response.json({ ok: true, url: parsed.url });
}
