import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import {
  TRADE_IN_UPLOAD_MAX_FILE_BYTES,
  TRADE_IN_UPLOAD_TOKEN_TTL_MS,
  TRADE_IN_UPLOAD_TYPES,
  isValidTradeInUploadPathname,
} from "@/lib/trade-in-upload.ts";
import { apiBaseUrl, bearerTokenFrom, validateCustomerToken } from "@/lib/trade-in-upload-server.ts";

/**
 * Trade-in photo upload — client-token minting endpoint.
 *
 * Architecture decision (documented): the browser uploads image bytes straight
 * to Vercel Blob; this route only mints short-lived, tightly constrained client
 * tokens. A proxy-multipart design was rejected because Vercel serverless
 * functions cap request bodies at 4.5MB while accepted photos may be 5MiB, and
 * the Nest API on Render has no durable storage (ephemeral disk) — cloud
 * storage is required either way, so it lives next to the web app that is
 * already deployed on Vercel. The API contract is unchanged: photos remain a
 * plain array of URLs.
 *
 * Enforcement story: the constraints below (content types, size ceiling,
 * expiry, no overwrite) are embedded in the cryptographically signed client
 * token and enforced by the blob infrastructure — not by client trust. Magic
 * bytes are verified server-side afterwards by the confirm endpoint before a
 * URL may enter the form.
 *
 * Fail-closed: without BLOB_READ_WRITE_TOKEN every POST is a 503 and the form
 * degrades to the manual URL input, which stays available regardless.
 */

export const dynamic = "force-dynamic";

const VI_UNAVAILABLE = "Tải ảnh trực tiếp tạm thời chưa khả dụng. Vui lòng dán đường dẫn ảnh hoặc thử lại sau.";
const VI_UNAUTHORIZED = "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.";
const VI_BAD_REQUEST = "Yêu cầu tải ảnh không hợp lệ. Vui lòng thử lại.";
const VI_SERVER_ERROR = "Không tạo được phiên tải ảnh. Vui lòng thử lại sau ít phút.";

function errorResponse(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Availability probe for the form: no auth, no secrets — just whether the feature is configured. */
export async function GET(): Promise<Response> {
  return Response.json({ available: Boolean(process.env.BLOB_READ_WRITE_TOKEN) });
}

export async function POST(request: Request): Promise<Response> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return errorResponse(503, VI_UNAVAILABLE);

  const bearer = bearerTokenFrom(request);
  if (!bearer) return errorResponse(401, VI_UNAUTHORIZED);
  const verdict = await validateCustomerToken(apiBaseUrl(), bearer);
  if (verdict === "invalid") return errorResponse(401, VI_UNAUTHORIZED);
  if (verdict === "unavailable") return errorResponse(503, VI_UNAVAILABLE);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, VI_BAD_REQUEST);
  }
  // The browser SDK posts {type: "blob.generate-client-token", payload: {pathname, …}}.
  // Upload-completed callbacks are never wired (no callbackUrl is minted), so any
  // other event shape is simply rejected.
  if (!body || typeof body !== "object") return errorResponse(400, VI_BAD_REQUEST);
  const event = body as { type?: unknown; payload?: unknown };
  if (event.type !== "blob.generate-client-token" || !event.payload || typeof event.payload !== "object") {
    return errorResponse(400, VI_BAD_REQUEST);
  }
  const pathname = (event.payload as { pathname?: unknown }).pathname;
  if (typeof pathname !== "string" || !isValidTradeInUploadPathname(pathname)) {
    return errorResponse(400, VI_BAD_REQUEST);
  }

  try {
    const clientToken = await generateClientTokenFromReadWriteToken({
      token,
      pathname,
      allowedContentTypes: [...TRADE_IN_UPLOAD_TYPES],
      maximumSizeInBytes: TRADE_IN_UPLOAD_MAX_FILE_BYTES,
      validUntil: Date.now() + TRADE_IN_UPLOAD_TOKEN_TTL_MS,
      // The uuid in the pathname is already cryptographic randomness; a second
      // random suffix would only uglify the URL. No overwrite: a minted token is
      // effectively single-use and a confirmed blob can never be swapped later.
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return Response.json({ clientToken });
  } catch {
    return errorResponse(500, VI_SERVER_ERROR);
  }
}
