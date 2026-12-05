/**
 * Isomorphic pure logic for trade-in photo uploads (no client/server-only
 * imports — safe for the browser bundle, the route handlers and node --test).
 *
 * Architecture (documented decision): the browser uploads files straight to
 * Vercel Blob with a client token minted by `app/api/uploads/trade-in`, then
 * asks `app/api/uploads/trade-in/confirm` to validate the stored bytes. A
 * proxy-multipart design was rejected because Vercel serverless functions
 * cap request bodies at 4.5MB while accepted photos may be 5MiB; the Nest
 * API on Render stays out of the storage path entirely (ephemeral disk, no
 * storage config) and its photos contract is unchanged — still URLs only.
 */

/** Per-file ceiling enforced both client-side (UX) and inside the minted client token (blob-infra enforced). */
export const TRADE_IN_UPLOAD_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** A trade-in form accepts at most this many device photos; manual URLs stay governed by the API's own cap. */
export const TRADE_IN_UPLOAD_MAX_FILES = 8;
/** Minted client tokens expire quickly so a leaked token cannot seed storage abuse later. */
export const TRADE_IN_UPLOAD_TOKEN_TTL_MS = 10 * 60 * 1000;
/** Blob path prefix every trade-in upload lives under; the server rejects anything outside it. */
export const TRADE_IN_UPLOAD_PATH_PREFIX = "trade-in/";
/** File picker accept list — precise MIME types pre-filter the picker, magic bytes still decide. */
export const TRADE_IN_UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp";

export type TradeInImageType = "image/jpeg" | "image/png" | "image/webp";

export const TRADE_IN_UPLOAD_TYPES: readonly TradeInImageType[] = ["image/jpeg", "image/png", "image/webp"];

/**
 * Detects the real image type from the leading magic bytes — never from a
 * client-reported MIME or filename. Returns null for anything that is not
 * genuinely JPEG/PNG/WebP, including SVG (an XML format with script
 * capabilities, deliberately never accepted) and polyglot-free renames.
 */
export function detectImageTypeFromMagicBytes(bytes: Uint8Array): TradeInImageType | null {
  if (!bytes || bytes.length < 4) return null;
  // JPEG: FF D8 FF (JFIF/EXIF both start this way).
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A.
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: "RIFF" <4 length bytes> "WEBP".
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  return null;
}

/** Canonical file extension per real image type; JPEG normalizes to `jpg` so URLs stay clean. */
export function extensionForImageType(type: TradeInImageType): "jpg" | "png" | "webp" {
  switch (type) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
  }
}

export type TradeInFileRejection = "COUNT" | "SIZE" | "TYPE" | "MAGIC";

/** vi-VN copy for every client-side rejection — the only user-facing upload validation strings. */
export function tradeInFileRejectionVi(reason: TradeInFileRejection): string {
  switch (reason) {
    case "COUNT":
      return `Chỉ tải lên tối đa ${TRADE_IN_UPLOAD_MAX_FILES} ảnh.`;
    case "SIZE":
      return "Mỗi ảnh tối đa 5MB. Vui lòng chọn ảnh nhỏ hơn.";
    case "TYPE":
      return "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.";
    case "MAGIC":
      return "Nội dung tệp không phải ảnh JPEG, PNG hoặc WebP hợp lệ.";
  }
}

/**
 * Cheap pre-upload filter on the browser-reported metadata. This is a UX
 * convenience only — the type it checks is client-controlled, so magic bytes
 * remain the deciding validation both client- and server-side. Only oversize
 * is rejected here: empty or impossible sizes flow through to the magic-byte
 * read, where they honestly fail as invalid image content (the SIZE copy
 * "choose a smaller image" would be wrong guidance for an empty file).
 */
export function validateTradeInFileMeta(input: { size: number; type: string }): TradeInFileRejection | null {
  if (Number.isFinite(input.size) && input.size > TRADE_IN_UPLOAD_MAX_FILE_BYTES) return "SIZE";
  if (!TRADE_IN_UPLOAD_TYPES.includes(input.type as TradeInImageType)) return "TYPE";
  return null;
}

/**
 * Whether `additional` more uploads fit inside the per-form cap given how many
 * photo items (any status) the picker already holds.
 */
export function tradeInUploadCountRejection(currentCount: number, additional: number): TradeInFileRejection | null {
  if (additional <= 0) return null;
  return currentCount + additional > TRADE_IN_UPLOAD_MAX_FILES ? "COUNT" : null;
}

/**
 * Upload pathnames are `<prefix><uuid>.<ext>` where the browser mints the uuid
 * with crypto.randomUUID(). The server accepts exactly this shape — anything
 * else (path traversal, overwrite attempts, non-image extensions) never gets
 * a client token.
 */
const UPLOAD_PATHNAME_PATTERN = /^trade-in\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function isValidTradeInUploadPathname(pathname: string): boolean {
  return typeof pathname === "string" && pathname.length <= 64 && UPLOAD_PATHNAME_PATTERN.test(pathname);
}

/**
 * Extracts the store id segment from a `vercel_blob_rw_<storeId>_<secret>`
 * read-write token. Returns null for malformed input — callers must treat a
 * null store id as "cannot pin the blob host", i.e. fail closed.
 */
export function storeIdFromReadWriteToken(token: string): string | null {
  if (typeof token !== "string") return null;
  const parts = token.split("_");
  if (parts.length < 5 || parts[0] !== "vercel" || parts[1] !== "blob" || parts[2] !== "rw") return null;
  const storeId = parts[3];
  return storeId.length > 0 ? storeId : null;
}

export type ParsedTradeInBlobUrl = {
  /** Canonical `https://host/pathname` form — query strings and fragments stripped. */
  url: string;
  pathname: string;
};

/**
 * Strictly validates a blob URL the client claims to have uploaded. When the
 * store id is known the host must match it exactly, which pins confirmation
 * (and the server-side byte fetch) to our own store — otherwise any public
 * blob on Vercel's shared storage domain would pass. Without a store id the
 * caller cannot confirm anything (fail closed upstream).
 */
export function parseTradeInBlobUrl(value: unknown, storeId: string): ParsedTradeInBlobUrl | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048 || !storeId) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname !== `${storeId}.public.blob.vercel-storage.com`) return null;
  const pathname = parsed.pathname.replace(/^\//, "");
  if (!isValidTradeInUploadPathname(pathname)) return null;
  return { url: `https://${parsed.hostname}/${pathname}`, pathname };
}
