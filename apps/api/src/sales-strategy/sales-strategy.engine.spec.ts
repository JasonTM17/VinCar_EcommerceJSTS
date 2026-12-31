import { ALLOWED_ADMIN_ROUTES } from './sales-strategy.constants';
import {
  buildDeterministicBrief,
  buildSalesStrategy,
  buildStrategyRecommendations,
  computePriorityScore,
} from './sales-strategy.engine';
import type {
  ModelReviewStats,
  ModelStrategyRow,
  ReviewDistribution,
  StrategyDataset,
} from './sales-strategy.types';

const ZERO_DIST: ReviewDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

function makeModel(slug: string, name: string, options: {
  review?: Partial<ModelReviewStats>;
  aspects?: ModelStrategyRow['aspects'];
  sales?: Partial<ModelStrategyRow['sales']>;
  inventory?: Partial<ModelStrategyRow['inventory']>;
  category?: string | null;
} = {}): ModelStrategyRow {
  const review: ModelReviewStats = {
    count: 0,
    averageRating: 0,
    distribution: { ...ZERO_DIST },
    positiveRate: 0,
    negativeRate: 0,
    replyCoverageRate: 0,
    recent90dCount: 0,
    previous90dCount: 0,
    trendPct: null,
    ...(options.review ?? {}),
  };
  const sales = {
    quotes: 0,
    orders: 0,
    deliveredOrders: 0,
    revenueVnd: '0',
    conversionRate: 0,
    averageOrderValueVnd: '0',
    ...(options.sales ?? {}),
  };
  const inventory = { inStockUnits: 0, allocatedUnits: 0, ...(options.inventory ?? {}) };
  return {
    modelId: `id-${slug}`,
    slug,
    name,
    category: options.category ?? 'SUV',
    review,
    aspects: options.aspects ?? [],
    sales,
    inventory,
    priorityScore: 0,
  };
}

function makeDataset(overrides: Partial<StrategyDataset> = {}): StrategyDataset {
  const base: StrategyDataset = {
    window: { days: 180 },
    dataQuality: {
      reviewsAnalyzed: 0,
      reviewCap: 3_000,
      truncated: false,
      modelsWithReviews: 0,
      modelsWithSales: 0,
    },
    summary: {
      reviews: {
        total: 0,
        averageRating: 0,
        distribution: { ...ZERO_DIST },
        positiveRate: 0,
        neutralRate: 0,
        negativeRate: 0,
        replyCoverageRate: 0,
        recent90dCount: 0,
        previous90dCount: 0,
      },
      sales: {
        quotes: 0,
        orders: 0,
        deliveredOrders: 0,
        revenueVnd: '0',
        conversionRate: 0,
        averageOrderValueVnd: '0',
      },
      inventory: { inStockUnits: 0, allocatedUnits: 0 },
    },
    models: [],
    topics: [],
  };
  return {
    ...base,
    ...overrides,
    dataQuality: { ...base.dataQuality, ...(overrides.dataQuality ?? {}) },
    summary: {
      reviews: { ...base.summary.reviews, ...(overrides.summary?.reviews ?? {}) },
      sales: { ...base.summary.sales, ...(overrides.summary?.sales ?? {}) },
      inventory: { ...base.summary.inventory, ...(overrides.summary?.inventory ?? {}) },
    },
    models: overrides.models ?? base.models,
    topics: overrides.topics ?? base.topics,
  };
}

function fullModelReview(count: number, averageRating: number, distribution: ReviewDistribution, extra: Partial<ModelReviewStats> = {}): Partial<ModelReviewStats> {
  return { count, averageRating, distribution, ...extra };
}

describe('sales strategy pure engine', () => {
  it('returns zero recommendations and an honest brief for empty data', () => {
    const data = makeDataset({
      models: [makeModel('vf6', 'VF 6', { inventory: { inStockUnits: 4, allocatedUnits: 1 } })],
      summary: { inventory: { inStockUnits: 4, allocatedUnits: 1 } } as never,
    });
    const built = buildSalesStrategy(data);
    expect(built.recommendations).toEqual([]);
    expect(built.brief.source).toBe('deterministic');
    expect(built.brief.model).toBeNull();
    expect(built.brief.executiveSummary).toContain('Chưa đủ dữ liệu');
    expect(built.brief.priorities).toEqual([]);
    expect(built.brief.risks.length).toBeGreaterThan(0);
    expect(built.brief.next30Days.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(built);
    expect(serialized).not.toContain('NaN');
    expect(serialized).not.toContain('Infinity');
  });

  it('scores model priority deterministically within 0..100 and prefers riskier models', () => {
    const healthy = computePriorityScore({
      review: { negativeRate: 0.05, trendPct: 10 },
      sales: { quotes: 10, orders: 8, conversionRate: 0.8 },
      inventory: { inStockUnits: 10, allocatedUnits: 2 },
    });
    const risky = computePriorityScore({
      review: { negativeRate: 0.6, trendPct: -50 },
      sales: { quotes: 10, orders: 1, conversionRate: 0.1 },
      inventory: { inStockUnits: 0, allocatedUnits: 2 },
    });
    expect(healthy).toBeGreaterThanOrEqual(0);
    expect(healthy).toBeLessThanOrEqual(100);
    expect(risky).toBeGreaterThanOrEqual(0);
    expect(risky).toBeLessThanOrEqual(100);
    expect(risky).toBeGreaterThan(healthy);
    expect(
      computePriorityScore({
        review: { negativeRate: 0.6, trendPct: -50 },
        sales: { quotes: 10, orders: 1, conversionRate: 0.1 },
        inventory: { inStockUnits: 0, allocatedUnits: 2 },
      }),
    ).toBe(risky);
    const junk = computePriorityScore({
      review: { negativeRate: Number.NaN, trendPct: null },
      sales: { quotes: 0, orders: 0, conversionRate: 0 },
      inventory: { inStockUnits: 0, allocatedUnits: 0 },
    });
    expect(junk).toBe(0);
  });

  it('builds platform friction recommendation from actual topic numbers', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 10,
          averageRating: 3.4,
          distribution: { 1: 1, 2: 1, 3: 2, 4: 3, 5: 3 },
          positiveRate: 0.6,
          neutralRate: 0.2,
          negativeRate: 0.2,
          replyCoverageRate: 0.8,
          recent90dCount: 6,
          previous90dCount: 4,
        },
      } as never,
      topics: [
        {
          key: 'range',
          label: 'Tầm xa & sạc',
          mentions: 10,
          positiveMentions: 2,
          negativeMentions: 5,
          modelSlugs: ['vf8', 'vf9'],
        },
      ],
      models: [
        makeModel('vf8', 'VF 8', {
          review: fullModelReview(6, 3.2, { 1: 2, 2: 1, 3: 0, 4: 1, 5: 2 }),
          aspects: [{ key: 'range', label: 'Tầm xa & sạc', mentions: 5, positiveMentions: 1, negativeMentions: 4 }],
        }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const rec = recs.find((item) => item.id === 'topic-friction-range');
    expect(rec).toBeDefined();
    expect(rec?.theme).toBe('range-charging');
    expect(rec?.severity).toBe('HIGH');
    expect(rec?.confidence).toBe('medium');
    expect(rec?.modelSlug).toBeNull();
    expect(rec?.evidence.join(' ')).toContain('5/10');
    expect(rec?.evidence.join(' ')).toContain('50%');
    expect(rec?.evidence.join(' ')).toContain('VF 8');
    expect(rec?.metrics).toEqual(
      expect.arrayContaining([{ label: 'Lượt đề cập', value: '10' }]),
    );
  });

  it('builds model-specific friction and low-rating recommendations', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 5,
          averageRating: 3.4,
          distribution: { 1: 2, 2: 1, 3: 0, 4: 1, 5: 1 },
          positiveRate: 0.4,
          neutralRate: 0,
          negativeRate: 0.6,
          replyCoverageRate: 0.4,
          recent90dCount: 5,
          previous90dCount: 0,
        },
      } as never,
      models: [
        makeModel('vf8', 'VF 8', {
          review: fullModelReview(5, 3.4, { 1: 2, 2: 1, 3: 0, 4: 1, 5: 1 }, { negativeRate: 0.6, replyCoverageRate: 0.4 }),
          aspects: [{ key: 'price', label: 'Giá & chi phí sở hữu', mentions: 4, positiveMentions: 1, negativeMentions: 3 }],
          sales: { quotes: 5, orders: 2, deliveredOrders: 1, conversionRate: 0.4, revenueVnd: '900000000' },
        }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const friction = recs.find((item) => item.id === 'model-friction-vf8-price');
    expect(friction).toBeDefined();
    expect(friction?.theme).toBe('pricing');
    expect(friction?.modelSlug).toBe('vf8');
    expect(friction?.modelName).toBe('VF 8');
    expect(friction?.severity).toBe('HIGH');
    expect(friction?.evidence.join(' ')).toContain('3/4');
    expect(friction?.evidence.join(' ')).toContain('2 đơn');
    expect(recs.find((item) => item.id === 'low-rating-vf8')).toBeDefined();
  });

  it('amplifies a strongly positive topic for marketing', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 8,
          averageRating: 4.7,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 6 },
          positiveRate: 1,
          neutralRate: 0,
          negativeRate: 0,
          replyCoverageRate: 0.9,
          recent90dCount: 8,
          previous90dCount: 0,
        },
      } as never,
      topics: [
        {
          key: 'design',
          label: 'Thiết kế & công nghệ',
          mentions: 6,
          positiveMentions: 5,
          negativeMentions: 0,
          modelSlugs: ['vf5'],
        },
      ],
      models: [
        makeModel('vf5', 'VF 5', {
          review: fullModelReview(8, 4.7, { 1: 0, 2: 0, 3: 0, 4: 2, 5: 6 }, { positiveRate: 1, replyCoverageRate: 0.9 }),
          aspects: [{ key: 'design', label: 'Thiết kế & công nghệ', mentions: 6, positiveMentions: 5, negativeMentions: 0 }],
        }),
      ],
    });
    const rec = buildStrategyRecommendations(data).find((item) => item.id === 'amplify-strength-design');
    expect(rec).toBeDefined();
    expect(rec?.theme).toBe('marketing');
    expect(rec?.severity).toBe('LOW');
    expect(rec?.actions.map((action) => action.href)).toEqual(expect.arrayContaining(['/admin/cms', '/admin/marketing']));
    expect(rec?.summary).toContain('5/6');
  });

  it('flags low reply coverage and models missing reviews', () => {
    const data = makeDataset({
      dataQuality: { reviewsAnalyzed: 6, modelsWithReviews: 1, modelsWithSales: 0 } as never,
      summary: {
        reviews: {
          total: 10,
          averageRating: 4.2,
          distribution: { 1: 0, 2: 0, 3: 1, 4: 4, 5: 5 },
          positiveRate: 0.9,
          neutralRate: 0.1,
          negativeRate: 0,
          replyCoverageRate: 0.2,
          recent90dCount: 6,
          previous90dCount: 4,
        },
      } as never,
      models: [
        makeModel('vf5', 'VF 5', {
          review: fullModelReview(10, 4.2, { 1: 0, 2: 0, 3: 1, 4: 4, 5: 5 }, { replyCoverageRate: 0.2 }),
        }),
        makeModel('vf6', 'VF 6'),
        makeModel('vf7', 'VF 7'),
        makeModel('vf8', 'VF 8'),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const reply = recs.find((item) => item.id === 'reply-coverage');
    expect(reply).toBeDefined();
    expect(reply?.severity).toBe('HIGH');
    expect(reply?.summary).toContain('2/10');
    expect(reply?.summary).toContain('20%');
    expect(recs.find((item) => item.id === 'review-coverage-models')).toBeDefined();
  });

  it('flags a declining 90-day review trend', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 8,
          averageRating: 4.1,
          distribution: { 1: 1, 2: 0, 3: 1, 4: 2, 5: 4 },
          positiveRate: 0.75,
          neutralRate: 0.125,
          negativeRate: 0.125,
          replyCoverageRate: 0.9,
          recent90dCount: 2,
          previous90dCount: 6,
        },
      } as never,
      models: [
        makeModel('vf8', 'VF 8', {
          review: fullModelReview(
            8,
            4.1,
            { 1: 1, 2: 0, 3: 1, 4: 2, 5: 4 },
            { recent90dCount: 2, previous90dCount: 6, trendPct: -66.7, replyCoverageRate: 0.9 },
          ),
        }),
      ],
    });
    const rec = buildStrategyRecommendations(data).find((item) => item.id === 'review-trend-vf8');
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe('HIGH');
    expect(rec?.summary).toContain('-66.7%');
    expect(rec?.evidence.join(' ')).toContain('2 đánh giá');
    expect(rec?.evidence.join(' ')).toContain('6 đánh giá');
  });

  it('flags quote-to-order conversion gaps at platform and model level', () => {
    const data = makeDataset({
      summary: {
        sales: {
          quotes: 10,
          orders: 2,
          deliveredOrders: 1,
          revenueVnd: '2000000000',
          conversionRate: 0.2,
          averageOrderValueVnd: '1000000000',
        },
      } as never,
      models: [
        makeModel('vf8', 'VF 8', {
          sales: { quotes: 4, orders: 2, deliveredOrders: 1, revenueVnd: '2000000000', conversionRate: 0.5, averageOrderValueVnd: '1000000000' },
        }),
        makeModel('vf7', 'VF 7', {
          sales: { quotes: 3, orders: 0, deliveredOrders: 0, revenueVnd: '0', conversionRate: 0, averageOrderValueVnd: '0' },
        }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const platformRec = recs.find((item) => item.id === 'quote-conversion');
    expect(platformRec).toBeDefined();
    expect(platformRec?.severity).toBe('HIGH');
    expect(platformRec?.summary).toContain('2/10');
    expect(platformRec?.summary).toContain('20%');
    expect(platformRec?.evidence.join(' ')).toContain('₫');
    expect(recs.find((item) => item.id === 'model-conversion-vf7')).toBeDefined();
  });

  it('flags stock-out, low stock and dead stock with honest inventory wording', () => {
    const data = makeDataset({
      summary: {
        sales: {
          quotes: 6,
          orders: 5,
          deliveredOrders: 3,
          revenueVnd: '5000000000',
          conversionRate: 0.8333,
          averageOrderValueVnd: '1000000000',
        },
      } as never,
      models: [
        makeModel('vf8', 'VF 8', {
          sales: { quotes: 3, orders: 2, deliveredOrders: 1, conversionRate: 0.6667, revenueVnd: '2000000000' },
          inventory: { inStockUnits: 0, allocatedUnits: 1 },
        }),
        makeModel('vf9', 'VF 9', {
          sales: { quotes: 4, orders: 3, deliveredOrders: 2, conversionRate: 0.75, revenueVnd: '3000000000' },
          inventory: { inStockUnits: 1, allocatedUnits: 1 },
        }),
        makeModel('vf6', 'VF 6', { inventory: { inStockUnits: 4, allocatedUnits: 0 } }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const stockout = recs.find((item) => item.id === 'stockout-vf8');
    expect(stockout?.severity).toBe('HIGH');
    expect(stockout?.evidence.join(' ')).toContain('0 xe IN_STOCK');
    expect(recs.find((item) => item.id === 'low-stock-vf9')).toBeDefined();
    const dead = recs.find((item) => item.id === 'dead-stock');
    expect(dead?.summary).toContain('1 mẫu xe');
    expect(dead?.summary).toContain('4 xe IN_STOCK');
  });

  it('scales the best seller and solicits reviews for sales without reviews', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 4,
          averageRating: 4.6,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 3 },
          positiveRate: 1,
          neutralRate: 0,
          negativeRate: 0,
          replyCoverageRate: 1,
          recent90dCount: 4,
          previous90dCount: 0,
        },
        sales: {
          quotes: 8,
          orders: 6,
          deliveredOrders: 4,
          revenueVnd: '6000000000',
          conversionRate: 0.75,
          averageOrderValueVnd: '1000000000',
        },
      } as never,
      models: [
        makeModel('vf5', 'VF 5', {
          review: fullModelReview(4, 4.6, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 3 }, { positiveRate: 1, replyCoverageRate: 1 }),
          sales: { quotes: 5, orders: 4, deliveredOrders: 3, revenueVnd: '4000000000', conversionRate: 0.8, averageOrderValueVnd: '1000000000' },
          inventory: { inStockUnits: 5 },
        }),
        makeModel('vf6', 'VF 6', {
          sales: { quotes: 3, orders: 2, deliveredOrders: 1, revenueVnd: '2000000000', conversionRate: 0.6667, averageOrderValueVnd: '1000000000' },
          inventory: { inStockUnits: 3 },
        }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const best = recs.find((item) => item.id === 'scale-best-seller-vf5');
    expect(best).toBeDefined();
    expect(best?.theme).toBe('growth');
    expect(best?.evidence.join(' ')).toContain('4.000.000.000 ₫');
    expect(recs.find((item) => item.id === 'sales-without-reviews')).toBeDefined();
  });

  it('falls back to overall negative sentiment when no topic crossed the friction threshold', () => {
    const data = makeDataset({
      summary: {
        reviews: {
          total: 10,
          averageRating: 2.5,
          distribution: { 1: 3, 2: 2, 3: 0, 4: 2, 5: 3 },
          positiveRate: 0.5,
          neutralRate: 0,
          negativeRate: 0.5,
          replyCoverageRate: 0.9,
          recent90dCount: 10,
          previous90dCount: 0,
        },
      } as never,
      models: [],
    });
    const rec = buildStrategyRecommendations(data).find((item) => item.id === 'overall-negative-sentiment');
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe('HIGH');
    expect(rec?.summary).toContain('5/10');
    expect(rec?.summary).toContain('50%');
  });

  it('caps recommendations at 12, assigns sequential ranks, and only emits allowlisted internal hrefs', () => {
    const data = makeDataset({
      window: { days: 90 },
      dataQuality: { reviewsAnalyzed: 20, modelsWithReviews: 3, modelsWithSales: 3 } as never,
      summary: {
        reviews: {
          total: 20,
          averageRating: 3.55,
          distribution: { 1: 3, 2: 3, 3: 2, 4: 4, 5: 8 },
          positiveRate: 0.6,
          neutralRate: 0.1,
          negativeRate: 0.3,
          replyCoverageRate: 0.35,
          recent90dCount: 8,
          previous90dCount: 5,
        },
        sales: {
          quotes: 22,
          orders: 9,
          deliveredOrders: 6,
          revenueVnd: '6300000000',
          conversionRate: 0.4091,
          averageOrderValueVnd: '700000000',
        },
        inventory: { inStockUnits: 9, allocatedUnits: 3 },
      } as never,
      topics: [
        { key: 'range', label: 'Tầm xa & sạc', mentions: 5, positiveMentions: 1, negativeMentions: 4, modelSlugs: ['vf8', 'vf9'] },
        { key: 'design', label: 'Thiết kế & công nghệ', mentions: 4, positiveMentions: 4, negativeMentions: 0, modelSlugs: ['vf5'] },
        { key: 'price', label: 'Giá & chi phí sở hữu', mentions: 4, positiveMentions: 0, negativeMentions: 3, modelSlugs: ['vf8'] },
      ],
      models: [
        makeModel('vf8', 'VF 8', {
          review: fullModelReview(10, 3.2, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 }, { negativeRate: 0.4, positiveRate: 0.4, replyCoverageRate: 0.1, recent90dCount: 6, previous90dCount: 2 }),
          aspects: [
            { key: 'price', label: 'Giá & chi phí sở hữu', mentions: 4, positiveMentions: 0, negativeMentions: 3 },
            { key: 'range', label: 'Tầm xa & sạc', mentions: 3, positiveMentions: 1, negativeMentions: 2 },
          ],
          sales: { quotes: 10, orders: 2, deliveredOrders: 1, revenueVnd: '900000000', conversionRate: 0.2, averageOrderValueVnd: '450000000' },
          inventory: { inStockUnits: 0, allocatedUnits: 2 },
        }),
        makeModel('vf9', 'VF 9', {
          review: fullModelReview(4, 3.6, { 1: 1, 2: 1, 3: 0, 4: 1, 5: 1 }, { negativeRate: 0.5, positiveRate: 0.5, replyCoverageRate: 0.5, recent90dCount: 1, previous90dCount: 3, trendPct: -66.7 }),
          aspects: [{ key: 'range', label: 'Tầm xa & sạc', mentions: 2, positiveMentions: 0, negativeMentions: 2 }],
          sales: { quotes: 4, orders: 3, deliveredOrders: 2, revenueVnd: '3000000000', conversionRate: 0.75, averageOrderValueVnd: '1000000000' },
          inventory: { inStockUnits: 1, allocatedUnits: 1 },
        }),
        makeModel('vf5', 'VF 5', {
          review: fullModelReview(6, 4.8, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 5 }, { positiveRate: 1, replyCoverageRate: 0.67, recent90dCount: 1, previous90dCount: 0 }),
          aspects: [
            { key: 'design', label: 'Thiết kế & công nghệ', mentions: 4, positiveMentions: 4, negativeMentions: 0 },
            { key: 'range', label: 'Tầm xa & sạc', mentions: 2, positiveMentions: 2, negativeMentions: 0 },
          ],
          sales: { quotes: 6, orders: 4, deliveredOrders: 3, revenueVnd: '2400000000', conversionRate: 0.6667, averageOrderValueVnd: '600000000' },
          inventory: { inStockUnits: 5 },
        }),
        makeModel('vf6', 'VF 6', { inventory: { inStockUnits: 3 } }),
        makeModel('vf7', 'VF 7', { sales: { quotes: 2, orders: 0 } }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    expect(recs.length).toBeGreaterThanOrEqual(6);
    expect(recs.length).toBeLessThanOrEqual(12);
    expect(recs.map((item) => item.rank)).toEqual(recs.map((_, index) => index + 1));
    expect(new Set(recs.map((item) => item.id)).size).toBe(recs.length);
    const allowed = new Set<string>(ALLOWED_ADMIN_ROUTES);
    for (const rec of recs) {
      expect(rec.actions.length).toBeGreaterThan(0);
      for (const action of rec.actions) {
        expect(allowed.has(action.href)).toBe(true);
      }
      expect(rec.evidence.length).toBeGreaterThan(0);
      expect(rec.summary.length).toBeGreaterThan(0);
      for (const text of [rec.title, rec.summary, ...rec.evidence, rec.expectedImpact]) {
        expect(text).not.toMatch(/NaN|Infinity/);
      }
      if (rec.modelSlug) expect(rec.modelName).toBeTruthy();
    }
    expect(buildStrategyRecommendations(data)).toEqual(recs);
  });

  it('builds a deterministic brief with priorities from top recommendations and truncation risk', () => {
    const data = makeDataset({
      dataQuality: { reviewsAnalyzed: 3_000, truncated: true } as never,
      summary: {
        reviews: {
          total: 10,
          averageRating: 3.2,
          distribution: { 1: 2, 2: 2, 3: 1, 4: 2, 5: 3 },
          positiveRate: 0.5,
          neutralRate: 0.1,
          negativeRate: 0.4,
          replyCoverageRate: 0.3,
          recent90dCount: 6,
          previous90dCount: 4,
        },
      } as never,
      topics: [
        { key: 'price', label: 'Giá & chi phí sở hữu', mentions: 6, positiveMentions: 1, negativeMentions: 4, modelSlugs: ['vf8'] },
      ],
      models: [
        makeModel('vf8', 'VF 8', {
          review: fullModelReview(10, 3.2, { 1: 2, 2: 2, 3: 1, 4: 2, 5: 3 }, { negativeRate: 0.4, replyCoverageRate: 0.3 }),
          aspects: [{ key: 'price', label: 'Giá & chi phí sở hữu', mentions: 6, positiveMentions: 1, negativeMentions: 4 }],
        }),
      ],
    });
    const recs = buildStrategyRecommendations(data);
    const brief = buildDeterministicBrief(data, recs);
    expect(brief.source).toBe('deterministic');
    expect(brief.model).toBeNull();
    expect(brief.executiveSummary).toContain('10 đánh giá công khai');
    expect(brief.executiveSummary).toContain('3000');
    expect(brief.priorities.length).toBeGreaterThan(0);
    expect(brief.priorities[0].title).toBe(recs[0].title);
    expect(brief.priorities[0].actions[0]).toContain('/admin/');
    expect(brief.risks.join(' ')).toContain('3000');
    expect(brief.risks.join(' ')).toContain('40%');
    expect(brief.next30Days.length).toBeGreaterThan(0);
  });
});
