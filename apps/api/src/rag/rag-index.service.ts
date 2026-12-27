import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Subscription } from 'rxjs';
import { CHAT_EXCLUDED_MODEL_SLUGS } from '../chat/chat.constants';
import { CmsEventsService, type CmsPageLifecycleEvent } from '../cms/cms-events.controller';
import type { CmsBlock } from '../cms/sanitizer';
import { PrismaService } from '../prisma/prisma.service';
import {
  builtinSupportFacts,
  cmsBlockParagraphs,
  contentHash,
  paragraphsToChunks,
  vehicleFactSheet,
} from './rag-chunker';
import { embedText } from './rag-embedding';
import { buildDf, rankChunks, type RankableChunk, type RankedChunk } from './rag-rank';
import { reviewDigestParagraphs, reviewDigestTitle, type ReviewFacts } from './rag-review-digest';
import { RAG_EMBEDDING_DIMS, RAG_REINDEX_TTL_MS, RAG_TOP_K } from './rag.constants';

/** Hard ceiling on cached chunks: a runaway index degrades retrieval quality,
 * never process memory or chat latency beyond this bound. */
const MAX_INDEXED_CHUNKS = 5_000;

/** Upper bound on the review rows a single digest pass reads. The digest
 * summarizes the newest verified reviews per model; older rows past this cap
 * are already represented by the same aggregate document. */
const MAX_REVIEW_ROWS = 3_000;

/** Backoff after a failed full sync so an outage cannot turn every chat
 * message into a re-index storm. */
const RESYNC_BACKOFF_MS = 10_000;

const BUILTIN_SUPPORT_KEY = 'support-facts';
const CMS_HREF_PREFIX = '/cms/';

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** Cancel only this caller's wait. Shared cache reads and index writes must
 * continue for other callers and leave the cache in a coherent state. */
async function raceWithSignal<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  throwIfAborted(signal);
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([operation, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

interface DocDraft {
  sourceType: 'cms' | 'vehicle' | 'builtin' | 'review';
  sourceKey: string;
  title: string;
  href: string | null;
  paragraphs: string[];
}

/**
 * Knowledge index for the native RAG surface. Sources: published CMS pages
 * (the published revision's blocks — never drafts), published vehicle fact
 * sheets, the builtin support facts and a per-model digest of verified
 * customer reviews (the customer-psychology corpus). Writes are idempotent on
 * `contentHash`, so "CMS Live" means: publish a page and the index updates
 * in the same request cycle, without a redeploy.
 */
@Injectable()
export class RagIndexService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RagIndexService.name);
  private cache: RankableChunk[] | null = null;
  /** In-flight cache read shared by concurrent retrievals (single-flight). */
  private cacheLoad: Promise<RankableChunk[]> | null = null;
  private df = new Map<string, number>();
  private lastSyncAt = 0;
  private inflight: Promise<void> | null = null;
  private lifecycleSubscription: Subscription | null = null;
  /** Bumped on every write; the cache loader re-reads when it changed mid-read. */
  private generation = 0;
  /** Serializes all index writers (CMS events vs full syncs) so concurrent
   * upserts on one document can never collide or interleave. */
  private exclusive: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cmsEvents: CmsEventsService,
  ) {}

  /** CMS Live: every publish/unpublish/restore/archive re-indexes that page
   * immediately. A failing handler never breaks the CMS write itself; it
   * forces a full reconciliation on the next read instead. */
  onModuleInit() {
    this.lifecycleSubscription = this.cmsEvents.lifecycle.subscribe((event) => {
      void this.handleCmsEvent(event);
    });
  }

  /** Release the in-process subscription so a shutdown/reload cannot leak
   * listeners or index writes from a discarded provider instance. */
  onModuleDestroy() {
    this.lifecycleSubscription?.unsubscribe();
    this.lifecycleSubscription = null;
  }

  private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.exclusive.then(() => operation());
    // Keep the chain alive for the next writer even when this one fails.
    this.exclusive = next.catch(() => undefined);
    return next;
  }

  async retrieve(query: string, topK: number = RAG_TOP_K, signal?: AbortSignal): Promise<RankedChunk[]> {
    throwIfAborted(signal);
    await this.ensureFresh(signal);
    throwIfAborted(signal);
    const chunks = await raceWithSignal(this.loadCache(), signal);
    throwIfAborted(signal);
    if (chunks.length === 0) return [];
    return rankChunks(query, chunks, this.df, topK);
  }

  /** Full rebuild; exposed to admins as the manual "re-index now" lever. */
  reindex(): Promise<void> {
    return this.runExclusive(() => this.syncAll());
  }

  async status() {
    const [byType, chunkCount, latest] = await Promise.all([
      this.prisma.ragDocument.groupBy({ by: ['sourceType'], _count: { _all: true } }),
      this.prisma.ragChunk.count(),
      this.prisma.ragDocument.findFirst({ orderBy: { syncedAt: 'desc' }, select: { syncedAt: true } }),
    ]);
    return {
      documents: byType.map((entry) => ({ sourceType: entry.sourceType, count: entry._count._all })),
      chunks: chunkCount,
      // Capacity is bounded by MAX_INDEXED_CHUNKS; surfacing the cap lets an
      // admin see when the index is full instead of silently truncating.
      chunkCap: MAX_INDEXED_CHUNKS,
      lastSyncedAt: latest?.syncedAt ?? null,
      fullSyncAt: this.lastSyncAt > 0 ? new Date(this.lastSyncAt) : null,
    };
  }

  private async handleCmsEvent(event: CmsPageLifecycleEvent) {
    try {
      await this.runExclusive(() => {
        if (event.action === 'published' || event.action === 'restored') {
          return this.syncCmsSlug(event.slug);
        }
        // Unpublished/archived content must leave the index immediately.
        return this.prisma.ragDocument
          .deleteMany({ where: { sourceType: 'cms', sourceKey: event.slug } })
          .then(() => {
            this.invalidate();
          });
      });
    } catch {
      this.lastSyncAt = 0;
      this.invalidate();
    }
  }

  /** Indexes exactly one CMS page by slug, or removes it when unpublished. */
  private async syncCmsSlug(slug: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { slug } });
    if (!page || page.status !== 'PUBLISHED' || page.publishedVersion === null) {
      await this.prisma.ragDocument.deleteMany({ where: { sourceType: 'cms', sourceKey: slug } });
      this.invalidate();
      return;
    }
    const revision = await this.prisma.cmsRevision.findUnique({
      where: { pageId_version: { pageId: page.id, version: page.publishedVersion } },
      select: { title: true, blocks: true },
    });
    if (!revision) {
      // A published pointer without a revision cannot ground anything; drop
      // the stale doc now instead of waiting for the TTL prune.
      await this.prisma.ragDocument.deleteMany({ where: { sourceType: 'cms', sourceKey: slug } });
      this.invalidate();
      return;
    }
    await this.upsertDoc({
      sourceType: 'cms',
      sourceKey: slug,
      title: revision.title,
      href: `${CMS_HREF_PREFIX}${slug}`,
      paragraphs: cmsBlockParagraphs(revision.blocks as unknown as CmsBlock[]),
    });
  }

  /**
   * TTL reconciliation — the safety net for sources without lifecycle events
   * (catalog edits). Single-flight and serialized against CMS event writers.
   * Ordinary failures back off and retrieval continues with whatever is
   * cached, so the chat path degrades to the rule engine. A caller AbortSignal
   * cancels only that caller's wait; the shared sync continues for other users.
   */
  private async ensureFresh(signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    if (Date.now() - this.lastSyncAt <= RAG_REINDEX_TTL_MS) return;
    if (!this.inflight) {
      this.inflight = this.runExclusive(() => this.syncAll())
        .catch(() => {
          this.lastSyncAt = Date.now() - RAG_REINDEX_TTL_MS + RESYNC_BACKOFF_MS;
        })
        .finally(() => {
          this.inflight = null;
        });
    }
    await raceWithSignal(this.inflight, signal);
  }

  private async syncAll(): Promise<void> {
    const drafts = await this.loadDrafts();
    for (const draft of drafts) {
      await this.upsertDoc(draft);
    }
    // Prune documents whose source disappeared so stale knowledge can never
    // be cited. An empty key list removes every document of that type.
    const keysOf = (type: DocDraft['sourceType']) =>
      drafts.filter((draft) => draft.sourceType === type).map((draft) => draft.sourceKey);
    await this.prisma.ragDocument.deleteMany({ where: { sourceType: 'cms', sourceKey: { notIn: keysOf('cms') } } });
    await this.prisma.ragDocument.deleteMany({ where: { sourceType: 'vehicle', sourceKey: { notIn: keysOf('vehicle') } } });
    await this.prisma.ragDocument.deleteMany({ where: { sourceType: 'review', sourceKey: { notIn: keysOf('review') } } });
    this.lastSyncAt = Date.now();
    this.invalidate();
  }

  private async loadDrafts(): Promise<DocDraft[]> {
    const [pages, vehicles, reviews] = await Promise.all([
      this.prisma.cmsPage.findMany({
        where: { status: 'PUBLISHED', publishedVersion: { not: null } },
        select: { id: true, slug: true, publishedVersion: true },
        orderBy: { slug: 'asc' },
      }),
      this.prisma.vehicleModel.findMany({
        // Same storefront exclusion as the chat catalog: test fixtures /
        // legacy aliases are never indexed as citable knowledge.
        where: { status: 'PUBLISHED', slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] } },
        select: {
          id: true,
          name: true,
          slug: true,
          category: true,
          seats: true,
          powertrain: true,
          segment: true,
          bodyStyle: true,
          brand: { select: { name: true } },
          trims: {
            orderBy: [{ basePriceVnd: 'asc' }, { rangeKm: 'desc' }],
            select: {
              name: true,
              basePriceVnd: true,
              rangeKm: true,
              batteryKwh: true,
              powerHp: true,
              accelLabel: true,
              colors: { select: { name: true, surchargeVnd: true } },
            },
          },
        },
        orderBy: { slug: 'asc' },
      }),
      this.prisma.vehicleReview.findMany({
        where: {
          status: 'PUBLISHED',
          vehicleModel: { status: 'PUBLISHED', slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] } },
        },
        select: { vehicleModelId: true, rating: true, body: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: MAX_REVIEW_ROWS,
      }),
    ]);
    const reviewsByModel = new Map<string, ReviewFacts[]>();
    for (const review of reviews) {
      const list = reviewsByModel.get(review.vehicleModelId) ?? [];
      list.push({ rating: review.rating, body: review.body, createdAt: review.createdAt });
      reviewsByModel.set(review.vehicleModelId, list);
    }
    const revisionKeys = pages
      .filter((page): page is typeof page & { publishedVersion: number } => page.publishedVersion !== null)
      .map((page) => ({ pageId: page.id, version: page.publishedVersion }));
    const revisionRows =
      revisionKeys.length === 0
        ? []
        : await this.prisma.cmsRevision.findMany({
            where: { OR: revisionKeys },
            select: { pageId: true, version: true, title: true, blocks: true },
          });
    const revisionMap = new Map(revisionRows.map((rev) => [`${rev.pageId}:${rev.version}`, rev]));
    const drafts: DocDraft[] = [];
    for (const page of pages) {
      if (page.publishedVersion === null) continue;
      const revision = revisionMap.get(`${page.id}:${page.publishedVersion}`);
      if (!revision) continue;
      drafts.push({
        sourceType: 'cms',
        sourceKey: page.slug,
        title: revision.title,
        href: `${CMS_HREF_PREFIX}${page.slug}`,
        paragraphs: cmsBlockParagraphs(revision.blocks as unknown as CmsBlock[]),
      });
    }
    for (const vehicle of vehicles) {
      drafts.push({
        sourceType: 'vehicle',
        sourceKey: vehicle.slug,
        title: vehicle.name,
        href: `/vehicles/${vehicle.slug}`,
        paragraphs: [vehicleFactSheet(vehicle)],
      });
      const modelReviews = reviewsByModel.get(vehicle.id);
      if (modelReviews && modelReviews.length > 0) {
        const paragraphs = reviewDigestParagraphs(vehicle.name, modelReviews);
        if (paragraphs.length > 0) {
          drafts.push({
            sourceType: 'review',
            sourceKey: vehicle.slug,
            title: reviewDigestTitle(vehicle.name),
            href: `/vehicles/${vehicle.slug}#reviews`,
            paragraphs,
          });
        }
      }
    }
    drafts.push({
      sourceType: 'builtin',
      sourceKey: BUILTIN_SUPPORT_KEY,
      title: 'Thông tin hỗ trợ & bảo hành',
      href: null,
      paragraphs: [builtinSupportFacts()],
    });
    return drafts;
  }

  /** Idempotent upsert: identical content only refreshes syncedAt, so live
   * CMS publishing costs one cheap read for unchanged pages. */
  private async upsertDoc(draft: DocDraft): Promise<void> {
    const chunks = paragraphsToChunks(draft.paragraphs);
    if (chunks.length === 0) {
      await this.prisma.ragDocument.deleteMany({
        where: { sourceType: draft.sourceType, sourceKey: draft.sourceKey },
      });
      this.invalidate();
      return;
    }
    const hash = contentHash(chunks.join('\u0000'));
    const existing = await this.prisma.ragDocument.findUnique({
      where: { sourceType_sourceKey: { sourceType: draft.sourceType, sourceKey: draft.sourceKey } },
      select: { id: true, contentHash: true, title: true, href: true },
    });
    if (existing?.contentHash === hash) {
      // Unchanged body still refreshes the citation label: title/href live on
      // the document row, and cached chunks carry that title, so a rename must
      // also drop the chunk cache or every chip keeps the old page title.
      const renamed = existing.title !== draft.title || existing.href !== draft.href;
      await this.prisma.ragDocument.update({
        where: { id: existing.id },
        data: { syncedAt: new Date(), title: draft.title, href: draft.href },
      });
      if (renamed) this.invalidate();
      return;
    }
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const document = await tx.ragDocument.upsert({
        where: { sourceType_sourceKey: { sourceType: draft.sourceType, sourceKey: draft.sourceKey } },
        create: { sourceType: draft.sourceType, sourceKey: draft.sourceKey, title: draft.title, href: draft.href, contentHash: hash },
        update: { title: draft.title, href: draft.href, contentHash: hash, syncedAt: new Date() },
      });
      await tx.ragChunk.deleteMany({ where: { documentId: document.id } });
      await tx.ragChunk.createMany({
        data: chunks.map((content, ordinal) => ({
          documentId: document.id,
          ordinal,
          content,
          contentHash: contentHash(content),
          embedding: embedText(content) as unknown as Prisma.InputJsonValue,
        })),
      });
    });
    this.invalidate();
  }

  private invalidate(): void {
    // The generation bump lets a cache load that raced a write discard its
    // stale rows and re-read instead of installing outdated chunks.
    this.generation += 1;
    this.cache = null;
    this.cacheLoad = null;
  }

  private async loadCache(): Promise<RankableChunk[]> {
    if (this.cache) return this.cache;
    // Single-flight: a burst of chat messages after an invalidation shares one
    // chunk read instead of each paying a full table scan.
    if (!this.cacheLoad) {
      this.cacheLoad = this.readCache().finally(() => {
        this.cacheLoad = null;
      });
    }
    return this.cacheLoad;
  }

  private async readCache(attempt = 0): Promise<RankableChunk[]> {
    const generationAtRead = this.generation;
    const rows = await this.prisma.ragChunk.findMany({
      orderBy: [{ documentId: 'asc' }, { ordinal: 'asc' }],
      take: MAX_INDEXED_CHUNKS,
      select: {
        documentId: true,
        ordinal: true,
        content: true,
        embedding: true,
        document: { select: { sourceType: true, sourceKey: true, title: true, href: true } },
      },
    });
    if (generationAtRead !== this.generation && attempt < 3) {
      // A writer landed mid-read; re-read rather than install a stale cache.
      return this.readCache(attempt + 1);
    }
    let malformedEmbeddings = 0;
    this.cache = rows.map((row) => {
      const raw = row.embedding;
      const valid =
        Array.isArray(raw) &&
        raw.length === RAG_EMBEDDING_DIMS &&
        raw.every((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry));
      if (!valid) malformedEmbeddings += 1;
      return {
        documentId: row.documentId,
        ordinal: row.ordinal,
        content: row.content,
        embedding: valid ? (raw as number[]) : [],
        sourceType: row.document.sourceType,
        sourceKey: row.document.sourceKey,
        title: row.document.title,
        href: row.document.href,
      };
    });
    if (malformedEmbeddings > 0) {
      this.logger.warn(`Ignored ${malformedEmbeddings} malformed RAG chunk embedding(s) while warming cache`);
    }
    this.df = buildDf(this.cache);
    return this.cache;
  }
}
