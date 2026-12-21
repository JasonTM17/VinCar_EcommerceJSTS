import { Logger } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { RedisService } from './redis.service';

type ThrottlerStorageRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

type EvalClient = {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
};

export type RedisThrottlerDependency = Pick<RedisService, 'getClient'>;

/**
 * Atomic fixed-window counter with an optional block key. Returns
 * { totalHits, pttl, isBlocked, blockPttl } so the JS side can build the
 * ThrottlerStorageRecord without a second round-trip.
 */
const INCREMENT_SCRIPT = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])
local blocked = redis.call('PTTL', blockKey)
if blocked > 0 then
  local count = tonumber(redis.call('GET', hitsKey) or '0')
  return {count, blocked, 1, blocked}
end
local count = redis.call('INCR', hitsKey)
if count == 1 then
  redis.call('PEXPIRE', hitsKey, ttl)
end
local pttl = redis.call('PTTL', hitsKey)
if pttl < 0 then
  redis.call('PEXPIRE', hitsKey, ttl)
  pttl = ttl
end
local isBlocked = 0
local blockPttl = 0
if count > limit then
  isBlocked = 1
  if blockDuration > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockDuration)
    blockPttl = blockDuration
  else
    blockPttl = pttl
  end
end
return {count, pttl, isBlocked, blockPttl}
`;

/**
 * Nest throttler storage backed by Redis so rate limits are shared across API
 * replicas. Falls back to the framework's in-process storage whenever Redis is
 * not configured, not ready, or errors mid-request: throttling never fails open.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback: ThrottlerStorageService;
  private warned = false;

  constructor(
    private readonly redis: RedisThrottlerDependency,
    fallback?: ThrottlerStorageService,
  ) {
    this.fallback = fallback ?? new ThrottlerStorageService();
  }

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    const client = this.redis.getClient() as EvalClient | null;
    if (!client) return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    try {
      const hitsKey = `autonova:throttle:${throttlerName}:${key}`;
      const blockKey = `${hitsKey}:block`;
      const raw = await client.eval(INCREMENT_SCRIPT, 2, hitsKey, blockKey, ttl, limit, blockDuration);
      if (!Array.isArray(raw) || raw.length < 4) throw new Error('unexpected throttler script result');
      const totalHits = Number(raw[0]);
      const pttl = Number(raw[1]);
      const isBlocked = Number(raw[2]) === 1;
      const blockPttl = Number(raw[3]);
      if (!Number.isFinite(totalHits) || !Number.isFinite(pttl) || !Number.isFinite(blockPttl)) {
        throw new Error('non-numeric throttler script result');
      }
      return {
        totalHits,
        timeToExpire: Math.max(0, Math.ceil(pttl / 1000)),
        isBlocked,
        timeToBlockExpire: isBlocked ? Math.max(0, Math.ceil(blockPttl / 1000)) : 0,
      };
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(
          `Redis throttler storage failed, falling back to in-process limits: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
  }
}
