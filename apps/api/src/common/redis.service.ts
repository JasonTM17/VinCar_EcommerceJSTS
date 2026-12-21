import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

type MessageHandler = (message: string) => void;

const CONNECT_TIMEOUT_MS = 2_000;

/**
 * Shared Redis connection used for cross-replica coordination:
 * - rate-limit counters (RedisThrottlerStorage),
 * - feature-flag cache invalidation (pub/sub),
 * - CMS lifecycle events so every replica's RAG index stays fresh.
 *
 * Redis is optional: when REDIS_URL is unset or the connection is not ready,
 * callers fall back to their in-process behaviour so a single-replica or local
 * dev deployment keeps working. Errors are logged once and never crash boot.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly handlers = new Map<string, Set<MessageHandler>>();
  private client: Redis | null = null;
  private subscriber: Redis | null = null;
  private configured = false;
  private warned = false;
  private destroyed = false;

  get enabled(): boolean {
    return this.configured;
  }

  get ready(): boolean {
    return this.client?.status === 'ready';
  }

  /** Ready primary client, or null when Redis is disabled/down. */
  getClient(): Redis | null {
    return this.client?.status === 'ready' ? this.client : null;
  }

  async onModuleInit(): Promise<void> {
    const url = process.env.REDIS_URL?.trim();
    if (!url) return;
    this.configured = true;
    const options = {
      lazyConnect: true,
      connectTimeout: CONNECT_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => Math.min(times * 500, 5_000),
    };
    this.client = new Redis(url, options);
    this.subscriber = new Redis(url, options);
    this.attachErrorHandler(this.client, 'primary');
    this.attachErrorHandler(this.subscriber, 'subscriber');
    this.subscriber.on('message', (channel: string, message: string) => this.dispatch(channel, message));
    this.subscriber.on('ready', () => {
      void this.resubscribeAll();
    });
    await Promise.all([this.connect(this.client), this.connect(this.subscriber)]);
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    const clients = [this.subscriber, this.client].filter((value): value is Redis => Boolean(value));
    this.subscriber = null;
    this.client = null;
    await Promise.all(
      clients.map(async (client) => {
        try {
          client.removeAllListeners();
          client.disconnect();
        } catch {
          // best-effort shutdown
        }
      }),
    );
  }

  async ping(): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;
    try {
      return (await client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  /** Publishes a fire-and-forget message; returns false when Redis is unavailable. */
  async publish(channel: string, message: string): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;
    try {
      await client.publish(channel, message);
      return true;
    } catch (error) {
      this.warnOnce(`publish failed on ${channel}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /**
   * Subscribes to a channel for this process. Returns an unsubscribe function.
   * Subscriptions registered before the subscriber connects are applied once
   * it becomes ready (and re-applied after reconnects).
   */
  subscribe(channel: string, handler: MessageHandler): () => void {
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set<MessageHandler>();
      this.handlers.set(channel, set);
    }
    set.add(handler);
    if (this.subscriber?.status === 'ready') {
      void this.subscriber.subscribe(channel).catch(() => this.warnOnce(`subscribe failed on ${channel}`));
    }
    return () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        if (this.subscriber?.status === 'ready') {
          void this.subscriber.unsubscribe(channel).catch(() => undefined);
        }
      }
    };
  }

  private async connect(client: Redis): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        client.connect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('connect timeout')), CONNECT_TIMEOUT_MS);
          timer.unref?.();
        }),
      ]);
    } catch (error) {
      this.warnOnce(`Redis unavailable, falling back to in-process behaviour: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private attachErrorHandler(client: Redis, label: string): void {
    client.on('error', (error: Error) => {
      if (this.destroyed) return;
      this.warnOnce(`Redis ${label} connection error: ${error.message}`);
    });
  }

  private warnOnce(message: string): void {
    if (this.warned) return;
    this.warned = true;
    this.logger.warn(message);
  }

  private async resubscribeAll(): Promise<void> {
    const subscriber = this.subscriber;
    if (!subscriber || subscriber.status !== 'ready') return;
    for (const channel of this.handlers.keys()) {
      try {
        await subscriber.subscribe(channel);
      } catch {
        this.warnOnce(`subscribe failed on ${channel}`);
      }
    }
  }

  private dispatch(channel: string, message: string): void {
    const set = this.handlers.get(channel);
    if (!set) return;
    for (const handler of set) {
      try {
        handler(message);
      } catch (error) {
        this.logger.warn(`Redis handler failed on ${channel}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
