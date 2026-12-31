/**
 * Public API contract for `/api/v1/admin/sales-strategy`.
 *
 * Field conventions:
 * - Rate fields (`positiveRate`, `neutralRate`, `negativeRate`,
 *   `replyCoverageRate`, `conversionRate`) are fractions in 0..1 rounded to 4
 *   decimals. The frontend formats them as percentages.
 * - Money fields (`revenueVnd`, `averageOrderValueVnd`) are exact non-negative
 *   integer VND decimal strings (BigInt-safe).
 * - `averageRating` is 0 when there are no reviews, otherwise 0..5 rounded to
 *   2 decimals. `trendPct` is the relative percent change of reviews in the
 *   last 90 days vs the previous 90 days, rounded to 1 decimal, or null when
 *   the previous window had zero reviews.
 * - Review statistics cover all PUBLISHED reviews on PUBLISHED models (newest
 *   first, capped at `dataQuality.reviewCap`). Sales/quote/inventory metrics
 *   cover the requested `window.days` window for sales/quotes and current stock.
 */

export interface ReviewDistribution {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export interface StrategyWindow {
  days: number;
}

export interface DataQuality {
  reviewsAnalyzed: number;
  reviewCap: number;
  truncated: boolean;
  modelsWithReviews: number;
  modelsWithSales: number;
}

export interface ReviewSummary {
  total: number;
  averageRating: number;
  distribution: ReviewDistribution;
  positiveRate: number;
  neutralRate: number;
  negativeRate: number;
  replyCoverageRate: number;
  recent90dCount: number;
  previous90dCount: number;
}

export interface SalesSummary {
  quotes: number;
  orders: number;
  deliveredOrders: number;
  revenueVnd: string;
  conversionRate: number;
  averageOrderValueVnd: string;
}

export interface InventorySummary {
  inStockUnits: number;
  allocatedUnits: number;
}

export interface StrategySummary {
  reviews: ReviewSummary;
  sales: SalesSummary;
  inventory: InventorySummary;
}

export interface ModelReviewStats {
  count: number;
  averageRating: number;
  distribution: ReviewDistribution;
  positiveRate: number;
  negativeRate: number;
  replyCoverageRate: number;
  recent90dCount: number;
  previous90dCount: number;
  trendPct: number | null;
}

export interface AspectStat {
  key: string;
  label: string;
  mentions: number;
  positiveMentions: number;
  negativeMentions: number;
}

export interface ModelSalesStats {
  quotes: number;
  orders: number;
  deliveredOrders: number;
  revenueVnd: string;
  conversionRate: number;
  averageOrderValueVnd: string;
}

export interface ModelInventoryStats {
  inStockUnits: number;
  allocatedUnits: number;
}

export interface ModelStrategyRow {
  modelId: string;
  slug: string;
  name: string;
  category: string | null;
  review: ModelReviewStats;
  aspects: AspectStat[];
  sales: ModelSalesStats;
  inventory: ModelInventoryStats;
  priorityScore: number;
}

export interface TopicStat {
  key: string;
  label: string;
  mentions: number;
  positiveMentions: number;
  negativeMentions: number;
  modelSlugs: string[];
}

/** Computed analytics block before recommendations/brief are attached. */
export interface StrategyDataset {
  window: StrategyWindow;
  dataQuality: DataQuality;
  summary: StrategySummary;
  models: ModelStrategyRow[];
  topics: TopicStat[];
}

export type RecommendationSeverity = 'HIGH' | 'MEDIUM' | 'LOW';
export type RecommendationConfidence = 'high' | 'medium' | 'low';

export interface RecommendationAction {
  label: string;
  href: string;
}

export interface RecommendationMetric {
  label: string;
  value: string;
}

export interface StrategyRecommendation {
  id: string;
  rank: number;
  title: string;
  theme: string;
  severity: RecommendationSeverity;
  confidence: RecommendationConfidence;
  modelSlug: string | null;
  modelName: string | null;
  summary: string;
  evidence: string[];
  actions: RecommendationAction[];
  expectedImpact: string;
  metrics: RecommendationMetric[];
}

export interface StrategyPriority {
  title: string;
  rationale: string;
  actions: string[];
}

export type StrategyBriefSource = 'deterministic' | 'llm';

export interface StrategyBrief {
  source: StrategyBriefSource;
  model: string | null;
  executiveSummary: string;
  priorities: StrategyPriority[];
  risks: string[];
  next30Days: string[];
}

export type AiBriefPayload = Omit<StrategyBrief, 'source' | 'model'>;

export interface SalesStrategyReport extends StrategyDataset {
  generatedAt: string;
  recommendations: StrategyRecommendation[];
  brief: StrategyBrief;
}

export interface AiBriefResponse {
  generatedAt: string;
  window: StrategyWindow;
  brief: StrategyBrief;
}
