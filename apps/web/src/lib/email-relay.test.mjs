import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  EMAIL_RELAY_MAX_BODY_CHARS,
  bearerFromAuthorization,
  isRelayAuthorized,
  parseEmailRelayPayload,
  relayMessageId,
  smtpFailureResponse,
} = await import("./email-relay.ts");

const secret = "relay-secret-at-least-16-chars";
const validPayload = {
  to: "khach@example.vn",
  subject: "Đặt cọc thành công",
  html: "<p>Đã xác nhận</p>",
  text: "Đã xác nhận",
  idempotencyKey: "lacviet-outbox/e1",
};

test("email relay bearer authorization is strict and constant-time compared", () => {
  assert.equal(bearerFromAuthorization(`Bearer ${secret}`), secret);
  assert.equal(bearerFromAuthorization("Basic abc"), null);
  assert.equal(isRelayAuthorized(`Bearer ${secret}`, secret), true);
  assert.equal(isRelayAuthorized("Bearer wrong-secret-at-least-16", secret), false);
  assert.equal(isRelayAuthorized(null, secret), false);
  assert.equal(isRelayAuthorized(`Bearer ${secret}`, "too-short"), false);
});

test("email relay payload validation bounds recipient, headers, unsubscribe URL and content", () => {
  assert.deepEqual(parseEmailRelayPayload(validPayload), { ok: true, value: validPayload });
  const withUnsubscribe = { ...validPayload, listUnsubscribeUrl: "https://api.example.vn/api/v1/emails/unsubscribe/token" };
  assert.deepEqual(parseEmailRelayPayload(withUnsubscribe), { ok: true, value: withUnsubscribe });
  for (const bad of [
    null,
    [],
    { ...validPayload, to: "not-an-email" },
    { ...validPayload, subject: "line\nbreak" },
    { ...validPayload, html: "" },
    { ...validPayload, text: "" },
    { ...validPayload, html: "x".repeat(250_001) },
    { ...validPayload, text: "x".repeat(100_001) },
    { ...validPayload, idempotencyKey: "" },
    { ...validPayload, idempotencyKey: "bad\nkey" },
    { ...validPayload, listUnsubscribeUrl: "javascript:alert(1)" },
    { ...validPayload, listUnsubscribeUrl: 123 },
    { ...validPayload, listUnsubscribeUrl: "https://example.vn/" + "x".repeat(2000) },
  ]) {
    const result = parseEmailRelayPayload(bad);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.equal(result.error, "EMAIL_RELAY_INVALID");
  }
});

test("email relay maps SMTP failures to permanent or retryable HTTP statuses", () => {
  assert.deepEqual(smtpFailureResponse({ responseCode: 535 }), { status: 422, error: "EMAIL_RELAY_REJECTED" });
  assert.deepEqual(smtpFailureResponse({ responseCode: 421 }), { status: 503, error: "EMAIL_RELAY_UNAVAILABLE" });
  assert.deepEqual(smtpFailureResponse(new Error("timeout")), { status: 503, error: "EMAIL_RELAY_UNAVAILABLE" });
  assert.equal(relayMessageId("lacviet-outbox/e1", "Lạc Việt EV <bot@example.vn>"), "<lacviet-outbox-e1@example.vn>");
});

test("email relay route is Node-only, secret-authenticated, and never logs payload data", () => {
  const route = readFileSync(new URL("../app/api/email/relay/route.ts", import.meta.url), "utf8");
  assert.match(route, /export const runtime = "nodejs"/);
  assert.match(route, /export const dynamic = "force-dynamic"/);
  assert.match(route, /isRelayAuthorized\(request\.headers\.get\("authorization"\)/);
  assert.match(route, /process\.env\.EMAIL_RELAY_SECRET/);
  assert.match(route, /from: config\.from/);
  assert.match(route, /"List-Unsubscribe": `<\$\{parsed\.value\.listUnsubscribeUrl\}>`/);
  assert.match(route, /"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"/);
  assert.doesNotMatch(route, /console\.(log|error|warn)\(/);
  assert.equal(EMAIL_RELAY_MAX_BODY_CHARS, 350_000);
});
