import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { AuditService } from '../audit/audit.service';

import { PrismaService } from '../prisma/prisma.service';

import { CmsEventsService } from './cms-events.controller';

import { CmsService } from './cms.service';

const hero = {
  type: 'hero',
  eyebrow: 'New',
  title: 'Nova',
  subtitle: 'Sub',
  description: 'Desc',
  vehicleSlug: 'nova-sedan',
  image: '/hero.png',
  primaryCta: { label: 'Go', href: '/vehicles/nova-sedan' },
};

function makePrisma() {
  const tx = {
    cmsPage: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    cmsRevision: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(tx)) };
  return { prisma: prisma as unknown as PrismaService, tx };
}

function makeService() {
  const { prisma, tx } = makePrisma();
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const events = { emit: jest.fn() } as unknown as CmsEventsService;
  const service = new CmsService(prisma, audit, events);
  return { service, tx, audit, events };
}

const pageRow = {
  id: 'p1',
  slug: 'home',
  title: 'Home',
  status: 'DRAFT',
  blocks: [hero],
  seoTitle: null,
  seoDescription: null,
  publishedVersion: null,
  publishedAt: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  createdById: null,
  updatedById: null,
};

describe('CmsService.getPublishedPageBySlug', () => {
  it('returns the public shape for a PUBLISHED page', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 2, publishedAt: new Date('2026-02-02') });
    tx.cmsRevision.findUnique.mockResolvedValue({ title: 'Home', blocks: [hero], seoTitle: null, seoDescription: null });
    const result = await service.getPublishedPageBySlug('home');
    expect(result).toEqual({
      id: 'p1',
      slug: 'home',
      title: 'Home',
      seoTitle: null,
      seoDescription: null,
      blocks: [hero],
      publishedVersion: 2,
      publishedAt: new Date('2026-02-02'),
      updatedAt: new Date('2026-01-01'),
    });
  });

  it.each([[null], [{ ...pageRow, status: 'DRAFT' }], [{ ...pageRow, status: 'ARCHIVED' }]])('404s for %j', async (row) => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(row);
    await expect(service.getPublishedPageBySlug('home')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CmsService.listPublishedPages', () => {
  it('selects only published, versioned pages with the sitemap-safe shape, bounded to 200', async () => {
    const { service, tx } = makeService();
    const rows = [
      { slug: 'khuyen-mai', title: 'Khuyến mãi', publishedAt: new Date('2026-02-02'), updatedAt: new Date('2026-02-03') },
      { slug: 'tin-tuc', title: 'Tin tức', publishedAt: new Date('2026-01-02'), updatedAt: new Date('2026-01-03') },
    ];
    tx.cmsPage.findMany.mockResolvedValue(rows);
    const result = await service.listPublishedPages();
    expect(result).toEqual(rows);
    expect(tx.cmsPage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', publishedVersion: { not: null } },
        orderBy: { publishedAt: 'desc' },
        take: 200,
        select: { slug: true, title: true, publishedAt: true, updatedAt: true },
      }),
    );
  });
});

describe('CmsService.getPageDetail', () => {
  it('bounds revision metadata to the newest 50 versions', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, revisions: [] });

    const result = await service.getPageDetail('p1');

    expect(result.revisions).toEqual([]);
    expect(tx.cmsPage.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      include: { revisions: expect.objectContaining({ orderBy: { version: 'desc' }, take: 50 }) },
    }));
  });
});

describe('CmsService.createPage', () => {
  it('creates the page plus initial revision v1 and an audit record in one transaction', async () => {
    const { service, tx, audit } = makeService();
    tx.cmsPage.create.mockResolvedValue(pageRow);
    tx.cmsRevision.create.mockResolvedValue({ id: 'r1', version: 1 });

    const page = await service.createPage('u1', { slug: 'home', title: 'Home', blocks: [hero] });

    expect(tx.cmsPage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ slug: 'home', status: 'DRAFT', createdById: 'u1', updatedById: 'u1' }),
    }));
    expect(tx.cmsRevision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pageId: 'p1', version: 1, title: 'Home' }),
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ actorId: 'u1', action: 'CMS_PAGE_CREATED', resource: 'CmsPage', resourceId: 'p1' }));
    expect(page.id).toBe('p1');
  });

  it('maps a slug uniqueness violation to 409', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '6.19.0' }));
    await expect(service.createPage('u1', { slug: 'home', title: 'Home', blocks: [] })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid blocks before touching the database', async () => {
    const { service, tx } = makeService();
    await expect(service.createPage('u1', { slug: 'home', title: 'Home', blocks: [{ type: 'video' }] })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.cmsPage.create).not.toHaveBeenCalled();
  });
});

describe('CmsService.saveDraft', () => {
  it('increments the revision version transactionally and updates the working copy without publishing', async () => {
    const { service, tx, audit } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r2', version: 2 });
    tx.cmsRevision.create.mockResolvedValue({ id: 'r3', version: 3 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'DRAFT', blocks: [hero] });

    const result = await service.saveDraft('u1', 'p1', { blocks: [hero], note: 'tweak' });

    expect(tx.cmsRevision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pageId: 'p1', version: 3, note: 'tweak', createdById: 'u1' }),
    }));
    expect(tx.cmsPage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p1' },
      data: expect.objectContaining({ updatedById: 'u1' }),
    }));
    const updateData = tx.cmsPage.update.mock.calls[0][0].data;
    expect(updateData.status).toBeUndefined();
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'CMS_DRAFT_SAVED', meta: { version: 3 } }));
    expect(result.revision.version).toBe(3);
  });

  it('rejects a stale baseVersion instead of overwriting another editor', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r3', version: 3 });

    await expect(service.saveDraft('u1', 'p1', { blocks: [hero], baseVersion: 2 })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.cmsRevision.create).not.toHaveBeenCalled();
    expect(tx.cmsPage.update).not.toHaveBeenCalled();
  });

  it('rejects an empty patch', async () => {
    const { service, tx } = makeService();
    await expect(service.saveDraft('u1', 'p1', {})).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.cmsPage.findUnique).not.toHaveBeenCalled();
  });
});

describe('CmsService.publish / unpublish / archive', () => {
  it('publishes the working copy with the latest revision version and emits a live event', async () => {
    const { service, tx, audit, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r3', version: 3 });
    const published = { ...pageRow, status: 'PUBLISHED', publishedVersion: 3, publishedAt: new Date('2026-03-03') };
    tx.cmsPage.update.mockResolvedValue(published);

    const page = await service.publish('u1', 'p1');

    expect(tx.cmsPage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p1' },
      data: expect.objectContaining({ status: 'PUBLISHED', publishedVersion: 3, publishedAt: expect.any(Date) }),
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'CMS_PAGE_PUBLISHED', resourceId: 'p1' }));
    expect(events.emit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'published', pageId: 'p1', slug: 'home', status: 'PUBLISHED', publishedVersion: 3, publishedAt: published.publishedAt,
    }));
    expect(page.status).toBe('PUBLISHED');
  });

  it('refuses to publish an ARCHIVED page until it is restored', async () => {
    const { service, tx, audit, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'ARCHIVED' });

    await expect(service.publish('u1', 'p1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.cmsPage.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('keeps the original publishedAt when an identical revision is republished', async () => {
    const { service, tx } = makeService();
    const firstPublishedAt = new Date('2026-02-02T00:00:00.000Z');
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 3, publishedAt: firstPublishedAt });
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r3', version: 3 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 3, publishedAt: firstPublishedAt });

    await service.publish('u1', 'p1');

    const updateData = tx.cmsPage.update.mock.calls[0][0].data;
    expect(updateData.publishedAt).toEqual(firstPublishedAt);
  });

  it('unpublish requires PUBLISHED and emits an event', async () => {    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'DRAFT' });
    await expect(service.unpublish('u1', 'p1')).rejects.toBeInstanceOf(ConflictException);
    expect(events.emit).not.toHaveBeenCalled();

    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 1, publishedAt: new Date() });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'DRAFT', publishedVersion: 1, publishedAt: new Date() });
    await service.unpublish('u1', 'p1');
    expect(tx.cmsPage.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DRAFT' }) }));
    expect(events.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'unpublished', slug: 'home' }));
  });

  it('archive sets ARCHIVED and emits an event for a previously published page', async () => {
    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 1, publishedAt: new Date('2026-02-02') });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'ARCHIVED', publishedVersion: 1, publishedAt: new Date('2026-02-02') });
    await service.archive('u1', 'p1');
    expect(tx.cmsPage.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ARCHIVED' }) }));
    expect(events.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'archived', status: 'ARCHIVED' }));
  });

  it('does not emit when the transaction fails', async () => {
    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(null);
    await expect(service.publish('u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('emits nothing for a draft save and exactly one event with the slug for a publish', async () => {
    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r1', version: 1 });
    tx.cmsRevision.create.mockResolvedValue({ id: 'r2', version: 2 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, blocks: [hero] });

    await service.saveDraft('u1', 'p1', { blocks: [hero], note: 'wip' });
    expect(events.emit).not.toHaveBeenCalled();

    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r2', version: 2 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'PUBLISHED', publishedVersion: 2, publishedAt: new Date('2026-03-03') });
    await service.publish('u1', 'p1');
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'published', pageId: 'p1', slug: 'home', status: 'PUBLISHED' }));
  });

  it('does not emit when publish returns a non-PUBLISHED row', async () => {
    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue({ id: 'r1', version: 1 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'DRAFT' });
    await service.publish('u1', 'p1');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('never broadcasts the slug of never-published content via archive or restore', async () => {
    const { service, tx, events } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, status: 'ARCHIVED' });
    await service.archive('u1', 'p1');
    expect(events.emit).not.toHaveBeenCalled();

    const source = { id: 'r1', pageId: 'p1', version: 1, title: 'Secret', blocks: [hero], note: null, createdById: null, createdAt: new Date() };
    tx.cmsRevision.findFirst.mockResolvedValueOnce(source).mockResolvedValueOnce({ id: 'r1', version: 1 });
    tx.cmsRevision.create.mockResolvedValue({ id: 'r2', version: 2 });
    tx.cmsPage.update.mockResolvedValue({ ...pageRow, title: 'Secret' });
    await service.restore('u1', 'p1', 'r1');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('CmsService.restore', () => {
  it('copies the old revision into a new draft revision without mutating history and emits an event', async () => {
    const { service, tx, audit, events } = makeService();
    const source = { id: 'r1', pageId: 'p1', version: 1, title: 'Old title', blocks: [{ type: 'rich-text', text: 'old' }], note: null, createdById: null, createdAt: new Date() };
    const previouslyPublished = { ...pageRow, publishedVersion: 2, publishedAt: new Date('2026-02-02') };
    tx.cmsPage.findUnique.mockResolvedValue(previouslyPublished);
    tx.cmsRevision.findFirst
      .mockResolvedValueOnce(source) // the revision being restored
      .mockResolvedValueOnce({ id: 'r4', version: 4 }); // latest version
    tx.cmsRevision.create.mockResolvedValue({ id: 'r5', version: 5 });
    tx.cmsPage.update.mockResolvedValue({ ...previouslyPublished, title: 'Old title', blocks: source.blocks });

    const result = await service.restore('u1', 'p1', 'r1');

    expect(tx.cmsRevision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pageId: 'p1', version: 5, title: 'Old title', blocks: source.blocks, note: 'Restored from version 1' }),
    }));
    expect(tx.cmsPage.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ title: 'Old title', blocks: source.blocks }),
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'CMS_REVISION_RESTORED',
      meta: expect.objectContaining({ restoredFromVersion: 1, newVersion: 5, statusFrom: 'DRAFT', statusTo: 'DRAFT' }),
    }));
    expect(events.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'restored', slug: 'home' }));
    expect(result.revision.version).toBe(5);
  });

  it('brings an archived page back as DRAFT when its revision is restored', async () => {
    const { service, tx, audit } = makeService();
    const source = { id: 'r1', pageId: 'p1', version: 1, title: 'Old title', blocks: [{ type: 'rich-text', text: 'old' }], note: null, createdById: null, createdAt: new Date() };
    const archived = { ...pageRow, status: 'ARCHIVED', publishedVersion: 2, publishedAt: new Date('2026-02-02') };
    tx.cmsPage.findUnique.mockResolvedValue(archived);
    tx.cmsRevision.findFirst
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce({ id: 'r4', version: 4 });
    tx.cmsRevision.create.mockResolvedValue({ id: 'r5', version: 5 });
    tx.cmsPage.update.mockResolvedValue({ ...archived, status: 'DRAFT', title: 'Old title', blocks: source.blocks });

    await service.restore('u1', 'p1', 'r1');

    expect(tx.cmsPage.update.mock.calls[0][0].data.status).toBe('DRAFT');
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      meta: expect.objectContaining({ statusFrom: 'ARCHIVED', statusTo: 'DRAFT' }),
    }));
  });

  it('preserves SEO fields when a restored revision is published', async () => {
    const { service, tx } = makeService();
    const source = { id: 'r1', pageId: 'p1', version: 1, title: 'Old title', blocks: [{ type: 'rich-text', text: 'old' }], seoTitle: 'Old SEO', seoDescription: 'Old SEO description' };
    const restoredRevision = { ...source, id: 'r5', version: 5 };
    const restoredPage = { ...pageRow, title: source.title, blocks: source.blocks, seoTitle: source.seoTitle, seoDescription: source.seoDescription };
    const publishedPage = { ...restoredPage, status: 'PUBLISHED', publishedVersion: 5, publishedAt: new Date('2026-04-04') };
    tx.cmsPage.findUnique
      .mockResolvedValueOnce(pageRow)
      .mockResolvedValueOnce(restoredPage)
      .mockResolvedValueOnce(publishedPage);
    tx.cmsRevision.findFirst
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce({ id: 'r4', version: 4 })
      .mockResolvedValueOnce(restoredRevision);
    tx.cmsRevision.create.mockResolvedValue(restoredRevision);
    tx.cmsPage.update
      .mockResolvedValueOnce(restoredPage)
      .mockResolvedValueOnce(publishedPage);
    tx.cmsRevision.findUnique.mockResolvedValue(restoredRevision);

    await service.restore('u1', 'p1', 'r1');
    await service.publish('u1', 'p1');
    const result = await service.getPublishedPageBySlug('home');

    expect(tx.cmsRevision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ seoTitle: 'Old SEO', seoDescription: 'Old SEO description' }),
    }));
    expect(tx.cmsPage.update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: expect.objectContaining({ seoTitle: 'Old SEO', seoDescription: 'Old SEO description' }),
    }));
    expect(result).toEqual(expect.objectContaining({ seoTitle: 'Old SEO', seoDescription: 'Old SEO description', publishedVersion: 5 }));
  });

  it('404s when the revision belongs to another page', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(pageRow);
    tx.cmsRevision.findFirst.mockResolvedValue(null);
    await expect(service.restore('u1', 'p1', 'nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CmsService.listPages / listRevisions pagination', () => {
  it('bounds page/limit and validates the status filter', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findMany.mockResolvedValue([pageRow]);
    tx.cmsPage.count.mockResolvedValue(21);

    const res = await service.listPages({ status: 'PUBLISHED', page: '2', limit: '10' });
    expect(tx.cmsPage.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'PUBLISHED' }, skip: 10, take: 10 }));
    expect(res.meta).toEqual({ page: 2, limit: 10, total: 21, pages: 3 });

    await expect(service.listPages({ status: 'NOPE' })).rejects.toBeInstanceOf(BadRequestException);

    await service.listPages({ page: '1.5', limit: '9007199254740991' });
    expect(tx.cmsPage.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0, take: 50 }));
  });

  it('bounds the revision list and 404s for an unknown page', async () => {
    const { service, tx } = makeService();
    tx.cmsPage.findUnique.mockResolvedValue(null);
    await expect(service.listRevisions('missing')).rejects.toBeInstanceOf(NotFoundException);

    tx.cmsPage.findUnique.mockResolvedValue({ id: 'p1' });
    tx.cmsRevision.findMany.mockResolvedValue([{ id: 'r1', version: 1 }]);
    tx.cmsRevision.count.mockResolvedValue(1);
    const res = await service.listRevisions('p1', '1', '50');
    expect(tx.cmsRevision.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { pageId: 'p1' }, skip: 0, take: 50, orderBy: { version: 'desc' } }));
    expect(res.meta.total).toBe(1);
  });
});
