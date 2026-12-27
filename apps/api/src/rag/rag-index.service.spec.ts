import type { CatalogVehicle } from '../chat/chat-nlu';
import { CmsEventsService } from '../cms/cms-events.controller';
import type { PrismaService } from '../prisma/prisma.service';
import { builtinSupportFacts, contentHash, paragraphsToChunks, vehicleFactSheet } from './rag-chunker';
import { RAG_EMBEDDING_DIMS } from './rag.constants';
import { embedText } from './rag-embedding';
import { RagIndexService } from './rag-index.service';

const vf7: CatalogVehicle = {
  id: 'model-vf7',
  name: 'LV-Sport GT',
  slug: 'lv-sport-gt',
  category: 'C-SUV',
  seats: 5,
  powertrain: 'ELECTRIC',
  brand: { name: 'Lạc Việt EV' },
  trims: [{ name: 'Eco', basePriceVnd: 850_000_000n, rangeKm: 431 }],
};

interface StoredDoc {
  id: string;
  sourceType: string;
  sourceKey: string;
  title: string;
  href: string | null;
  contentHash: string;
}

/**
 * Programmable Prisma double: documents and chunks created inside the mocked
 * transaction are stored so loadCache can serve them back, mirroring the
 * real cascade between RagDocument and RagChunk. `raw` exposes the delegates
 * so assertions never need casts.
 */
function makePrisma(options: {
  cmsPages?: Array<{ id: string; slug: string; publishedVersion: number | null }>;
  revisions?: Map<string, { title: string; blocks: unknown } | undefined>;
  vehicles?: CatalogVehicle[];
  reviews?: Array<{ vehicleModelId: string; rating: number; body: string; createdAt?: Date }>;
  existingDocs?: Map<string, StoredDoc>;
  failVehicles?: boolean;
}) {
  const storedDocs = new Map<string, StoredDoc>(options.existingDocs ?? new Map());
  const docsById = new Map<string, StoredDoc>();
  for (const doc of storedDocs.values()) docsById.set(doc.id, doc);
  const storedChunks: Array<{ documentId: string; ordinal: number; content: string; contentHash: string; embedding: number[] }> = [];
  const raw = {
    cmsPage: {
      findUnique: jest.fn(async (): Promise<unknown> => null),
      findMany: jest.fn(async () => options.cmsPages ?? []),
    },
    cmsRevision: {
      findUnique: jest.fn(async ({ where }: { where: { pageId_version: { pageId: string; version: number } } }) =>
        options.revisions?.get(`${where.pageId_version.pageId}:${where.pageId_version.version}`),
      ),
      findMany: jest.fn(async ({ where }: { where: { OR: Array<{ pageId: string; version: number }> } }) =>
        where.OR.flatMap(({ pageId, version }) => {
          const rev = options.revisions?.get(`${pageId}:${version}`);
          return rev ? [{ pageId, version, ...rev }] : [];
        }),
      ),
    },
    vehicleModel: {
      findMany: jest.fn(async () => {
        if (options.failVehicles) throw new Error('catalog down');
        return options.vehicles ?? [];
      }),
    },
    vehicleReview: {
      findMany: jest.fn(async () => options.reviews ?? []),
    },
    ragDocument: {
      findUnique: jest.fn(async ({ where }: { where: { sourceType_sourceKey: { sourceType: string; sourceKey: string } } }) =>
        storedDocs.get(`${where.sourceType_sourceKey.sourceType}:${where.sourceType_sourceKey.sourceKey}`) ?? null,
      ),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data?: Record<string, unknown> }) => ({ id: where.id, ...data })),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      groupBy: jest.fn(async () => [{ sourceType: 'cms', _count: { _all: 3 } }]),
      findFirst: jest.fn(async () => ({ syncedAt: new Date('2026-11-30T00:00:00Z') })),
    },
    ragChunk: {
      count: jest.fn(async () => storedChunks.length),
      findMany: jest.fn(async () =>
        storedChunks.map((chunk) => ({
          ...chunk,
          document: docsById.get(chunk.documentId) ?? { sourceType: 'builtin', sourceKey: 'unknown', title: 'unknown', href: null },
        })),
      ),
    },
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) =>
      fn({
        ragDocument: {
          upsert: jest.fn(async ({
            where,
            create,
          }: {
            where: { sourceType_sourceKey: { sourceType: string; sourceKey: string } };
            create: Omit<StoredDoc, 'id'>;
          }) => {
            const key = `${where.sourceType_sourceKey.sourceType}:${where.sourceType_sourceKey.sourceKey}`;
            const id = storedDocs.get(key)?.id ?? `doc-${storedDocs.size + 1}`;
            const doc = { ...create, id };
            storedDocs.set(key, doc);
            docsById.set(doc.id, doc);
            return doc;
          }),
        },
        ragChunk: {
          deleteMany: jest.fn(async ({ where }: { where: { documentId: string } }) => {
            for (let index = storedChunks.length - 1; index >= 0; index -= 1) {
              if (storedChunks[index].documentId === where.documentId) storedChunks.splice(index, 1);
            }
            return { count: 0 };
          }),
          createMany: jest.fn(async ({ data }: { data: typeof storedChunks }) => {
            storedChunks.push(...data);
            return { count: data.length };
          }),
        },
      }),
    ),
  };
  return { raw, storedChunks, storedDocs };
}

function makeService(options: Parameters<typeof makePrisma>[0] = {}) {
  const events = new CmsEventsService();
  const { raw, storedChunks, storedDocs } = makePrisma(options);
  const service = new RagIndexService(raw as unknown as PrismaService, events);
  service.onModuleInit();
  return { service, events, raw, storedChunks, storedDocs };
}

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('RagIndexService', () => {
  it('cold-start retrieve syncs sources, embeds chunks and ranks a matching query', async () => {
    const { service, raw, storedChunks } = makeService({ vehicles: [vf7] });

    const ranked = await service.retrieve('LV-Sport GT giá bao nhiêu');

    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].chunk.sourceKey).toBe('lv-sport-gt');
    // Fixture/legacy slugs are never indexed as citable vehicle knowledge.
    expect(raw.vehicleModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ slug: { notIn: expect.arrayContaining(['lv-sedan-s8']) } }),
      }),
    );
    // Vehicle fact sheet + builtin support facts are both indexed.
    expect(raw.$transaction).toHaveBeenCalled();
    expect(storedChunks.length).toBeGreaterThanOrEqual(2);
    expect(storedChunks[0].embedding).toHaveLength(RAG_EMBEDDING_DIMS);
    // Deterministic offline embedding: recomputing matches the stored vector.
    expect(storedChunks[0].embedding).toEqual(embedText(storedChunks[0].content));
  });

  it('honors an already-aborted signal without reading any sources', async () => {
    const { service, raw } = makeService({ vehicles: [vf7] });
    const controller = new AbortController();
    controller.abort();

    await expect(service.retrieve('LV-Sport GT', 4, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(raw.cmsPage.findMany).not.toHaveBeenCalled();
    expect(raw.vehicleModel.findMany).not.toHaveBeenCalled();
  });

  it('lets one caller abort its wait without cancelling the shared reindex', async () => {
    const { service, raw } = makeService({ vehicles: [vf7] });
    const controller = new AbortController();
    const original = raw.$transaction.getMockImplementation()!;
    let markWriteStarted!: () => void;
    let releaseWrite!: () => void;
    const writeStarted = new Promise<void>((resolve) => { markWriteStarted = resolve; });
    const writeBlocked = new Promise<void>((resolve) => { releaseWrite = resolve; });
    raw.$transaction.mockImplementationOnce(async (...args: Parameters<typeof raw.$transaction>) => {
      markWriteStarted();
      await writeBlocked;
      return original(...args);
    });

    const abortedCaller = service.retrieve('LV-Sport GT', 4, controller.signal);
    await writeStarted;
    const concurrentCaller = service.retrieve('LV-Sport GT', 4);
    controller.abort();

    await expect(abortedCaller).rejects.toMatchObject({ name: 'AbortError' });
    releaseWrite();
    await expect(concurrentCaller).resolves.toEqual(expect.any(Array));
    expect(raw.$transaction).toHaveBeenCalledTimes(2);
  });

  it('skips the chunk rewrite when the document hash is unchanged', async () => {
    const vehicleHash = contentHash(paragraphsToChunks([vehicleFactSheet(vf7)]).join('\u0000'));
    const builtinHash = contentHash(paragraphsToChunks([builtinSupportFacts()]).join('\u0000'));
    const existing = new Map<string, StoredDoc>([
      ['vehicle:lv-sport-gt', { id: 'doc-lv-sport-gt', sourceType: 'vehicle', sourceKey: 'lv-sport-gt', title: 'LV-Sport GT', href: '/vehicles/lv-sport-gt', contentHash: vehicleHash }],
      ['builtin:support-facts', { id: 'doc-builtin', sourceType: 'builtin', sourceKey: 'support-facts', title: 'Thông tin hỗ trợ & bảo hành', href: null, contentHash: builtinHash }],
    ]);
    const { service, raw } = makeService({ vehicles: [vf7], existingDocs: existing });

    await service.reindex();

    // Only syncedAt refreshes: no transaction, no chunk rewrite.
    expect(raw.ragDocument.update).toHaveBeenCalledTimes(2);
    expect(raw.$transaction).not.toHaveBeenCalled();
  });

  it('rewrites all chunks in one transaction when the content is new or changed', async () => {
    const { service, raw, storedChunks } = makeService({ vehicles: [vf7] });

    await service.reindex();

    expect(raw.ragDocument.findUnique).toHaveBeenCalled();
    expect(storedChunks.length).toBeGreaterThanOrEqual(2);
  });

  it('indexes a per-model review digest so review psychology is retrievable', async () => {
    const { service, raw, storedDocs, storedChunks } = makeService({
      vehicles: [vf7],
      reviews: [
        {
          vehicleModelId: 'model-vf7',
          rating: 5,
          body: 'Pin đi được hơn 400 km, sạc nhanh ở trạm rất tiện. Gia đình tôi ba người lớn và hai con nhỏ, không gian rộng, cốp để được xe đẩy.',
        },
        {
          vehicleModelId: 'model-vf7',
          rating: 2,
          body: 'Giá hơi cao so với ngân sách, thủ tục giao xe ở đại lý chậm và nhân viên ít cập nhật. Xe vận hành êm nhưng tôi vẫn lo trạm sạc ở tỉnh.',
        },
      ],
    });

    await service.reindex();

    // The digest is a distinct citable source; the vehicle document stays intact.
    const digest = storedDocs.get('review:lv-sport-gt');
    expect(digest).toMatchObject({ title: 'Khách hàng nói gì về LV-Sport GT?', href: '/vehicles/lv-sport-gt#reviews' });
    expect(raw.vehicleReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'PUBLISHED' }) }),
    );
    const digestChunks = storedChunks.filter((chunk) => chunk.documentId === digest?.id);
    const text = digestChunks.map((chunk) => chunk.content).join(' ');
    expect(text).toContain('Khách hàng đã mua LV-Sport GT');
    expect(text).toContain('2 đánh giá');
    expect(text).toContain('Điểm cần cải thiện');
    // No review content leaks into the vehicle fact sheet.
    const vehicleChunks = storedChunks.filter((chunk) => chunk.documentId !== digest?.id);
    expect(vehicleChunks.some((chunk) => chunk.content.includes('Khách hàng đã mua'))).toBe(false);
  });

  it('refreshes the citation title when a source is renamed but its text is unchanged', async () => {
    const vehicleHash = contentHash(paragraphsToChunks([vehicleFactSheet(vf7)]).join('\u0000'));
    const builtinHash = contentHash(paragraphsToChunks([builtinSupportFacts()]).join('\u0000'));
    const existing = new Map<string, StoredDoc>([
      ['vehicle:lv-sport-gt', { id: 'doc-lv-sport-gt', sourceType: 'vehicle', sourceKey: 'lv-sport-gt', title: 'Tên cũ', href: '/vehicles/lv-sport-gt', contentHash: vehicleHash }],
      ['builtin:support-facts', { id: 'doc-builtin', sourceType: 'builtin', sourceKey: 'support-facts', title: 'Thông tin hỗ trợ & bảo hành', href: null, contentHash: builtinHash }],
    ]);
    const { service, raw } = makeService({ vehicles: [vf7], existingDocs: existing });

    await service.reindex();

    // Same body -> no chunk rewrite, but the citation label must not stay stale.
    expect(raw.$transaction).not.toHaveBeenCalled();
    expect(raw.ragDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc-lv-sport-gt' },
      data: expect.objectContaining({ title: 'LV-Sport GT', href: '/vehicles/lv-sport-gt' }),
    });
  });

  it('shares one chunk read across concurrent retrievals', async () => {
    const { service, raw } = makeService({ vehicles: [vf7] });
    await service.reindex();
    raw.ragChunk.findMany.mockClear();

    await Promise.all([service.retrieve('LV-Sport GT giá'), service.retrieve('LV-Sport GT bảo hành'), service.retrieve('LV-Sport GT tầm xa')]);

    expect(raw.ragChunk.findMany).toHaveBeenCalledTimes(1);
  });

  it('drops a published page whose revision row is missing (lifecycle path)', async () => {
    const { service, events, raw } = makeService({
      revisions: new Map(),
    });
    raw.cmsPage.findUnique.mockResolvedValue({ id: 'page-1', slug: 'chinh-sach', status: 'PUBLISHED', publishedVersion: 2 });

    events.emit({
      action: 'published',
      pageId: 'page-1',
      slug: 'chinh-sach',
      status: 'PUBLISHED',
      publishedVersion: 2,
      publishedAt: new Date(),
    });
    await flushAsync();

    expect(raw.ragDocument.deleteMany).toHaveBeenCalledWith({
      where: { sourceType: 'cms', sourceKey: 'chinh-sach' },
    });
  });

  it('deletes the document when a CMS page yields no indexable text', async () => {
    const { service, raw } = makeService({
      cmsPages: [{ id: 'page-2', slug: 'empty-page', publishedVersion: 1 }],
      revisions: new Map([['page-2:1', { title: 'Empty', blocks: [{ type: 'image', url: '/x.webp', alt: '' }] }]]),
    });

    await service.reindex();

    expect(raw.ragDocument.deleteMany).toHaveBeenCalledWith({
      where: { sourceType: 'cms', sourceKey: 'empty-page' },
    });
  });

  it('removes the indexed doc immediately on an unpublished lifecycle event', async () => {
    const { service, events, raw } = makeService({ vehicles: [] });

    events.emit({
      action: 'unpublished',
      pageId: 'p1',
      slug: 'old-page',
      status: 'DRAFT',
      publishedVersion: 1,
      publishedAt: new Date(),
    });
    await flushAsync();

    expect(raw.ragDocument.deleteMany).toHaveBeenCalledWith({
      where: { sourceType: 'cms', sourceKey: 'old-page' },
    });
  });

  it('never rejects retrieval when a full sync fails', async () => {
    const { service } = makeService({ failVehicles: true });

    await expect(service.retrieve('LV-Sport GT bảo hành')).resolves.toEqual([]);
    // The backoff keeps retrying on later reads; it still never throws.
    await expect(service.retrieve('LV-Sport GT bảo hành')).resolves.toEqual([]);
  });

  it('reports document counts, chunk total and the cache capacity', async () => {
    const { service } = makeService({ vehicles: [vf7] });

    const status = await service.status();

    expect(status).toMatchObject({
      documents: [{ sourceType: 'cms', count: 3 }],
      chunks: 0,
      chunkCap: 5_000,
      lastSyncedAt: new Date('2026-11-30T00:00:00Z'),
    });
  });

  it('batches CMS revision reads in loadDrafts and drops malformed stored embeddings on cache load', async () => {
    const { service, raw, storedChunks } = makeService({
      cmsPages: [
        { id: 'p1', slug: 'page-1', publishedVersion: 1 },
        { id: 'p2', slug: 'page-2', publishedVersion: 2 },
      ],
      revisions: new Map([
        ['p1:1', { title: 'Trang 1', blocks: [{ type: 'rich_text', markdown: 'Nội dung bảo hành pin' }] }],
        ['p2:2', { title: 'Trang 2', blocks: [{ type: 'rich_text', markdown: 'Nội dung trạm sạc nhanh' }] }],
      ]),
      vehicles: [],
    });

    await service.reindex();
    expect(raw.cmsRevision.findMany).toHaveBeenCalledTimes(1);
    expect(raw.cmsRevision.findUnique).not.toHaveBeenCalled();

    // Inject a malformed vector and force cache reload.
    storedChunks[0].embedding = [1, 2, 3];
    raw.cmsPage.findMany.mockClear();
    const warnSpy = jest.spyOn((service as unknown as { logger: { warn: (msg: string) => void } }).logger, 'warn').mockImplementation(() => undefined);
    await service.reindex();
    await service.retrieve('bảo hành pin');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('malformed RAG chunk embedding'));
    warnSpy.mockRestore();
  });
});
