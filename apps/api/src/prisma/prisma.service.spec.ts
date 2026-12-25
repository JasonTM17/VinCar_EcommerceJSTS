import { DEFAULT_PRISMA_CONNECTION_LIMIT, withPrismaConnectionLimit } from './prisma.service';

describe('withPrismaConnectionLimit', () => {
  it('appends the bounded default pool while preserving existing query params', () => {
    expect(withPrismaConnectionLimit('postgresql://u:p@127.0.0.1:5434/autonova?schema=public', '')).toBe(
      `postgresql://u:p@127.0.0.1:5434/autonova?schema=public&connection_limit=${DEFAULT_PRISMA_CONNECTION_LIMIT}`,
    );
  });

  it('adds a query string when the URL has none', () => {
    expect(withPrismaConnectionLimit('postgresql://u:p@db:5432/autonova', undefined)).toBe(
      `postgresql://u:p@db:5432/autonova?connection_limit=${DEFAULT_PRISMA_CONNECTION_LIMIT}`,
    );
  });

  it('honors an explicit connection_limit in the URL over the env/default', () => {
    const url = 'postgresql://u:p@db:5432/autonova?connection_limit=7&schema=public';
    expect(withPrismaConnectionLimit(url, '3')).toBe(url);
  });

  it('honors a valid PRISMA_CONNECTION_LIMIT override and ignores junk fallback', () => {
    expect(withPrismaConnectionLimit('postgresql://u:p@db:5432/autonova', '5')).toBe(
      'postgresql://u:p@db:5432/autonova?connection_limit=5',
    );
    expect(withPrismaConnectionLimit('postgresql://u:p@db:5432/autonova', 'abc')).toBe(
      `postgresql://u:p@db:5432/autonova?connection_limit=${DEFAULT_PRISMA_CONNECTION_LIMIT}`,
    );
    expect(withPrismaConnectionLimit('postgresql://u:p@db:5432/autonova', '0')).toBe(
      `postgresql://u:p@db:5432/autonova?connection_limit=${DEFAULT_PRISMA_CONNECTION_LIMIT}`,
    );
  });

  it('returns undefined when DATABASE_URL is absent', () => {
    expect(withPrismaConnectionLimit(undefined, '3')).toBeUndefined();
  });
});
