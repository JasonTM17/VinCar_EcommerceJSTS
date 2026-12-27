import { emailConfigurationProblems, emailConfigurationWarnings } from '@autonova/outbox';

/**
 * Startup environment validation.
 *
 * DATABASE_URL is always required. The JWT and payment webhook secrets
 * must be set to real values in every environment except an exact
 * NODE_ENV of 'development' or 'test' — the development fallback
 * defaults ('dev-secret' / 'mock-secret') are rejected for 'production',
 * any other spelling, and an unset NODE_ENV alike, so a misconfigured
 * deployment fails fast instead of minting forgeable tokens. Local dev
 * opts in explicitly via NODE_ENV=development (see .env.example).
 */

const INSECURE_DEFAULTS: Record<string, string[]> = {
  JWT_SECRET: ['dev-secret', 'change-me-in-production'],
  PAYMENT_WEBHOOK_SECRET: ['mock-secret', 'change-me-in-production'],
};

const PLACEHOLDER_SECRET_PATTERN = /^<.*>$/;
const MIN_SECRET_LENGTH = 16;

/** Only exact 'development' or 'test' permits dev/sandbox fallbacks. */
export function isDevOrTestEnv(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'development' || nodeEnv === 'test';
}

export function assertRequiredEnv(
  env: NodeJS.ProcessEnv,
  nodeEnv: string | undefined = env.NODE_ENV,
  warn: (message: string) => void = () => undefined,
): void {
  const problems: string[] = [];

  if (!env.DATABASE_URL) {
    problems.push('DATABASE_URL is required but not set');
  }

  // EMAIL_ENABLED=false/unset is the deliberate no-op mode only in exact
  // development/test; outside those environments delivery fails closed. Once an
  // operator opts in, missing provider configuration is a boot-time error
  // everywhere — never a silent loss of transactional customer email.
  problems.push(...emailConfigurationProblems(env));

  if (!isDevOrTestEnv(nodeEnv)) {
    for (const [name, insecureDefaults] of Object.entries(INSECURE_DEFAULTS)) {
      const value = env[name];
      const trimmed = value?.trim() ?? '';
      if (!trimmed) {
        problems.push(`${name} is required outside development/test but not set (NODE_ENV=${nodeEnv ?? '<unset>'})`);
      } else if (insecureDefaults.includes(trimmed)) {
        problems.push(
          `${name} must not use the insecure default value '${trimmed}' outside development/test (NODE_ENV=${nodeEnv ?? '<unset>'})`,
        );
      } else if (PLACEHOLDER_SECRET_PATTERN.test(trimmed)) {
        problems.push(
          `${name} must not use a template placeholder value outside development/test (NODE_ENV=${nodeEnv ?? '<unset>'})`,
        );
      } else if (trimmed.length < MIN_SECRET_LENGTH) {
        problems.push(
          `${name} must be at least ${MIN_SECRET_LENGTH} characters outside development/test (NODE_ENV=${nodeEnv ?? '<unset>'})`,
        );
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }

  for (const warning of emailConfigurationWarnings(env)) warn(warning);
}
