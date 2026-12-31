import { Injectable } from '@nestjs/common';
import { analyzeReviewPsychology } from '../rag/rag-review-digest';
import { PrismaService } from '../prisma/prisma.service';
import {
  MS_PER_DAY,
  PUBLISHED_MODEL_CAP,
  REVIEW_CAP,
  TREND_WINDOW_DAYS,
} from './sales-strategy.constants';
import { clampWindowDays } from './sales-strategy.dto';
import {
  buildAiBriefPrompt,
  buildLlmBrief,
  parseAiBriefPayload,
} from './sales-strategy-ai';
import { SalesStrategyAiClient } from './sales-strategy-ai.client';
import {
  buildSalesStrategy,
  computePriorityScore,
} from './sales-strategy.engine';
import type {
  AiBriefResponse,
  AspectStat,
  DataQuality,
  InventorySummary,
  ModelInventoryStats,
  ModelReviewStats,
  ModelSalesStats,
  ModelStrategyRow,
  ReviewDistribution,
  ReviewSummary,
  SalesStrategyReport,
  SalesSummary,
  StrategyBrief,
  StrategyDataset,
  StrategyWindow,
  TopicStat,
} from './sales-strategy.types';

type ReviewRow = {
  rating: number;
  body: string;
  createdAt: Date | string;
  adminReply: string | null;
  vehicleModel: { id: string; name: string; slug: string; category: string | null };
};

type PublishedModel = {
  id: string;
  name: string;
  slug: string;
  category: string | null;
};

type InventoryGroupRow = {
  modelId: string;
  status: string;
  _count: { _all: number };
};

type OrderAggRow = {
  modelSlug: string | null;
  modelName: string | null;
  orders: number | string | null;
  deliveredOrders: number | string | null;
  revenueVnd: string | bigint | null;
};

type QuoteAggRow = {
  modelSlug: string | null;
  modelName: string | null;
  quotes: number | string | null;
};

type SalesAccumulator = { orders: number; deliveredOrders: number; revenueVnd: bigint };

function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function fraction(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return roundTo(clamp01(numerator / denominator), 4);
}

function nonNegInt(value: unknown): number {
  if (typeof value === 'bigint') {
    if (value <= 0n) return 0;
    const max = BigInt(Number.MAX_SAFE_INTEGER);
    return Number(value > max ? max : value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(Math.trunc(value), Number.MAX_SAFE_INTEGER);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

function nonNegBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value < 0n ? 0n : value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0n;
    return BigInt(Math.trunc(value));
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    try {
      return BigInt(value.trim());
    } catch {
      return 0n;
    }
  }
  return 0n;
}

function timeOf(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function hasReply(row: { adminReply: string | null | undefined }): boolean {
  return typeof row.adminReply === 'string' && row.adminReply.trim() !== '';
}

function serializeDistribution(distribution: Record<'1' | '2' | '3' | '4' | '5', number>): ReviewDistribution {
  return {
    1: nonNegInt(distribution['1']),
    2: nonNegInt(distribution['2']),
    3: nonNegInt(distribution['3']),
    4: nonNegInt(distribution['4']),
    5: nonNegInt(distribution['5']),
  };
}

function cleanOptionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function emptySales(): SalesSummary {
  return {
    quotes: 0,
    orders: 0,
    deliveredOrders: 0,
    revenueVnd: '0',
    conversionRate: 0,
    averageOrderValueVnd: '0',
  };
}

@Injectable()
export class SalesStrategyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiClient: SalesStrategyAiClient,
  ) {}

  /** Bounded read-only report used by GET /admin/sales-strategy. */
  async getStrategy(daysInput: number): Promise<SalesStrategyReport> {
    const days = clampWindowDays(daysInput);
    return this.buildReport(days);
  }

  /**
   * AI-assisted brief. Always computes the deterministic report first; any
   * provider/key/parse failure returns the deterministic brief with source
   * `deterministic`, never an exception from the AI path.
   */
  async generateAiBrief(daysInput: number): Promise<AiBriefResponse> {
    const days = clampWindowDays(daysInput);
    const report = await this.buildReport(days);
    const fallback: AiBriefResponse = {
      generatedAt: report.generatedAt,
      window: report.window,
      brief: report.brief,
    };

    try {
      const prompts = buildAiBriefPrompt(report);
      const completion = await this.aiClient.completeJson(prompts.system, prompts.user);
      if (!completion) return fallback;
      const payload = parseAiBriefPayload(completion.content);
      if (!payload) return fallback;
      return {
        generatedAt: report.generatedAt,
        window: report.window,
        brief: buildLlmBrief(payload, completion.model),
      };
    } catch {
      return fallback;
    }
  }

  private async buildReport(days: number): Promise<SalesStrategyReport> {
    const now = new Date();
    const nowMs = now.getTime();
    const from = new Date(nowMs - days * MS_PER_DAY);
    const recentStartMs = nowMs - TREND_WINDOW_DAYS * MS_PER_DAY;
    const previousStartMs = nowMs - 2 * TREND_WINDOW_DAYS * MS_PER_DAY;

    const [reviewRows, publishedModels, inventoryGroups, orderRows, quoteRows] = await Promise.all([
      this.prisma.vehicleReview.findMany({
        where: { status: 'PUBLISHED', vehicleModel: { status: 'PUBLISHED' } },
        select: {
          rating: true,
          body: true,
          createdAt: true,
          adminReply: true,
          vehicleModel: { select: { id: true, name: true, slug: true, category: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: REVIEW_CAP,
      }),
      this.prisma.vehicleModel.findMany({
        where: { status: 'PUBLISHED' },
        select: { id: true, name: true, slug: true, category: true },
        orderBy: { slug: 'asc' },
        take: PUBLISHED_MODEL_CAP,
      }),
      this.prisma.vehicleUnit.groupBy({
        by: ['modelId', 'status'],
        where: { status: { in: ['IN_STOCK', 'ALLOCATED'] } },
        _count: { _all: true },
      }),
      // Attribution mirrors analytics.series topVehicles: snapshot configuration
      // slug first, then the trim relation. Revenue is amountVnd - discountVnd,
      // floored at 0, and cancelled orders never count.
      this.prisma.$queryRaw<OrderAggRow[]>`
        SELECT
          COALESCE(
            CASE
              WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelSlug') = 'string'
                   AND btrim(q."snapshot" -> 'configuration' ->> 'modelSlug') <> ''
              THEN btrim(q."snapshot" -> 'configuration' ->> 'modelSlug')
              ELSE NULL
            END,
            vm.slug
          ) AS "modelSlug",
          CASE
            WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelName') = 'string'
                 AND btrim(q."snapshot" -> 'configuration' ->> 'modelName') <> ''
            THEN btrim(q."snapshot" -> 'configuration' ->> 'modelName')
            ELSE 'Không xác định'
          END AS "modelName",
          COUNT(*)::int AS "orders",
          (COUNT(*) FILTER (WHERE o."status" = 'DELIVERED'))::int AS "deliveredOrders",
          COALESCE(SUM(GREATEST(o."amountVnd" - o."discountVnd", 0::bigint)), 0::bigint)::text AS "revenueVnd"
        FROM "Order" o
        JOIN "Quote" q ON q."id" = o."quoteId"
        LEFT JOIN "VehicleTrim" vt ON vt."id" = q."snapshot" -> 'configuration' ->> 'trimId'
        LEFT JOIN "VehicleModel" vm ON vm."id" = vt."modelId"
        WHERE o."createdAt" >= ${from} AND o."createdAt" <= ${now} AND o."status" <> 'CANCELLED'
        GROUP BY 1, 2
        ORDER BY 1 NULLS LAST, 2 ASC
      `,
      this.prisma.$queryRaw<QuoteAggRow[]>`
        SELECT
          COALESCE(
            CASE
              WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelSlug') = 'string'
                   AND btrim(q."snapshot" -> 'configuration' ->> 'modelSlug') <> ''
              THEN btrim(q."snapshot" -> 'configuration' ->> 'modelSlug')
              ELSE NULL
            END,
            vm.slug
          ) AS "modelSlug",
          CASE
            WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelName') = 'string'
                 AND btrim(q."snapshot" -> 'configuration' ->> 'modelName') <> ''
            THEN btrim(q."snapshot" -> 'configuration' ->> 'modelName')
            ELSE 'Không xác định'
          END AS "modelName",
          COUNT(*)::int AS "quotes"
        FROM "Quote" q
        LEFT JOIN "VehicleTrim" vt ON vt."id" = q."snapshot" -> 'configuration' ->> 'trimId'
        LEFT JOIN "VehicleModel" vm ON vm."id" = vt."modelId"
        WHERE q."createdAt" >= ${from} AND q."createdAt" <= ${now}
        GROUP BY 1, 2
        ORDER BY 1 NULLS LAST, 2 ASC
      `,
    ]);

    // ---- Reviews (published reviews on published models, newest first, capped) ----
    const validReviewRows = reviewRows.filter(
      (row) => Number.isInteger(row.rating) && row.rating >= 1 && row.rating <= 5,
    ) as ReviewRow[];
    const reviewFacts = validReviewRows.map((row) => ({
      rating: row.rating,
      body: typeof row.body === 'string' ? row.body : '',
      createdAt: row.createdAt,
    }));
    const platform = analyzeReviewPsychology(reviewFacts);
    const totalReviews = platform.count;
    const platformDistribution = serializeDistribution(platform.distribution);
    const repliedTotal = validReviewRows.filter(hasReply).length;
    const recent90dCount = validReviewRows.filter((row) => timeOf(row.createdAt) >= recentStartMs).length;
    const previous90dCount = validReviewRows.filter((row) => {
      const created = timeOf(row.createdAt);
      return created >= previousStartMs && created < recentStartMs;
    }).length;

    const reviewSummary: ReviewSummary = {
      total: totalReviews,
      averageRating: roundTo(platform.averageRating, 2),
      distribution: platformDistribution,
      positiveRate: fraction(platformDistribution[4] + platformDistribution[5], totalReviews),
      neutralRate: fraction(platformDistribution[3], totalReviews),
      negativeRate: fraction(platformDistribution[1] + platformDistribution[2], totalReviews),
      replyCoverageRate: fraction(repliedTotal, totalReviews),
      recent90dCount,
      previous90dCount,
    };

    const reviewsByModelId = new Map<string, ReviewRow[]>();
    for (const row of validReviewRows) {
      const list = reviewsByModelId.get(row.vehicleModel.id) ?? [];
      list.push(row);
      reviewsByModelId.set(row.vehicleModel.id, list);
    }

    // ---- Sales attribution maps (summary includes unmatched rows too) ----
    const nameCounts = new Map<string, number>();
    for (const model of publishedModels) {
      nameCounts.set(model.name, (nameCounts.get(model.name) ?? 0) + 1);
    }
    const uniqueSlugByName = new Map<string, string>();
    for (const model of publishedModels) {
      if (nameCounts.get(model.name) === 1) uniqueSlugByName.set(model.name, model.slug);
    }
    const publishedSlugs = new Set(publishedModels.map((model) => model.slug));
    const resolveModelSlug = (rawSlug: string | null, rawName: unknown): string | null => {
      const slug = cleanOptionalText(rawSlug);
      if (slug) return slug;
      const name = cleanOptionalText(rawName);
      if (!name) return null;
      return uniqueSlugByName.get(name) ?? null;
    };

    const ordersBySlug = new Map<string, SalesAccumulator>();
    let summaryOrders = 0;
    let summaryDelivered = 0;
    let summaryRevenue = 0n;
    for (const row of orderRows ?? []) {
      const orders = nonNegInt(row.orders);
      const deliveredOrders = Math.min(orders, nonNegInt(row.deliveredOrders));
      const revenueVnd = nonNegBigInt(row.revenueVnd);
      summaryOrders += orders;
      summaryDelivered += deliveredOrders;
      summaryRevenue += revenueVnd;
      const slug = resolveModelSlug(row.modelSlug, row.modelName);
      if (!slug || !publishedSlugs.has(slug)) continue;
      const current = ordersBySlug.get(slug) ?? { orders: 0, deliveredOrders: 0, revenueVnd: 0n };
      current.orders += orders;
      current.deliveredOrders += deliveredOrders;
      current.revenueVnd += revenueVnd;
      ordersBySlug.set(slug, current);
    }

    const quotesBySlug = new Map<string, number>();
    let summaryQuotes = 0;
    for (const row of quoteRows ?? []) {
      const quotes = nonNegInt(row.quotes);
      summaryQuotes += quotes;
      const slug = resolveModelSlug(row.modelSlug, row.modelName);
      if (!slug || !publishedSlugs.has(slug)) continue;
      quotesBySlug.set(slug, (quotesBySlug.get(slug) ?? 0) + quotes);
    }

    const summarySales: SalesSummary =
      summaryQuotes === 0 && summaryOrders === 0 && summaryRevenue === 0n
        ? emptySales()
        : {
            quotes: summaryQuotes,
            orders: summaryOrders,
            deliveredOrders: summaryDelivered,
            revenueVnd: summaryRevenue.toString(),
            conversionRate: fraction(summaryOrders, summaryQuotes),
            averageOrderValueVnd:
              summaryOrders > 0 ? (summaryRevenue / BigInt(summaryOrders)).toString() : '0',
          };

    // ---- Inventory (current stock per published model) ----
    const inventoryByModelId = new Map<string, ModelInventoryStats>();
    for (const group of inventoryGroups ?? []) {
      const current = inventoryByModelId.get(group.modelId) ?? { inStockUnits: 0, allocatedUnits: 0 };
      const count = nonNegInt(group._count?._all);
      if (group.status === 'IN_STOCK') current.inStockUnits += count;
      else if (group.status === 'ALLOCATED') current.allocatedUnits += count;
      inventoryByModelId.set(group.modelId, current);
    }

    // ---- Per-model rows (all published models, including zero data) ----
    const unsortedModels: ModelStrategyRow[] = (publishedModels as PublishedModel[]).map((model) => {
      const rows = reviewsByModelId.get(model.id) ?? [];
      const facts = rows.map((row) => ({
        rating: row.rating,
        body: typeof row.body === 'string' ? row.body : '',
        createdAt: row.createdAt,
      }));
      const analysis = analyzeReviewPsychology(facts);
      const distribution = serializeDistribution(analysis.distribution);
      const modelRecent = rows.filter((row) => timeOf(row.createdAt) >= recentStartMs).length;
      const modelPrevious = rows.filter((row) => {
        const created = timeOf(row.createdAt);
        return created >= previousStartMs && created < recentStartMs;
      }).length;
      const modelCount = analysis.count;
      const review: ModelReviewStats = {
        count: modelCount,
        averageRating: roundTo(analysis.averageRating, 2),
        distribution,
        positiveRate: fraction(distribution[4] + distribution[5], modelCount),
        negativeRate: fraction(distribution[1] + distribution[2], modelCount),
        replyCoverageRate: fraction(rows.filter(hasReply).length, modelCount),
        recent90dCount: modelRecent,
        previous90dCount: modelPrevious,
        trendPct: modelPrevious > 0 ? roundTo(((modelRecent - modelPrevious) / modelPrevious) * 100, 1) : null,
      };
      const aspects: AspectStat[] = analysis.aspects.map((aspect) => ({
        key: aspect.key,
        label: aspect.label,
        mentions: nonNegInt(aspect.mentions),
        positiveMentions: nonNegInt(aspect.positive),
        negativeMentions: nonNegInt(aspect.negative),
      }));

      const salesAcc = ordersBySlug.get(model.slug) ?? { orders: 0, deliveredOrders: 0, revenueVnd: 0n };
      const quotes = quotesBySlug.get(model.slug) ?? 0;
      const sales: ModelSalesStats = {
        quotes,
        orders: salesAcc.orders,
        deliveredOrders: salesAcc.deliveredOrders,
        revenueVnd: salesAcc.revenueVnd.toString(),
        conversionRate: fraction(salesAcc.orders, quotes),
        averageOrderValueVnd:
          salesAcc.orders > 0 ? (salesAcc.revenueVnd / BigInt(salesAcc.orders)).toString() : '0',
      };
      const inventory = inventoryByModelId.get(model.id) ?? { inStockUnits: 0, allocatedUnits: 0 };

      return {
        modelId: model.id,
        slug: model.slug,
        name: model.name,
        category: model.category ?? null,
        review,
        aspects,
        sales,
        inventory,
        priorityScore: computePriorityScore({ review, sales, inventory }),
      };
    });

    const models = unsortedModels
      .slice()
      .sort((left, right) => right.priorityScore - left.priorityScore || left.slug.localeCompare(right.slug));

    const summaryInventory: InventorySummary = {
      inStockUnits: models.reduce((sum, model) => sum + model.inventory.inStockUnits, 0),
      allocatedUnits: models.reduce((sum, model) => sum + model.inventory.allocatedUnits, 0),
    };

    // ---- Topics aggregated from platform aspect analysis ----
    const slugsByTopic = new Map<string, Set<string>>();
    for (const model of models) {
      for (const aspect of model.aspects) {
        const set = slugsByTopic.get(aspect.key) ?? new Set<string>();
        set.add(model.slug);
        slugsByTopic.set(aspect.key, set);
      }
    }
    const topics: TopicStat[] = platform.aspects.map((aspect) => ({
      key: aspect.key,
      label: aspect.label,
      mentions: nonNegInt(aspect.mentions),
      positiveMentions: nonNegInt(aspect.positive),
      negativeMentions: nonNegInt(aspect.negative),
      modelSlugs: [...(slugsByTopic.get(aspect.key) ?? new Set<string>())].sort(),
    }));

    const dataQuality: DataQuality = {
      reviewsAnalyzed: totalReviews,
      reviewCap: REVIEW_CAP,
      truncated: reviewRows.length >= REVIEW_CAP,
      modelsWithReviews: models.filter((model) => model.review.count > 0).length,
      modelsWithSales: models.filter((model) => model.sales.orders > 0).length,
    };

    const window: StrategyWindow = { days };
    const dataset: StrategyDataset = {
      window,
      dataQuality,
      summary: {
        reviews: reviewSummary,
        sales: summarySales,
        inventory: summaryInventory,
      },
      models,
      topics,
    };

    const built = buildSalesStrategy(dataset);
    return {
      generatedAt: now.toISOString(),
      window,
      dataQuality,
      summary: dataset.summary,
      models,
      topics,
      recommendations: built.recommendations,
      brief: built.brief as StrategyBrief,
    };
  }
}
