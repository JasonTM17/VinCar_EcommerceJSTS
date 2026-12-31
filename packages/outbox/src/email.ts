/**
 * Provider-agnostic transactional email delivery.
 *
 * Supports two concrete providers: Resend's HTTPS API (dependency-free fetch)
 * and standard SMTP (via nodemailer, e.g. Gmail with an app password). Both the
 * NestJS API and the plain worker share this module; tests inject a mocked
 * fetch/transport and never hit the network.
 */

import { createTransport } from 'nodemailer';

export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Stable across every retry of the same logical outbox event. */
  idempotencyKey: string;
  /** Signed one-click unsubscribe URL for promotional messages (RFC 8058). */
  listUnsubscribeUrl?: string;
}

export interface EmailSendResult {
  provider: string;
  providerId?: string;
  skipped?: boolean;
}

export interface EmailSender {
  send(message: TransactionalEmailMessage): Promise<EmailSendResult>;
}

export interface EmailLogSink {
  log?(message: string): void;
  warn?(message: string): void;
}

type FetchResponseLike = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
};

type FetchLike = (url: string, init: {
  method: string;
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
}) => Promise<FetchResponseLike>;

export class EmailProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'EmailProviderError';
  }
}

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 10_000;
const SMTP_TIMEOUT_MS = 15_000;
const RELAY_TIMEOUT_MS = 20_000;

export class ResendEmailSender implements EmailSender {
  private readonly fetchImpl: FetchLike;

  constructor(
    private readonly config: { apiKey: string; from: string; fetchImpl?: FetchLike; timeoutMs?: number },
  ) {
    const globalFetch = (globalThis as { fetch?: unknown }).fetch;
    if (!config.fetchImpl && typeof globalFetch !== 'function') {
      throw new Error('ResendEmailSender requires global fetch or an injected fetch implementation');
    }
    this.fetchImpl = config.fetchImpl ?? (globalFetch as FetchLike);
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? RESEND_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.config.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.listUnsubscribeUrl
            ? {
                headers: {
                  'List-Unsubscribe': `<${message.listUnsubscribeUrl}>`,
                  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                },
              }
            : {}),
        }),
        signal: controller.signal,
      });
      const responseText = await response.text();
      if (!response.ok) {
        // Do not include the provider body: error payloads can echo recipient
        // data, and the API key must never appear in logs or thrown errors.
        throw new EmailProviderError(`Resend email send failed with HTTP ${response.status}`, response.status);
      }
      let providerId: string | undefined;
      try {
        const parsed = responseText ? (JSON.parse(responseText) as { id?: unknown }) : {};
        if (typeof parsed.id === 'string' && parsed.id.length > 0) providerId = parsed.id;
      } catch {
        // A 2xx with a non-JSON body is still a successful send; the provider id
        // is useful observability data, not part of the delivery contract.
      }
      return { provider: 'resend', providerId };
    } catch (error) {
      if (error instanceof EmailProviderError) throw error;
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new EmailProviderError(`Resend email request failed: ${detail}`);
    } finally {
      clearTimeout(timeout);
    }
  }
}

export interface SmtpTransportMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface SmtpSendInfo {
  messageId?: string;
  accepted?: unknown[];
  rejected?: unknown[];
}

export interface SmtpTransportLike {
  sendMail(mail: SmtpTransportMessage): Promise<SmtpSendInfo>;
  close?(): void;
}

export type SmtpTransportOptions = {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
  tls: { minVersion: 'TLSv1.2' };
};

export type SmtpTransportFactory = (options: SmtpTransportOptions) => SmtpTransportLike;

const defaultSmtpTransportFactory: SmtpTransportFactory = (options) =>
  createTransport(options) as unknown as SmtpTransportLike;

function smtpMessageId(idempotencyKey: string, from: string): string {
  const emailMatch = /<([^<>\s]+@[^<>\s]+)>/.exec(from) ?? /([^\s<>]+@[^\s<>]+)/.exec(from);
  const domain = emailMatch?.[1]?.split('@').pop()?.replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
  const local = idempotencyKey.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120) || 'message';
  return `<${local}@${domain}>`;
}

/**
 * SMTP sender for providers such as Gmail (smtp.gmail.com:465 with an app
 * password). TLS is mandatory: 465 uses implicit TLS, other ports require
 * STARTTLS. A deterministic Message-ID helps receiving clients collapse a
 * retry of the same outbox event; SMTP itself has no provider idempotency key.
 */
export class SmtpEmailSender implements EmailSender {
  private readonly transport: SmtpTransportLike;

  constructor(
    private readonly config: {
      host: string;
      port: number;
      secure?: boolean;
      user: string;
      pass: string;
      from: string;
      timeoutMs?: number;
      transport?: SmtpTransportLike;
      transportFactory?: SmtpTransportFactory;
    },
  ) {
    const timeoutMs = config.timeoutMs ?? SMTP_TIMEOUT_MS;
    const secure = config.secure ?? config.port === 465;
    const factory = config.transportFactory ?? defaultSmtpTransportFactory;
    this.transport =
      config.transport ??
      factory({
        host: config.host.trim(),
        port: config.port,
        secure,
        requireTLS: !secure,
        auth: { user: config.user, pass: config.pass },
        connectionTimeout: timeoutMs,
        greetingTimeout: timeoutMs,
        socketTimeout: timeoutMs,
        tls: { minVersion: 'TLSv1.2' },
      });
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    try {
      const info = await this.transport.sendMail({
        from: this.config.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: {
          'X-Entity-Ref-ID': message.idempotencyKey,
          'Message-ID': smtpMessageId(message.idempotencyKey, this.config.from),
          ...(message.listUnsubscribeUrl
            ? {
                'List-Unsubscribe': `<${message.listUnsubscribeUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              }
            : {}),
        },
      });
      const providerId =
        info && typeof info.messageId === 'string' && info.messageId.length > 0 ? info.messageId : undefined;
      return { provider: 'smtp', providerId };
    } catch (error) {
      // Never surface SMTP credentials, raw server responses or recipient
      // addresses. 5xx SMTP replies are permanent; 4xx/network errors stay
      // retryable (status left undefined so the outbox keeps the event PENDING).
      const raw = error as { responseCode?: unknown; code?: unknown } | null;
      const responseCode = typeof raw?.responseCode === 'number' ? raw.responseCode : undefined;
      const codeName =
        typeof raw?.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(raw.code) ? raw.code : undefined;
      const status = responseCode !== undefined && responseCode >= 500 && responseCode <= 599 ? responseCode : undefined;
      const detail = responseCode !== undefined ? ` (SMTP ${responseCode})` : codeName ? ` (${codeName})` : '';
      throw new EmailProviderError(`SMTP email send failed${detail}`, status);
    }
  }
}

/**
 * HTTPS relay sender used when the API host cannot open outbound SMTP ports
 * (for example Render free web services block 25/465/587). It posts the already
 * rendered email to a server-side HTTPS relay route (the Vercel storefront)
 * that performs the SMTP send. Non-2xx responses use the same permanent vs
 * retryable HTTP semantics as Resend (4xx permanent except 408/429, 5xx retry).
 */
export class HttpRelayEmailSender implements EmailSender {
  private readonly fetchImpl: FetchLike;

  constructor(
    private readonly config: { url: string; secret: string; from: string; fetchImpl?: FetchLike; timeoutMs?: number },
  ) {
    const globalFetch = (globalThis as { fetch?: unknown }).fetch;
    if (!config.fetchImpl && typeof globalFetch !== 'function') {
      throw new Error('HttpRelayEmailSender requires global fetch or an injected fetch implementation');
    }
    this.fetchImpl = config.fetchImpl ?? (globalFetch as FetchLike);
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? RELAY_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(this.config.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.secret}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.config.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
          idempotencyKey: message.idempotencyKey,
          ...(message.listUnsubscribeUrl ? { listUnsubscribeUrl: message.listUnsubscribeUrl } : {}),
        }),
        signal: controller.signal,
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new EmailProviderError(`Email relay send failed with HTTP ${response.status}`, response.status);
      }
      let providerId: string | undefined;
      try {
        const parsed = responseText ? (JSON.parse(responseText) as { providerId?: unknown }) : {};
        if (typeof parsed.providerId === 'string' && parsed.providerId.length > 0) providerId = parsed.providerId;
      } catch {
        // A 2xx response with a non-JSON body is still a successful relay send.
      }
      return { provider: 'smtp-relay', providerId };
    } catch (error) {
      if (error instanceof EmailProviderError) throw error;
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new EmailProviderError(`Email relay request failed: ${detail}`);
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * Development/test sender: delivery is explicitly skipped but visible in logs.
 * It never logs the recipient or message body because those are personal data.
 */
export class NoopEmailSender implements EmailSender {
  constructor(private readonly log: (message: string) => void = () => undefined) {}

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    this.log(`Transactional email skipped because email delivery is disabled (key=${message.idempotencyKey})`);
    return { provider: 'noop', skipped: true };
  }
}

/**
 * Production-ish safety sender. Unlike the development no-op, it never claims
 * delivery success: the outbox claim is released and the event remains
 * retryable instead of a customer email being silently dropped.
 */
export class DisabledEmailSender implements EmailSender {
  async send(): Promise<EmailSendResult> {
    throw new EmailProviderError(
      'Transactional email delivery is disabled outside development/test; set EMAIL_ENABLED=true with EMAIL_PROVIDER (resend or smtp), provider credentials and EMAIL_FROM',
    );
  }
}

export type EmailEnvironment = Record<string, string | undefined>;
export type EmailProvider = 'resend' | 'smtp' | 'relay';

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'off']);

function parseBooleanValue(raw: string | undefined, name: string): boolean {
  if (raw === undefined || raw.trim() === '') return false;
  const normalized = raw.trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  throw new Error(`${name} must be a boolean value (true/false, 1/0, yes/no, on/off)`);
}

export function parseEmailEnabled(raw: string | undefined): boolean {
  return parseBooleanValue(raw, 'EMAIL_ENABLED');
}

export function parseEmailProvider(raw: string | undefined): EmailProvider | null {
  if (raw === undefined || raw.trim() === '') return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'resend' || normalized === 'smtp' || normalized === 'relay') return normalized;
  throw new Error('EMAIL_PROVIDER must be resend, smtp or relay');
}

function hasAnySmtpSetting(env: EmailEnvironment): boolean {
  return Boolean(
    env.SMTP_HOST?.trim() ||
      env.SMTP_PORT?.trim() ||
      env.SMTP_USER?.trim() ||
      env.SMTP_PASS?.trim() ||
      env.SMTP_SECURE?.trim(),
  );
}

function hasAnyRelaySetting(env: EmailEnvironment): boolean {
  return Boolean(env.EMAIL_RELAY_URL?.trim() || env.EMAIL_RELAY_SECRET?.trim());
}

function configuredProviderCount(env: EmailEnvironment): number {
  return (
    (env.RESEND_API_KEY?.trim() ? 1 : 0) +
    (hasAnySmtpSetting(env) ? 1 : 0) +
    (hasAnyRelaySetting(env) ? 1 : 0)
  );
}

function resolveProvider(env: EmailEnvironment, provider: EmailProvider | null): EmailProvider {
  if (provider) return provider;
  if (hasAnyRelaySetting(env) && !hasAnySmtpSetting(env) && !env.RESEND_API_KEY?.trim()) return 'relay';
  return hasAnySmtpSetting(env) ? 'smtp' : 'resend';
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Configuration errors that make an explicitly enabled email feature unsafe.
 * These are folded into the API's existing assertRequiredEnv fail-fast path.
 */
export function emailConfigurationProblems(env: EmailEnvironment): string[] {
  const problems: string[] = [];
  let enabled = false;
  try {
    enabled = parseEmailEnabled(env.EMAIL_ENABLED);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : 'EMAIL_ENABLED is invalid');
    return problems;
  }

  let provider: EmailProvider | null = null;
  try {
    provider = parseEmailProvider(env.EMAIL_PROVIDER);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : 'EMAIL_PROVIDER is invalid');
    return problems;
  }

  if (!enabled) return problems;

  if (!env.EMAIL_FROM?.trim()) problems.push('EMAIL_FROM is required when EMAIL_ENABLED=true');
  if (!provider && configuredProviderCount(env) > 1) {
    if (hasAnySmtpSetting(env) && env.RESEND_API_KEY?.trim() && !hasAnyRelaySetting(env)) {
      problems.push(
        'EMAIL_PROVIDER is required when both SMTP and Resend settings are present; set EMAIL_PROVIDER=resend or EMAIL_PROVIDER=smtp',
      );
    } else {
      problems.push(
        'EMAIL_PROVIDER is required when multiple email provider settings are present; set EMAIL_PROVIDER=resend, EMAIL_PROVIDER=smtp or EMAIL_PROVIDER=relay',
      );
    }
    return problems;
  }
  const selected = resolveProvider(env, provider);
  if (selected === 'smtp') {
    if (!env.SMTP_HOST?.trim()) problems.push('SMTP_HOST is required when EMAIL_PROVIDER=smtp');
    if (!env.SMTP_USER?.trim()) problems.push('SMTP_USER is required when EMAIL_PROVIDER=smtp');
    if (!env.SMTP_PASS?.trim()) problems.push('SMTP_PASS is required when EMAIL_PROVIDER=smtp');
    const port = env.SMTP_PORT?.trim();
    if (port !== undefined && port !== '') {
      if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        problems.push('SMTP_PORT must be an integer between 1 and 65535');
      }
    }
    if (env.SMTP_SECURE?.trim()) {
      try {
        parseBooleanValue(env.SMTP_SECURE, 'SMTP_SECURE');
      } catch (error) {
        problems.push(error instanceof Error ? error.message : 'SMTP_SECURE is invalid');
      }
    }
  } else if (selected === 'relay') {
    const url = env.EMAIL_RELAY_URL?.trim() ?? '';
    if (!url) problems.push('EMAIL_RELAY_URL is required when EMAIL_PROVIDER=relay');
    else if (!isHttpUrl(url)) problems.push('EMAIL_RELAY_URL must be an http(s) URL');
    const secret = env.EMAIL_RELAY_SECRET?.trim() ?? '';
    if (!secret) problems.push('EMAIL_RELAY_SECRET is required when EMAIL_PROVIDER=relay');
    else if (secret.length < 16) problems.push('EMAIL_RELAY_SECRET must be at least 16 characters');
  } else if (!env.RESEND_API_KEY?.trim()) {
    problems.push('RESEND_API_KEY is required when EMAIL_ENABLED=true');
  }
  return problems;
}

/** Non-fatal production warning for an email feature left disabled or half-configured. */
export function emailConfigurationWarnings(env: EmailEnvironment): string[] {
  const nodeEnv = env.NODE_ENV;
  if (nodeEnv === 'development' || nodeEnv === 'test') return [];
  if (emailConfigurationProblems(env).length > 0) return [];

  const enabled = parseEmailEnabled(env.EMAIL_ENABLED);
  if (!enabled) {
    return [
      `EMAIL_ENABLED is not true outside development/test; transactional email delivery is fail-closed and outbox events will remain retryable (NODE_ENV=${nodeEnv ?? '<unset>'})`,
    ];
  }
  return [];
}

export function createEmailSenderFromEnv(env: EmailEnvironment, logger: EmailLogSink = {}): EmailSender {
  const problems = emailConfigurationProblems(env);
  if (problems.length > 0) {
    throw new Error(`Invalid email configuration: ${problems.join('; ')}`);
  }
  for (const warning of emailConfigurationWarnings(env)) logger.warn?.(warning);

  if (!parseEmailEnabled(env.EMAIL_ENABLED)) {
    if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') {
      return new NoopEmailSender((message) => logger.log?.(message));
    }
    return new DisabledEmailSender();
  }

  const provider = resolveProvider(env, parseEmailProvider(env.EMAIL_PROVIDER));
  if (provider === 'relay') {
    return new HttpRelayEmailSender({
      url: env.EMAIL_RELAY_URL!.trim(),
      secret: env.EMAIL_RELAY_SECRET!.trim(),
      from: env.EMAIL_FROM!.trim(),
    });
  }
  if (provider === 'smtp') {
    const port = env.SMTP_PORT?.trim() ? Number(env.SMTP_PORT) : 465;
    const secure = env.SMTP_SECURE?.trim() ? parseBooleanValue(env.SMTP_SECURE, 'SMTP_SECURE') : port === 465;
    return new SmtpEmailSender({
      host: env.SMTP_HOST!.trim(),
      port,
      secure,
      user: env.SMTP_USER!.trim(),
      pass: env.SMTP_PASS!.trim(),
      from: env.EMAIL_FROM!.trim(),
    });
  }
  return new ResendEmailSender({ apiKey: env.RESEND_API_KEY!.trim(), from: env.EMAIL_FROM!.trim() });
}
