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

const INSECURE_DEFAULTS: Record<string, string> = {
  JWT_SECRET: 'dev-secret',
  PAYMENT_WEBHOOK_SECRET: 'mock-secret',
};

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

  const insecureDefaultsAllowed = nodeEnv === 'development' || nodeEnv === 'test';
  if (!insecureDefaultsAllowed) {
    for (const [name, insecureDefault] of Object.entries(INSECURE_DEFAULTS)) {
      const value = env[name];
      if (!value) {
        problems.push(`${name} is required outside development/test but not set (NODE_ENV=${nodeEnv ?? '<unset>'})`);
      } else if (value === insecureDefault) {
        problems.push(
          `${name} must not use the insecure default value '${insecureDefault}' outside development/test (NODE_ENV=${nodeEnv ?? '<unset>'})`,
        );
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }

  for (const warning of emailConfigurationWarnings(env)) warn(warning);
}
