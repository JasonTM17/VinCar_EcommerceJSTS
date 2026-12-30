import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { FeatureFlagService } from './feature-flag.service';
import type { RagIndexService } from './rag-index.service';
import type { RagLlmClient } from './rag-llm.client';
import { AssistantService } from './assistant.service';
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
      groupBy: jest.fn().mockResolvedValue([{ status: 'PENDING_DEPOSIT', _count: { _all: 2 } }]),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 2_000_000_000n, depositVnd: 200_000_000n } }),
    },
    quote: {
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { totalVnd: 0n } }),
    },
    couponRedemption: { aggregate: jest.fn().mockResolvedValue({ _sum: { discountVnd: 0n } }) },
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
    refund: { count: jest.fn().mockResolvedValue(1) },
    coupon: { count: jest.fn().mockResolvedValue(2) },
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

    expect((prisma as unknown as { assistantConsult: { findMany: jest.Mock } }).assistantConsult.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ASSISTANT_HISTORY_TAKE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    );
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
      vehicleUnit: { groupBy: jest.Mock };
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
});
