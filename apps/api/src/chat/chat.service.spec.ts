import { RAG_CHAT_OVERRIDE_SCORE, RAG_MIN_HYBRID_SCORE } from '../rag/rag.constants';
import type { FeatureFlagService } from '../rag/feature-flag.service';
import type { RagAnswerService } from '../rag/rag-answer.service';
import type { PrismaService } from '../prisma/prisma.service';
import { ChatService } from './chat.service';

interface ChatPrismaMock {
  vehicleModel: { findMany: jest.Mock };
  dealer: { findMany: jest.Mock };
  chatSession: { create: jest.Mock; update: jest.Mock; findUnique: jest.Mock };
  chatMessage: { create: jest.Mock; findMany: jest.Mock };
  $transaction: jest.Mock;
}

function makePrisma(): { prisma: PrismaService; mock: ChatPrismaMock } {
  const mock: ChatPrismaMock = {
    vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    dealer: { findMany: jest.fn().mockResolvedValue([]) },
    chatSession: {
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'session-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      })),
      update: jest.fn().mockResolvedValue({ id: 'session-1' }),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    chatMessage: {
      create: jest.fn().mockImplementation(async ({ data }: { data: { role: string; metadata?: unknown } }) => ({
        id: `msg-${data.role}`,
        createdAt: new Date(),
        ...data,
      })),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mock)),
  };
  return { prisma: mock as unknown as PrismaService, mock };
}

function makeService(options: { flag: boolean; rag: 'answer' | 'null' | 'throw' }) {
  const { prisma, mock } = makePrisma();
  const flags = { isEnabled: jest.fn().mockResolvedValue(options.flag) } as unknown as FeatureFlagService;
  const ragAnswer =
    options.rag === 'answer'
      ? {
          content: 'Pin được bảo hành 10 năm theo chính sách công bố. [1]',
          mode: 'llm' as const,
          citations: [
            { sourceType: 'cms', sourceKey: 'chinh-sach-bao-hanh', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
          ],
        }
      : null;
  const rag = {
    answer:
      options.rag === 'throw'
        ? jest.fn().mockRejectedValue(new Error('retrieval down'))
        : jest.fn().mockResolvedValue(ragAnswer),
  } as unknown as RagAnswerService;
  return { service: new ChatService(prisma, flags, rag), mock, flags, rag: rag as unknown as { answer: jest.Mock } };
}

describe('ChatService RAG hybrid (feature-flagged)', () => {
  it('keeps the exact legacy reply while the flag is off', async () => {
    const { service, mock, rag } = makeService({ flag: false, rag: 'answer' });
    const result = await service.postMessage({ message: 'Xe dưới 700 triệu' });

    expect(rag.answer).not.toHaveBeenCalled();
    expect(result.message.content).toContain('Hiện chưa có mẫu xe đang mở bán');
    expect(result.actions).toEqual([expect.objectContaining({ href: '/recommend' })]);
    expect('citations' in result).toBe(false);
    const assistantCreate = mock.chatMessage.create.mock.calls.find((call) => call[0].data.role === 'ASSISTANT');
    expect(assistantCreate[0].data.metadata).not.toHaveProperty('mode');
  });

  it('answers with an explicit notice instead of 500 when the catalog read fails', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    mock.vehicleModel.findMany.mockRejectedValueOnce(new Error('db down'));

    const result = await service.postMessage({ message: 'Xe du?i 700 tri?u' });

    expect(result.message.content).toContain('Danh mục xe đang tạm thời không tải được');
    expect(mock.chatMessage.create).toHaveBeenCalled();
  });

  it('replies without dealer cards instead of 500 when the dealer read fails', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    mock.dealer.findMany.mockRejectedValueOnce(new Error('db down'));

    const result = await service.postMessage({ message: 'showroom gan nhat' });

    expect(result.message.content.length).toBeGreaterThan(0);
    expect(mock.chatMessage.create).toHaveBeenCalled();
  });

  it('reuses the in-process catalog for rapid flag-off messages with byte-identical content', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'model-vf7',
        name: 'LV-Sport GT',
        slug: 'lv-sport-gt',
        category: 'C-SUV',
        seats: 5,
        powertrain: 'ELECTRIC',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Eco', basePriceVnd: 850_000_000n, rangeKm: 431 }],
      },
    ]);

    const [first, second] = await Promise.all([
      service.postMessage({ message: 'LV-Sport GT giá bao nhiêu?' }),
      service.postMessage({ message: 'LV-Sport GT giá bao nhiêu?' }),
    ]);

    expect(mock.vehicleModel.findMany).toHaveBeenCalledTimes(1);
    expect(second.message.content).toBe(first.message.content);
  });

  it('refreshes the catalog after the 30 second cache lifetime', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

    try {
      await service.postMessage({ message: 'Xe dưới 700 triệu' });
      expect(mock.vehicleModel.findMany).toHaveBeenCalledTimes(1);

      now.mockReturnValue(1_031_000);
      await service.postMessage({ message: 'Xe dưới 700 triệu' });

      expect(mock.vehicleModel.findMany).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it('uses the grounded RAG content with citations while the flag is on', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'answer' });
    const result = await service.postMessage({ message: 'Bảo hành pin bao nhiêu năm?' });

    // No vehicle cards for this question -> base confidence bar is used.
    expect(rag.answer).toHaveBeenCalledWith('Bảo hành pin bao nhiêu năm?', RAG_MIN_HYBRID_SCORE);
    expect(result.message.content).toBe('Pin được bảo hành 10 năm theo chính sách công bố. [1]');
    expect(result.citations).toEqual([
      { sourceType: 'cms', sourceKey: 'chinh-sach-bao-hanh', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
    ]);
    // The rule plan still supplies suggestions and actions for the UI.
    expect(Array.isArray(result.suggestions)).toBe(true);
    expect(Array.isArray(result.actions)).toBe(true);
    const assistantCreate = mock.chatMessage.create.mock.calls.find((call) => call[0].data.role === 'ASSISTANT');
    expect(assistantCreate[0].data.metadata).toMatchObject({ mode: 'rag', ragMode: 'llm' });
    expect(assistantCreate[0].data.metadata.citations).toHaveLength(1);
  });

  it('holds catalog questions to the stricter override bar', async () => {
    const { service, rag } = makeService({ flag: true, rag: 'answer' });
    await service.postMessage({ message: 'Xe dưới 700 triệu' });

    expect(rag.answer).toHaveBeenCalledWith('Xe dưới 700 triệu', RAG_CHAT_OVERRIDE_SCORE);
  });

  it('routes genuine knowledge questions without a rule cue to RAG at the base bar', async () => {
    const { service, rag } = makeService({ flag: true, rag: 'answer' });
    // No intent cue in "pin có bị chai không" — it lands on FALLBACK, which is
    // exactly where grounded knowledge must engage hardest. Noise control is
    // retrieval-side (frame-word filtering), so the strict bar is no longer
    // needed to protect this intent.
    await service.postMessage({ message: 'pin có bị chai không' });

    expect(rag.answer).toHaveBeenCalledWith('pin có bị chai không', RAG_MIN_HYBRID_SCORE);
  });

  it('keeps warranty questions at the base bar when page context supplies a focused vehicle', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'answer' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'm1',
        name: 'LV-Sedan S3',
        slug: 'lv-sedan-s3',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Standard', basePriceVnd: 479000000n, rangeKm: 430 }],
      },
    ]);

    await service.postMessage({ message: 'bao hanh pin bao lau', pageContext: '/vehicles/lv-sedan-s3' });

    // WARRANTY is not a strict catalog intent: the focused vehicle is passed
    // as answer context, but it must not raise the confidence bar or turn the
    // support question into MODEL_INFO.
    expect(rag.answer).toHaveBeenCalledWith('bao hanh pin bao lau', RAG_MIN_HYBRID_SCORE, {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
    });
  });

  it('keeps the exact catalog range answer on a focused vehicle page', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'answer' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'model-lv7',
        name: 'LV-7 MPV',
        slug: 'lv-7-mpv',
        category: 'MPV',
        seats: 7,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Eco', basePriceVnd: 1_566_000_000n, rangeKm: 626 }],
      },
    ]);

    const result = await service.postMessage({
      message: 'Mẫu này chạy được bao xa?',
      pageContext: '/vehicles/lv-7-mpv',
    });

    expect(rag.answer).not.toHaveBeenCalled();
    expect(result.message.content).toContain('LV-7 MPV');
    expect(result.message.content).toContain('626');
  });

  it('lets a confident RAG answer replace the fallback line for a knowledge question', async () => {
    const { service } = makeService({ flag: true, rag: 'answer' });
    const result = await service.postMessage({ message: 'pin có bị chai không' });

    expect(result.message.content).toBe('Pin được bảo hành 10 năm theo chính sách công bố. [1]');
    expect(result.message.content).not.toContain('Tôi chưa hiểu đủ ý');
    expect(result.citations).toEqual([
      { sourceType: 'cms', sourceKey: 'chinh-sach-bao-hanh', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
    ]);
  });

  it('keeps the deterministic fallback reply for off-topic noise when retrieval is not confident', async () => {
    // Off-topic noise is filtered retrieval-side, so rag.answer returns null
    // and the exact legacy fallback line survives — no nonsense citations.
    const { service, rag } = makeService({ flag: true, rag: 'null' });
    const result = await service.postMessage({ message: 'thời tiết hôm nay thế nào' });

    expect(rag.answer).toHaveBeenCalledWith('thời tiết hôm nay thế nào', RAG_MIN_HYBRID_SCORE);
    expect(result.message.content).toContain('Tôi chưa hiểu đủ ý anh/chị');
    expect('citations' in result).toBe(false);
  });

  it('holds greeting smalltalk to the strict bar so thanks never earn citations', async () => {
    const { service, rag } = makeService({ flag: true, rag: 'answer' });
    await service.postMessage({ message: 'cảm ơn bạn' });

    // GREETING already has a complete rule answer; a loosely grounded chunk
    // must never replace it, so the strict override bar still applies.
    expect(rag.answer).toHaveBeenCalledWith('cảm ơn bạn', RAG_CHAT_OVERRIDE_SCORE);
  });

  it('falls back to the legacy reply when retrieval is not confident', async () => {
    const { service, rag } = makeService({ flag: true, rag: 'null' });
    const result = await service.postMessage({ message: 'Xe dưới 700 triệu' });

    expect(rag.answer).toHaveBeenCalled();
    expect(result.message.content).toContain('Hiện chưa có mẫu xe đang mở bán');
    expect('citations' in result).toBe(false);
  });

  it('never lets a retrieval failure break chat', async () => {
    const { service } = makeService({ flag: true, rag: 'throw' });
    const result = await service.postMessage({ message: 'Xe dưới 700 triệu' });
    expect(result.message).toEqual(expect.objectContaining({ role: 'ASSISTANT' }));
    expect(result.message.content).toContain('Hiện chưa có mẫu xe đang mở bán');
  });

  it('keeps the reply byte-identical to flag-off when the flag is on but retrieval degrades', async () => {
    // The documented invariant is byte-identity, not "some reply was returned":
    // a degraded RAG turn must match the flag-off turn exactly, including the
    // suggestions/actions/vehicles and the metadata persisted for history.
    const message = 'Xe dưới 700 triệu';
    const off = makeService({ flag: false, rag: 'null' });
    const ragDown = makeService({ flag: true, rag: 'throw' });
    const [legacy, degraded] = await Promise.all([
      off.service.postMessage({ message }),
      ragDown.service.postMessage({ message }),
    ]);

    expect(ragDown.rag.answer).toHaveBeenCalled();
    expect(degraded.message.content).toBe(legacy.message.content);
    expect(degraded.suggestions).toEqual(legacy.suggestions);
    expect(degraded.actions).toEqual(legacy.actions);
    expect(degraded.vehicles).toEqual(legacy.vehicles);
    expect('citations' in degraded).toBe(false);

    const assistantMetadata = (mock: ChatPrismaMock) =>
      mock.chatMessage.create.mock.calls.find((call) => call[0].data.role === 'ASSISTANT')?.[0].data.metadata;
    expect(assistantMetadata(ragDown.mock)).toEqual(assistantMetadata(off.mock));
  });

  it('resolves with the fallback intent for an astronomic budget input instead of rejecting', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    const result = await service.postMessage({ message: `${'9'.repeat(300)} ty` });

    expect(result.message).toEqual(expect.objectContaining({ role: 'ASSISTANT' }));
    expect(result.message.content).toContain('Tôi chưa hiểu đủ ý');
    const assistantCreate = mock.chatMessage.create.mock.calls.find((call) => call[0].data.role === 'ASSISTANT');
    expect(assistantCreate[0].data.metadata.intent).toBe('FALLBACK');
  });

  it('grounds retrieval on the published vehicle opened in the page, without lowering the score bar', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'answer' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'm1',
        name: 'LV-Sedan S3',
        slug: 'lv-sedan-s3',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Standard', basePriceVnd: 479000000n, rangeKm: 430 }],
      },
    ]);

    await service.postMessage({ message: 'thời tiết hôm nay thế nào', pageContext: '/vehicles/lv-sedan-s3' });

    expect(rag.answer).toHaveBeenCalledWith('thời tiết hôm nay thế nào', RAG_CHAT_OVERRIDE_SCORE, {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
    });
  });

  it('returns no citations for off-topic weather noise on a vehicle page when retrieval is weak', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'null' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'm1',
        name: 'LV-Sedan S3',
        slug: 'lv-sedan-s3',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Standard', basePriceVnd: 479000000n, rangeKm: 430 }],
      },
    ]);

    const result = await service.postMessage({ message: 'thời tiết hôm nay thế nào', pageContext: '/vehicles/lv-sedan-s3' });

    expect(rag.answer).toHaveBeenCalledWith('thời tiết hôm nay thế nào', RAG_CHAT_OVERRIDE_SCORE, {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
    });
    expect('citations' in result).toBe(false);
  });

  it('keeps the legacy reply when the flag is off even if the page names a vehicle', async () => {
    const { service, mock, rag } = makeService({ flag: false, rag: 'answer' });
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'm1',
        name: 'LV-Sedan S3',
        slug: 'lv-sedan-s3',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Standard', basePriceVnd: 479000000n, rangeKm: 430 }],
      },
    ]);

    const result = await service.postMessage({ message: 'thời tiết hôm nay thế nào', pageContext: '/vehicles/lv-sedan-s3' });

    expect(rag.answer).not.toHaveBeenCalled();
    expect(result.message.content.length).toBeGreaterThan(0);
    expect('citations' in result).toBe(false);
  });

  it('passes the previous customer turn into RAG for a short follow-up', async () => {
    const { service, mock, rag } = makeService({ flag: true, rag: 'answer' });
    mock.chatSession.findUnique.mockResolvedValue({ id: 'session-1', userId: null });
    mock.chatMessage.findMany.mockResolvedValue([
      { role: 'ASSISTANT', content: 'Pin được bảo hành 10 năm.' },
      { role: 'USER', content: 'Bảo hành pin của LV-Sedan S3' },
    ]);

    await service.postMessage({ sessionId: 'session-1', message: 'còn cái đó?' });

    // A cue-less follow-up lands on FALLBACK, which grounds at the base bar:
    // the prior turn carries the topic, so the bar must not reject it.
    expect(rag.answer).toHaveBeenCalledWith('còn cái đó?', RAG_MIN_HYBRID_SCORE, {
      prior: [
        { role: 'USER', content: 'Bảo hành pin của LV-Sedan S3' },
        { role: 'ASSISTANT', content: 'Pin được bảo hành 10 năm.' },
      ],
    });
  });

  it('returns a reply object when the feature-flag lookup fails', async () => {
    const { prisma } = makePrisma();
    const flags = {
      isEnabled: jest.fn().mockRejectedValue(new Error('flag table down')),
    } as unknown as FeatureFlagService;
    const rag = { answer: jest.fn() } as unknown as RagAnswerService;
    const service = new ChatService(prisma, flags, rag);

    const result = await service.postMessage({ message: 'Xe dưới 700 triệu' });

    expect(result.message.content.length).toBeGreaterThan(0);
    expect(result.message.role).toBe('ASSISTANT');
    expect(rag.answer).not.toHaveBeenCalled();
  });

  it('breaks same-millisecond history ties with a stable id order', async () => {
    const { service, mock } = makeService({ flag: false, rag: 'null' });
    mock.chatSession.findUnique.mockResolvedValue({ id: 'session-1', userId: null });

    await service.listMessages('session-1');

    // createdAt alone is ambiguous for the user/assistant pair written in one
    // transaction; id keeps the order deterministic.
    expect(mock.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    );
  });

  it('persists full vehicle cards in metadata so history can re-render them', async () => {
    const { prisma, mock } = makePrisma();
    mock.vehicleModel.findMany.mockResolvedValue([
      {
        id: 'model-vf7',
        name: 'LV-Sport GT',
        slug: 'lv-sport-gt',
        category: 'C-SUV',
        seats: 5,
        powertrain: 'ELECTRIC',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Eco', basePriceVnd: 850_000_000n, rangeKm: 431 }],
      },
    ]);
    const flags = { isEnabled: jest.fn().mockResolvedValue(false) } as unknown as FeatureFlagService;
    const rag = { answer: jest.fn().mockResolvedValue(null) } as unknown as RagAnswerService;
    const service = new ChatService(prisma, flags, rag);

    const result = await service.postMessage({ message: 'LV-Sport GT giá bao nhiêu?' });

    // Test fixtures / legacy aliases (lv-sedan-s8) stay out of the chat catalog.
    expect(mock.vehicleModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ slug: { notIn: expect.arrayContaining(['lv-sedan-s8']) } }),
      }),
    );
    expect(result.vehicles).toHaveLength(1);
    const assistantCreate = mock.chatMessage.create.mock.calls.find((call) => call[0].data.role === 'ASSISTANT');
    expect(assistantCreate[0].data.metadata.vehicles[0]).toMatchObject({
      id: 'model-vf7',
      slug: 'lv-sport-gt',
      name: 'LV-Sport GT',
      href: '/vehicles/lv-sport-gt',
      priceFromVnd: '850000000',
    });
  });
});
