import assert from "node:assert/strict";
import test from "node:test";

const logic = await import("./trade-in-upload.ts");
const server = await import("./trade-in-upload-server.ts");

const JPEG_HEAD = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP_HEAD = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const GIF_HEAD = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

const VALID_UUID = "3f6f0f8a-6b1c-4d2e-9a7b-0c1d2e3f4a5b";
const STORE_ID = "abc123store";
const BLOB_HOST = `${STORE_ID}.public.blob.vercel-storage.com`;

// ---------------------------------------------------------------- magic bytes

test("magic bytes detect JPEG from any FF D8 FF variant regardless of the fourth byte", () => {
  assert.equal(logic.detectImageTypeFromMagicBytes(JPEG_HEAD), "image/jpeg");
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe1])), "image/jpeg"); // EXIF
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xdb])), "image/jpeg");
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0x00])), "image/jpeg"); // raw jpeg
});

test("magic bytes detect PNG only with the full eight-byte signature", () => {
  assert.equal(logic.detectImageTypeFromMagicBytes(PNG_HEAD), "image/png");
  const truncated = PNG_HEAD.subarray(0, 4);
  assert.equal(logic.detectImageTypeFromMagicBytes(truncated), null, "four-byte truncation must not pass");
  const corrupted = new Uint8Array(PNG_HEAD);
  corrupted[7] = 0x00;
  assert.equal(logic.detectImageTypeFromMagicBytes(corrupted), null, "any deviation in the signature fails");
});

test("magic bytes detect WebP only with both RIFF and WEBP markers", () => {
  assert.equal(logic.detectImageTypeFromMagicBytes(WEBP_HEAD), "image/webp");
  const noWebb = new Uint8Array(WEBP_HEAD);
  noWebb[8] = 0x00;
  assert.equal(logic.detectImageTypeFromMagicBytes(noWebb), null, "RIFF alone (WAV/AVI share it) must not pass");
  assert.equal(logic.detectImageTypeFromMagicBytes(WEBP_HEAD.subarray(0, 8)), null, "truncated before WEBP marker");
});

test("magic bytes reject everything else: SVG, GIF, PDF, HTML, empty, random", () => {
  const svg = new TextEncoder().encode("<?xml version=\"1.0\"?><svg xmlns=");
  assert.equal(logic.detectImageTypeFromMagicBytes(svg), null, "SVG is XML with script capability — never an image");
  assert.equal(logic.detectImageTypeFromMagicBytes(GIF_HEAD), null, "GIF is outside the accepted set");
  const pdf = new TextEncoder().encode("%PDF-1.7\n");
  assert.equal(logic.detectImageTypeFromMagicBytes(pdf), null);
  const html = new TextEncoder().encode("<!DOCTYPE html><html>");
  assert.equal(logic.detectImageTypeFromMagicBytes(html), null);
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([])), null);
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([0xff])), null);
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array([0x00, 0x01, 0x02, 0x03])), null);
});

test("extension mapping normalizes jpeg to jpg and never trusts the original filename", () => {
  assert.equal(logic.extensionForImageType("image/jpeg"), "jpg");
  assert.equal(logic.extensionForImageType("image/png"), "png");
  assert.equal(logic.extensionForImageType("image/webp"), "webp");
});

// ------------------------------------------------------------- size/type matrix

test("file meta validation rejection matrix: size ceiling, empty, wrong type, valid", () => {
  const max = logic.TRADE_IN_UPLOAD_MAX_FILE_BYTES;
  assert.equal(max, 5 * 1024 * 1024, "the documented ceiling is 5 MiB");
  assert.equal(logic.validateTradeInFileMeta({ size: max, type: "image/jpeg" }), null, "exactly 5 MiB passes");
  assert.equal(logic.validateTradeInFileMeta({ size: max + 1, type: "image/jpeg" }), "SIZE");
  // Empty/impossible sizes are NOT rejected here: they pass meta and fail the
  // magic-byte read instead, whose copy ("not a valid image") is the honest one.
  assert.equal(logic.validateTradeInFileMeta({ size: 0, type: "image/jpeg" }), null, "empty files fall through to magic bytes");
  assert.equal(logic.validateTradeInFileMeta({ size: -5, type: "image/jpeg" }), null);
  assert.equal(logic.validateTradeInFileMeta({ size: Number.NaN, type: "image/jpeg" }), null);
  // An empty file has no magic bytes — the decisive check catches it.
  assert.equal(logic.detectImageTypeFromMagicBytes(new Uint8Array(0)), null);
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/gif" }), "TYPE");
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/svg+xml" }), "TYPE");
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/heic" }), "TYPE", "HEIC is honestly rejected, not silently mishandled");
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "application/pdf" }), "TYPE");
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "" }), "TYPE");
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/png" }), null);
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/webp" }), null);
  // A valid-meta file whose bytes lie is caught later by magic bytes — meta is a UX pre-filter only.
  assert.equal(logic.validateTradeInFileMeta({ size: 1024, type: "image/jpeg" }), null);
});

test("count rejection enforces the 8-file cap across the batch and existing items", () => {
  assert.equal(logic.TRADE_IN_UPLOAD_MAX_FILES, 8);
  assert.equal(logic.tradeInUploadCountRejection(0, 8), null, "exactly eight fits");
  assert.equal(logic.tradeInUploadCountRejection(0, 9), "COUNT");
  assert.equal(logic.tradeInUploadCountRejection(7, 1), null);
  assert.equal(logic.tradeInUploadCountRejection(7, 2), "COUNT");
  assert.equal(logic.tradeInUploadCountRejection(8, 1), "COUNT");
  assert.equal(logic.tradeInUploadCountRejection(3, 0), null, "an empty selection is a no-op, not an error");
});

test("every rejection reason maps to a non-empty Vietnamese sentence", () => {
  const viDiacritics = /[àáảãạâầấẩẫậăằắẳẵặèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
  for (const reason of ["COUNT", "SIZE", "TYPE", "MAGIC"]) {
    const copy = logic.tradeInFileRejectionVi(reason);
    assert.equal(typeof copy, "string");
    assert.ok(copy.length > 10, `${reason} copy must be a real sentence`);
    assert.ok(viDiacritics.test(copy), `${reason} copy must read as Vietnamese`);
  }
});

// -------------------------------------------------------------- pathname matrix

test("upload pathname accepts exactly trade-in/<uuid>.<image-ext>", () => {
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.jpg`), true);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.png`), true);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.webp`), true);
});

test("upload pathname rejects traversal, prefixes, wrong extensions and shape abuse", () => {
  assert.equal(logic.isValidTradeInUploadPathname(""), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/../${VALID_UUID}.jpg`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`../trade-in/${VALID_UUID}.jpg`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.jpeg`), false, "jpeg is normalized to jpg");
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.gif`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.svg`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}`), false, "extension required");
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.jpg/extra`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.jpg?x=1`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`admin/${VALID_UUID}.jpg`), false, "wrong prefix");
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/not-a-uuid.jpg`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID.toUpperCase()}.jpg`), false, "uuid is canonical lowercase");
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.JPG`), false);
  assert.equal(logic.isValidTradeInUploadPathname(`trade-in/${VALID_UUID}.jpg `), false);
  assert.equal(logic.isValidTradeInUploadPathname(null), false);
  assert.equal(logic.isValidTradeInUploadPathname(42), false);
});

// -------------------------------------------------------------- blob URL matrix

test("blob URL parsing pins to the exact store host and returns a canonical URL", () => {
  const raw = `https://${BLOB_HOST}/trade-in/${VALID_UUID}.jpg`;
  const parsed = logic.parseTradeInBlobUrl(raw, STORE_ID);
  assert.ok(parsed, "our own store's well-formed upload URL must parse");
  assert.equal(parsed.url, raw);
  assert.equal(parsed.pathname, `trade-in/${VALID_UUID}.jpg`);

  const withQuery = logic.parseTradeInBlobUrl(`${raw}?download=1#frag`, STORE_ID);
  assert.ok(withQuery, "query/fragment do not invalidate the object itself");
  assert.equal(withQuery.url, raw, "canonical form strips query and fragment");
});

test("blob URL parsing rejects foreign stores, sibling hosts, protocols and shape abuse", () => {
  const path = `trade-in/${VALID_UUID}.jpg`;
  assert.equal(logic.parseTradeInBlobUrl(`https://other999.public.blob.vercel-storage.com/${path}`, STORE_ID), null, "another customer's store");
  assert.equal(logic.parseTradeInBlobUrl(`https://${STORE_ID}.private.blob.vercel-storage.com/${path}`, STORE_ID), null, "private access host");
  assert.equal(logic.parseTradeInBlobUrl(`https://${STORE_ID}.public.blob.vercel-storage.com.evil.com/${path}`, STORE_ID), null, "suffix-phishing host");
  assert.equal(logic.parseTradeInBlobUrl(`http://${BLOB_HOST}/${path}`, STORE_ID), null, "plaintext http");
  assert.equal(logic.parseTradeInBlobUrl(`https://${BLOB_HOST}/admin/${VALID_UUID}.jpg`, STORE_ID), null, "outside the trade-in prefix");
  assert.equal(logic.parseTradeInBlobUrl(`https://${BLOB_HOST}/trade-in/not-a-uuid.jpg`, STORE_ID), null);
  assert.equal(logic.parseTradeInBlobUrl("not a url", STORE_ID), null);
  assert.equal(logic.parseTradeInBlobUrl("", STORE_ID), null);
  assert.equal(logic.parseTradeInBlobUrl(null, STORE_ID), null);
  assert.equal(logic.parseTradeInBlobUrl(undefined, STORE_ID), null);
  assert.equal(logic.parseTradeInBlobUrl(`https://${BLOB_HOST}/${path}`, ""), null, "no store id means fail closed");
});

test("read-write token store id extraction is strict about the vercel_blob_rw shape", () => {
  assert.equal(logic.storeIdFromReadWriteToken("vercel_blob_rw_abc123_XYZSECRET"), "abc123");
  assert.equal(logic.storeIdFromReadWriteToken("vercel_blob_rw_abc123_extra_segment"), "abc123");
  assert.equal(logic.storeIdFromReadWriteToken(""), null);
  assert.equal(logic.storeIdFromReadWriteToken("vercel_blob_rw__SECRET"), null, "empty store id segment");
  assert.equal(logic.storeIdFromReadWriteToken("vercel_blob_ro_abc123_SECRET"), null, "read-only token is not read-write");
  assert.equal(logic.storeIdFromReadWriteToken("random-string"), null);
  assert.equal(logic.storeIdFromReadWriteToken(null), null);
});

// ------------------------------------------------------- server: auth passthrough

function stubFetch(responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const next = responses.length > 1 ? responses.shift() : responses[0];
    if (next instanceof Error) throw next;
    return next;
  };
  impl.calls = calls;
  return impl;
}

test("customer token validation passes the bearer through to the API customer route", async () => {
  const fetchImpl = stubFetch([{ ok: true, status: 200, headers: { get: () => null }, body: null }]);
  const verdict = await server.validateCustomerToken("https://api.example.com/api/v1", "token-abc", fetchImpl);
  assert.equal(verdict, "valid");
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(fetchImpl.calls[0].url, "https://api.example.com/api/v1/me/trade-in-requests");
  assert.equal(fetchImpl.calls[0].init.headers.authorization, "Bearer token-abc");
  assert.equal(fetchImpl.calls[0].init.method, "GET");
});

test("customer token validation maps the status matrix honestly and fails closed", async () => {
  const cases = [
    [{ ok: false, status: 401 }, "invalid"],
    [{ ok: false, status: 403 }, "invalid"],
    [{ ok: false, status: 404 }, "unavailable", "unexpected statuses are never valid"],
    [{ ok: false, status: 500 }, "unavailable"],
    [{ ok: true, status: 201 }, "unavailable", "only exactly 200 proves validity"],
  ];
  for (const [response, expected, label] of cases) {
    const verdict = await server.validateCustomerToken("https://api.example.com", "t", stubFetch([response]));
    assert.equal(verdict, expected, label ?? `status ${response.status}`);
  }
  const networkDown = await server.validateCustomerToken("https://api.example.com", "t", stubFetch([new Error("fetch failed")]));
  assert.equal(networkDown, "unavailable", "network failure is unavailable, never valid");
});

// ----------------------------------------------------- server: blob byte reading

function streamResponse(status, chunks, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    body: {
      getReader() {
        let index = 0;
        return {
          async read() {
            if (index >= chunks.length) return { done: true };
            const value = chunks[index++];
            return { done: false, value };
          },
          async cancel() {},
        };
      },
    },
  };
}

test("blob byte reader returns leading bytes from a partial-content response", async () => {
  const head = new Uint8Array(64);
  head.set(JPEG_HEAD, 0);
  const fetchImpl = stubFetch([streamResponse(206, [head.subarray(0, 20), head.subarray(20, 64)])]);
  const result = await server.readBlobLeadingBytes("https://example.com/x", 32, fetchImpl);
  assert.equal(result.ok, true);
  assert.equal(result.bytes.length, 32);
  assert.deepEqual([...result.bytes.subarray(0, 12)], [...JPEG_HEAD]);
  assert.equal(result.oversized, false);
  const init = fetchImpl.calls[0].init;
  assert.equal(init.headers.range, "bytes=0-31");
  assert.equal(init.redirect, "error", "redirects must be refused so the pinned host is really the one answering");
});

test("blob byte reader accepts a full 200 response and caps the read", async () => {
  const big = new Uint8Array(4096);
  big.set(PNG_HEAD, 0);
  const fetchImpl = stubFetch([streamResponse(200, [big])]);
  const result = await server.readBlobLeadingBytes("https://example.com/x", 32, fetchImpl);
  assert.equal(result.ok, true);
  assert.equal(result.bytes.length, 32, "never buffers more than requested");
  assert.deepEqual([...result.bytes.subarray(0, 8)], [...PNG_HEAD.subarray(0, 8)]);
});

test("blob byte reader flags oversize from content-length and rejects odd statuses", async () => {
  const oversized = await server.readBlobLeadingBytes(
    "https://example.com/x",
    32,
    stubFetch([streamResponse(200, [new Uint8Array(64)], { "content-length": String(6 * 1024 * 1024) })]),
  );
  assert.equal(oversized.ok, true);
  assert.equal(oversized.oversized, true, "a 6 MiB object must be flagged over the 5 MiB ceiling");

  const atCeiling = await server.readBlobLeadingBytes(
    "https://example.com/x",
    32,
    stubFetch([streamResponse(200, [new Uint8Array(64)], { "content-length": String(5 * 1024 * 1024) })]),
  );
  assert.equal(atCeiling.oversized, false, "exactly 5 MiB is inside the ceiling");

  const partialOversized = await server.readBlobLeadingBytes(
    "https://example.com/x",
    32,
    stubFetch([
      streamResponse(206, [new Uint8Array(32)], {
        "content-length": "32",
        "content-range": `bytes 0-31/${6 * 1024 * 1024}`,
      }),
    ]),
  );
  assert.equal(partialOversized.ok, true);
  assert.equal(partialOversized.oversized, true, "HTTP 206 must use Content-Range total instead of slice Content-Length");

  const partialOk = await server.readBlobLeadingBytes(
    "https://example.com/x",
    32,
    stubFetch([
      streamResponse(206, [new Uint8Array(32)], {
        "content-length": "32",
        "content-range": `bytes 0-31/${5 * 1024 * 1024}`,
      }),
    ]),
  );
  assert.equal(partialOk.oversized, false);

  for (const status of [301, 403, 404, 500]) {
    const result = await server.readBlobLeadingBytes("https://example.com/x", 32, stubFetch([streamResponse(status, [new Uint8Array(8)])]));
    assert.equal(result.ok, false, `status ${status} can never validate bytes`);
  }

  const networkDown = await server.readBlobLeadingBytes("https://example.com/x", 32, stubFetch([new Error("terminated")]));
  assert.equal(networkDown.ok, false);

  const noBody = await server.readBlobLeadingBytes("https://example.com/x", 32, stubFetch([{ ok: true, status: 200, headers: { get: () => null }, body: null }]));
  assert.equal(noBody.ok, false);
});

// ---------------------------------------------------------- server: bearer shape

test("bearer extraction accepts only well-shaped Authorization headers", () => {
  const req = (header) => new Request("https://app.local", { headers: header ? { authorization: header } : {} });
  assert.equal(server.bearerTokenFrom(req("Bearer abc.def.ghi")), "abc.def.ghi");
  assert.equal(server.bearerTokenFrom(req("bearer abc")), null, "matches the API guard's exact 'Bearer ' scheme check");
  assert.equal(server.bearerTokenFrom(req("Bearer")), null);
  assert.equal(server.bearerTokenFrom(req("Bearer ")), null);
  assert.equal(server.bearerTokenFrom(req("Basic abc")), null);
  assert.equal(server.bearerTokenFrom(req(null)), null);
  assert.equal(server.bearerTokenFrom(req(`Bearer ${"x".repeat(5000)}`)), null, "absurdly long headers are not tokens");
});
