import { HealthController } from './health.controller';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../common/redis.service';

describe('HealthController', () => {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) } as unknown as PrismaService;

  it('reports db up and redis disabled when no RedisService is injected', async () => {
    const controller = new HealthController(prisma);
    await expect(controller.check()).resolves.toEqual(
      expect.objectContaining({ status: 'ok', db: 'up', redis: 'disabled' }),
    );
  });

  it('reports redis up when configured and reachable', async () => {
    const redis = { enabled: true, ping: jest.fn().mockResolvedValue(true) } as unknown as RedisService;
    const controller = new HealthController(prisma, redis);
    await expect(controller.check()).resolves.toEqual(expect.objectContaining({ status: 'ok', redis: 'up' }));
  });

  it('reports redis down without failing the health check (in-process fallback stays available)', async () => {
    const redis = { enabled: true, ping: jest.fn().mockResolvedValue(false) } as unknown as RedisService;
    const controller = new HealthController(prisma, redis);
    await expect(controller.check()).resolves.toEqual(expect.objectContaining({ status: 'ok', db: 'up', redis: 'down' }));
  });

  it('serves the liveness probe without touching Postgres or Redis', () => {
    const queryRaw = jest.fn();
    const ping = jest.fn();
    const controller = new HealthController(
      { $queryRaw: queryRaw } as unknown as PrismaService,
      { enabled: true, ping } as unknown as RedisService,
    );
    expect(controller.live()).toEqual(expect.objectContaining({ status: 'ok', mode: 'live' }));
    expect(queryRaw).not.toHaveBeenCalled();
    expect(ping).not.toHaveBeenCalled();
  });
});
