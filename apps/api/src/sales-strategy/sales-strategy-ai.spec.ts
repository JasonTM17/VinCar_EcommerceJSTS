import { ConfigService } from '@nestjs/config';
import {
  AI_BRIEF_MAX_OUTPUT_CHARS,
  AI_BRIEF_MAX_TOKENS,
  AI_BRIEF_TIMEOUT_MS,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_LONGCAT_MODEL,
} from './sales-strategy.constants';
import { buildAiBriefPrompt, parseAiBriefPayload } from './sales-strategy-ai';
import { SalesStrategyAiClient } from './sales-strategy-ai.client';
import type { SalesStrategyReport } from './sales-strategy.types';

function config(env: Record<string, string | undefined> = {}) {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

function okResponse(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

function requestBody(fetchMock: jest.SpyInstance) {
  return JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body) as {
    model: string;
    max_tokens: number;
    temperature: number;
    stream: boolean;
    messages: Array<{ role: string; content: string }>;
  };
}

function reportFixture(): SalesStrategyReport {
  return {
    generatedAt: '2026-12-31T00:00:00.000Z',
    window: { days: 180 },
    dataQuality: {
      reviewsAnalyzed: 2,
      reviewCap: 3_000,
      truncated: false,
      modelsWithReviews: 1,
      modelsWithSales: 1,
    },
    summary: {
      reviews: {
        total: 2,
        averageRating: 4,
        distribution: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 1 },
        positiveRate: 0.5,
        neutralRate: 0,
        negativeRate: 0.5,
        replyCoverageRate: 0,
        recent90dCount: 2,
        previous90dCount: 0,
      },
      sales: {
        quotes: 2,
        orders: 1,
        deliveredOrders: 1,
        revenueVnd: '900000000',
        conversionRate: 0.5,
        averageOrderValueVnd: '900000000',
      },
      inventory: { inStockUnits: 0, allocatedUnits: 0 },
    },
    models: [
      {
        modelId: 'm1',
        slug: 'vf8',
        name: 'VF 8',
        category: 'SUV',
        review: {
          count: 2,
          averageRating: 4,
          distribution: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 1 },
          positiveRate: 0.5,
          negativeRate: 0.5,
          replyCoverageRate: 0,
          recent90dCount: 2,
          previous90dCount: 0,
          trendPct: null,
        },
        aspects: [
          { key: 'price', label: 'Giá & chi phí sở hữu', mentions: 2, positiveMentions: 1, negativeMentions: 1 },
        ],
        sales: {
          quotes: 1,
          orders: 1,
          deliveredOrders: 1,
          revenueVnd: '900000000',
          conversionRate: 1,
          averageOrderValueVnd: '900000000',
        },
        inventory: { inStockUnits: 0, allocatedUnits: 0 },
        priorityScore: 42,
      },
    ],
    topics: [
      { key: 'price', label: 'Giá & chi phí sở hữu', mentions: 2, positiveMentions: 1, negativeMentions: 1, modelSlugs: ['vf8'] },
    ],
    recommendations: [
      {
        id: 'reply-coverage',
        rank: 1,
        title: 'Tăng tỷ lệ phản hồi đánh giá',
        theme: 'service',
        severity: 'HIGH',
        confidence: 'low',
        modelSlug: null,
        modelName: null,
        summary: 'Tỷ lệ phản hồi 0%.',
        evidence: ['0/2 đánh giá đã phản hồi.'],
        actions: [{ label: 'Phản hồi đánh giá', href: '/admin/reviews' }],
        expectedImpact: 'Giảm rủi ro.',
        metrics: [{ label: 'Đã phản hồi', value: '0/2' }],
      },
    ],
    brief: {
      source: 'deterministic',
      model: null,
      executiveSummary: 'Tóm tắt.',
      priorities: [],
      risks: [],
      next30Days: [],
    },
  };
}

describe('sales strategy AI prompt and payload parsing', () => {
  it('builds a grounded Vietnamese prompt with aggregates, recommendations and no PII fields', () => {
    const report = reportFixture();
    const { system, user } = buildAiBriefPrompt(report);
    expect(system).toContain('Giám đốc kinh doanh');
    expect(system).toContain('Chỉ được trích dẫn các con số');
    expect(system).toContain('Không nhắc tên, email, số điện thoại');
    expect(system).toContain('"executiveSummary"');
    expect(user).toContain('"window":{"days":180}');
    expect(user).toContain('"revenueVnd":"900000000"');
    expect(user).toContain('"priorityScore":42');
    expect(user).toContain('"title":"Tăng tỷ lệ phản hồi đánh giá"');
    expect(user).not.toContain('"body"');
    expect(user).not.toContain('"reviewer"');
    expect(user).not.toContain('"email"');
    expect(user).not.toContain('"phone"');
    const lines = user.split('\n');
    const payload = JSON.parse(lines[1]) as Record<string, unknown>;
    expect(payload).toHaveProperty('window');
    expect(payload).toHaveProperty('summary');
    expect(payload).toHaveProperty('models');
    expect(payload).toHaveProperty('recommendations');
    expect(payload).not.toHaveProperty('brief');
  });

  it('parses valid LLM JSON, strips fences, caps arrays and redacts contact details', () => {
    const priorities = Array.from({ length: 6 }, (_, index) => ({
      title: `Ưu tiên ${index + 1}`,
      rationale: `Lý do ${index + 1}`,
      actions: ['A', 'B', 'C', 'D', 'E'],
    }));
    const content = `\`\`\`json\n${JSON.stringify({
      executiveSummary: '  Tóm tắt   có  email: hotline@example.com và số 0912345678  ',
      priorities,
      risks: Array.from({ length: 8 }, (_, index) => `Rủi ro ${index + 1}`),
      next30Days: Array.from({ length: 8 }, (_, index) => `Việc ${index + 1}`),
    })}\n\`\`\``;
    const payload = parseAiBriefPayload(content);
    expect(payload).not.toBeNull();
    expect(payload?.executiveSummary).toContain('[liên hệ riêng]');
    expect(payload?.executiveSummary).not.toContain('hotline@example.com');
    expect(payload?.executiveSummary).not.toContain('0912345678');
    expect(payload?.priorities).toHaveLength(4);
    expect(payload?.priorities[0].actions.slice(0, 3)).toEqual(['A', 'B', 'C']);
    expect(payload?.priorities[0].actions).toHaveLength(3);
    expect(payload?.risks).toHaveLength(5);
    expect(payload?.next30Days).toHaveLength(5);
  });

  it('drops invalid priority entries and invalid array items', () => {
    const payload = parseAiBriefPayload(
      JSON.stringify({
        executiveSummary: 'Tóm tắt hợp lệ',
        priorities: [
          null,
          { title: 'Thiếu hành động', rationale: 'B', actions: [] },
          { title: 'Hợp lệ', rationale: 'B', actions: ['A', 42, '  '] },
        ],
        risks: ['Rủi ro', 12, ''],
        next30Days: ['Việc'],
      }),
    );
    expect(payload).toEqual({
      executiveSummary: 'Tóm tắt hợp lệ',
      priorities: [{ title: 'Hợp lệ', rationale: 'B', actions: ['A'] }],
      risks: ['Rủi ro'],
      next30Days: ['Việc'],
    });
  });

  it.each([
    ['empty', ''],
    ['junk', 'not json'],
    ['array root', '[]'],
    ['missing priorities/risks/next30Days', JSON.stringify({ executiveSummary: 'ok' })],
    ['empty summary', JSON.stringify({ executiveSummary: '  ', priorities: [], risks: [], next30Days: [] })],
    ['no valid priority', JSON.stringify({ executiveSummary: 'ok', priorities: [null], risks: [], next30Days: [] })],
    ['non-array risks', JSON.stringify({ executiveSummary: 'ok', priorities: [{ title: 'a', rationale: 'b', actions: ['c'] }], risks: 'x', next30Days: [] })],
  ])('returns null for invalid LLM output: %s', (_label, content) => {
    expect(parseAiBriefPayload(content)).toBeNull();
  });
});

describe('SalesStrategyAiClient', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns null without calling fetch when no provider key is configured', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch');
    const client = new SalesStrategyAiClient(config({ DEEPSEEK_API_KEY: ' ', LONGCAT_API_KEY: '' }));
    expect(client.resolveProvider()).toBeNull();
    await expect(client.completeJson('system', 'user')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses DeepSeek with env overrides and returns content/model without exposing the key', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(okResponse('{"executiveSummary":"ok"}'));
    const client = new SalesStrategyAiClient(
      config({
        DEEPSEEK_API_KEY: ' deepseek-secret ',
        DEEPSEEK_BASE_URL: 'https://llm.example.test/v1/',
        DEEPSEEK_MODEL: 'deepseek-reasoner',
        LONGCAT_API_KEY: 'legacy-secret',
      }),
    );

    const result = await client.completeJson('system prompt', 'user prompt');
    expect(result).toEqual({ content: '{"executiveSummary":"ok"}', model: 'deepseek-reasoner' });
    expect(JSON.stringify(result)).not.toContain('deepseek-secret');
    expect(JSON.stringify(result)).not.toContain('legacy-secret');

    const [endpoint, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string>; signal: AbortSignal; method: string }];
    expect(endpoint).toBe('https://llm.example.test/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer deepseek-secret');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.signal).toBeDefined();
    expect(AI_BRIEF_TIMEOUT_MS).toBe(12_000);

    const body = requestBody(fetchMock);
    expect(body.model).toBe('deepseek-reasoner');
    expect(body.max_tokens).toBe(AI_BRIEF_MAX_TOKENS);
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0.2);
    expect(body.messages).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'user prompt' },
    ]);
  });

  it('uses default DeepSeek endpoint/model and falls back to LongCat when DeepSeek is unset', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => okResponse('ok'));

    const deepseek = new SalesStrategyAiClient(config({ DEEPSEEK_API_KEY: 'k' }));
    await expect(deepseek.completeJson('s', 'u')).resolves.toEqual({ content: 'ok', model: DEFAULT_DEEPSEEK_MODEL });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');

    fetchMock.mockClear();
    const longcat = new SalesStrategyAiClient(config({ LONGCAT_API_KEY: 'legacy' }));
    await expect(longcat.completeJson('s', 'u')).resolves.toEqual({ content: 'ok', model: DEFAULT_LONGCAT_MODEL });
    const [endpoint, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(endpoint).toContain('api.longcat.chat');
    expect(init.headers.Authorization).toBe('Bearer legacy');
  });

  it('returns null on HTTP errors, malformed payloads, oversized output and timeouts', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 401 }));
    const client = new SalesStrategyAiClient(config({ DEEPSEEK_API_KEY: 'k' }));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();

    fetchMock.mockResolvedValue(new Response('not json', { status: 200 }));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();

    fetchMock.mockResolvedValue(okResponse('x'.repeat(AI_BRIEF_MAX_OUTPUT_CHARS + 1)));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();

    fetchMock.mockRejectedValue(new Error('timeout'));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();

    fetchMock.mockResolvedValue(new Response('', { status: 200 }));
    await expect(client.completeJson('s', 'u')).resolves.toBeNull();
  });
});
