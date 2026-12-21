import { NotFoundException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { FeatureFlagService, FEATURE_FLAG_KEYS } from './feature-flag.service';
import { FLAG_CACHE_TTL_MS, RAG_CHAT_FLAG } from './rag.constants';

const auditRecord = jest.fn();
const audit = { record: auditRecord } as unknown as AuditService;

function makePrisma(flagRow: { enabled: boolean } | null) {
  const featureFlag = {
    findUnique: jest.fn().mockResolvedValue(flagRow),
  };
  const tx = {
    featureFlag: {
      update: jest.fn().mockResolvedValue({ key: RAG_CHAT_FLAG, enabled: true, description: null, updatedAt: new Date() }),
    },
  };
  const prisma = {
    featureFlag,
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaService;
  return { prisma, featureFlag, tx };
}

describe('FeatureFlagService', () => {
  let nowSpy: jest.SpyInstance;

  beforeEach(() => {
    nowSpy = jest.spyOn(Date, 'now');
    auditRecord.mockClear();
  });

  afterEach(() => {
    nowSpy.mockRestore();
  });

  it('reads the DB row and caches it within the TTL', async () => {
    const { prisma, featureFlag } = makePrisma({ enabled: true });
    const service = new FeatureFlagService(prisma, audit);
    nowSpy.mockReturnValue(1_000);
    await expect(service.isEnabled(RAG_CHAT_FLAG)).resolves.toBe(true);
    nowSpy.mockReturnValue(1_000 + FLAG_CACHE_TTL_MS - 1);
    await expect(service.isEnabled(RAG_CHAT_FLAG)).resolves.toBe(true);
    expect(featureFlag.findUnique).toHaveBeenCalledTimes(1);
  });

  it('re-reads after the TTL expires', async () => {
    const { prisma, featureFlag } = makePrisma({ enabled: false });
    const service = new FeatureFlagService(prisma, audit);
    nowSpy.mockReturnValue(1_000);
    await service.isEnabled(RAG_CHAT_FLAG);
    nowSpy.mockReturnValue(1_000 + FLAG_CACHE_TTL_MS + 1);
    await service.isEnabled(RAG_CHAT_FLAG);
    expect(featureFlag.findUnique).toHaveBeenCalledTimes(2);
  });

  it('falls back to the env default only when the row is missing', async () => {
    const { prisma } = makePrisma(null);
    const service = new FeatureFlagService(prisma, audit);
    await expect(service.isEnabled(RAG_CHAT_FLAG, true)).resolves.toBe(true);
    await expect(service.isEnabled('UNKNOWN_FLAG', false)).resolves.toBe(false);
  });

  it('rejects toggling unknown or unconfigured keys', async () => {
    const { prisma } = makePrisma(null);
    const service = new FeatureFlagService(prisma, audit);
    await expect(service.setEnabled('RAG_NOPE', true, 'admin-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.setEnabled(RAG_CHAT_FLAG, true, 'admin-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates a configured flag inside one transaction with an audit record', async () => {
    const { prisma, featureFlag, tx } = makePrisma({ enabled: false });
    const service = new FeatureFlagService(prisma, audit);
    featureFlag.findUnique.mockResolvedValue({ key: RAG_CHAT_FLAG });

    const updated = await service.setEnabled(RAG_CHAT_FLAG, true, 'admin-1');

    expect(updated.enabled).toBe(true);
    expect(tx.featureFlag.update).toHaveBeenCalledWith({
      where: { key: RAG_CHAT_FLAG },
      data: { enabled: true, updatedById: 'admin-1' },
      select: { key: true, enabled: true, description: true, updatedAt: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: 'FEATURE_FLAG_UPDATED', actorId: 'admin-1', resourceId: RAG_CHAT_FLAG }),
    );
  });

  it('invalidates the cache after a toggle so the next read hits the DB', async () => {
    const { prisma, featureFlag } = makePrisma({ enabled: true });
    const service = new FeatureFlagService(prisma, audit);
    nowSpy.mockReturnValue(1_000);
    await service.isEnabled(RAG_CHAT_FLAG); // read #1 fills the cache
    featureFlag.findUnique.mockResolvedValue({ key: RAG_CHAT_FLAG });
    await service.setEnabled(RAG_CHAT_FLAG, false, 'admin-1'); // read #2 (existence check) + write
    featureFlag.findUnique.mockResolvedValue({ enabled: false });
    // The cache was dropped by the toggle, so the next read must see the new
    // value instead of the stale cached one.
    await expect(service.isEnabled(RAG_CHAT_FLAG)).resolves.toBe(false); // read #3
    expect(featureFlag.findUnique).toHaveBeenCalledTimes(3);
  });

  it('only allows the known RAG flag keys', () => {
    expect([...FEATURE_FLAG_KEYS].sort()).toEqual([
      'RAG_ADMIN_ASSISTANT_ENABLED',
      'RAG_CHAT_ENABLED',
      'RAG_ROLE_CONSULT_ENABLED',
    ]);
  });

  it('publishes a Redis invalidation on toggle and drops cached values when peers broadcast', async () => {
    const { prisma, featureFlag } = makePrisma({ enabled: true });
    let subscribedHandler: ((message: string) => void) | undefined;
    const publish = jest.fn().mockResolvedValue(true);
    const subscribe = jest.fn((_channel: string, handler: (message: string) => void) => {
      subscribedHandler = handler;
      return () => undefined;
    });
    const redis = { subscribe, publish } as never;
    const service = new FeatureFlagService(prisma, audit, redis);
    service.onModuleInit();

    expect(subscribe).toHaveBeenCalledWith('autonova:feature-flags:invalidate', expect.any(Function));
    nowSpy.mockReturnValue(1_000);
    await service.isEnabled(RAG_CHAT_FLAG); // cache read #1
    featureFlag.findUnique.mockResolvedValue({ key: RAG_CHAT_FLAG });
    await service.setEnabled(RAG_CHAT_FLAG, false, 'admin-1');
    expect(publish).toHaveBeenCalledWith('autonova:feature-flags:invalidate', RAG_CHAT_FLAG);

    // Simulate a toggle performed by another replica: the subscriber must
    // invalidate this replica's cached value immediately.
    featureFlag.findUnique.mockResolvedValue({ enabled: true });
    nowSpy.mockReturnValue(1_001);
    await service.isEnabled(RAG_CHAT_FLAG);
    subscribedHandler?.(RAG_CHAT_FLAG);
    featureFlag.findUnique.mockResolvedValue({ enabled: false });
    nowSpy.mockReturnValue(1_002);
    await expect(service.isEnabled(RAG_CHAT_FLAG)).resolves.toBe(false);
  });
});
