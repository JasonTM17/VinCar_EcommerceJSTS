/**
 * Startup environment validation.
 *
 * DATABASE_URL is always required. In production the JWT and payment
 * webhook secrets must also be set to real values — the development
 * fallback defaults ('dev-secret' / 'mock-secret') are rejected so a
 * misconfigured deployment fails fast instead of running with
 * forgeable tokens.
 */

const INSECURE_DEFAULTS: Record<string, string> = {
  JWT_SECRET: 'dev-secret',
  PAYMENT_WEBHOOK_SECRET: 'mock-secret',
};

export function assertRequiredEnv(env: NodeJS.ProcessEnv, nodeEnv: string | undefined = env.NODE_ENV): void {
  const problems: string[] = [];

  if (!env.DATABASE_URL) {
    problems.push('DATABASE_URL is required but not set');
  }

  if (nodeEnv === 'production') {
    for (const [name, insecureDefault] of Object.entries(INSECURE_DEFAULTS)) {
      const value = env[name];
      if (!value) {
        problems.push(`${name} is required in production but not set`);
      } else if (value === insecureDefault) {
        problems.push(`${name} must not use the insecure default value '${insecureDefault}' in production`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }
}
