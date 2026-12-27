import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { CmsPage, Prisma } from '@prisma/client';

import { AuditService } from '../audit/audit.service';

import { PrismaService } from '../prisma/prisma.service';

import { CmsEventsService, CmsPageLifecycleEvent } from './cms-events.controller';

import { CreatePageDto, SaveDraftDto } from './dto';

import { CMS_LIMITS, CmsBlock, sanitizeBlocks, sanitizeNote, sanitizeSeoText, sanitizeText } from './sanitizer';

const PAGE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

const PAGE_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  status: true,
  publishedVersion: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const REVISION_META_SELECT = {
  id: true,
  version: true,
  note: true,
  createdAt: true,
  createdById: true,
} as const;

@Injectable()
export class CmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: CmsEventsService,
  ) {}

  /** Public storefront listing: published pages only, for the sitemap/SEO surface. */
  listPublishedPages() {
    return this.prisma.cmsPage.findMany({
      where: { status: 'PUBLISHED', publishedVersion: { not: null } },
      orderBy: { publishedAt: 'desc' },
      take: 200,
      select: { slug: true, title: true, publishedAt: true, updatedAt: true },
    });
  }

  async getPublishedPageBySlug(slug: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { slug } });
    if (!page || page.status !== 'PUBLISHED' || page.publishedVersion === null) throw new NotFoundException('Page not found');
    const revision = await this.prisma.cmsRevision.findUnique({
      where: { pageId_version: { pageId: page.id, version: page.publishedVersion } },
    });
    if (!revision) throw new NotFoundException('Published revision not found');
    return serializePublishedPage(page, revision);
  }

  async listPages(query: { status?: string; page?: string; limit?: string }) {
    const where: Prisma.CmsPageWhereInput = {};
    if (query.status !== undefined) {
      if (!(PAGE_STATUSES as readonly string[]).includes(query.status)) throw new BadRequestException('Invalid status filter');
      where.status = query.status;
    }
    const { page, limit, skip } = boundedPagination(query.page, query.limit);
    const [items, total] = await Promise.all([
      Number.isSafeInteger(skip)
        ? this.prisma.cmsPage.findMany({ where, skip, take: limit, orderBy: { updatedAt: 'desc' }, select: PAGE_SUMMARY_SELECT })
        : Promise.resolve([]),
      this.prisma.cmsPage.count({ where }),
    ]);
    return { data: items, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
  }

  async getPageDetail(id: string) {
    const page = await this.prisma.cmsPage.findUnique({
      where: { id },
      include: { revisions: { orderBy: { version: 'desc' }, take: 50, select: REVISION_META_SELECT } },
    });
    if (!page) throw new NotFoundException('Page not found');
    return page;
  }

  async createPage(actorId: string | undefined, dto: CreatePageDto) {
    const blocks = sanitizeBlocks(dto.blocks);
    const title = sanitizeText(dto.title, 'title', CMS_LIMITS.title, true)!;
    const seoTitle = sanitizeSeoText(dto.seoTitle, 'seoTitle') ?? null;
    const seoDescription = sanitizeSeoText(dto.seoDescription, 'seoDescription') ?? null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const page = await tx.cmsPage.create({
          data: {
            slug: dto.slug,
            title,
            status: 'DRAFT',
            blocks: blocks as unknown as Prisma.InputJsonValue,
            seoTitle,
            seoDescription,
            createdById: actorId ?? null,
            updatedById: actorId ?? null,
          },
        });
        await tx.cmsRevision.create({
          data: {
            pageId: page.id,
            version: 1,
            title,
            blocks: blocks as unknown as Prisma.InputJsonValue,
            seoTitle,
            seoDescription,
            note: 'Initial revision',
            createdById: actorId ?? null,
          },
        });
        await this.audit.record(tx, {
          actorId: actorId ?? null,
          action: 'CMS_PAGE_CREATED',
          resource: 'CmsPage',
          resourceId: page.id,
          meta: { slug: page.slug, version: 1 },
        });
        return page;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A page with this slug already exists');
      }
      throw error;
    }
  }

  /** Saves the working copy as a new immutable draft revision; never publishes. */
  async saveDraft(actorId: string | undefined, id: string, dto: SaveDraftDto) {
    if (dto.title === undefined && dto.blocks === undefined && dto.seoTitle === undefined && dto.seoDescription === undefined && dto.note === undefined) {
      throw new BadRequestException('Nothing to save');
    }
    const blocks = dto.blocks !== undefined ? sanitizeBlocks(dto.blocks) : undefined;
    const title = dto.title !== undefined ? sanitizeText(dto.title, 'title', CMS_LIMITS.title, true)! : undefined;
    return this.prisma.$transaction(async (tx) => {
      const page = await tx.cmsPage.findUnique({ where: { id } });
      if (!page) throw new NotFoundException('Page not found');
      const latestVersion = await nextRevisionVersion(tx, id);
      if (dto.baseVersion !== undefined && dto.baseVersion !== latestVersion) {
        throw new ConflictException(
          `CMS_VERSION_CONFLICT: Trang đã được người khác lưu ở phiên bản v${latestVersion}; hãy tải lại trước khi lưu tiếp.`,
        );
      }
      const nextBlocks = (blocks ?? page.blocks) as Prisma.InputJsonValue;
      const nextTitle = title ?? page.title;
      const nextSeoTitle = dto.seoTitle === undefined ? page.seoTitle : sanitizeSeoText(dto.seoTitle, 'seoTitle');
      const nextSeoDescription = dto.seoDescription === undefined ? page.seoDescription : sanitizeSeoText(dto.seoDescription, 'seoDescription');
      const version = latestVersion + 1;
      let revision;
      try {
        revision = await tx.cmsRevision.create({
          data: { pageId: id, version, title: nextTitle, blocks: nextBlocks, seoTitle: nextSeoTitle ?? null, seoDescription: nextSeoDescription ?? null, note: sanitizeNote(dto.note), createdById: actorId ?? null },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('Revision version conflict; please retry');
        }
        throw error;
      }
      const updated = await tx.cmsPage.update({
        where: { id },
        data: { title: nextTitle, blocks: nextBlocks, seoTitle: nextSeoTitle, seoDescription: nextSeoDescription, updatedById: actorId ?? null },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CMS_DRAFT_SAVED',
        resource: 'CmsPage',
        resourceId: id,
        meta: { version },
      });
      return { page: updated, revision };
    });
  }

  /** Publishes the current working copy (the latest revision) transactionally. */
  async publish(actorId: string | undefined, id: string) {
    const page = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cmsPage.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Page not found');
      if (existing.status === 'ARCHIVED') {
        throw new ConflictException('Archived pages must be restored before publishing');
      }
      const latest = await tx.cmsRevision.findFirst({ where: { pageId: id }, orderBy: { version: 'desc' } });
      if (!latest) throw new ConflictException('Page has no revision to publish');
      // Republishing the revision that is already live must not re-date the
      // article (datePublished would claim it is brand new).
      const publishedAt =
        existing.publishedVersion === latest.version && existing.publishedAt ? existing.publishedAt : new Date();
      const updated = await tx.cmsPage.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedVersion: latest.version, publishedAt, updatedById: actorId ?? null },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CMS_PAGE_PUBLISHED',
        resource: 'CmsPage',
        resourceId: id,
        meta: { slug: updated.slug, publishedVersion: latest.version },
      });
      return updated;
    });
    if (page.status === 'PUBLISHED') this.emitLifecycle(page, 'published');
    return page;
  }

  /** Pulls a published page back to DRAFT; the published snapshot fields are kept for history. */
  async unpublish(actorId: string | undefined, id: string) {
    const page = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cmsPage.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Page not found');
      if (existing.status !== 'PUBLISHED') throw new ConflictException('Only a published page can be unpublished');
      const updated = await tx.cmsPage.update({ where: { id }, data: { status: 'DRAFT', updatedById: actorId ?? null } });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CMS_PAGE_UNPUBLISHED',
        resource: 'CmsPage',
        resourceId: id,
        meta: { slug: updated.slug, publishedVersion: updated.publishedVersion },
      });
      return updated;
    });
    this.emitLifecycle(page, 'unpublished');
    return page;
  }

  async archive(actorId: string | undefined, id: string) {
    const page = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cmsPage.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Page not found');
      if (existing.status === 'ARCHIVED') throw new ConflictException('Page is already archived');
      const updated = await tx.cmsPage.update({ where: { id }, data: { status: 'ARCHIVED', updatedById: actorId ?? null } });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CMS_PAGE_ARCHIVED',
        resource: 'CmsPage',
        resourceId: id,
        meta: { slug: updated.slug },
      });
      return updated;
    });
    this.emitLifecycle(page, 'archived');
    return page;
  }

  async listRevisions(id: string, page?: string, limit?: string) {
    const existing = await this.prisma.cmsPage.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException('Page not found');
    const where: Prisma.CmsRevisionWhereInput = { pageId: id };
    const bounded = boundedPagination(page, limit);
    const [items, total] = await Promise.all([
      Number.isSafeInteger(bounded.skip)
        ? this.prisma.cmsRevision.findMany({ where, skip: bounded.skip, take: bounded.limit, orderBy: { version: 'desc' } })
        : Promise.resolve([]),
      this.prisma.cmsRevision.count({ where }),
    ]);
    return { data: items, meta: { page: bounded.page, limit: bounded.limit, total, pages: Math.ceil(total / bounded.limit) } };
  }

  /** Copies a prior revision into a NEW draft revision; immutable history is never rewritten. */
  async restore(actorId: string | undefined, id: string, revisionId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const page = await tx.cmsPage.findUnique({ where: { id } });
      if (!page) throw new NotFoundException('Page not found');
      const source = await tx.cmsRevision.findFirst({ where: { id: revisionId, pageId: id } });
      if (!source) throw new NotFoundException('Revision not found');
      const version = (await nextRevisionVersion(tx, id)) + 1;
      const revision = await tx.cmsRevision.create({
        data: {
          pageId: id,
          version,
          title: source.title,
          blocks: source.blocks as unknown as Prisma.InputJsonValue,
          seoTitle: source.seoTitle,
          seoDescription: source.seoDescription,
          note: `Restored from version ${source.version}`,
          createdById: actorId ?? null,
        },
      });
      const updated = await tx.cmsPage.update({
        where: { id },
        data: {
          title: source.title,
          blocks: source.blocks as unknown as Prisma.InputJsonValue,
          seoTitle: source.seoTitle,
          seoDescription: source.seoDescription,
          // Restoring an archived page brings it back as a DRAFT: its content
          // is usable again, but nothing goes public until an explicit publish.
          ...(page.status === 'ARCHIVED' ? { status: 'DRAFT' } : {}),
          updatedById: actorId ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CMS_REVISION_RESTORED',
        resource: 'CmsPage',
        resourceId: id,
        meta: { restoredFromVersion: source.version, newVersion: version, statusFrom: page.status, statusTo: updated.status },
      });
      return { page: updated, revision };
    });
    this.emitLifecycle(result.page, 'restored');
    return result;
  }

  private emitLifecycle(page: CmsPage, action: CmsPageLifecycleEvent['action']) {
    // The events channel is public: never broadcast the slug of content that
    // is not and never was publicly published (unannounced drafts).
    if (page.status !== 'PUBLISHED' && page.publishedVersion === null) return;
    this.events.emit({
      action,
      pageId: page.id,
      slug: page.slug,
      status: page.status,
      publishedVersion: page.publishedVersion,
      publishedAt: page.publishedAt,
    });
  }
}

async function nextRevisionVersion(tx: Prisma.TransactionClient, pageId: string): Promise<number> {
  const latest = await tx.cmsRevision.findFirst({ where: { pageId }, orderBy: { version: 'desc' } });
  return latest?.version ?? 0;
}

/** Same bounded pagination contract as the catalog list endpoint. */
function boundedPagination(page?: string, limit?: string) {
  const requestedPage = Number(page);
  const requestedLimit = Number(limit);
  const p = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
  const l = Number.isSafeInteger(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit || 12)) : 12;
  return { page: p, limit: l, skip: (p - 1) * l };
}

export function serializePublishedPage(page: CmsPage, revision: { title: string; blocks: unknown; seoTitle: string | null; seoDescription: string | null }) {
  return {
    id: page.id,
    slug: page.slug,
    title: revision.title,
    seoTitle: revision.seoTitle,
    seoDescription: revision.seoDescription,
    blocks: revision.blocks as unknown as CmsBlock[],
    publishedVersion: page.publishedVersion,
    publishedAt: page.publishedAt,
    updatedAt: page.updatedAt,
  };
}
