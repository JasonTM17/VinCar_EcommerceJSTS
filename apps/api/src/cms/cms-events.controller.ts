import { Controller, Injectable, MessageEvent, Sse } from '@nestjs/common';

import { Observable, Subject, interval, merge, of } from 'rxjs';

import { map } from 'rxjs/operators';

export interface CmsPageLifecycleEvent {
  action: 'published' | 'unpublished' | 'restored' | 'archived';
  pageId: string;
  slug: string;
  status: string;
  publishedVersion: number | null;
  publishedAt: Date | null;
}

const HEARTBEAT_MS = 25_000;

/**
 * In-process hub for CMS lifecycle events. SSE subscribers receive a ready
 * event immediately, a heartbeat every HEARTBEAT_MS, and a cms.published
 * event whenever a page is published, unpublished, restored or archived.
 */
@Injectable()
export class CmsEventsService {
  private readonly subject = new Subject<CmsPageLifecycleEvent>();

  emit(event: CmsPageLifecycleEvent): void {
    this.subject.next(event);
  }

  /** In-process lifecycle stream for internal listeners (RAG live indexing). */
  get lifecycle(): Observable<CmsPageLifecycleEvent> {
    return this.subject.asObservable();
  }

  stream(): Observable<MessageEvent> {
    return merge(
      of<MessageEvent>({ type: 'ready', data: JSON.stringify({ type: 'ready' }) }),
      this.subject.pipe(map((event): MessageEvent => ({ type: 'cms.published', data: JSON.stringify(event) }))),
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
