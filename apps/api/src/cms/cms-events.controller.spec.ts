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

  it('forwards every lifecycle event with the payload shape intact', () => {
    const service = new CmsEventsService();
    const received: MessageEvent[] = [];
    const subscription = service.stream().subscribe((event) => received.push(event));

    service.emit({ ...publishedEvent, action: 'unpublished', status: 'DRAFT' });
    service.emit({ ...publishedEvent, action: 'archived', status: 'ARCHIVED' });

    const forwarded = received.filter((event) => event.type === 'cms.published');
    expect(forwarded).toHaveLength(2);
    const payload = JSON.parse(forwarded[0].data as string) as Record<string, unknown>;
    expect(payload).toEqual(expect.objectContaining({ action: 'unpublished', pageId: 'p1', slug: 'nova-sedan', status: 'DRAFT', publishedVersion: 3 }));
    subscription.unsubscribe();
  });
});
