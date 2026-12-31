import { timingSafeEqual } from "node:crypto";

/**
 * Pure validation/auth helpers for the server-side email relay route.
 *
 * The Render API host cannot open outbound SMTP ports on the free tier, so the
 * outbox HTTPS relay sender calls this Vercel Node route with a bearer secret;
 * the route validates the payload and sends through Gmail SMTP. No secret,
 * recipient or message body is ever logged.
 */

export const EMAIL_RELAY_MAX_BODY_CHARS = 350_000;
export const EMAIL_RELAY_MIN_SECRET_LENGTH = 16;

export type RelayEmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  listUnsubscribeUrl?: string;
};

export type RelayPayloadResult =
  | { ok: true; value: RelayEmailMessage }
  | { ok: false; status: number; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function bearerFromAuthorization(value: string | null): string | null {
  if (!value) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return match ? match[1] : null;
}

export function isRelayAuthorized(authorization: string | null, secret: string): boolean {
  const expectedSecret = secret.trim();
  if (expectedSecret.length < EMAIL_RELAY_MIN_SECRET_LENGTH) return false;
  const provided = bearerFromAuthorization(authorization);
  if (!provided) return false;
  const providedBytes = Buffer.from(provided, "utf8");
  const expectedBytes = Buffer.from(expectedSecret, "utf8");
  if (providedBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(providedBytes, expectedBytes);
}

export function parseEmailRelayPayload(input: unknown): RelayPayloadResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
  }
  const body = input as Record<string, unknown>;
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const html = typeof body.html === "string" ? body.html : "";
  const text = typeof body.text === "string" ? body.text : "";
  const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const rawUnsubscribe = body.listUnsubscribeUrl;
  let listUnsubscribeUrl: string | undefined;
  if (rawUnsubscribe !== undefined && rawUnsubscribe !== null && rawUnsubscribe !== "") {
    if (typeof rawUnsubscribe !== "string") return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
    const trimmed = rawUnsubscribe.trim();
    if (trimmed.length > 2000 || !/^https?:\/\//i.test(trimmed)) {
      return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
    }
    try {
      const parsedUrl = new URL(trimmed);
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
      }
    } catch {
      return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
    }
    listUnsubscribeUrl = trimmed;
  }

  if (!to || to.length > 320 || !EMAIL_PATTERN.test(to)) {
    return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
  }
  if (!subject || subject.length > 500 || /[\r\n]/.test(subject)) {
    return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
  }
  if (!html || !text || html.length > 250_000 || text.length > 100_000) {
    return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
  }
  if (!idempotencyKey || idempotencyKey.length > 200 || /[\r\n]/.test(idempotencyKey)) {
    return { ok: false, status: 400, error: "EMAIL_RELAY_INVALID" };
  }
  return {
    ok: true,
    value: { to, subject, html, text, idempotencyKey, ...(listUnsubscribeUrl ? { listUnsubscribeUrl } : {}) },
  };
}

export function relayMessageId(idempotencyKey: string, from: string): string {
  const emailMatch = /<([^<>\s]+@[^<>\s]+)>/.exec(from) ?? /([^\s<>]+@[^\s<>]+)/.exec(from);
  const domain = emailMatch?.[1]?.split("@").pop()?.replace(/[^A-Za-z0-9.-]/g, "") || "localhost";
  const local = idempotencyKey.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "message";
  return `<${local}@${domain}>`;
}

/**
 * Maps SMTP failures to relay HTTP statuses understood by the outbox:
 * 5xx SMTP replies are permanent (422, outbox quarantines the event),
 * 4xx/network/config failures are retryable (503).
 */
export function smtpFailureResponse(error: unknown): { status: number; error: string } {
  const responseCode =
    error && typeof error === "object" && typeof (error as { responseCode?: unknown }).responseCode === "number"
      ? (error as { responseCode: number }).responseCode
      : undefined;
  if (responseCode !== undefined && responseCode >= 500 && responseCode <= 599) {
    return { status: 422, error: "EMAIL_RELAY_REJECTED" };
  }
  return { status: 503, error: "EMAIL_RELAY_UNAVAILABLE" };
}
