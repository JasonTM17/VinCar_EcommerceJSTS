import { assertRequiredEnv } from './env';


describe('assertRequiredEnv', () => {
  it('allows the insecure defaults outside production (dev)', () => {
    expect(() =>
      assertRequiredEnv(
        {
          DATABASE_URL: 'postgres://user:pass@localhost:5432/autonova',
          JWT_SECRET: 'dev-secret',
          PAYMENT_WEBHOOK_SECRET: 'mock-secret',
        },
        'development',
      ),
    ).not.toThrow();
  });

  it('does not require the secrets when NODE_ENV is neither production nor passed explicitly', () => {
    expect(() => assertRequiredEnv({ DATABASE_URL: 'postgres://localhost/autonova', NODE_ENV: 'test' })).not.toThrow();
  });

  it('reads NODE_ENV from the environment when the second argument is omitted', () => {
    expect(() =>
      assertRequiredEnv({
        DATABASE_URL: 'postgres://localhost/autonova',
        NODE_ENV: 'production',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('throws when DATABASE_URL is missing, even in development', () => {
    expect(() => assertRequiredEnv({}, 'development')).toThrow(/DATABASE_URL/);
    expect(() => assertRequiredEnv({ JWT_SECRET: 'dev-secret' }, 'test')).toThrow(/DATABASE_URL/);
  });

  it('throws in production when JWT_SECRET and PAYMENT_WEBHOOK_SECRET are missing, listing both', () => {
    let error: Error | undefined;
    try {
      assertRequiredEnv({ DATABASE_URL: 'postgres://localhost/autonova' }, 'production');
    } catch (e) {
      error = e as Error;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toMatch(/JWT_SECRET/);
    expect(error?.message).toMatch(/PAYMENT_WEBHOOK_SECRET/);
  });

  it('throws in production when the secrets equal the insecure defaults, listing both', () => {
    let error: Error | undefined;
    try {
      assertRequiredEnv(
        {
          DATABASE_URL: 'postgres://localhost/autonova',
          JWT_SECRET: 'dev-secret',
          PAYMENT_WEBHOOK_SECRET: 'mock-secret',
        },
        'production',
      );
    } catch (e) {
      error = e as Error;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toMatch(/JWT_SECRET/);
    expect(error?.message).toMatch(/PAYMENT_WEBHOOK_SECRET/);
    expect(error?.message).toMatch(/dev-secret/);
    expect(error?.message).toMatch(/mock-secret/);
  });

  it('lists every missing variable when several are missing in production', () => {
    let error: Error | undefined;
    try {
      assertRequiredEnv({}, 'production');
    } catch (e) {
      error = e as Error;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toMatch(/DATABASE_URL/);
    expect(error?.message).toMatch(/JWT_SECRET/);
    expect(error?.message).toMatch(/PAYMENT_WEBHOOK_SECRET/);
  });

  it('passes in production when real secrets are set', () => {
    expect(() =>
      assertRequiredEnv(
        {
          DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
          JWT_SECRET: 'a-real-random-secret',
          PAYMENT_WEBHOOK_SECRET: 'another-real-random-secret',
        },
        'production',
      ),
    ).not.toThrow();
  });

  it.each(['prod', 'Production', 'PRODUCTION', 'staging'])(
    'rejects the insecure defaults for the non-exact NODE_ENV spelling %s',
    (nodeEnv) => {
      expect(() =>
        assertRequiredEnv(
          {
            DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
            JWT_SECRET: 'dev-secret',
            PAYMENT_WEBHOOK_SECRET: 'mock-secret',
          },
          nodeEnv,
        ),
      ).toThrow(/dev-secret/);
    },
  );

  it('rejects the insecure defaults when NODE_ENV is unset entirely', () => {
    expect(() =>
      assertRequiredEnv({
        DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
        JWT_SECRET: 'dev-secret',
        PAYMENT_WEBHOOK_SECRET: 'mock-secret',
      }),
    ).toThrow(/dev-secret/);
  });

  it('requires real secrets for any non-dev/test NODE_ENV even when the vars exist but are defaults', () => {
    expect(() =>
      assertRequiredEnv(
        {
          DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
          JWT_SECRET: 'dev-secret',
          PAYMENT_WEBHOOK_SECRET: 'a-real-webhook-secret',
          NODE_ENV: 'prod',
        },
        'prod',
      ),
    ).toThrow(/JWT_SECRET/);
  });

  it('still boots with real secrets regardless of the NODE_ENV spelling', () => {
    for (const nodeEnv of ['prod', 'Production', undefined] as const) {
      expect(() =>
        assertRequiredEnv(
          {
            DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
            JWT_SECRET: 'a-real-random-secret',
            PAYMENT_WEBHOOK_SECRET: 'another-real-random-secret',
          },
          nodeEnv,
        ),
      ).not.toThrow();
    }
  });

  it('allows the insecure defaults in test', () => {
    expect(() =>
      assertRequiredEnv(
        {
          DATABASE_URL: 'postgres://user:pass@db:5432/autonova',
          JWT_SECRET: 'dev-secret',
          PAYMENT_WEBHOOK_SECRET: 'mock-secret',
        },
        'test',
      ),
    ).not.toThrow();
  });
});
