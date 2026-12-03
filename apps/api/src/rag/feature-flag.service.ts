import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { FLAG_CACHE_TTL_MS, RAG_ASSISTANT_FLAG, RAG_CHAT_FLAG, RAG_ROLE_CONSULT_FLAG } from './rag.constants';

/** Only these keys may exist or be toggled; arbitrary key writes are rejected. */
export const FEATURE_FLAG_KEYS: ReadonlySet<string> = new Set([RAG_CHAT_FLAG, RAG_ASSISTANT_FLAG, RAG_ROLE_CONSULT_FLAG]);

export interface FeatureFlagView {
  key: string;
  enabled: boolean;
  description: string | null;
  updatedAt: Date;
}

/**
 * Runtime feature switches toggled live from the admin console. The DB row is
 * the source of truth; the env value only bootstraps the seeded default and
 * acts as the pre-seed fallback. Every toggle is audit-logged, and reads are
 * cached briefly so the hot chat path pays no extra query per message.
 */
@Injectable()
export class FeatureFlagService {
  private readonly cache = new Map<string, { enabled: boolean; loadedAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async isEnabled(key: string, envDefault = false): Promise<boolean> {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.loadedAt < FLAG_CACHE_TTL_MS) return cached.enabled;
    const row = await this.prisma.featureFlag.findUnique({ where: { key }, select: { enabled: true } });
    const enabled = row?.enabled ?? envDefault;
    this.cache.set(key, { enabled, loadedAt: Date.now() });
    return enabled;
  }

  list(): Promise<FeatureFlagView[]> {
    return this.prisma.featureFlag.findMany({
      orderBy: { key: 'asc' },
      select: { key: true, enabled: true, description: true, updatedAt: true },
    });
  }

  async setEnabled(key: string, enabled: boolean, actorId?: string) {
    if (!FEATURE_FLAG_KEYS.has(key)) throw new NotFoundException(`Unknown feature flag "${key}"`);
    const existing = await this.prisma.featureFlag.findUnique({ where: { key }, select: { key: true } });
    if (!existing) throw new NotFoundException(`Feature flag "${key}" is not configured`);
    const updated = await this.prisma.$transaction(async (tx) => {
      const flag = await tx.featureFlag.update({
        where: { key },
        data: { enabled, updatedById: actorId ?? null },
        select: { key: true, enabled: true, description: true, updatedAt: true },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'FEATURE_FLAG_UPDATED',
        resource: 'FeatureFlag',
        resourceId: flag.key,
        meta: { key: flag.key, enabled: flag.enabled },
      });
      return flag;
    });
    this.cache.delete(key);
    return updated;
  }
}
