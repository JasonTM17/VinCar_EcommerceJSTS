import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Shared singleton Prisma client exported by the global PrismaModule. One
 * bounded pool per API process keeps Postgres `max_connections` predictable
 * during concurrent reports and long E2E runs; deployments can tune it with
 * PRISMA_CONNECTION_LIMIT or an explicit `connection_limit` in DATABASE_URL.
 */
export const DEFAULT_PRISMA_CONNECTION_LIMIT = 10;

export function withPrismaConnectionLimit(
  databaseUrl: string | undefined,
  configuredLimit: string | undefined = process.env.PRISMA_CONNECTION_LIMIT,
): string | undefined {
  if (!databaseUrl) return undefined;
  const [base, rawQuery = ''] = databaseUrl.split('?', 2);
  const params = new URLSearchParams(rawQuery);
  if (params.has('connection_limit')) return databaseUrl;
  const requested = (configuredLimit ?? '').trim();
  const limit = /^[1-9]\d*$/.test(requested) ? requested : String(DEFAULT_PRISMA_CONNECTION_LIMIT);
  params.set('connection_limit', limit);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const datasourceUrl = withPrismaConnectionLimit(process.env.DATABASE_URL);
    super(datasourceUrl ? { datasourceUrl } : undefined);
  }

  // Intentionally lazy: Prisma connects on the first real query. Eagerly
  // connecting at boot would wake a suspended Neon compute on every platform
  // health probe / idle keep-alive even when no user request touches the DB.

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
