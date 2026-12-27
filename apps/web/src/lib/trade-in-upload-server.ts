/**
 * Server-only helpers for the trade-in upload routes. Every network dependency
 * is injectable so node --test can exercise the exact production logic against
 * stub responses — no module mocking, no network.
 *
 * Fail-closed policy throughout: any doubt (API unreachable, malformed blob
 * response, missing configuration) rejects the operation rather than waving it
 * through.
 */

import { TRADE_IN_UPLOAD_MAX_FILE_BYTES } from "./trade-in-upload.ts";

/** Minimal structural subset of fetch used here, so tests can stub it precisely. */
export type UploadFetch = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    redirect?: "error" | "follow" | "manual";
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
}>;

export type CustomerTokenVerdict = "valid" | "invalid" | "unavailable";

function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), ms);
  (timer as unknown as { unref?: () => void }).unref?.();
  return controller.signal;
}

/**
 * Validates a customer session token by passing it through to the Nest API's
 * lightest customer-scoped read. The web server never sees JWT_SECRET — the
 * API is the single authority on token validity, exactly as for the final
 * trade-in submission itself. Any non-401 failure (network, timeout, 5xx) is
 * "unavailable", never "valid": auth fails closed.
 */
export async function validateCustomerToken(
  apiBaseUrl: string,
  bearerToken: string,
  fetchImpl?: UploadFetch,
): Promise<CustomerTokenVerdict> {
  const impl = fetchImpl ?? (globalThis.fetch as unknown as UploadFetch);
  try {
    const res = await impl(`${apiBaseUrl}/me/trade-in-requests`, {
      method: "GET",
      headers: { authorization: `Bearer ${bearerToken}` },
      signal: timeoutSignal(6000),
    });
    if (res.status === 200) return "valid";
    if (res.status === 401 || res.status === 403) return "invalid";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export type BlobBytesResult =
  | { ok: true; bytes: Uint8Array; oversized: boolean }
  | { ok: false };

/**
 * Reads at most `byteCount` leading bytes of a stored blob for magic-byte
 * validation. Redirects are refused (the canonical host must answer directly),
 * the stream is cancelled after the first bytes so a multi-MB body never
 * buffers into memory, and a present content-length above the upload ceiling
 * flags `oversized` for the caller to reject.
 */
/**
 * Extracts the total blob byte size from either a 206 Content-Range header
 * (`bytes 0-31/<total>`) or a 200 Content-Length header. On HTTP 206,
 * Content-Length only reports the partial slice (e.g. 32 bytes), never the full blob.
 */
function parseTotalBlobSize(status: number, headers: { get(name: string): string | null }): number | null {
  if (status === 206) {
    const contentRange = headers.get("content-range");
    const match = contentRange?.match(/\/(\d+)$/);
    if (match) {
      const total = Number(match[1]);
      return Number.isFinite(total) ? total : null;
    }
  }
  const contentLength = headers.get("content-length");
  if (contentLength === null) return null;
  const parsed = Number(contentLength);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function readBlobLeadingBytes(
  url: string,
  byteCount: number,
  fetchImpl?: UploadFetch,
): Promise<BlobBytesResult> {
  const impl = fetchImpl ?? (globalThis.fetch as unknown as UploadFetch);
  try {
    const res = await impl(url, {
      method: "GET",
      headers: { range: `bytes=0-${byteCount - 1}` },
      redirect: "error",
      signal: timeoutSignal(6000),
    });
    // 200 (range ignored) and 206 (partial) are both acceptable; nothing else is.
    if (res.status !== 200 && res.status !== 206) return { ok: false };
    const totalSize = parseTotalBlobSize(res.status, res.headers);
    const oversized = totalSize !== null && totalSize > TRADE_IN_UPLOAD_MAX_FILE_BYTES;
    if (!res.body) return { ok: false };
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (received < byteCount) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          chunks.push(value);
          received += value.length;
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    const bytes = new Uint8Array(Math.min(received, byteCount));
    let offset = 0;
    for (const chunk of chunks) {
      const slice = chunk.subarray(0, Math.min(chunk.length, bytes.length - offset));
      bytes.set(slice, offset);
      offset += slice.length;
      if (offset >= bytes.length) break;
    }
    return { ok: true, bytes, oversized };
  } catch {
    return { ok: false };
  }
}

/**
 * Extracts and lightly validates the bearer token of an incoming request.
 * Shape checking only — cryptographic validity is the API's call.
 */
export function bearerTokenFrom(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 && token.length <= 4096 ? token : null;
}

/** Server-side API base resolution mirroring lib/api.ts server behavior. */
export function apiBaseUrl(): string {
  return process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
}
