import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { FeatureFlagService } from './feature-flag.service';
import type { RagIndexService } from './rag-index.service';
import type { RagLlmClient } from './rag-llm.client';
import { AssistantService } from './assistant.service';
import { ASSISTANT_HISTORY_TAKE } from './rag.constants';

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
    vehicleUnit: { groupBy: jest.fn().mockResolvedValue([{ status: 'IN_STOCK', _count: { _all: 5 } }]) },
    vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    refund: { count: jest.fn().mockResolvedValue(1) },
    coupon: { count: jest.fn().mockResolvedValue(2) },
    marketingCampaign: { count: jest.fn().mockResolvedValue(1) },
    marketingEvent: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { valueVnd: 500_000_000n } }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    testDrive: { count: jest.fn().mockResolvedValue(4) },
    chatMessage: {
      count: jest.fn().mockResolvedValue(30),
      findMany: jest.fn().mockResolvedValue([]),
    },
    assistantConsult: { findMany: jest.fn().mockResolvedValue([]) },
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

  it('bounds the history read with a take and newest-first ordering', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });

    await service.history();

    expect((prisma as unknown as { assistantConsult: { findMany: jest.Mock } }).assistantConsult.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ASSISTANT_HISTORY_TAKE, orderBy: { createdAt: 'desc' } }),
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

  it('counts in-window SPEND and CONVERTED only and leaves out-of-window rows out of the snapshot', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const inside = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const outside = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    (prisma as unknown as { marketingEvent: { findMany: jest.Mock } }).marketingEvent.findMany.mockResolvedValue([
      { type: 'SPEND', valueVnd: 100n, createdAt: inside },
      { type: 'SPEND', valueVnd: 999n, createdAt: outside },
      { type: 'CONVERTED', valueVnd: 250n, createdAt: inside },
      { type: 'CONVERTED', valueVnd: 1n, createdAt: outside },
      { type: 'SENT', valueVnd: 5_000n, createdAt: inside },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.marketingSpendVnd).toBe('100');
    expect(snapshot.attributedValueVnd).toBe('250');
    expect(snapshot.marketingRoas).toBe(2.5);
    expect(snapshot.chatMessages).toBe(30);
  });

  it('returns null marketing ROAS when in-window spend is 0', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const inside = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const outside = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    (prisma as unknown as { marketingEvent: { findMany: jest.Mock } }).marketingEvent.findMany.mockResolvedValue([
      { type: 'SPEND', valueVnd: 999n, createdAt: outside },
      { type: 'CONVERTED', valueVnd: 250n, createdAt: inside },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(snapshot.marketingSpendVnd).toBe('0');
    expect(snapshot.attributedValueVnd).toBe('250');
    expect(snapshot.marketingRoas).toBeNull();
  });

  it('splits chatbot usage into rule-based, grounded llm with a citation, grounded extractive without a citation, a user question, and both consult modes, excluding out-of-window rows', async () => {
    const { service, prisma } = makeService({ flagEnabled: true, llm: 'ok' });
    const inside = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const outside = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const db = prisma as unknown as {
      chatMessage: { findMany: jest.Mock };
      assistantConsult: { findMany: jest.Mock };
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
    db.assistantConsult.findMany.mockResolvedValue([
      { mode: 'llm', createdAt: inside },
      { mode: 'extractive', createdAt: inside },
      { mode: 'llm', createdAt: outside },
    ]);

    const snapshot = await service.buildSnapshot();

    expect(db.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: { sessionId: true, role: true, metadata: true, createdAt: true } }),
    );
    expect(db.assistantConsult.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: { mode: true, createdAt: true } }),
    );
    expect(snapshot.chatMessages).toBe(30);
    expect(snapshot.chatbotUsage).toEqual({
      sessionsTouched: 2,
      userQuestions: 1,
      ruleBasedReplies: 1,
      groundedReplies: 2,
      groundedLlmReplies: 1,
      groundedExtractiveReplies: 1,
      groundedWithCitation: 1,
      consultsLlm: 1,
      consultsExtractive: 1,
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
});
