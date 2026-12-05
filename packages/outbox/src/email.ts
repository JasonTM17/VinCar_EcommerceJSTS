/**
 * Provider-agnostic transactional email delivery.
 *
 * The concrete production provider is Resend's plain HTTPS API. The sender is
 * deliberately dependency-free so both the NestJS API and the plain worker can
 * share it; tests inject a mocked fetch implementation and never hit the network.
 */

export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Stable across every retry of the same logical outbox event. */
  idempotencyKey: string;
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
    throw new EmailProviderError('Transactional email delivery is disabled outside development/test; set EMAIL_ENABLED=true with RESEND_API_KEY and EMAIL_FROM');
  }
}

export type EmailEnvironment = Record<string, string | undefined>;

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'off']);

export function parseEmailEnabled(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === '') return false;
  const normalized = raw.trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  throw new Error('EMAIL_ENABLED must be a boolean value (true/false, 1/0, yes/no, on/off)');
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

  if (enabled) {
    if (!env.RESEND_API_KEY?.trim()) problems.push('RESEND_API_KEY is required when EMAIL_ENABLED=true');
    if (!env.EMAIL_FROM?.trim()) problems.push('EMAIL_FROM is required when EMAIL_ENABLED=true');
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
  return new ResendEmailSender({ apiKey: env.RESEND_API_KEY!.trim(), from: env.EMAIL_FROM!.trim() });
}
