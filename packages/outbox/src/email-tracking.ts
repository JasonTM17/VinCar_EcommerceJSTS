import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed first-party email tracking and one-click unsubscribe helpers.
 *
 * Only promotional lifecycle emails are wrapped (welcome offer + occasion /
 * birthday promotions). Transactional security emails (password reset, orders,
 * refunds, reminders) are never link-wrapped so sensitive tokens cannot leak
 * into redirect URLs. Tokens are HMAC-SHA256 signed and verified in constant
 * time; the secret stays in server env and never enters templates.
 */

export type EmailTrackingConfig = {
  secret: string;
  /** Public API base URL, e.g. https://lacviet-ev-api.onrender.com/api/v1 */
  baseUrl: string;
};

export const TRACKED_EMAIL_TYPES: readonly string[] = ['PROMOTION_OCCASION', 'USER_REGISTERED', 'CART_DISCOUNT_ALERT'];
export const UNSUBSCRIBE_HEADER_EMAIL_TYPES: readonly string[] = ['PROMOTION_OCCASION', 'USER_REGISTERED', 'CART_DISCOUNT_ALERT'];

const SITE_BASE_URL = 'https://lacviet-ev.vercel.app';
const UNSUBSCRIBE_PATH = '/unsubscribe';
const TOKEN_VERSION = 1;
const MIN_TRACKING_SECRET_LENGTH = 16;

type TrackingPayload = {
  v: number;
  k: 'open' | 'click';
  e: string;
  t: string;
  u?: string;
};

type UnsubscribePayload = {
  v: number;
  k: 'unsubscribe';
  uid: string;
};

export type VerifiedTrackingToken = {
  kind: 'open' | 'click';
  eventId: string;
  eventType: string;
  targetUrl?: string;
};

export type VerifiedUnsubscribeToken = {
  userId: string;
};

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function base64UrlDecode(value: string): string | null {
  try {
    return Buffer.from(value, 'base64url').toString('utf8');
  } catch {
    return null;
  }
}

function signatureFor(encodedPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

function signToken(payload: TrackingPayload | UnsubscribePayload, secret: string): string {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${encoded}.${signatureFor(encoded, secret)}`;
}

function verifySignedObject(token: string, secret: string): Record<string, unknown> | null {
  if (!token || !secret || secret.length < MIN_TRACKING_SECRET_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSignature] = parts;
  if (!encoded || !providedSignature) return null;
  const expectedSignature = signatureFor(encoded, secret);
  const providedBytes = Buffer.from(providedSignature, 'utf8');
  const expectedBytes = Buffer.from(expectedSignature, 'utf8');
  if (providedBytes.length !== expectedBytes.length) return null;
  if (!timingSafeEqual(providedBytes, expectedBytes)) return null;
  const raw = base64UrlDecode(encoded);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isTrackingConfigUsable(config: EmailTrackingConfig | null | undefined): config is EmailTrackingConfig {
  return Boolean(
    config &&
      config.secret.trim().length >= MIN_TRACKING_SECRET_LENGTH &&
      /^https?:\/\//i.test(config.baseUrl.trim()),
  );
}

function normalizedBaseUrl(config: EmailTrackingConfig): string {
  return config.baseUrl.trim().replace(/\/+$/, '');
}

export function createOpenTrackingToken(eventId: string, eventType: string, secret: string): string {
  return signToken({ v: TOKEN_VERSION, k: 'open', e: eventId, t: eventType }, secret);
}

export function createClickTrackingToken(
  eventId: string,
  eventType: string,
  targetUrl: string,
  secret: string,
): string {
  return signToken({ v: TOKEN_VERSION, k: 'click', e: eventId, t: eventType, u: targetUrl }, secret);
}

export function createUnsubscribeToken(userId: string, secret: string): string {
  return signToken({ v: TOKEN_VERSION, k: 'unsubscribe', uid: userId }, secret);
}

export function verifyTrackingToken(token: string, secret: string): VerifiedTrackingToken | null {
  const parsed = verifySignedObject(token, secret);
  if (!parsed || parsed.v !== TOKEN_VERSION) return null;
  if (parsed.k !== 'open' && parsed.k !== 'click') return null;
  if (typeof parsed.e !== 'string' || !parsed.e.trim() || typeof parsed.t !== 'string' || !parsed.t.trim()) {
    return null;
  }
  if (parsed.k === 'click') {
    if (typeof parsed.u !== 'string' || !/^https?:\/\//i.test(parsed.u)) return null;
    return { kind: 'click', eventId: parsed.e.trim(), eventType: parsed.t.trim(), targetUrl: parsed.u };
  }
  return { kind: 'open', eventId: parsed.e.trim(), eventType: parsed.t.trim() };
}

export function verifyUnsubscribeToken(token: string, secret: string): VerifiedUnsubscribeToken | null {
  const parsed = verifySignedObject(token, secret);
  if (!parsed || parsed.v !== TOKEN_VERSION || parsed.k !== 'unsubscribe') return null;
  if (typeof parsed.uid !== 'string' || !parsed.uid.trim()) return null;
  return { userId: parsed.uid.trim() };
}

export function buildEmailTrackingUrl(config: EmailTrackingConfig, kind: 'open' | 'click' | 'unsubscribe', token: string): string {
  return `${normalizedBaseUrl(config)}/emails/${kind}/${encodeURIComponent(token)}`;
}

export function createEmailUnsubscribeUrl(userId: string, config: EmailTrackingConfig): string {
  return buildEmailTrackingUrl(config, 'unsubscribe', createUnsubscribeToken(userId, config.secret));
}

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Wraps storefront links and appends a 1x1 open pixel for promotional emails.
 * The unsubscribe link is handled separately by rewriteUnsubscribeLinks so it
 * points at the signed one-click endpoint (never wrapped as a click redirect).
 */
export function injectEmailTracking(
  html: string,
  tracking: { eventId: string; eventType: string; config: EmailTrackingConfig },
): string {
  if (!isTrackingConfigUsable(tracking.config) || !TRACKED_EMAIL_TYPES.includes(tracking.eventType)) {
    return html;
  }
  const { eventId, eventType, config } = tracking;
  const storefrontPrefix = `${SITE_BASE_URL}/`;
  const unsubscribePrefix = `${SITE_BASE_URL}${UNSUBSCRIBE_PATH}`;
  const wrappedHrefs = new Map<string, string>();

  let trackedHtml = html.replace(/href="([^"]+)"/g, (match, rawHref: string) => {
    const decodedHref = rawHref.replaceAll('&amp;', '&');
    if (!decodedHref.startsWith(storefrontPrefix)) return match;
    if (decodedHref === unsubscribePrefix || decodedHref.startsWith(`${unsubscribePrefix}?`) || decodedHref.startsWith(`${unsubscribePrefix}#`)) {
      return match;
    }
    if (decodedHref.startsWith(`${normalizedBaseUrl(config)}/emails/`)) return match;
    let wrapped = wrappedHrefs.get(decodedHref);
    if (!wrapped) {
      const token = createClickTrackingToken(eventId, eventType, decodedHref, config.secret);
      wrapped = buildEmailTrackingUrl(config, 'click', token);
      wrappedHrefs.set(decodedHref, wrapped);
    }
    return `href="${escapeHtmlAttribute(wrapped)}"`;
  });

  const openToken = createOpenTrackingToken(eventId, eventType, config.secret);
  const pixel = `<img src="${escapeHtmlAttribute(
    buildEmailTrackingUrl(config, 'open', openToken),
  )}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;" />`;
  if (/<\/body>/i.test(trackedHtml)) {
    trackedHtml = trackedHtml.replace(/<\/body>/i, `${pixel}\n  </body>`);
  } else {
    trackedHtml += pixel;
  }
  return trackedHtml;
}

/**
 * Replaces the template's public /unsubscribe link with the signed one-click
 * endpoint for the recipient account. Only called for promotional emails.
 */
export function rewriteUnsubscribeLinks(
  content: { html: string; text: string },
  tracking: { userId: string; config: EmailTrackingConfig },
): { html: string; text: string; unsubscribeUrl: string } {
  if (!isTrackingConfigUsable(tracking.config)) {
    return { html: content.html, text: content.text, unsubscribeUrl: `${SITE_BASE_URL}${UNSUBSCRIBE_PATH}` };
  }
  const unsubscribeUrl = createEmailUnsubscribeUrl(tracking.userId, tracking.config);
  const publicUrl = `${SITE_BASE_URL}${UNSUBSCRIBE_PATH}`;
  return {
    html: content.html.replaceAll(publicUrl, escapeHtmlAttribute(unsubscribeUrl)),
    text: content.text.replaceAll(publicUrl, unsubscribeUrl),
    unsubscribeUrl,
  };
}

/** Returns null unless an explicit tracking secret is configured. */
export function emailTrackingConfigFromEnv(env: Record<string, string | undefined>): EmailTrackingConfig | null {
  const secret = env.EMAIL_TRACKING_SECRET?.trim() ?? '';
  if (secret.length < MIN_TRACKING_SECRET_LENGTH) return null;
  const baseUrl =
    env.EMAIL_TRACKING_BASE_URL?.trim() ||
    env.PUBLIC_API_URL?.trim() ||
    'https://lacviet-ev-api.onrender.com/api/v1';
  if (!/^https?:\/\//i.test(baseUrl)) return null;
  return { secret, baseUrl: baseUrl.replace(/\/+$/, '') };
}
