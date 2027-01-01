import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { FeatureFlagService } from './feature-flag.service';
import type { RagIndexService } from './rag-index.service';
import type { RagLlmClient } from './rag-llm.client';
import {
  AssistantService,
  ASSISTANT_HISTORY_EXPORT_LIMIT,
  ASSISTANT_HISTORY_MAX_LIMIT,
  ASSISTANT_HISTORY_MAX_PAGE,
  ASSISTANT_HISTORY_QUERY_MAX_LENGTH,
  hasAssistantHistoryQuery,
  parseAssistantHistoryFilter,
  parseAssistantHistoryQuery,
} from './assistant.service';
import { ASSISTANT_HISTORY_TAKE, ASSISTANT_SNAPSHOT_DAYS } from './rag.constants';

function snapshotResult() {
  return {
    orderCount: 2,
    grossValueVnd: '2000000000',
    depositValueVnd: '200000000',
  };
}

function makePrisma() {
  const tx = {
    assistantConsult: {
      create: jest.fn().mockResolvedValue({ id: 'consult-1', createdAt: new Date() }),
    },
  };
  const prisma = {
    order: {
      groupBy: jest.fn().mockImplementation((args: { by?: string[]; where?: { createdAt?: { gte?: Date } } }) => {
        if (args?.by?.includes('dealerId')) return Promise.resolve([]);
        const gte = args?.where?.createdAt?.gte;
        const ageMs = gte ? Date.now() - gte.getTime() : 0;
        if (ageMs < 10 * 24 * 60 * 60 * 1000) {
          return Promise.resolve([
            {
              status: 'DEPOSIT_PAID',
              _count: { _all: 1 },
              _sum: { amountVnd: 500_000_000n, depositVnd: 50_000_000n },
            },
          ]);
        }
        return Promise.resolve([
          {
            status: 'PENDING_DEPOSIT',
            _count: { _all: 2 },
            _sum: { amountVnd: 2_000_000_000n, depositVnd: 200_000_000n },
          },
        ]);
      }),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 2_000_000_000n, depositVnd: 200_000_000n } }),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    payment: {
      groupBy: jest.fn().mockResolvedValue([
        { status: 'SUCCEEDED', _count: { _all: 2 }, _sum: { amountVnd: 200_000_000n } },
      ]),
    },
    quote: {
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { totalVnd: 0n } }),
    },
    couponRedemption: {
      aggregate: jest.fn().mockResolvedValue({ _count: { _all: 0 }, _sum: { discountVnd: 0n } }),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    // Per-model demand is a raw SQL aggregate; the default returns no rows.
    $queryRaw: jest.fn().mockResolvedValue([]),
    vehicleUnit: {
      groupBy: jest.fn((args: { by?: string[] }) =>
        Promise.resolve(
          args?.by?.includes('modelId')
            ? []
            : [{ status: 'IN_STOCK', _count: { _all: 5 } }],
        ),
      ),
    },
    vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    refund: {
      count: jest.fn().mockResolvedValue(1),
      groupBy: jest.fn().mockResolvedValue([
        { status: 'REQUESTED', _count: { _all: 1 }, _sum: { amountVnd: 50_000_000n } },
      ]),
    },
    coupon: { count: jest.fn().mockResolvedValue(2), findMany: jest.fn().mockResolvedValue([]) },
    promotion: { count: jest.fn().mockResolvedValue(3) },
    dealer: { findMany: jest.fn().mockResolvedValue([]) },
    marketingCampaign: { count: jest.fn().mockResolvedValue(1) },
    marketingEvent: {
      // No findMany on purpose: the snapshot must aggregate server-side, so a
      // row-scanning implementation has nothing to call here.
      groupBy: jest.fn().mockResolvedValue([]),
    },
    testDrive: { count: jest.fn().mockResolvedValue(4) },
    chatMessage: {
      count: jest.fn().mockResolvedValue(30),
      findMany: jest.fn().mockResolvedValue([]),
    },
    assistantConsult: {
      // findMany serves history() only; the snapshot must use groupBy.
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    auditLog: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  };
  return { prisma: prisma as unknown as PrismaService, tx };
}

function makeService(options: { flagEnabled: boolean; llm: 'ok' | 'fail' }) {
  const { prisma, tx } = makePrisma();
  const audit = { record: jest.fn() } as unknown as AuditService;
  const flags = { isEnabled: jest.fn().mockResolvedValue(options.flagEnabled) } as unknown as FeatureFlagService;
  const index = {
    retrieve: jest.fn().mockResolvedValue([
      {
        chunk: {
          documentId: 'doc-1',
          ordinal: 0,
          content: 'Pin bảo hành 10 năm.',
          embedding: [],
          sourceType: 'cms',
          sourceKey: 'chinh-sach-bao-hanh',
          title: 'Chính sách bảo hành',
          href: '/cms/chinh-sach-bao-hanh',
        },
        score: 0.5,
        semantic: 0.4,
        lexical: 0.6,
      },
    ]),
  } as unknown as RagIndexService;
  const llm = {
    complete:
      options.llm === 'ok'
        ? jest.fn().mockResolvedValue('Nhận định: nên kiểm tra hoàn cọc. [1]')
        : jest.fn().mockRejectedValue(new Error('provider down')),
  } as unknown as RagLlmClient;
  return { service: new AssistantService(prisma, audit, flags, index, llm), prisma, tx, audit, flags, llm, index };
}

function adminOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-admin-123456',
    status: 'CANCELLED',
    createdAt: new Date('2025-05-01T09:00:00Z'),
    amountVnd: 600_000_000n,
    discountVnd: 25_000_000n,
    depositVnd: 57_500_000n,
    tradeInCreditVnd: 40_000_000n,
    tradeInRequestId: 'trade-admin-1',
    campaignCode: 'CAMP-ADMIN',
    referralCode: 'LV-REFADMIN',
    commissionRateBps: 250,
    commissionVnd: 2_500_000n,
    dealer: { name: 'Lạc Việt Thủ Đức', province: 'TP.HCM', city: 'TP.HCM' },
    quote: {
      totalVnd: 640_000_000n,
      config: { trimId: 'trim-admin-1', colorId: 'color-admin-1' },
      snapshot: {
        configuration: {
          modelName: 'LV-7 MPV',
          modelSlug: 'lv-7-mpv',
          trimName: 'Luxury',
          colorName: 'Trắng Ngọc',
        },
      },
    },
    payments: [
      {
        provider: 'mock',
        amountVnd: 57_500_000n,
        status: 'FAILED',
        createdAt: new Date('2025-05-01T09:05:00Z'),
        providerRef: 'mock_admin_secret_ref',
        events: [
          {
            type: 'payment.failed',
            createdAt: new Date('2025-05-01T09:06:00Z'),
            raw: { secret: 'admin-raw-secret' },
          },
        ],
      },
    ],
    refunds: [
      {
        status: 'REQUESTED',
        amountVnd: 57_500_000n,
        reason: 'Khách hủy vì giao xe trễ',
        createdAt: new Date('2025-05-02T01:00:00Z'),
      },
    ],
    reservation: {
      status: 'RELEASED',
      expiresAt: new Date('2025-05-04T00:00:00Z'),
      createdAt: new Date('2025-05-01T09:01:00Z'),
      vehicleUnit: {
        vin: 'VINADMIN000001',
        status: 'IN_STOCK',
        model: { name: 'LV-7 MPV' },
        trim: { name: 'Luxury' },
      },
    },
    couponRedemption: {
      discountVnd: 25_000_000n,
      createdAt: new Date('2025-05-01T09:00:00Z'),
      coupon: { code: 'ADMIN25', name: 'Giảm 25 triệu' },
    },
    referral: {
      code: 'LV-REFADMIN',
      status: 'QUALIFIED',
      rewardType: 'CREDIT',
      rewardVnd: 500_000n,
      createdAt: new Date('2025-05-01T09:00:00Z'),
    },
    tradeInRequest: {
      brand: 'VinFast',
      model: 'VFe34',
      year: 2021,
      mileageKm: 20_000,
      status: 'ACCEPTED',
      offerVnd: 40_000_000n,
      createdAt: new Date('2025-04-30T08:00:00Z'),
    },
    // Extra columns that must never leak through the admin consult.
    userId: 'user-admin',
    idempotencyKey: 'admin-secret-idem',
    user: { email: 'admin-secret@example.com', passwordHash: 'admin-hash-secret', tokenVersion: 3 },
    ...overrides,
  };
}

describe('AssistantService', () => {
  it('refuses to consult while the feature flag is off', async () => {
    const { service, llm } = makeService({ flagEnabled: false, llm: 'ok' });
    await expect(service.consult('admin-1', 'Nên đẩy khuyến mãi nào?')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect((llm as unknown as { complete: jest.Mock }).complete).not.toHaveBeenCalled();
  });

  it('rejects a blank question', async () => {
    const { service } = makeService({ flagEnabled: true, llm: 'ok' });
    await expect(service.consult('admin-1', '   ')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('answers via the LLM, persists the consult and audits it', async () => {
    const { service, tx, audit } = makeService({ flagEnabled: true, llm: 'ok' });
    const result = await service.consult('admin-1', 'Nên đẩy khuyến mãi nào?  ');

    expect(result.mode).toBe('llm');
    expect(result.answer).toContain('[1]');
    expect(result.citations).toEqual([
      expect.objectContaining({ sourceKey: 'chinh-sach-bao-hanh', href: '/cms/chinh-sach-bao-hanh' }),
    ]);
    expect(result.snapshot).toMatchObject(snapshotResult());
    expect(tx.assistantConsult.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'admin-1', mode: 'llm' }) }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: 'ASSISTANT_CONSULT', actorId: 'admin-1' }),
    );
  });

  it('falls back to the deterministic snapshot summary when the LLM is down', async () => {
    const { service, tx } = makeService({ flagEnabled: true, llm: 'fail' });
    const result = await service.consult('admin-1', 'Tồn kho thế nào?');

    expect(result.mode).toBe('extractive');
    expect(result.answer).toContain('Nhận định 30 ngày');
    expect(result.answer).toContain('2 đơn');
    expect(tx.assistantConsult.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mode: 'extractive' }) }),
    );
  });

  it('fails closed when the feature flag cannot be read', async () => {
    const { service, flags, llm } = makeService({ flagEnabled: true, llm: 'ok' });
    (flags as unknown as { isEnabled: jest.Mock }).isEnabled.mockRejectedValue(new Error('flag db down'));

    await expect(service.consult('admin-1', 'Tồn kho thế nào?')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect((llm as unknown as { complete: jest.Mock }).complete).not.toHaveBeenCalled();
  });

  it('answers from the snapshot when retrieval fails instead of 500ing', async () => {
    const { service, index } = makeService({ flagEnabled: true, llm: 'fail' });
    (index as unknown as { retrieve: jest.Mock }).retrieve.mockRejectedValue(new Error('index down'));

    const result = await service.consult('admin-1', 'Tồn kho thế nào?');

    expect(result.mode).toBe('extractive');
    expect(result.citations).toEqual([]);
    expect(result.answer).toContain('Nhận định 30 ngày');
  });

  it('bounds the history read with a take and a deterministic newest-first ordering', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });

    await service.history();

    expect(prisma.assistantConsult.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ASSISTANT_HISTORY_TAKE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    );
  });

  it('pages and filters admin consult history server-side with total meta and no account PII', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      assistantConsult: { count: jest.Mock; findMany: jest.Mock };
    };
    db.assistantConsult.count.mockResolvedValue(23);
    db.assistantConsult.findMany.mockResolvedValue([{ id: 'consult-1' }]);

    const page = await service.historyPage({ q: 'tồn kho', mode: 'llm', page: 3, limit: 10 });

    expect(db.assistantConsult.count).toHaveBeenCalledWith({
      where: {
        mode: 'llm',
        OR: [
          { question: { contains: 'tồn kho', mode: 'insensitive' } },
          { answer: { contains: 'tồn kho', mode: 'insensitive' } },
        ],
      },
    });
    const findArgs = db.assistantConsult.findMany.mock.calls[0][0] as {
      skip: number;
      take: number;
      orderBy: unknown;
      select: unknown;
      where: unknown;
    };
    expect(findArgs).toMatchObject({
      skip: 20,
      take: 10,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      where: {
        mode: 'llm',
        OR: [
          { question: { contains: 'tồn kho', mode: 'insensitive' } },
          { answer: { contains: 'tồn kho', mode: 'insensitive' } },
        ],
      },
    });
    expect(JSON.stringify(findArgs.select)).not.toMatch(/email|password|tokenVersion|phone/);
    expect(page).toEqual({
      items: [{ id: 'consult-1' }],
      total: 23,
      page: 3,
      limit: 10,
      totalPages: 3,
      hasMore: false,
    });
  });

  it('computes hasMore and keeps an empty page honest when total is zero', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      assistantConsult: { count: jest.Mock; findMany: jest.Mock };
    };
    db.assistantConsult.count.mockResolvedValueOnce(0).mockResolvedValueOnce(11);

    const empty = await service.historyPage({ page: 1, limit: 10 });
    expect(empty).toEqual({ items: [], total: 0, page: 1, limit: 10, totalPages: 1, hasMore: false });
    expect(db.assistantConsult.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: {}, skip: 0, take: 10 }),
    );

    const first = await service.historyPage({ page: 1, limit: 10 });
    expect(first).toMatchObject({ total: 11, page: 1, limit: 10, totalPages: 2, hasMore: true });
  });

  it('exports a bounded formula-safe CSV without email or secret columns', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      assistantConsult: { findMany: jest.Mock };
    };
    db.assistantConsult.findMany.mockResolvedValue([
      {
        id: 'consult-1',
        mode: 'llm',
        question: '=SUM(A1) câu hỏi, "trích"',
        answer: '+CMD|line\nnext',
        citations: [{ title: 'Nguồn', href: '/cms/a' }],
        createdAt: new Date('2026-01-02T03:04:05.000Z'),
        user: { name: '@quản trị' },
      },
    ]);

    const csv = await service.exportHistoryCsv({ q: 'hoàn cọc', mode: 'extractive' });

    const findArgs = db.assistantConsult.findMany.mock.calls[0][0] as {
      where: unknown;
      take: number;
      select: unknown;
    };
    expect(findArgs).toMatchObject({
      where: {
        mode: 'extractive',
        OR: [
          { question: { contains: 'hoàn cọc', mode: 'insensitive' } },
          { answer: { contains: 'hoàn cọc', mode: 'insensitive' } },
        ],
      },
      take: ASSISTANT_HISTORY_EXPORT_LIMIT,
    });
    expect(JSON.stringify(findArgs.select)).not.toMatch(/email|password|tokenVersion|phone/);
    expect(csv).toContain('created_at,id,mode,user_name,question,answer,citations');
    expect(csv).toContain("\"'=SUM(A1) câu hỏi, \"\"trích\"\"\"");
    expect(csv).toContain("\"'+CMD|line\nnext\"");
    expect(csv).toContain(",llm,'@quản trị,");
    expect(csv).toContain('2026-01-02T03:04:05.000Z');
    expect(csv).not.toContain('email');
  });

  describe('history query validation', () => {
    it('normalizes q/mode and bounds page/limit', () => {
      expect(
        parseAssistantHistoryQuery({ q: '  Tồn   kho  ', mode: 'extractive', page: '2', limit: '5' }),
      ).toEqual({ q: 'Tồn kho', mode: 'extractive', page: 2, limit: 5 });
      expect(parseAssistantHistoryQuery({})).toEqual({ page: 1, limit: 10 });
      expect(parseAssistantHistoryQuery({ q: '   ', mode: '' })).toEqual({ page: 1, limit: 10 });
      expect(hasAssistantHistoryQuery({ page: '1' })).toBe(true);
      expect(hasAssistantHistoryQuery({ q: 'x' })).toBe(true);
      expect(hasAssistantHistoryQuery({ unrelated: 'x' })).toBe(false);
      expect(hasAssistantHistoryQuery(undefined)).toBe(false);
    });

    it('keeps export filters q/mode only and ignores page params', () => {
      expect(parseAssistantHistoryFilter({ q: 'hoàn cọc', page: 'not-a-number' })).toEqual({ q: 'hoàn cọc' });
    });

    it.each([
      [{ q: 'a'.repeat(ASSISTANT_HISTORY_QUERY_MAX_LENGTH + 1) }],
      [{ q: ['a', 'b'] }],
      [{ mode: 'model' }],
      [{ mode: 'LLM' }],
      [{ mode: ['llm'] }],
      [{ page: '0' }],
      [{ page: '-1' }],
      [{ page: '1.5' }],
      [{ page: 'abc' }],
      [{ page: String(ASSISTANT_HISTORY_MAX_PAGE + 1) }],
      [{ limit: '0' }],
      [{ limit: String(ASSISTANT_HISTORY_MAX_LIMIT + 1) }],
      [{ limit: ['10'] }],
    ])('rejects invalid query %j with BadRequestException', (raw) => {
      expect(() => parseAssistantHistoryQuery(raw)).toThrow(BadRequestException);
    });
  });

  it('bounds the chat message read to the newest rows in descending order', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });

    await service.buildSnapshot();

    expect((prisma as unknown as { chatMessage: { findMany: jest.Mock } }).chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' }, take: 200 }),
    );
  });

  it('resolves the snapshot with the empty fallback when one branch rejects, logging the failure', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    (prisma as unknown as { refund: { count: jest.Mock } }).refund.count.mockRejectedValue(new Error('refund table down'));
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.refundsRequested).toBe(0);
    expect(snapshot.orderCount).toBe(2);
    expect(snapshot.grossValueVnd).toBe('2000000000');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('refundsRequested'), expect.anything());
  });

  it('still completes and persists a consult when one snapshot branch rejects', async () => {
    const { service, prisma, tx } = makeService({ flagEnabled: true, llm: 'ok' });
    (prisma as unknown as { order: { groupBy: jest.Mock } }).order.groupBy.mockRejectedValue(new Error('order table down'));
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const result = await service.consult('admin-1', 'Tồn kho thế nào?');

    expect(result.snapshot.orderCount).toBe(0);
    expect(result.snapshot.ordersByStatus).toEqual([]);
    expect(result.snapshot.testDriveBookings).toBe(4);
    expect(tx.assistantConsult.create).toHaveBeenCalled();
  });

  it('numbers internal citations by source, not by chunk', async () => {
    const { service, index } = makeService({ flagEnabled: true, llm: 'fail' });
    const chunk = (ordinal: number, content: string) => ({
      chunk: {
        documentId: 'doc-1',
        ordinal,
        content,
        embedding: [],
        sourceType: 'cms',
        sourceKey: 'chinh-sach-bao-hanh',
        title: 'Chính sách bảo hành',
        href: '/cms/chinh-sach-bao-hanh',
      },
      score: 0.5,
      semantic: 0.4,
      lexical: 0.6,
    });
    (index as unknown as { retrieve: jest.Mock }).retrieve.mockResolvedValue([
      chunk(0, 'Pin bảo hành 10 năm.'),
      chunk(1, 'Suy giảm pin vượt ngưỡng được thay miễn phí.'),
    ]);

    const result = await service.consult('admin-1', 'Chính sách bảo hành?');

    expect(result.citations).toHaveLength(1);
    expect(String(result.answer).match(/\[\d+\]/g)?.every((label) => label === '[1]')).toBe(true);
  });

  it('aggregates in-window SPEND and CONVERTED sums server-side instead of scanning event rows', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as { marketingEvent: { groupBy: jest.Mock; findMany?: jest.Mock } };
    expect(db.marketingEvent.findMany).toBeUndefined();
    db.marketingEvent.groupBy.mockResolvedValue([
      { type: 'SPEND', _sum: { valueVnd: 100n } },
      { type: 'CONVERTED', _sum: { valueVnd: 250n } },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(db.marketingEvent.groupBy).toHaveBeenCalledWith({
      by: ['type'],
      where: { type: { in: ['SPEND', 'CONVERTED'] }, createdAt: { gte: expect.any(Date) } },
      _sum: { valueVnd: true },
    });
    const since = db.marketingEvent.groupBy.mock.calls[0][0].where.createdAt.gte as Date;
    const windowMs = Date.now() - since.getTime();
    expect(windowMs).toBeGreaterThanOrEqual(ASSISTANT_SNAPSHOT_DAYS * 24 * 60 * 60 * 1000 - 5_000);
    expect(windowMs).toBeLessThan((ASSISTANT_SNAPSHOT_DAYS + 1) * 24 * 60 * 60 * 1000);
    expect(snapshot.marketingSpendVnd).toBe('100');
    expect(snapshot.attributedValueVnd).toBe('250');
    expect(snapshot.marketingRoas).toBe(2.5);
    expect(snapshot.chatMessages).toBe(30);
  });

  it('returns null marketing ROAS when in-window spend is 0 or null', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as { marketingEvent: { groupBy: jest.Mock } };
    db.marketingEvent.groupBy.mockResolvedValue([
      { type: 'SPEND', _sum: { valueVnd: null } },
      { type: 'CONVERTED', _sum: { valueVnd: 250n } },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.marketingSpendVnd).toBe('0');
    expect(snapshot.attributedValueVnd).toBe('250');
    expect(snapshot.marketingRoas).toBeNull();
  });

  it('degrades to zero marketing totals instead of failing the snapshot when the marketing groupBy rejects', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    (prisma as unknown as { marketingEvent: { groupBy: jest.Mock } }).marketingEvent.groupBy.mockRejectedValue(
      new Error('events table down'),
    );
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.marketingSpendVnd).toBe('0');
    expect(snapshot.attributedValueVnd).toBe('0');
    expect(snapshot.marketingRoas).toBeNull();
    expect(snapshot.orderCount).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('marketingByType'), expect.anything());
  });

  it('degrades to zero consult counts instead of failing the snapshot when the consult groupBy rejects', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    (prisma as unknown as { assistantConsult: { groupBy: jest.Mock } }).assistantConsult.groupBy.mockRejectedValue(
      new Error('consult table down'),
    );
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.chatbotUsage.consultsLlm).toBe(0);
    expect(snapshot.chatbotUsage.consultsExtractive).toBe(0);
    expect(snapshot.orderCount).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('consultsByMode'), expect.anything());
  });

  it('splits chatbot usage into rule-based, grounded llm with a citation, grounded extractive without a citation, a user question, and both consult modes counted server-side, excluding out-of-window rows', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const inside = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const outside = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const db = prisma as unknown as {
      chatMessage: { findMany: jest.Mock };
      assistantConsult: { groupBy: jest.Mock; findMany: jest.Mock };
    };
    db.chatMessage.findMany.mockResolvedValue([
      { sessionId: 's1', role: 'USER', metadata: { pageContext: '/xe' }, createdAt: inside },
      { sessionId: 's1', role: 'ASSISTANT', metadata: { intent: 'price' }, createdAt: inside },
      {
        sessionId: 's2',
        role: 'ASSISTANT',
        metadata: { mode: 'rag', ragMode: 'llm', citations: [{ sourceKey: 'bao-hanh' }] },
        createdAt: inside,
      },
      {
        sessionId: 's2',
        role: 'ASSISTANT',
        metadata: { mode: 'rag', ragMode: 'extractive', citations: [] },
        createdAt: inside,
      },
      {
        sessionId: 's3',
        role: 'ASSISTANT',
        metadata: { mode: 'rag', ragMode: 'llm', citations: [{ sourceKey: 'cu' }] },
        createdAt: outside,
      },
      { sessionId: 's3', role: 'USER', metadata: null, createdAt: outside },
    ]);
    // Counts deliberately larger than any small row sample: the snapshot must
    // surface the server-side groupBy counts, not a re-count of scanned rows.
    db.assistantConsult.groupBy.mockResolvedValue([
      { mode: 'llm', _count: { _all: 250 } },
      { mode: 'extractive', _count: { _all: 120 } },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(db.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: { sessionId: true, role: true, metadata: true, createdAt: true } }),
    );
    expect(db.assistantConsult.findMany).not.toHaveBeenCalled();
    expect(db.assistantConsult.groupBy).toHaveBeenCalledWith({
      by: ['mode'],
      where: { createdAt: { gte: expect.any(Date) } },
      _count: { _all: true },
    });
    expect(snapshot.chatMessages).toBe(30);
    expect(snapshot.chatbotUsage).toEqual({
      sessionsTouched: 2,
      userQuestions: 1,
      ruleBasedReplies: 1,
      groundedReplies: 2,
      groundedLlmReplies: 1,
      groundedExtractiveReplies: 1,
      groundedWithCitation: 1,
      consultsLlm: 250,
      consultsExtractive: 120,
      groundedRate: 0.6667,
      citationRate: 0.5,
    });
  });

  it('omits knowledge citations when the LLM answers solely from metrics without [n]', async () => {
    const { service, llm, tx } = makeService({ flagEnabled: true, llm: 'ok' });
    (llm as unknown as { complete: jest.Mock }).complete.mockResolvedValue(
      'Nhận định: chi marketing hiện thấp hơn giá trị quy đổi trong 30 ngày.',
    );

    const result = await service.consult('admin-1', 'Chi marketing thế nào?');

    expect(result.mode).toBe('llm');
    expect(result.citations).toEqual([]);
    expect(tx.assistantConsult.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ citations: undefined }) }),
    );
  });

  it('excludes cancelled orders from the revenue aggregates that feed the advice', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as { order: { aggregate: jest.Mock } };

    await service.buildSnapshot();

    const calls = db.order.aggregate.mock.calls.map((call) => call[0] as { where: Record<string, unknown> });
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.where).toMatchObject({ status: { not: 'CANCELLED' } });
  });

  it('quantifies stock-out demand, open quotes and discounts into ranked opportunities', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      vehicleModel: { findMany: jest.Mock };
      vehicleUnit: { groupBy: jest.Mock };
      quote: { count: jest.Mock; aggregate: jest.Mock };
      $queryRaw: jest.Mock;
      couponRedemption: { aggregate: jest.Mock };
    };
    db.vehicleModel.findMany.mockResolvedValue([
      { id: 'model-5', name: 'LV 5 SUV', slug: 'lv-5-suv', trims: [{ basePriceVnd: 500_000_000n }] },
    ]);
    db.vehicleUnit.groupBy.mockImplementation((args: { by?: string[] }) =>
      Promise.resolve(args?.by?.includes('modelId') ? [] : [{ status: 'IN_STOCK', _count: { _all: 5 } }]),
    );
    db.$queryRaw.mockResolvedValue([{ modelSlug: 'lv-5-suv', modelName: 'LV 5 SUV', orders: 3 }]);
    db.quote.count.mockResolvedValue(2);
    db.quote.aggregate.mockResolvedValue({ _sum: { totalVnd: 400_000_000n } });
    db.couponRedemption.aggregate.mockResolvedValue({ _sum: { discountVnd: 300_000_000n } });

    const snapshot = await service.buildSnapshot();

    const codes = snapshot.revenueOpportunities.map((entry) => entry.code);
    expect(codes).toEqual(['STOCK_OUT_DEMAND', 'ABANDONED_QUOTES', 'DISCOUNT_BURDEN']);
    expect(snapshot.revenueOpportunities.map((entry) => entry.impactVnd)).toEqual([
      '1500000000',
      '100000000',
      '60000000',
    ]);
    expect(snapshot.openQuotes).toEqual({ count: 2, valueVnd: '400000000' });
    expect(snapshot.couponDiscountVnd).toBe('300000000');
    expect(snapshot.revenueOpportunities[0].href).toBe('/admin/inventory');
    expect(db.quote.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: 'ACTIVE',
        orders: { none: { status: { not: 'CANCELLED' } } },
      }),
    });
  });

  it('disables the stock rules when the per-model demand read fails, so no dead stock is invented', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      vehicleModel: { findMany: jest.Mock };
      vehicleUnit: { groupBy: jest.Mock; findMany?: jest.Mock };
      $queryRaw: jest.Mock;
    };
    db.vehicleModel.findMany.mockResolvedValue([
      { id: 'model-7', name: 'LV 7 MPV', slug: 'lv-7-mpv', trims: [{ basePriceVnd: 400_000_000n }] },
    ]);
    db.vehicleUnit.groupBy.mockImplementation((args: { by?: string[] }) =>
      Promise.resolve(args?.by?.includes('modelId') ? [{ modelId: 'model-7', _count: { _all: 1 } }] : []),
    );
    db.$queryRaw.mockRejectedValue(new Error('jsonb path down'));
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.revenueOpportunities).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('modelDemand'), expect.anything());
  });

  it('skips stock rules and revenue-decline advice when the underlying aggregate fails', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      order: { aggregate: jest.Mock };
      $queryRaw: jest.Mock;
    };
    // First aggregate (current gross) fails; second (previous window) succeeds.
    db.order.aggregate.mockReset();
    db.order.aggregate.mockRejectedValueOnce(new Error('order sum unavailable')).mockResolvedValueOnce({
      _sum: { amountVnd: 1_000_000_000n },
    });
    db.$queryRaw.mockResolvedValue([]);
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.revenueOpportunities.some((entry) => entry.code === 'REVENUE_DECLINE')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('orderTotals'), expect.anything());
  });

  it('leads the offline answer with quantified opportunities so advice exists without an LLM key', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'fail' });
    (prisma as unknown as { couponRedemption: { aggregate: jest.Mock } }).couponRedemption.aggregate.mockResolvedValue({
      _sum: { discountVnd: 300_000_000n },
    });

    const result = await service.consult('admin-1', 'Làm sao tăng doanh thu?');

    expect(result.mode).toBe('extractive');
    expect(result.answer.startsWith('Cơ hội tăng doanh thu (30 ngày):')).toBe(true);
    expect(result.answer).toContain('1. Ưu đãi đang ăn vào doanh thu thuần');
    expect(result.snapshot.revenueOpportunities[0]).toMatchObject({
      code: 'DISCOUNT_BURDEN',
      impactVnd: '60000000',
    });
  });

  it('adds status/payment/refund/coupon/dealer/model slices and risk alerts from bounded aggregates', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const db = prisma as unknown as {
      order: { groupBy: jest.Mock; findMany?: jest.Mock };
      payment: { groupBy: jest.Mock };
      refund: { count: jest.Mock; groupBy: jest.Mock };
      couponRedemption: { aggregate: jest.Mock; groupBy: jest.Mock };
      coupon: { findMany: jest.Mock };
      dealer: { findMany: jest.Mock };
      vehicleModel: { findMany: jest.Mock };
      vehicleUnit: { groupBy: jest.Mock; findMany?: jest.Mock };
      $queryRaw: jest.Mock;
    };
    expect(db.order.findMany).toBeUndefined();
    db.order.groupBy.mockImplementation((args: { by?: string[]; where?: { createdAt?: { gte?: Date } } }) => {
      if (args?.by?.includes('dealerId')) {
        return Promise.resolve([
          { dealerId: 'dealer-1', _count: { _all: 3 }, _sum: { amountVnd: 900_000_000n } },
        ]);
      }
      const gte = args?.where?.createdAt?.gte;
      const ageMs = gte ? Date.now() - gte.getTime() : 0;
      if (ageMs < 10 * 24 * 60 * 60 * 1000) {
        return Promise.resolve([
          {
            status: 'PENDING_DEPOSIT',
            _count: { _all: 1 },
            _sum: { amountVnd: 400_000_000n, depositVnd: 40_000_000n },
          },
          {
            status: 'CANCELLED',
            _count: { _all: 1 },
            _sum: { amountVnd: 100_000_000n, depositVnd: 10_000_000n },
          },
        ]);
      }
      return Promise.resolve([
        {
          status: 'PENDING_DEPOSIT',
          _count: { _all: 2 },
          _sum: { amountVnd: 800_000_000n, depositVnd: 80_000_000n },
        },
        {
          status: 'DEPOSIT_PAID',
          _count: { _all: 1 },
          _sum: { amountVnd: 500_000_000n, depositVnd: 50_000_000n },
        },
      ]);
    });
    db.payment.groupBy.mockResolvedValue([
      { status: 'SUCCEEDED', _count: { _all: 2 }, _sum: { amountVnd: 130_000_000n } },
      { status: 'CREATED', _count: { _all: 1 }, _sum: { amountVnd: 40_000_000n } },
    ]);
    db.refund.count.mockResolvedValue(2);
    db.refund.groupBy.mockResolvedValue([
      { status: 'REQUESTED', _count: { _all: 2 }, _sum: { amountVnd: 90_000_000n } },
    ]);
    db.couponRedemption.aggregate.mockResolvedValue({
      _count: { _all: 4 },
      _sum: { discountVnd: 300_000_000n },
    });
    db.couponRedemption.groupBy.mockResolvedValue([
      { couponId: 'coupon-1', _count: { _all: 4 }, _sum: { discountVnd: 300_000_000n } },
    ]);
    db.coupon.findMany.mockResolvedValue([{ id: 'coupon-1', code: 'LV10', name: 'Giảm 10%' }]);
    db.dealer.findMany.mockResolvedValue([{ id: 'dealer-1', name: 'Lạc Việt Quận 1' }]);
    db.vehicleModel.findMany.mockResolvedValue([
      { id: 'model-5', name: 'LV-5 SUV', slug: 'lv-5-suv', trims: [{ basePriceVnd: 500_000_000n }] },
      { id: 'model-7', name: 'LV-7 MPV', slug: 'lv-7-mpv', trims: [{ basePriceVnd: 600_000_000n }] },
    ]);
    db.vehicleUnit.groupBy.mockImplementation((args: { by?: string[] }) =>
      Promise.resolve(
        args?.by?.includes('modelId')
          ? [{ modelId: 'model-5', _count: { _all: 2 } }]
          : [{ status: 'IN_STOCK', _count: { _all: 2 } }],
      ),
    );
    db.$queryRaw.mockResolvedValue([{ modelSlug: 'lv-5-suv', modelName: 'LV-5 SUV', orders: 3 }]);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.ordersByStatus).toEqual([
      { status: 'PENDING_DEPOSIT', count: 2, valueVnd: '800000000', depositVnd: '80000000' },
      { status: 'DEPOSIT_PAID', count: 1, valueVnd: '500000000', depositVnd: '50000000' },
    ]);
    expect(snapshot.ordersLast7Days).toEqual({
      windowDays: 7,
      orderCount: 2,
      grossValueVnd: '400000000',
      depositValueVnd: '40000000',
      byStatus: [
        { status: 'PENDING_DEPOSIT', count: 1, valueVnd: '400000000', depositVnd: '40000000' },
        { status: 'CANCELLED', count: 1, valueVnd: '100000000', depositVnd: '10000000' },
      ],
    });
    expect(snapshot.paymentsByStatus).toEqual([
      { status: 'SUCCEEDED', count: 2, amountVnd: '130000000' },
      { status: 'CREATED', count: 1, amountVnd: '40000000' },
    ]);
    expect(snapshot.refundsByStatus).toEqual([
      { status: 'REQUESTED', count: 2, amountVnd: '90000000' },
    ]);
    expect(snapshot.refundsRequestedVnd).toBe('90000000');
    expect(snapshot.activePromotions).toBe(3);
    expect(snapshot.couponRedemptions).toBe(4);
    expect(snapshot.couponUsage).toEqual([
      { code: 'LV10', name: 'Giảm 10%', redemptions: 4, discountVnd: '300000000' },
    ]);
    expect(snapshot.dealerPerformance).toEqual([
      { dealerName: 'Lạc Việt Quận 1', orderCount: 3, gmvVnd: '900000000' },
    ]);
    expect(snapshot.modelPerformance[0]).toEqual({
      modelName: 'LV-5 SUV',
      slug: 'lv-5-suv',
      orders: 3,
      inStock: 2,
    });
    expect(snapshot.riskAlerts.map((alert) => alert.code)).toEqual(
      expect.arrayContaining(['REFUND_QUEUE', 'PENDING_DEPOSIT', 'PAYMENT_PENDING']),
    );
    expect(snapshot.riskAlerts.find((alert) => alert.code === 'REFUND_QUEUE')?.detail).toContain('2 yêu cầu');
    // Metadata lookups only read the bounded top-slice ids and never customer fields.
    expect(db.coupon.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['coupon-1'] } },
        select: { id: true, code: true, name: true },
        take: 5,
      }),
    );
    expect(db.dealer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['dealer-1'] } },
        select: { id: true, name: true },
        take: 5,
      }),
    );
    expect(db.vehicleUnit.findMany).toBeUndefined();
  });

  it('surfaces detailed aggregates in the deterministic offline answer', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'fail' });
    const db = prisma as unknown as {
      order: { groupBy: jest.Mock };
      couponRedemption: { aggregate: jest.Mock; groupBy: jest.Mock };
      coupon: { findMany: jest.Mock };
      dealer: { findMany: jest.Mock };
    };
    db.order.groupBy.mockImplementation((args: { by?: string[] }) =>
      args?.by?.includes('dealerId')
        ? Promise.resolve([{ dealerId: 'dealer-1', _count: { _all: 3 }, _sum: { amountVnd: 900_000_000n } }])
        : Promise.resolve([
            { status: 'PENDING_DEPOSIT', _count: { _all: 2 }, _sum: { amountVnd: 800_000_000n, depositVnd: 80_000_000n } },
          ]),
    );
    db.couponRedemption.groupBy.mockResolvedValue([
      { couponId: 'coupon-1', _count: { _all: 4 }, _sum: { discountVnd: 300_000_000n } },
    ]);
    db.coupon.findMany.mockResolvedValue([{ id: 'coupon-1', code: 'LV10', name: 'Giảm 10%' }]);
    db.dealer.findMany.mockResolvedValue([{ id: 'dealer-1', name: 'Lạc Việt Quận 1' }]);

    const result = await service.consult('admin-1', 'Tình hình kinh doanh chi tiết?');

    expect(result.mode).toBe('extractive');
    expect(result.answer).toContain('Đơn theo trạng thái:');
    expect(result.answer).toContain('chờ đặt cọc 2');
    expect(result.answer).toContain('Thanh toán trong kỳ:');
    expect(result.answer).toContain('Hoàn cọc theo trạng thái:');
    expect(result.answer).toContain('Coupon dùng nhiều: LV10 4 lượt');
    expect(result.answer).toContain('Showroom dẫn đầu: Lạc Việt Quận 1 3 đơn');
    expect(result.answer).toContain('Rủi ro ưu tiên:');
    expect(result.answer).toContain('Hàng chờ hoàn cọc');
  });

  it('skips the payment risk alert when the payment aggregate branch fails', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    (prisma as unknown as { payment: { groupBy: jest.Mock } }).payment.groupBy.mockRejectedValue(
      new Error('payment table down'),
    );
    const logger = (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.paymentsByStatus).toEqual([]);
    expect(snapshot.riskAlerts.some((alert) => alert.code === 'PAYMENT_PENDING')).toBe(false);
    expect(snapshot.orderCount).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('paymentsByStatus'), expect.anything());
  });

  describe('order-aware admin consult', () => {
    function wireOrder() {
      const made = makeService({ flagEnabled: true, llm: 'ok' });
      const db = made.prisma as unknown as {
        order: { findFirst: jest.Mock };
        auditLog: { findMany: jest.Mock };
      };
      db.order.findFirst.mockResolvedValue(adminOrderRow());
      db.auditLog.findMany.mockResolvedValue([
        {
          action: 'ORDER_CANCELLED',
          resource: 'Order',
          resourceId: 'order-admin-123456',
          createdAt: new Date('2025-05-02T00:30:00Z'),
        },
        {
          action: 'REFUND_REQUESTED',
          resource: 'Order',
          resourceId: 'order-admin-123456',
          createdAt: new Date('2025-05-02T01:00:00Z'),
        },
      ]);
      return made;
    }

    it('fails closed with 503 and reads no order when the admin flag is off even with orderId', async () => {
      const { service, prisma, llm } = makeService({ flagEnabled: false, llm: 'ok' });
      const db = prisma as unknown as { order: { findFirst: jest.Mock } };

      await expect(service.consult('admin-1', 'Vì sao đơn này bị hủy?', 'order-admin-123456')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(db.order.findFirst).not.toHaveBeenCalled();
      expect((llm as unknown as { complete: jest.Mock }).complete).not.toHaveBeenCalled();
    });

    it('answers 404 for a missing admin order without calling the LLM or persisting a consult', async () => {
      const { service, prisma, llm, tx } = makeService({ flagEnabled: true, llm: 'ok' });
      const db = prisma as unknown as { order: { findFirst: jest.Mock } };
      db.order.findFirst.mockResolvedValue(null);

      await expect(service.consult('admin-1', 'Xem đơn này', 'order-missing-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(db.order.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'order-missing-1' } }),
      );
      expect((llm as unknown as { complete: jest.Mock }).complete).not.toHaveBeenCalled();
      expect(tx.assistantConsult.create).not.toHaveBeenCalled();
    });

    it('loads bounded admin order detail with audit/timeline, includes it in the prompt, persists audit metadata and returns it in the snapshot', async () => {
      const { service, prisma, tx, audit, llm } = wireOrder();
      const db = prisma as unknown as {
        order: { findFirst: jest.Mock };
        auditLog: { findMany: jest.Mock };
      };

      const result = await service.consult('admin-1', 'Vì sao đơn này bị hủy?', 'order-admin-123456');

      expect(db.order.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'order-admin-123456' },
          select: expect.objectContaining({
            status: true,
            amountVnd: true,
            discountVnd: true,
            depositVnd: true,
            payments: expect.any(Object),
            refunds: expect.any(Object),
            reservation: expect.any(Object),
            couponRedemption: expect.any(Object),
            referral: expect.any(Object),
            tradeInRequest: expect.any(Object),
          }),
        }),
      );
      const selectJson = JSON.stringify(db.order.findFirst.mock.calls[0][0].select);
      expect(selectJson).not.toMatch(/passwordHash|tokenVersion|providerRef|"raw"|idempotencyKey|user: true/);
      expect(db.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            OR: [
              { resource: 'Order', resourceId: 'order-admin-123456' },
              { resource: 'TradeInRequest', resourceId: 'trade-admin-1' },
            ],
          },
          take: expect.any(Number),
          orderBy: { createdAt: 'asc' },
        }),
      );

      expect(result.mode).toBe('llm');
      expect(result.orderId).toBe('order-admin-123456');
      expect(result.order).toMatchObject({
        orderId: 'order-admin-123456',
        orderCode: '123456',
        status: 'CANCELLED',
        dealer: { name: 'Lạc Việt Thủ Đức' },
        vehicle: { modelName: 'LV-7 MPV', trimName: 'Luxury', colorName: 'Trắng Ngọc' },
        amounts: {
          amountVnd: '600000000',
          discountVnd: '25000000',
          depositVnd: '57500000',
          payableVnd: '575000000',
          refundPendingVnd: '57500000',
        },
        coupon: { code: 'ADMIN25', discountVnd: '25000000' },
        referral: { code: 'LV-REFADMIN', status: 'QUALIFIED', rewardVnd: '500000' },
        tradeIn: { brand: 'VinFast', model: 'VFe34', creditVnd: '40000000' },
        reservation: { status: 'RELEASED', vin: 'VINADMIN000001' },
        commissionVnd: '2500000',
      });
      expect(result.order?.auditLogs?.map((row) => row.action)).toEqual([
        'ORDER_CANCELLED',
        'REFUND_REQUESTED',
      ]);
      expect(result.order?.timeline.map((entry) => entry.kind)).toEqual(
        expect.arrayContaining(['ORDER_CREATED', 'PAYMENT_EVENT', 'REFUND_CREATED', 'AUDIT']),
      );
      expect(result.order?.payments[0].events[0].type).toBe('payment.failed');
      expect(result.order?.refunds[0].reason).toBe('Khách hủy vì giao xe trễ');

      expect(result.snapshot).toMatchObject({
        orderCount: expect.any(Number),
        orderId: 'order-admin-123456',
        order: expect.objectContaining({ orderId: 'order-admin-123456', status: 'CANCELLED' }),
      });
      expect(result.snapshot.revenueOpportunities).toEqual(expect.any(Array));

      expect(tx.assistantConsult.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'admin-1', mode: 'llm' }),
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: 'ASSISTANT_CONSULT',
          meta: expect.objectContaining({ orderId: 'order-admin-123456' }),
        }),
      );

      const prompt = (llm as unknown as { complete: jest.Mock }).complete.mock.calls[0][1] as string;
      expect(prompt).toContain('ĐƠN HÀNG ĐƯỢC CHỌN (JSON):');
      expect(prompt).toContain('"orderId":"order-admin-123456"');
      expect(prompt).toContain('"reason":"Khách hủy vì giao xe trễ"');
      expect(prompt).toContain('"vin":"VINADMIN000001"');
      expect(prompt).toContain('"action":"ORDER_CANCELLED"');
      expect(prompt).not.toContain('admin-hash-secret');
      expect(prompt).not.toContain('admin-secret@example.com');
      expect(prompt).not.toContain('admin-raw-secret');
      expect(prompt).not.toContain('admin-secret-idem');
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('admin-hash-secret');
      expect(serialized).not.toContain('admin-secret@example.com');
      expect(serialized).not.toContain('mock_admin_secret_ref');
    });

    it('includes the selected order status, amounts, payment/refund reasons and audit in the deterministic fallback when the LLM fails', async () => {
      const made = makeService({ flagEnabled: true, llm: 'fail' });
      const db = made.prisma as unknown as {
        order: { findFirst: jest.Mock };
        auditLog: { findMany: jest.Mock };
      };
      db.order.findFirst.mockResolvedValue(adminOrderRow());
      db.auditLog.findMany.mockResolvedValue([
        {
          action: 'ORDER_CANCELLED',
          resource: 'Order',
          resourceId: 'order-admin-123456',
          createdAt: new Date('2025-05-02T00:30:00Z'),
        },
      ]);

      const result = await made.service.consult('admin-1', 'Giải thích đơn này', 'order-admin-123456');

      expect(result.mode).toBe('extractive');
      expect(result.answer).toContain('Đơn hàng được chọn:');
      expect(result.answer).toContain('Mã đơn: order-admin-123456');
      expect(result.answer).toContain('trạng thái đã hủy (CANCELLED)');
      expect(result.answer).toContain('575.000.000');
      expect(result.answer).toContain('Khách hủy vì giao xe trễ');
      expect(result.answer).toContain('Giải thích thanh toán: giao dịch gần nhất thất bại');
      expect(result.answer).toContain('Giải thích hoàn cọc');
      expect(result.answer).toContain('VIN VINADMIN000001');
      expect(result.answer).toContain('Kiểm toán:');
      expect(result.answer).toContain('ORDER_CANCELLED');
      expect(result.answer).toContain('Hoa hồng nền tảng: 2.500.000');
      expect(result.answer).not.toContain('admin-hash-secret');
      expect(result.answer).not.toContain('admin-secret@example.com');
    });

    it('keeps the existing snapshot response shape when no orderId is supplied', async () => {
      const { service } = makeService({ flagEnabled: true, llm: 'ok' });

      const result = await service.consult('admin-1', 'Doanh thu tháng này?');

      expect(result).not.toHaveProperty('order');
      expect(result).not.toHaveProperty('orderId');
      expect(result.snapshot).not.toHaveProperty('order');
      expect(result.snapshot).not.toHaveProperty('orderId');
      expect(result.snapshot).toMatchObject(snapshotResult());
    });
  });
});
