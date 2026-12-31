import { PrismaService } from '../prisma/prisma.service';
import { MS_PER_DAY, REVIEW_CAP } from './sales-strategy.constants';
import type { SalesStrategyAiClient } from './sales-strategy-ai.client';
import { SalesStrategyService } from './sales-strategy.service';

type ReviewRowFixture = {
  rating: number;
  body: string;
  createdAt: Date;
  adminReply: string | null;
  vehicleModel: { id: string; name: string; slug: string; category: string | null };
  user?: { name: string; email: string };
};

type Fixture = {
  reviews: ReviewRowFixture[];
  models: Array<{ id: string; name: string; slug: string; category: string | null }>;
  inventory: Array<{ modelId: string; status: string; _count: { _all: number } }>;
  orders: Array<{
    modelSlug: string | null;
    modelName: string | null;
    orders: number | string;
    deliveredOrders: number | string;
    revenueVnd: string | bigint;
  }>;
  quotes: Array<{ modelSlug: string | null; modelName: string | null; quotes: number | string }>;
};

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * MS_PER_DAY);
}

function defaultFixture(): Fixture {
  return {
    reviews: [
      {
        rating: 5,
        body: 'Thiết kế đẹp, pin tốt, giá hợp lý, dịch vụ nhanh. Email toi@example.com',
        createdAt: daysAgo(10),
        adminReply: 'Cảm ơn bạn đã chia sẻ.',
        vehicleModel: { id: 'm1', name: 'VF 8', slug: 'vf8', category: 'SUV' },
        user: { name: 'Nguyễn Văn Bí Mật', email: 'bi-mat@example.com' },
      },
      {
        rating: 2,
        body: 'Giá đắt, sạc chậm, dịch vụ kém. Gọi 0912345678',
        createdAt: daysAgo(120),
        adminReply: null,
        vehicleModel: { id: 'm1', name: 'VF 8', slug: 'vf8', category: 'SUV' },
        user: { name: 'Trần Thị Bí Mật', email: 'an-ninh@example.com' },
      },
      {
        rating: 4,
        body: 'Gia đình rộng rãi, an toàn.',
        createdAt: daysAgo(5),
        adminReply: null,
        vehicleModel: { id: 'm2', name: 'VF 9', slug: 'vf9', category: 'SUV' },
      },
    ],
    models: [
      { id: 'm1', name: 'VF 8', slug: 'vf8', category: 'SUV' },
      { id: 'm2', name: 'VF 9', slug: 'vf9', category: 'SUV' },
      { id: 'm3', name: 'VF 6', slug: 'vf6', category: 'Hatchback' },
    ],
    inventory: [
      { modelId: 'm1', status: 'IN_STOCK', _count: { _all: 2 } },
      { modelId: 'm1', status: 'ALLOCATED', _count: { _all: 1 } },
    ],
    orders: [
      { modelSlug: 'vf8', modelName: 'VF 8', orders: '3', deliveredOrders: 1, revenueVnd: '3000000000' },
      // Name-only legacy row: uniquely maps to published VF 9.
      { modelSlug: null, modelName: 'VF 9', orders: 1, deliveredOrders: 1, revenueVnd: '1500000000' },
      // Unmatched snapshot: counted in summary, not attributed to any model.
      { modelSlug: 'ghost', modelName: 'Ghost', orders: 1, deliveredOrders: 0, revenueVnd: '100' },
    ],
    quotes: [
      { modelSlug: 'vf8', modelName: 'VF 8', quotes: 4 },
      { modelSlug: null, modelName: 'VF 9', quotes: 2 },
      { modelSlug: 'ghost', modelName: 'Ghost', quotes: 1 },
      { modelSlug: null, modelName: 'Không xác định', quotes: 1 },
    ],
  };
}

function makeHarness(fixture: Fixture = defaultFixture()) {
  const prisma = {
    vehicleReview: { findMany: jest.fn().mockResolvedValue(fixture.reviews) },
    vehicleModel: { findMany: jest.fn().mockResolvedValue(fixture.models) },
    vehicleUnit: { groupBy: jest.fn().mockResolvedValue(fixture.inventory) },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('FROM "Order" o')) return fixture.orders;
      if (sql.includes('FROM "Quote" q')) return fixture.quotes;
      return [];
    }),
  };
  const aiClient = { completeJson: jest.fn() };
  const service = new SalesStrategyService(
    prisma as unknown as PrismaService,
    aiClient as unknown as SalesStrategyAiClient,
  );
  return { service, prisma, aiClient };
}

describe('SalesStrategyService', () => {
  it('aggregates bounded review psychology, sales attribution, inventory and deterministic strategy', async () => {
    const { service, prisma } = makeHarness();
    const report = await service.getStrategy(180);

    expect(report.window).toEqual({ days: 180 });
    expect(new Date(report.generatedAt).toISOString()).toBe(report.generatedAt);
    expect(report.dataQuality).toEqual({
      reviewsAnalyzed: 3,
      reviewCap: REVIEW_CAP,
      truncated: false,
      modelsWithReviews: 2,
      modelsWithSales: 2,
    });

    expect(report.summary.reviews).toMatchObject({
      total: 3,
      averageRating: 3.67,
      distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 },
      positiveRate: 0.6667,
      neutralRate: 0,
      negativeRate: 0.3333,
      replyCoverageRate: 0.3333,
      recent90dCount: 2,
      previous90dCount: 1,
    });
    expect(report.summary.sales).toEqual({
      quotes: 8,
      orders: 5,
      deliveredOrders: 2,
      revenueVnd: '4500000100',
      conversionRate: 0.625,
      averageOrderValueVnd: '900000020',
    });
    expect(report.summary.inventory).toEqual({ inStockUnits: 2, allocatedUnits: 1 });

    // All published models present, including zero reviews/sales.
    expect(report.models.map((model) => model.slug).sort()).toEqual(['vf6', 'vf8', 'vf9']);
    const vf8 = report.models.find((model) => model.slug === 'vf8')!;
    expect(vf8.category).toBe('SUV');
    expect(vf8.review).toMatchObject({
      count: 2,
      averageRating: 3.5,
      distribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 },
      positiveRate: 0.5,
      negativeRate: 0.5,
      replyCoverageRate: 0.5,
      recent90dCount: 1,
      previous90dCount: 1,
      trendPct: 0,
    });
    expect(vf8.aspects.length).toBeGreaterThan(0);
    expect(vf8.aspects.find((aspect) => aspect.key === 'price')).toMatchObject({
      label: 'Giá & chi phí sở hữu',
      mentions: 2,
      positiveMentions: 1,
      negativeMentions: 1,
    });
    expect(vf8.sales).toEqual({
      quotes: 4,
      orders: 3,
      deliveredOrders: 1,
      revenueVnd: '3000000000',
      conversionRate: 0.75,
      averageOrderValueVnd: '1000000000',
    });
    expect(vf8.inventory).toEqual({ inStockUnits: 2, allocatedUnits: 1 });
    expect(vf8.priorityScore).toBeGreaterThanOrEqual(0);
    expect(vf8.priorityScore).toBeLessThanOrEqual(100);

    const vf9 = report.models.find((model) => model.slug === 'vf9')!;
    expect(vf9.sales).toEqual({
      quotes: 2,
      orders: 1,
      deliveredOrders: 1,
      revenueVnd: '1500000000',
      conversionRate: 0.5,
      averageOrderValueVnd: '1500000000',
    });
    expect(vf9.review.trendPct).toBeNull();
    expect(vf9.review.recent90dCount).toBe(1);

    const vf6 = report.models.find((model) => model.slug === 'vf6')!;
    expect(vf6.review).toMatchObject({ count: 0, averageRating: 0, trendPct: null, replyCoverageRate: 0 });
    expect(vf6.aspects).toEqual([]);
    expect(vf6.sales).toMatchObject({ quotes: 0, orders: 0, revenueVnd: '0', conversionRate: 0, averageOrderValueVnd: '0' });
    expect(vf6.inventory).toEqual({ inStockUnits: 0, allocatedUnits: 0 });

    // Models sorted by priority score descending, slug tie-break.
    const scores = report.models.map((model) => model.priorityScore);
    expect(scores).toEqual([...scores].sort((left, right) => right - left));

    expect(report.topics.length).toBeGreaterThan(0);
    const range = report.topics.find((topic) => topic.key === 'range')!;
    expect(range.mentions).toBe(2);
    expect(range.negativeMentions).toBe(1);
    expect(range.modelSlugs).toEqual(['vf8']);

    expect(report.recommendations.length).toBeGreaterThan(0);
    expect(report.recommendations.map((item) => item.rank)).toEqual(
      report.recommendations.map((_, index) => index + 1),
    );
    expect(report.brief.source).toBe('deterministic');
    expect(report.brief.model).toBeNull();
    expect(report.brief.priorities.length).toBeGreaterThan(0);

    // Bounded queries: no N+1, only 5 reads per report.
    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', vehicleModel: { status: 'PUBLISHED' } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: REVIEW_CAP,
      }),
    );
    expect(prisma.vehicleModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PUBLISHED' } }),
    );
    expect(prisma.vehicleUnit.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.vehicleReview.findMany).toHaveBeenCalledTimes(1);

    // No PII or raw review bodies leak into the API response.
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('Nguyễn Văn Bí Mật');
    expect(serialized).not.toContain('Trần Thị Bí Mật');
    expect(serialized).not.toContain('bi-mat@example.com');
    expect(serialized).not.toContain('toi@example.com');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toContain('Thiết kế đẹp, pin tốt');
    expect(serialized).not.toContain('NaN');
    expect(serialized).not.toContain('Infinity');
  });

  it('does not attribute a name-only legacy snapshot when two published models share that name', async () => {
    const fixture: Fixture = {
      reviews: [],
      models: [
        { id: 'm1', name: 'VF 8', slug: 'vf8-a', category: 'SUV' },
        { id: 'm2', name: 'VF 8', slug: 'vf8-b', category: 'SUV' },
      ],
      inventory: [],
      orders: [
        { modelSlug: null, modelName: 'VF 8', orders: 1, deliveredOrders: 1, revenueVnd: '500' },
        { modelSlug: 'vf8-a', modelName: 'VF 8', orders: 2, deliveredOrders: 1, revenueVnd: '2000' },
      ],
      quotes: [
        { modelSlug: null, modelName: 'VF 8', quotes: 2 },
        { modelSlug: 'vf8-a', modelName: 'VF 8', quotes: 3 },
      ],
    };
    const { service } = makeHarness(fixture);
    const report = await service.getStrategy(90);
    expect(report.summary.sales.quotes).toBe(5);
    expect(report.summary.sales.orders).toBe(3);
    expect(report.summary.sales.revenueVnd).toBe('2500');
    expect(report.models.find((model) => model.slug === 'vf8-a')?.sales).toMatchObject({
      quotes: 3,
      orders: 2,
      revenueVnd: '2000',
      conversionRate: 0.6667,
    });
    expect(report.models.find((model) => model.slug === 'vf8-b')?.sales).toMatchObject({
      quotes: 0,
      orders: 0,
      revenueVnd: '0',
    });
    expect(report.models.find((model) => model.slug === 'vf8-b')?.review.count).toBe(0);
  });

  it('handles empty data without NaN, Infinity or invented recommendations', async () => {
    const fixture: Fixture = {
      reviews: [],
      models: [{ id: 'm1', name: 'VF 5', slug: 'vf5', category: 'SUV' }],
      inventory: [],
      orders: [],
      quotes: [],
    };
    const { service } = makeHarness(fixture);
    const report = await service.getStrategy(365);
    expect(report.window).toEqual({ days: 365 });
    expect(report.dataQuality).toMatchObject({
      reviewsAnalyzed: 0,
      truncated: false,
      modelsWithReviews: 0,
      modelsWithSales: 0,
    });
    expect(report.summary.reviews.total).toBe(0);
    expect(report.summary.reviews.averageRating).toBe(0);
    expect(report.summary.reviews.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(report.summary.sales).toEqual({
      quotes: 0,
      orders: 0,
      deliveredOrders: 0,
      revenueVnd: '0',
      conversionRate: 0,
      averageOrderValueVnd: '0',
    });
    expect(report.summary.inventory).toEqual({ inStockUnits: 0, allocatedUnits: 0 });
    expect(report.models).toHaveLength(1);
    expect(report.models[0]).toMatchObject({
      slug: 'vf5',
      priorityScore: 0,
      aspects: [],
    });
    expect(report.topics).toEqual([]);
    expect(report.recommendations).toEqual([]);
    expect(report.brief.source).toBe('deterministic');
    expect(report.brief.executiveSummary).toContain('Chưa đủ dữ liệu');
    expect(report.brief.priorities).toEqual([]);
    expect(report.brief.risks.length).toBeGreaterThan(0);
    expect(report.brief.next30Days.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('NaN');
    expect(serialized).not.toContain('Infinity');
  });

  it('marks the review data truncated when the 3000-row cap is hit', async () => {
    const reviews: ReviewRowFixture[] = Array.from({ length: REVIEW_CAP }, (_, index) => ({
      rating: index % 2 === 0 ? 4 : 5,
      body: 'tốt',
      createdAt: daysAgo(2),
      adminReply: null,
      vehicleModel: { id: 'm1', name: 'VF 5', slug: 'vf5', category: 'SUV' },
    }));
    const fixture: Fixture = {
      reviews,
      models: [{ id: 'm1', name: 'VF 5', slug: 'vf5', category: 'SUV' }],
      inventory: [],
      orders: [],
      quotes: [],
    };
    const { service } = makeHarness(fixture);
    const report = await service.getStrategy(180);
    expect(report.dataQuality.reviewsAnalyzed).toBe(REVIEW_CAP);
    expect(report.dataQuality.reviewCap).toBe(REVIEW_CAP);
    expect(report.dataQuality.truncated).toBe(true);
    expect(report.brief.risks.join(' ')).toContain('3000');
  });

  it('clamps service input days defensively', async () => {
    const { service } = makeHarness();
    expect((await service.getStrategy(1)).window.days).toBe(30);
    expect((await service.getStrategy(999)).window.days).toBe(365);
  });

  describe('AI brief', () => {
    const validPayload = {
      executiveSummary: 'Tăng cường phản hồi đánh giá và ưu tiên mẫu bán chạy.',
      priorities: [
        { title: 'Phản hồi đánh giá', rationale: 'Tỷ lệ phản hồi còn thấp.', actions: ['Trả lời đánh giá trên /admin/reviews'] },
      ],
      risks: ['Rủi ro: đánh giá tiêu cực chưa được xử lý.'],
      next30Days: ['Hoàn tất phản hồi các đánh giá tồn đọng.'],
    };

    it('returns an LLM brief, reports source/model, and never sends PII or raw review text in the prompt', async () => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockResolvedValue({
        content: JSON.stringify(validPayload),
        model: 'deepseek-chat',
      });

      const result = await service.generateAiBrief(120);
      expect(result.window).toEqual({ days: 120 });
      expect(new Date(result.generatedAt).toISOString()).toBe(result.generatedAt);
      expect(result.brief).toEqual({
        source: 'llm',
        model: 'deepseek-chat',
        ...validPayload,
      });

      expect(aiClient.completeJson).toHaveBeenCalledTimes(1);
      const [systemPrompt, userPrompt] = aiClient.completeJson.mock.calls[0] as [string, string];
      expect(systemPrompt).toContain('Chỉ được trích dẫn các con số');
      expect(systemPrompt).toContain('Không nhắc tên, email, số điện thoại');
      expect(userPrompt).toContain('"total":3');
      expect(userPrompt).toContain('"revenueVnd":"4500000100"');
      expect(userPrompt).toContain('"window":{"days":120}');
      expect(userPrompt).toContain('recommendations');
      for (const pii of [
        'Nguyễn Văn Bí Mật',
        'Trần Thị Bí Mật',
        'bi-mat@example.com',
        'toi@example.com',
        '0912345678',
        'Thiết kế đẹp, pin tốt',
        'Gọi 0912345678',
      ]) {
        expect(systemPrompt).not.toContain(pii);
        expect(userPrompt).not.toContain(pii);
      }
    });

    it('redacts contact details returned by the LLM before exposing the brief', async () => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockResolvedValue({
        content: JSON.stringify({
          ...validPayload,
          executiveSummary: 'Liên hệ hotline@example.com hoặc 0912345678 để xử lý đánh giá tiêu cực.',
          risks: ['Không gọi 0987654321 cho khách.'],
        }),
        model: 'deepseek-chat',
      });
      const result = await service.generateAiBrief(180);
      expect(result.brief.source).toBe('llm');
      expect(result.brief.executiveSummary).toContain('[liên hệ riêng]');
      expect(result.brief.executiveSummary).not.toContain('hotline@example.com');
      expect(result.brief.executiveSummary).not.toContain('0912345678');
      expect(result.brief.risks.join(' ')).not.toContain('0987654321');
    });

    it('falls back to the deterministic brief when no provider key is configured or the client returns null', async () => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockResolvedValue(null);
      const report = await service.getStrategy(90);
      const result = await service.generateAiBrief(90);
      expect(result.window).toEqual({ days: 90 });
      expect(result.brief).toEqual(report.brief);
      expect(result.brief.source).toBe('deterministic');
      expect(result.brief.model).toBeNull();
      expect(aiClient.completeJson).toHaveBeenCalledTimes(1);
    });

    it('falls back without throwing when the provider client rejects', async () => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockRejectedValue(new Error('timeout'));
      const result = await service.generateAiBrief(180);
      expect(result.brief.source).toBe('deterministic');
      expect(result.brief.model).toBeNull();
      expect(result.brief.executiveSummary.length).toBeGreaterThan(0);
    });

    it.each([
      ['empty', ''],
      ['whitespace', '   '],
      ['malformed json', '{not json'],
      ['missing arrays', JSON.stringify({ executiveSummary: 'Có tóm tắt', priorities: [] })],
      ['empty priorities', JSON.stringify({ ...validPayload, priorities: [] })],
      ['empty summary', JSON.stringify({ ...validPayload, executiveSummary: '   ' })],
      ['priority without actions', JSON.stringify({ ...validPayload, priorities: [{ title: 'A', rationale: 'B', actions: [] }] })],
    ])('falls back to deterministic brief on %s LLM output', async (_label, content) => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockResolvedValue({ content, model: 'deepseek-chat' });
      const report = await service.getStrategy(180);
      const result = await service.generateAiBrief(180);
      expect(result.brief).toEqual(report.brief);
      expect(result.brief.source).toBe('deterministic');
      expect(result.brief.model).toBeNull();
    });

    it('accepts fenced JSON output and clamps days defensively', async () => {
      const { service, aiClient } = makeHarness();
      aiClient.completeJson.mockResolvedValue({
        content: `\`\`\`json\n${JSON.stringify(validPayload)}\n\`\`\``,
        model: 'LongCat-2.5',
      });
      const result = await service.generateAiBrief(5);
      expect(result.window).toEqual({ days: 30 });
      expect(result.brief.source).toBe('llm');
      expect(result.brief.model).toBe('LongCat-2.5');
    });
  });
});
