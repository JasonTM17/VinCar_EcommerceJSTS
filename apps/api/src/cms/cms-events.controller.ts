import { Controller, Injectable, MessageEvent, OnModuleDestroy, OnModuleInit, Optional, Sse } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { Observable, Subject, interval, merge, of } from 'rxjs';

import { filter, map } from 'rxjs/operators';
import { RedisService } from '../common/redis.service';

export interface CmsPageLifecycleEvent {
  action: 'published' | 'unpublished' | 'restored' | 'archived';
  pageId: string;
  slug: string;
  status: string;
  publishedVersion: number | null;
  publishedAt: Date | null;
}

const HEARTBEAT_MS = 25_000;
export const CMS_EVENTS_CHANNEL = 'autonova:cms:lifecycle';

interface ReplicatedCmsEvent {
  origin: string;
  event: CmsPageLifecycleEvent;
}

function reviveEvent(value: CmsPageLifecycleEvent): CmsPageLifecycleEvent {
  const publishedAt = value.publishedAt ? new Date(value.publishedAt) : null;
  return {
    ...value,
    publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
  };
}

/**
 * Lifecycle hub for CMS publish/unpublish/restore/archive events. SSE
 * subscribers receive a ready event immediately, a heartbeat every
 * HEARTBEAT_MS, and a cms.published event whenever a page changes state.
 * With Redis configured, events are also broadcast to other API replicas so
 * every replica's RAG index re-indexes the page immediately (the local
 * instance ignores its own echo via the origin id).
 */
@Injectable()
export class CmsEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly subject = new Subject<CmsPageLifecycleEvent>();
  private readonly origin = randomUUID();
  private unsubscribe: (() => void) | null = null;

  constructor(@Optional() private readonly redis?: RedisService) {}

  onModuleInit(): void {
    this.unsubscribe = this.redis?.subscribe(CMS_EVENTS_CHANNEL, (message) => {
      try {
        const parsed = JSON.parse(message) as ReplicatedCmsEvent;
        if (!parsed || parsed.origin === this.origin || !parsed.event) return;
        this.subject.next(reviveEvent(parsed.event));
      } catch {
        // Ignore malformed messages from the shared channel.
      }
    }) ?? null;
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  emit(event: CmsPageLifecycleEvent): void {
    this.subject.next(event);
    const message: ReplicatedCmsEvent = { origin: this.origin, event };
    void this.redis?.publish(CMS_EVENTS_CHANNEL, JSON.stringify(message));
  }

  /** In-process lifecycle stream for internal listeners (RAG live indexing). */
  get lifecycle(): Observable<CmsPageLifecycleEvent> {
    return this.subject.asObservable();
  }

  stream(): Observable<MessageEvent> {
    return merge(
      of<MessageEvent>({ type: 'ready', data: JSON.stringify({ type: 'ready' }) }),
      // Public SSE stream only broadcasts published events so draft/archived
      // slugs never leak; internal RAG indexing subscribes to `lifecycle`.
      this.subject.pipe(
        filter((event) => event.action === 'published'),
        map((event): MessageEvent => ({ type: 'cms.published', data: JSON.stringify(event) })),
      ),
      interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'heartbeat', data: ': ping' }))),
    );
  }
}

@Controller('cms')
export class CmsEventsController {
  constructor(private readonly cmsEvents: CmsEventsService) {}

  @Sse('events')
  events(): Observable<MessageEvent> {
    return this.cmsEvents.stream();
  }
}
