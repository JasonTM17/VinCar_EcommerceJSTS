import type { ThrottlerStorageService } from '@nestjs/throttler';
import { RedisThrottlerStorage, type RedisThrottlerDependency } from './redis-throttler.storage';

function fakeRedis(client: { eval: jest.Mock } | null): RedisThrottlerDependency {
  return { getClient: () => client as never };
}

function fakeFallback(record = { totalHits: 7, timeToExpire: 42, isBlocked: false, timeToBlockExpire: 0 }) {
  const increment = jest.fn().mockResolvedValue(record);
  return {
    increment,
    onApplicationShutdown: jest.fn(),
  } as unknown as ThrottlerStorageService & { increment: jest.Mock; onApplicationShutdown: jest.Mock };
}

describe('RedisThrottlerStorage', () => {
  it('uses the atomic Redis script when a client is ready and converts ms to seconds', async () => {
    const client = { eval: jest.fn().mockResolvedValue([4, 12_300, 1, 59_500]) };
    const fallback = fakeFallback();
    const storage = new RedisThrottlerStorage(fakeRedis(client), fallback);

    const record = await storage.increment('hashed-key', 60_000, 3, 60_000, 'default');

    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining('INCR'),
      2,
      'autonova:throttle:default:hashed-key',
      'autonova:throttle:default:hashed-key:block',
      60_000,
      3,
      60_000,
    );
    expect(record).toEqual({
      totalHits: 4,
      timeToExpire: 13,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
    expect(fallback.increment).not.toHaveBeenCalled();
  });

  it('returns an unblocked record with zero block time when under the limit', async () => {
    const client = { eval: jest.fn().mockResolvedValue([2, 59_001, 0, 0]) };
    const storage = new RedisThrottlerStorage(fakeRedis(client), fakeFallback());

    await expect(storage.increment('k', 60_000, 10, 60_000, 'default')).resolves.toEqual({
      totalHits: 2,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('falls back to in-process storage when Redis is disabled or not ready', async () => {
    const fallback = fakeFallback();
    const storage = new RedisThrottlerStorage(fakeRedis(null), fallback);

    await expect(storage.increment('k', 60_000, 10, 60_000, 'default')).resolves.toEqual({
      totalHits: 7,
      timeToExpire: 42,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    expect(fallback.increment).toHaveBeenCalledWith('k', 60_000, 10, 60_000, 'default');
  });

  it('falls back instead of failing open when the Redis call errors', async () => {
    const client = { eval: jest.fn().mockRejectedValue(new Error('connection reset')) };
    const fallback = fakeFallback();
    const storage = new RedisThrottlerStorage(fakeRedis(client), fallback);

    const record = await storage.increment('k', 60_000, 10, 60_000, 'default');
    expect(record.totalHits).toBe(7);
    expect(fallback.increment).toHaveBeenCalledTimes(1);
  });

  it('falls back when the script returns an unexpected shape', async () => {
    const client = { eval: jest.fn().mockResolvedValue(null) };
    const fallback = fakeFallback();
    const storage = new RedisThrottlerStorage(fakeRedis(client), fallback);

    await storage.increment('k', 60_000, 10, 60_000, 'default');
    expect(fallback.increment).toHaveBeenCalledTimes(1);
  });

  it('shuts down the fallback storage', () => {
    const fallback = fakeFallback();
    const storage = new RedisThrottlerStorage(fakeRedis(null), fallback);
    storage.onApplicationShutdown();
    expect(fallback.onApplicationShutdown).toHaveBeenCalled();
  });
});
