import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Every feature module provides its own PrismaService (Nest DI is module
 * scoped), so the app holds one client per module. Without a per-client cap
 * the default pool (based on host CPU count) multiplies across modules and can
 * exhaust Postgres `max_connections` under concurrent reports. A small default
 * pool per client keeps the total bounded; deployments can tune it with
 * PRISMA_CONNECTION_LIMIT or an explicit `connection_limit` in DATABASE_URL.
 */
export const DEFAULT_PRISMA_CONNECTION_LIMIT = 2;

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
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const datasourceUrl = withPrismaConnectionLimit(process.env.DATABASE_URL);
    super(datasourceUrl ? { datasourceUrl } : undefined);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
