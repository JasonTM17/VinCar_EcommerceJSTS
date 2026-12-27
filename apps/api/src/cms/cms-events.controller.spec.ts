import { MessageEvent } from '@nestjs/common';

import { Observable } from 'rxjs';

import { CmsEventsController, CmsEventsService, CmsPageLifecycleEvent } from './cms-events.controller';

const publishedEvent: CmsPageLifecycleEvent = {
  action: 'published',
  pageId: 'p1',
  slug: 'nova-sedan',
  status: 'PUBLISHED',
  publishedVersion: 3,
  publishedAt: new Date('2026-03-03'),
};

describe('CmsEventsController', () => {
  it('exposes the SSE stream on the events route', () => {
    const service = new CmsEventsService();
    const controller = new CmsEventsController(service);
    expect(controller.events()).toBeInstanceOf(Observable);
  });
});

describe('CmsEventsService.stream', () => {
  it('sends a ready event immediately and forwards subject emissions as cms.published', () => {
    const service = new CmsEventsService();
    const received: MessageEvent[] = [];
    const subscription = service.stream().subscribe((event) => received.push(event));

    expect(received).toEqual([{ type: 'ready', data: JSON.stringify({ type: 'ready' }) }]);

    service.emit(publishedEvent);

    expect(received).toHaveLength(2);
    expect(received[1]).toEqual({ type: 'cms.published', data: JSON.stringify(publishedEvent) });
    subscription.unsubscribe();
  });

  it('broadcasts only published events on the public SSE stream while internal lifecycle receives all actions', () => {
    const service = new CmsEventsService();
    const sseReceived: MessageEvent[] = [];
    const lifecycleReceived: CmsPageLifecycleEvent[] = [];
    const sseSub = service.stream().subscribe((event) => sseReceived.push(event));
    const lifecycleSub = service.lifecycle.subscribe((event) => lifecycleReceived.push(event));

    service.emit({ ...publishedEvent, action: 'unpublished', status: 'DRAFT' });
    service.emit({ ...publishedEvent, action: 'archived', status: 'ARCHIVED' });
    service.emit({ ...publishedEvent, action: 'restored', status: 'DRAFT' });
    service.emit(publishedEvent);

    const forwarded = sseReceived.filter((event) => event.type === 'cms.published');
    expect(forwarded).toHaveLength(1);
    const payload = JSON.parse(forwarded[0].data as string) as Record<string, unknown>;
    expect(payload).toEqual(expect.objectContaining({ action: 'published', pageId: 'p1', slug: 'nova-sedan', status: 'PUBLISHED', publishedVersion: 3 }));
    expect(lifecycleReceived.map((event) => event.action)).toEqual(['unpublished', 'archived', 'restored', 'published']);
    sseSub.unsubscribe();
    lifecycleSub.unsubscribe();
  });

  it('broadcasts lifecycle events through Redis and replays peer events without echo loops', () => {
    let handler: ((message: string) => void) | undefined;
    const publish = jest.fn().mockResolvedValue(true);
    const redis = {
      subscribe: jest.fn((_channel: string, onMessage: (message: string) => void) => {
        handler = onMessage;
        return () => undefined;
      }),
      publish,
    } as never;
    const service = new CmsEventsService(redis);
    service.onModuleInit();
    const received: CmsPageLifecycleEvent[] = [];
    const subscription = service.lifecycle.subscribe((event) => received.push(event));

    service.emit(publishedEvent);
    expect(publish).toHaveBeenCalledWith('autonova:cms:lifecycle', expect.any(String));
    const sent = JSON.parse(publish.mock.calls[0][1] as string) as { origin: string; event: CmsPageLifecycleEvent };
    expect(sent.event.slug).toBe('nova-sedan');

    // Own echo is ignored; a peer replica's event is replayed as a fresh Date.
    handler?.(JSON.stringify(sent));
    expect(received).toHaveLength(1);
    handler?.(JSON.stringify({ origin: 'peer-replica', event: { ...publishedEvent, slug: 'peer-page', publishedAt: '2026-03-03T00:00:00.000Z' } }));
    expect(received).toHaveLength(2);
    expect(received[1].slug).toBe('peer-page');
    expect(received[1].publishedAt).toBeInstanceOf(Date);

    service.onModuleDestroy();
    subscription.unsubscribe();
  });
});
