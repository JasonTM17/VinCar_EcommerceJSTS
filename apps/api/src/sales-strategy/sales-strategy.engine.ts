/**
 * Pure deterministic sales-strategy engine.
 *
 * No clock, randomness, I/O or floats on money: every recommendation is a
 * deterministic function of the bounded aggregates in `StrategyDataset`.
 * Evidence strings quote the computed numbers and anonymized aspect themes
 * only; no raw review text, reviewer name, email, phone or user id is read
 * here. Action hrefs are restricted to existing internal admin routes.
 */

import { formatVndVi } from '../notifications/notification-copy';
import { MAX_RECOMMENDATIONS } from './sales-strategy.constants';
import type {
  AspectStat,
  ModelInventoryStats,
  ModelReviewStats,
  ModelSalesStats,
  ModelStrategyRow,
  RecommendationAction,
  RecommendationConfidence,
  RecommendationMetric,
  RecommendationSeverity,
  StrategyBrief,
  StrategyDataset,
  StrategyPriority,
  StrategyRecommendation,
} from './sales-strategy.types';

const ASPECT_THEMES: Record<string, string> = {
  price: 'pricing',
  range: 'range-charging',
  family: 'family-space',
  service: 'service',
  warranty: 'service',
  safety: 'safety',
  design: 'design-technology',
  performance: 'driving-experience',
  resale: 'resale-value',
};

export function themeForAspect(key: string): string {
  return ASPECT_THEMES[key] ?? 'experience';
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pct(fraction: number): string {
  return `${Math.round(clamp01(fraction) * 100)}%`;
}

function signedPct(value: number): string {
  const rounded = roundTo(value, 1);
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

function formatVndSafe(value: string): string {
  try {
    return formatVndVi(BigInt(value));
  } catch {
    return formatVndVi(0n);
  }
}

function compareVnd(a: string, b: string): number {
  let left = 0n;
  let right = 0n;
  try {
    left = BigInt(a);
  } catch {
    left = 0n;
  }
  try {
    right = BigInt(b);
  } catch {
    right = 0n;
  }
  return left === right ? 0 : left > right ? 1 : -1;
}

/**
 * Deterministic 0..100 attention score for the model table. Components:
 * negative review pressure (0..35), quote conversion gap (0..15), inventory
 * mismatch (0..20), declining 90d review trend (0..15), commercial weight
 * (0..15). Rounded to 1 decimal.
 */
export function computePriorityScore(input: {
  review: Pick<ModelReviewStats, 'negativeRate' | 'trendPct'>;
  sales: Pick<ModelSalesStats, 'quotes' | 'orders' | 'conversionRate'>;
  inventory: ModelInventoryStats;
}): number {
  const { review, sales, inventory } = input;
  let score = clamp01(review.negativeRate) * 35;
  if (sales.quotes > 0) score += (1 - clamp01(sales.conversionRate)) * 15;
  if (sales.orders > 0 && inventory.inStockUnits === 0) score += 20;
  else if (sales.orders > 0 && inventory.inStockUnits < sales.orders) score += 10;
  else if (sales.orders === 0 && sales.quotes === 0 && inventory.inStockUnits > 0) score += 5;
  if (review.trendPct !== null && review.trendPct < 0) {
    score += Math.min(15, Math.abs(review.trendPct) * 0.15);
  }
  if (sales.orders > 0) score += Math.min(15, 5 + Math.log10(sales.orders + 1) * 8);
  else if (sales.quotes > 0) score += Math.min(10, 3 + Math.log10(sales.quotes + 1) * 5);
  return roundTo(clamp(score, 0, 100), 1);
}

interface RecommendationDraft {
  id: string;
  weight: number;
  theme: string;
  severity: RecommendationSeverity;
  confidence: RecommendationConfidence;
  modelSlug: string | null;
  modelName: string | null;
  title: string;
  summary: string;
  evidence: string[];
  actions: RecommendationAction[];
  expectedImpact: string;
  metrics: RecommendationMetric[];
}

function toRecommendation(draft: RecommendationDraft, rank: number): StrategyRecommendation {
  return {
    id: draft.id,
    rank,
    title: draft.title,
    theme: draft.theme,
    severity: draft.severity,
    confidence: draft.confidence,
    modelSlug: draft.modelSlug,
    modelName: draft.modelName,
    summary: draft.summary,
    evidence: draft.evidence,
    actions: draft.actions,
    expectedImpact: draft.expectedImpact,
    metrics: draft.metrics,
  };
}

function confidenceForCount(count: number, high: number, medium: number): RecommendationConfidence {
  if (count >= high) return 'high';
  if (count >= medium) return 'medium';
  return 'low';
}

function findAspect(model: ModelStrategyRow, key: string): AspectStat | undefined {
  return model.aspects.find((aspect) => aspect.key === key);
}

function topAspectModels(
  data: StrategyDataset,
  key: string,
  field: 'negativeMentions' | 'positiveMentions',
  limit = 3,
): Array<{ name: string; value: number; mentions: number }> {
  return data.models
    .flatMap((model) => {
      const aspect = findAspect(model, key);
      if (!aspect || aspect[field] <= 0) return [];
      return [{ name: model.name, value: aspect[field], mentions: aspect.mentions }];
    })
    .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name, 'vi'))
    .slice(0, limit);
}

function joinModelHighlights(rows: Array<{ name: string; value: number; mentions: number }>): string {
  return rows.map((row) => `${row.name} (${row.value}/${row.mentions})`).join('; ');
}

function hasAnySignal(data: StrategyDataset): boolean {
  return (
    data.summary.reviews.total > 0 ||
    data.summary.sales.orders > 0 ||
    data.summary.sales.quotes > 0
  );
}

/**
 * Deterministic rule pass. Empty datasets (no reviews, quotes or orders)
 * intentionally produce zero recommendations instead of invented advice.
 */
export function buildStrategyRecommendations(data: StrategyDataset): StrategyRecommendation[] {
  if (!hasAnySignal(data)) return [];

  const drafts: RecommendationDraft[] = [];
  const days = data.window.days;
  const reviews = data.summary.reviews;
  const sales = data.summary.sales;
  const negativeCount = reviews.distribution[1] + reviews.distribution[2];

  // 1. Platform-level review friction topic.
  const frictionTopics = data.topics
    .filter((topic) => topic.mentions >= 2 && topic.negativeMentions >= 2 && topic.negativeMentions / topic.mentions >= 0.2)
    .sort(
      (left, right) =>
        right.negativeMentions - left.negativeMentions ||
        right.mentions - left.mentions ||
        left.key.localeCompare(right.key),
    );
  const frictionTopic = frictionTopics[0];
  if (frictionTopic) {
    const share = frictionTopic.negativeMentions / frictionTopic.mentions;
    const topModels = topAspectModels(data, frictionTopic.key, 'negativeMentions');
    const severity: RecommendationSeverity =
      frictionTopic.negativeMentions >= 5 || (share >= 0.4 && frictionTopic.mentions >= 3) ? 'HIGH' : 'MEDIUM';
    const evidence = [
      `Chủ đề "${frictionTopic.label}": ${frictionTopic.negativeMentions}/${frictionTopic.mentions} lượt đề cập thuộc đánh giá 1-2 sao (${pct(share)}).`,
    ];
    if (topModels.length > 0) {
      evidence.push(`Mẫu xe bị nhắc tiêu cực nhiều nhất: ${joinModelHighlights(topModels)}.`);
    }
    drafts.push({
      id: `topic-friction-${frictionTopic.key}`,
      weight:
        frictionTopic.negativeMentions * 8 +
        share * 15 +
        Math.min(10, frictionTopic.mentions * 0.3) +
        (severity === 'HIGH' ? 15 : 0),
      theme: themeForAspect(frictionTopic.key),
      severity,
      confidence: confidenceForCount(frictionTopic.mentions, 15, 5),
      modelSlug: null,
      modelName: null,
      title: `Xử lý điểm chạm "${frictionTopic.label}" đang bị phản hồi tiêu cực`,
      summary: `Chủ đề "${frictionTopic.label}" xuất hiện trong ${frictionTopic.mentions} lượt đề cập, trong đó ${frictionTopic.negativeMentions} đánh giá tiêu cực (${pct(share)}), liên quan ${frictionTopic.modelSlugs.length} mẫu xe đang bán.`,
      evidence,
      actions: [
        { label: 'Đọc và phản hồi đánh giá liên quan', href: '/admin/reviews' },
        { label: 'Chuyển thành cơ hội hành động', href: '/admin/opportunities' },
      ],
      expectedImpact: `Giảm tỷ lệ phản hồi tiêu cực quanh chủ đề "${frictionTopic.label}" và củng cố niềm tin ở nhóm khách quan tâm; đo lại số liệu ở kỳ đọc tiếp theo.`,
      metrics: [
        { label: 'Lượt đề cập', value: String(frictionTopic.mentions) },
        { label: 'Tiêu cực', value: `${frictionTopic.negativeMentions} (${pct(share)})` },
        { label: 'Mẫu xe liên quan', value: String(frictionTopic.modelSlugs.length) },
      ],
    });
  }

  // 2. Model-specific aspect friction (top two models).
  const modelFrictionCandidates: Array<{
    model: ModelStrategyRow;
    aspect: AspectStat;
    share: number;
    weight: number;
  }> = [];
  for (const model of data.models) {
    if (model.review.count < 2) continue;
    let best: { aspect: AspectStat; share: number; weight: number } | null = null;
    for (const aspect of model.aspects) {
      if (aspect.negativeMentions < 2) continue;
      const share = aspect.negativeMentions / aspect.mentions;
      if (share < 0.25) continue;
      const weight =
        aspect.negativeMentions * 9 +
        share * 12 +
        Math.min(8, model.sales.orders * 0.5) +
        (model.review.averageRating < 4 ? 5 : 0);
      if (
        !best ||
        weight > best.weight ||
        (weight === best.weight && aspect.key.localeCompare(best.aspect.key) < 0)
      ) {
        best = { aspect, share, weight };
      }
    }
    if (best) modelFrictionCandidates.push({ model, aspect: best.aspect, share: best.share, weight: best.weight });
  }
  modelFrictionCandidates.sort(
    (left, right) =>
      right.weight - left.weight ||
      right.model.sales.orders - left.model.sales.orders ||
      left.model.slug.localeCompare(right.model.slug),
  );
  for (const candidate of modelFrictionCandidates.slice(0, 2)) {
    const { model, aspect, share } = candidate;
    const evidence = [
      `${model.name}: ${aspect.negativeMentions}/${aspect.mentions} lượt nhắc "${aspect.label}" là đánh giá 1-2 sao (${pct(share)}); điểm trung bình mẫu ${model.review.averageRating.toFixed(1)}/5 từ ${model.review.count} đánh giá.`,
    ];
    if (model.sales.orders > 0 || model.sales.quotes > 0) {
      evidence.push(
        `Mẫu này có ${model.sales.orders} đơn và ${model.sales.quotes} báo giá trong ${days} ngày (chuyển đổi ${pct(model.sales.conversionRate)}).`,
      );
    }
    const severity: RecommendationSeverity =
      aspect.negativeMentions >= 4 || (share >= 0.4 && aspect.mentions >= 3) ? 'HIGH' : 'MEDIUM';
    drafts.push({
      id: `model-friction-${model.slug}-${aspect.key}`,
      weight: candidate.weight + 5,
      theme: themeForAspect(aspect.key),
      severity,
      confidence: confidenceForCount(aspect.mentions, 10, 4),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Khắc phục phản hồi tiêu cực về "${aspect.label}" trên ${model.name}`,
      summary: `Khách hàng của ${model.name} phản ánh tiêu cực về "${aspect.label}": ${aspect.negativeMentions}/${aspect.mentions} lượt nhắc là đánh giá 1-2 sao.`,
      evidence,
      actions: [
        { label: 'Đọc và phản hồi đánh giá của mẫu xe', href: '/admin/reviews' },
        { label: 'Hỏi trợ lý AI về hướng xử lý', href: '/admin/assistant' },
      ],
      expectedImpact: `Giảm rủi ro mất khách khi cân nhắc ${model.name} và cải thiện điểm trải nghiệm quanh "${aspect.label}".`,
      metrics: [
        { label: 'Lượt nhắc tiêu cực', value: `${aspect.negativeMentions}/${aspect.mentions} (${pct(share)})` },
        { label: 'Điểm trung bình', value: `${model.review.averageRating.toFixed(1)}/5` },
        { label: 'Đơn trong kỳ', value: String(model.sales.orders) },
      ],
    });
  }

  // 3. Low overall rating on a review-backed model (worst one).
  const lowRated = data.models
    .filter((model) => model.review.count >= 2 && model.review.averageRating > 0 && model.review.averageRating < 4)
    .sort(
      (left, right) =>
        left.review.averageRating - right.review.averageRating ||
        right.review.count - left.review.count ||
        left.slug.localeCompare(right.slug),
    )[0];
  if (lowRated && (lowRated.review.count >= 3 || lowRated.review.averageRating < 3.7)) {
    const model = lowRated;
    const modelNegative = model.review.distribution[1] + model.review.distribution[2];
    const evidence = [
      `${model.name} đạt trung bình ${model.review.averageRating.toFixed(2)}/5 từ ${model.review.count} đánh giá; ${modelNegative} đánh giá 1-2 sao (${pct(model.review.negativeRate)}).`,
    ];
    if (model.sales.orders > 0 || model.sales.quotes > 0) {
      evidence.push(
        `Mẫu này ghi nhận ${model.sales.orders} đơn từ ${model.sales.quotes} báo giá trong ${days} ngày.`,
      );
    }
    const severity: RecommendationSeverity =
      model.review.averageRating < 3.5 && model.review.count >= 3 ? 'HIGH' : 'MEDIUM';
    drafts.push({
      id: `low-rating-${model.slug}`,
      weight: (4 - model.review.averageRating) * 15 + Math.min(8, model.review.count * 0.5),
      theme: 'reputation',
      severity,
      confidence: confidenceForCount(model.review.count, 10, 4),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Cải thiện điểm hài lòng của ${model.name}`,
      summary: `${model.name} đang có điểm đánh giá trung bình ${model.review.averageRating.toFixed(2)}/5, thấp hơn ngưỡng 4.0/5, với ${model.review.count} đánh giá công khai.`,
      evidence,
      actions: [
        { label: 'Rà soát đánh giá và phản hồi khách hàng', href: '/admin/reviews' },
        { label: 'Đối chiếu cơ hội cải thiện doanh thu', href: '/admin/opportunities' },
      ],
      expectedImpact: `Nâng điểm hài lòng của ${model.name} lên ngưỡng 4.0/5 sẽ giảm rào cản tâm lý khi khách so sánh mua.`,
      metrics: [
        { label: 'Điểm trung bình', value: `${model.review.averageRating.toFixed(2)}/5` },
        { label: 'Số đánh giá', value: String(model.review.count) },
        { label: 'Tiêu cực', value: `${modelNegative} (${pct(model.review.negativeRate)})` },
      ],
    });
  }

  // 4. Strength amplification from a strongly positive topic.
  const strengthTopics = data.topics
    .filter((topic) => topic.positiveMentions >= 2 && topic.positiveMentions / topic.mentions >= 0.65)
    .sort(
      (left, right) =>
        right.positiveMentions - left.positiveMentions ||
        right.mentions - left.mentions ||
        left.key.localeCompare(right.key),
    );
  const strengthTopic = strengthTopics[0];
  if (strengthTopic) {
    const share = strengthTopic.positiveMentions / strengthTopic.mentions;
    const topModels = topAspectModels(data, strengthTopic.key, 'positiveMentions');
    const evidence = [
      `Chủ đề "${strengthTopic.label}": ${strengthTopic.positiveMentions}/${strengthTopic.mentions} lượt đề cập là đánh giá 4-5 sao (${pct(share)}).`,
    ];
    if (topModels.length > 0) {
      evidence.push(`Mẫu xe được khen nhiều nhất: ${joinModelHighlights(topModels)}.`);
    }
    drafts.push({
      id: `amplify-strength-${strengthTopic.key}`,
      weight: strengthTopic.positiveMentions * 4 + share * 10,
      theme: 'marketing',
      severity: 'LOW',
      confidence: confidenceForCount(strengthTopic.mentions, 15, 5),
      modelSlug: null,
      modelName: null,
      title: `Khuếch đại điểm mạnh "${strengthTopic.label}" trong thông điệp bán hàng`,
      summary: `${strengthTopic.positiveMentions}/${strengthTopic.mentions} lượt đề cập "${strengthTopic.label}" là đánh giá 4-5 sao (${pct(share)}), tạo bằng chứng xã hội có thể dùng ngay trong nội dung bán hàng.`,
      evidence,
      actions: [
        { label: 'Đưa vào nội dung CMS', href: '/admin/cms' },
        { label: 'Đẩy thông điệp qua chiến dịch marketing', href: '/admin/marketing' },
      ],
      expectedImpact: `Tăng độ tin cậy của thông điệp bán hàng dựa trên trải nghiệm thật; theo dõi tỷ lệ chuyển đổi sau khi nội dung được cập nhật.`,
      metrics: [
        { label: 'Tích cực', value: `${strengthTopic.positiveMentions}/${strengthTopic.mentions} (${pct(share)})` },
        { label: 'Mẫu xe liên quan', value: String(strengthTopic.modelSlugs.length) },
      ],
    });
  }

  // 5. Reply coverage on published reviews.
  if (reviews.total >= 3 && reviews.replyCoverageRate < 0.5) {
    const replied = Math.round(reviews.replyCoverageRate * reviews.total);
    const rate = reviews.replyCoverageRate;
    drafts.push({
      id: 'reply-coverage',
      weight: (1 - rate) * 20 + Math.min(8, reviews.total * 0.1),
      theme: 'service',
      severity: rate <= 0.2 ? 'HIGH' : 'MEDIUM',
      confidence: confidenceForCount(reviews.total, 20, 5),
      modelSlug: null,
      modelName: null,
      title: 'Tăng tỷ lệ phản hồi đánh giá công khai',
      summary: `Chỉ ${replied}/${reviews.total} đánh giá công khai (${pct(rate)}) đã có phản hồi chính thức từ đội ngũ.`,
      evidence: [
        `Tỷ lệ phản hồi hiện tại là ${pct(rate)} (${replied}/${reviews.total} đánh giá PUBLISHED).`,
        `Trong 90 ngày gần nhất có ${reviews.recent90dCount} đánh giá mới, so với ${reviews.previous90dCount} ở 90 ngày trước đó.`,
      ],
      actions: [{ label: 'Phản hồi đánh giá chưa được trả lời', href: '/admin/reviews' }],
      expectedImpact: 'Tăng cảm giác được lắng nghe và giảm rủi ro người mua mới chỉ đọc các đánh giá tiêu cực chưa có phản hồi.',
      metrics: [
        { label: 'Đã phản hồi', value: `${replied}/${reviews.total} (${pct(rate)})` },
        { label: 'Đánh giá 90 ngày', value: String(reviews.recent90dCount) },
      ],
    });
  }

  // 6. Models with no published reviews while the platform has review data.
  if (reviews.total > 0 && data.models.length >= 2) {
    const missing = data.models.filter((model) => model.review.count === 0);
    const ratio = missing.length / data.models.length;
    if (missing.length > 0 && (ratio >= 0.25 || missing.length >= 2)) {
      const names = missing.slice(0, 4).map((model) => model.name).join(', ');
      drafts.push({
        id: 'review-coverage-models',
        weight: missing.length * 2 + ratio * 5,
        theme: 'reputation',
        severity: missing.length >= 3 ? 'MEDIUM' : 'LOW',
        confidence: data.models.length >= 4 ? 'medium' : 'low',
        modelSlug: null,
        modelName: null,
        title: `Bổ sung đánh giá cho ${missing.length} mẫu xe chưa có phản hồi`,
        summary: `Chỉ ${data.dataQuality.modelsWithReviews}/${data.models.length} mẫu xe đang bán có đánh giá PUBLISHED; ${missing.length} mẫu chưa có đánh giá nào.`,
        evidence: [
          `Mẫu chưa có đánh giá: ${names}${missing.length > 4 ? ` (+${missing.length - 4})` : ''}.`,
          `Tổng số đánh giá công khai đang phân tích: ${reviews.total}.`,
        ],
        actions: [
          { label: 'Mời khách đã mua đánh giá', href: '/admin/customers' },
          { label: 'Theo dõi đánh giá theo mẫu', href: '/admin/reviews' },
        ],
        expectedImpact: 'Tăng độ phủ bằng chứng xã hội cho các mẫu ít đánh giá để khách có đủ cơ sở so sánh.',
        metrics: [
          { label: 'Mẫu có đánh giá', value: `${data.dataQuality.modelsWithReviews}/${data.models.length}` },
          { label: 'Mẫu còn thiếu', value: String(missing.length) },
        ],
      });
    }
  }

  // 7. Declining review trend (90d vs previous 90d) for one model.
  const declining = data.models
    .filter(
      (model) =>
        model.review.trendPct !== null &&
        model.review.trendPct <= -25 &&
        model.review.recent90dCount + model.review.previous90dCount >= 3,
    )
    .sort(
      (left, right) =>
        (left.review.trendPct ?? 0) - (right.review.trendPct ?? 0) ||
        right.review.count - left.review.count ||
        left.slug.localeCompare(right.slug),
    )[0];
  if (declining) {
    const model = declining;
    const trend = model.review.trendPct ?? 0;
    const sample = model.review.recent90dCount + model.review.previous90dCount;
    const severity: RecommendationSeverity = trend <= -50 ? 'HIGH' : 'MEDIUM';
    drafts.push({
      id: `review-trend-${model.slug}`,
      weight: Math.abs(trend) * 0.4 + sample * 0.5,
      theme: 'reputation',
      severity,
      confidence: confidenceForCount(sample, 15, 5),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Đánh giá mới về ${model.name} đang giảm`,
      summary: `${model.name} có ${model.review.recent90dCount} đánh giá trong 90 ngày gần nhất so với ${model.review.previous90dCount} ở 90 ngày trước đó (${signedPct(trend)}).`,
      evidence: [
        `90 ngày gần nhất: ${model.review.recent90dCount} đánh giá; 90 ngày trước đó: ${model.review.previous90dCount} đánh giá (${signedPct(trend)}).`,
        `Điểm trung bình hiện tại ${model.review.averageRating.toFixed(2)}/5 từ tổng ${model.review.count} đánh giá.`,
      ],
      actions: [
        { label: 'Kiểm tra đánh giá mới và phản hồi', href: '/admin/reviews' },
        { label: 'Mời khách gần đây chia sẻ trải nghiệm', href: '/admin/customers' },
      ],
      expectedImpact: `Ngăn đà suy giảm lượng phản hồi mới về ${model.name}, giữ tín hiệu thị trường đủ dày cho quyết định bán hàng.`,
      metrics: [
        { label: '90 ngày gần nhất', value: String(model.review.recent90dCount) },
        { label: '90 ngày trước', value: String(model.review.previous90dCount) },
        { label: 'Thay đổi', value: signedPct(trend) },
      ],
    });
  }

  // 8. Platform quote -> order conversion gap.
  if (sales.quotes >= 3 && sales.conversionRate < 0.5) {
    const rate = sales.conversionRate;
    const gap = Math.max(0, sales.quotes - sales.orders);
    const severity: RecommendationSeverity = rate < 0.25 && sales.quotes >= 5 ? 'HIGH' : 'MEDIUM';
    drafts.push({
      id: 'quote-conversion',
      weight: (1 - rate) * 25 + Math.min(20, sales.quotes * 0.8),
      theme: 'conversion',
      severity,
      confidence: confidenceForCount(sales.quotes, 20, 6),
      modelSlug: null,
      modelName: null,
      title: 'Cải thiện chuyển đổi báo giá thành đơn hàng',
      summary: `${sales.orders}/${sales.quotes} báo giá trong ${days} ngày chuyển thành đơn hàng (${pct(rate)}); ${gap} báo giá chưa có đơn.`,
      evidence: [
        `Chuyển đổi báo giá → đơn hàng: ${pct(rate)} (${sales.orders} đơn / ${sales.quotes} báo giá).`,
        `Doanh thu ghi nhận ${formatVndSafe(sales.revenueVnd)} từ ${sales.orders} đơn (${sales.deliveredOrders} đã giao); giá trị đơn trung bình ${formatVndSafe(sales.averageOrderValueVnd)}.`,
      ],
      actions: [
        { label: 'Theo dõi báo giá chưa chốt', href: '/admin/opportunities' },
        { label: 'Phân tích phễu bán hàng', href: '/admin/analytics' },
      ],
      expectedImpact: 'Rút ngắn thời gian phản hồi và theo dõi sát báo giá chưa chốt để tăng tỷ lệ chuyển đổi; không ước tính doanh thu cố định khi chưa có giả định.',
      metrics: [
        { label: 'Báo giá', value: String(sales.quotes) },
        { label: 'Đơn hàng', value: String(sales.orders) },
        { label: 'Chuyển đổi', value: pct(rate) },
        { label: 'Báo giá chưa chốt', value: String(gap) },
      ],
    });
  }

  // 9. Worst per-model conversion gap.
  const conversionCandidate = data.models
    .filter(
      (model) =>
        model.sales.quotes >= 2 &&
        model.sales.conversionRate < 0.5 &&
        (model.sales.orders === 0 || model.sales.conversionRate < sales.conversionRate),
    )
    .sort(
      (left, right) =>
        right.sales.quotes * (1 - right.sales.conversionRate) -
          left.sales.quotes * (1 - left.sales.conversionRate) ||
        right.sales.quotes - left.sales.quotes ||
        left.slug.localeCompare(right.slug),
    )[0];
  if (conversionCandidate) {
    const model = conversionCandidate;
    const gap = Math.max(0, model.sales.quotes - model.sales.orders);
    const severity: RecommendationSeverity =
      model.sales.orders === 0 && model.sales.quotes >= 3 ? 'HIGH' : 'MEDIUM';
    const evidence = [
      `${model.name}: ${model.sales.orders}/${model.sales.quotes} báo giá chuyển thành đơn (${pct(model.sales.conversionRate)}), còn ${gap} báo giá chưa chốt trong ${days} ngày.`,
    ];
    if (model.review.count > 0) {
      evidence.push(
        `Đánh giá trung bình của mẫu: ${model.review.averageRating.toFixed(2)}/5 từ ${model.review.count} đánh giá (${pct(model.review.negativeRate)} tiêu cực).`,
      );
    }
    drafts.push({
      id: `model-conversion-${model.slug}`,
      weight: model.sales.quotes * (1 - model.sales.conversionRate) * 3,
      theme: 'conversion',
      severity,
      confidence: confidenceForCount(model.sales.quotes, 10, 4),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Tăng chuyển đổi báo giá cho ${model.name}`,
      summary: `${model.name} chỉ chuyển đổi ${pct(model.sales.conversionRate)} báo giá thành đơn (${model.sales.orders}/${model.sales.quotes}) trong ${days} ngày.`,
      evidence,
      actions: [
        { label: 'Xem báo giá và cơ hội của mẫu xe', href: '/admin/opportunities' },
        { label: 'Hỏi trợ lý AI về kịch bản tư vấn', href: '/admin/assistant' },
      ],
      expectedImpact: `Tập trung tư vấn và xử lý phản đối cho ${model.name} để tận dụng lượng báo giá đã phát sinh.`,
      metrics: [
        { label: 'Chuyển đổi', value: `${model.sales.orders}/${model.sales.quotes} (${pct(model.sales.conversionRate)})` },
        { label: 'Báo giá chưa chốt', value: String(gap) },
      ],
    });
  }

  // 10. Demand with zero in-stock units (stock-out risk).
  const stockouts = data.models
    .filter((model) => model.sales.orders > 0 && model.inventory.inStockUnits === 0)
    .sort(
      (left, right) =>
        right.sales.orders - left.sales.orders ||
        compareVnd(right.sales.revenueVnd, left.sales.revenueVnd) ||
        left.slug.localeCompare(right.slug),
    )
    .slice(0, 2);
  for (const model of stockouts) {
    drafts.push({
      id: `stockout-${model.slug}`,
      weight: 90 + model.sales.orders * 6 + model.sales.deliveredOrders * 2,
      theme: 'inventory',
      severity: 'HIGH',
      confidence: confidenceForCount(model.sales.orders, 3, 2),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Hết tồn trong khi vẫn có đơn: ${model.name}`,
      summary: `${model.name} có ${model.sales.orders} đơn trong ${days} ngày nhưng hiện 0 xe IN_STOCK (${model.inventory.allocatedUnits} xe đang ALLOCATED).`,
      evidence: [
        `${model.name}: ${model.sales.orders} đơn (${model.sales.deliveredOrders} đã giao) từ ${model.sales.quotes} báo giá trong ${days} ngày.`,
        `Tồn hiện tại: ${model.inventory.inStockUnits} xe IN_STOCK, ${model.inventory.allocatedUnits} xe ALLOCATED.`,
      ],
      actions: [
        { label: 'Bổ sung và điều chuyển tồn kho', href: '/admin/inventory' },
        { label: 'Xem cơ hội giữ doanh thu', href: '/admin/opportunities' },
      ],
      expectedImpact: `Giảm nguy cơ mất đơn ${model.name} do không có xe giao ngay; ưu tiên nhập hoặc điều chuyển trước khi tăng chi hút khách.`,
      metrics: [
        { label: 'Đơn trong kỳ', value: String(model.sales.orders) },
        { label: 'IN_STOCK', value: String(model.inventory.inStockUnits) },
        { label: 'ALLOCATED', value: String(model.inventory.allocatedUnits) },
      ],
    });
  }

  // 11. Demand exceeding current in-stock units.
  const lowStock = data.models
    .filter(
      (model) =>
        model.sales.orders > 0 &&
        model.inventory.inStockUnits > 0 &&
        model.inventory.inStockUnits < model.sales.orders,
    )
    .sort(
      (left, right) =>
        right.sales.orders - right.inventory.inStockUnits - (left.sales.orders - left.inventory.inStockUnits) ||
        right.sales.orders - left.sales.orders ||
        left.slug.localeCompare(right.slug),
    )
    .slice(0, 2);
  for (const model of lowStock) {
    const gap = model.sales.orders - model.inventory.inStockUnits;
    drafts.push({
      id: `low-stock-${model.slug}`,
      weight: 50 + gap * 5,
      theme: 'inventory',
      severity: 'MEDIUM',
      confidence: confidenceForCount(model.sales.orders, 4, 2),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Tồn kho thấp hơn đơn hàng trong kỳ: ${model.name}`,
      summary: `${model.name} có ${model.sales.orders} đơn trong ${days} ngày nhưng chỉ còn ${model.inventory.inStockUnits} xe IN_STOCK.`,
      evidence: [
        `Chênh lệch ${gap} xe giữa số đơn trong kỳ (${model.sales.orders}) và tồn IN_STOCK hiện tại (${model.inventory.inStockUnits}).`,
        `Xe đang phân bổ: ${model.inventory.allocatedUnits}; doanh thu ghi nhận ${formatVndSafe(model.sales.revenueVnd)}.`,
      ],
      actions: [{ label: 'Kiểm tra tồn kho và kế hoạch nhập', href: '/admin/inventory' }],
      expectedImpact: `Duy trì đủ hàng giao cho ${model.name} nếu nhịp đơn hiện tại tiếp diễn.`,
      metrics: [
        { label: 'Đơn trong kỳ', value: String(model.sales.orders) },
        { label: 'IN_STOCK', value: String(model.inventory.inStockUnits) },
        { label: 'Chênh lệch', value: String(gap) },
      ],
    });
  }

  // 12. Stock parked on models with no quote or order in the window.
  const deadStock = data.models.filter(
    (model) =>
      model.inventory.inStockUnits > 0 &&
      model.sales.orders === 0 &&
      model.sales.quotes === 0,
  );
  if (deadStock.length > 0) {
    const totalUnits = deadStock.reduce((sum, model) => sum + model.inventory.inStockUnits, 0);
    const names = deadStock
      .slice()
      .sort((left, right) => right.inventory.inStockUnits - left.inventory.inStockUnits || left.slug.localeCompare(right.slug))
      .slice(0, 4)
      .map((model) => `${model.name} (${model.inventory.inStockUnits})`)
      .join(', ');
    drafts.push({
      id: 'dead-stock',
      weight: totalUnits * 3 + deadStock.length * 2,
      theme: 'inventory',
      severity: totalUnits >= 10 ? 'MEDIUM' : 'LOW',
      confidence: days >= 90 ? 'medium' : 'low',
      modelSlug: null,
      modelName: null,
      title: 'Giải phóng tồn kho ở mẫu chưa phát sinh nhu cầu',
      summary: `${deadStock.length} mẫu xe còn tổng ${totalUnits} xe IN_STOCK nhưng 0 báo giá và 0 đơn trong ${days} ngày.`,
      evidence: [
        `Mẫu tồn cao: ${names}${deadStock.length > 4 ? ` (+${deadStock.length - 4})` : ''}.`,
        `Cửa sổ quan sát: ${days} ngày; tổng tồn IN_STOCK của nhóm: ${totalUnits} xe.`,
      ],
      actions: [
        { label: 'Rà soát tồn kho theo mẫu', href: '/admin/inventory' },
        { label: 'Thiết kế ưu đãi / chiến dịch kích cầu', href: '/admin/marketing' },
      ],
      expectedImpact: 'Giảm vốn lưu động kẹt ở mẫu không có nhu cầu và định hướng lại danh mục nhập hàng.',
      metrics: [
        { label: 'Mẫu tồn không nhu cầu', value: String(deadStock.length) },
        { label: 'Xe IN_STOCK', value: String(totalUnits) },
      ],
    });
  }

  // 13. Scale the best-selling model.
  const topSeller = data.models
    .filter((model) => model.sales.orders > 0)
    .sort(
      (left, right) =>
        right.sales.orders - left.sales.orders ||
        compareVnd(right.sales.revenueVnd, left.sales.revenueVnd) ||
        left.slug.localeCompare(right.slug),
    )[0];
  if (topSeller) {
    const model = topSeller;
    const evidence = [
      `${model.name}: ${model.sales.orders} đơn (${model.sales.deliveredOrders} đã giao), doanh thu ${formatVndSafe(model.sales.revenueVnd)} từ ${model.sales.quotes} báo giá (chuyển đổi ${pct(model.sales.conversionRate)}).`,
    ];
    if (model.review.count > 0) {
      evidence.push(
        `Đánh giá trung bình ${model.review.averageRating.toFixed(2)}/5 từ ${model.review.count} đánh giá (${pct(model.review.positiveRate)} tích cực).`,
      );
    }
    drafts.push({
      id: `scale-best-seller-${model.slug}`,
      weight:
        25 +
        Math.min(30, model.sales.orders * 2) +
        (model.review.count > 0 && model.review.averageRating >= 4.3 ? 15 : 0),
      theme: 'growth',
      severity: 'LOW',
      confidence: confidenceForCount(model.sales.orders, 5, 2),
      modelSlug: model.slug,
      modelName: model.name,
      title: `Dồn nguồn lực cho mẫu bán tốt nhất: ${model.name}`,
      summary: `${model.name} dẫn đầu về số đơn (${model.sales.orders} đơn) trong ${days} ngày với doanh thu ${formatVndSafe(model.sales.revenueVnd)}.`,
      evidence,
      actions: [
        { label: 'Tập trung chiến dịch marketing', href: '/admin/marketing' },
        { label: 'Cập nhật nội dung bán hàng nổi bật', href: '/admin/cms' },
      ],
      expectedImpact: `Tăng hiệu quả chi tiêu bằng cách dồn nguồn lực vào mẫu đã có bằng chứng đơn hàng, thay vì dàn đều toàn danh mục.`,
      metrics: [
        { label: 'Đơn hàng', value: String(model.sales.orders) },
        { label: 'Doanh thu', value: formatVndSafe(model.sales.revenueVnd) },
        { label: 'Chuyển đổi', value: pct(model.sales.conversionRate) },
      ],
    });
  }

  // 14. Models with sales but no published reviews yet.
  const salesWithoutReviews = data.models.filter(
    (model) => model.sales.orders > 0 && model.review.count === 0,
  );
  if (salesWithoutReviews.length > 0) {
    const totalOrders = salesWithoutReviews.reduce((sum, model) => sum + model.sales.orders, 0);
    const names = salesWithoutReviews
      .slice()
      .sort((left, right) => right.sales.orders - left.sales.orders || left.slug.localeCompare(right.slug))
      .slice(0, 4)
      .map((model) => `${model.name} (${model.sales.orders} đơn)`)
      .join(', ');
    drafts.push({
      id: 'sales-without-reviews',
      weight: 20 + Math.min(20, totalOrders),
      theme: 'reputation',
      severity: 'LOW',
      confidence: days >= 90 ? 'medium' : 'low',
      modelSlug: null,
      modelName: null,
      title: 'Mời khách đã mua để lại đánh giá cho mẫu có đơn',
      summary: `${salesWithoutReviews.length} mẫu xe có ${totalOrders} đơn trong ${days} ngày nhưng chưa có đánh giá PUBLISHED nào.`,
      evidence: [
        `Mẫu có đơn nhưng chưa có đánh giá: ${names}${salesWithoutReviews.length > 4 ? ` (+${salesWithoutReviews.length - 4})` : ''}.`,
        `Tổng đơn của nhóm: ${totalOrders}; tổng đánh giá công khai toàn hệ thống: ${reviews.total}.`,
      ],
      actions: [
        { label: 'Mời khách đã mua đánh giá', href: '/admin/customers' },
        { label: 'Theo dõi đánh giá mới', href: '/admin/reviews' },
      ],
      expectedImpact: 'Bổ sung bằng chứng xã hội cho mẫu đang bán được để hỗ trợ khách hàng tiếp theo ra quyết định.',
      metrics: [
        { label: 'Mẫu thiếu đánh giá', value: String(salesWithoutReviews.length) },
        { label: 'Đơn của nhóm', value: String(totalOrders) },
      ],
    });
  }

  // 15. Overall negative sentiment when no single topic crossed the threshold.
  if (
    reviews.total >= 3 &&
    reviews.negativeRate >= 0.35 &&
    drafts.every((draft) => !draft.id.startsWith('topic-friction-'))
  ) {
    const rate = reviews.negativeRate;
    drafts.push({
      id: 'overall-negative-sentiment',
      weight: rate * 30,
      theme: 'reputation',
      severity: rate >= 0.5 ? 'HIGH' : 'MEDIUM',
      confidence: confidenceForCount(reviews.total, 20, 6),
      modelSlug: null,
      modelName: null,
      title: 'Xử lý mặt bằng đánh giá tiêu cực đang cao',
      summary: `${negativeCount}/${reviews.total} đánh giá công khai thuộc nhóm 1-2 sao (${pct(rate)}), điểm trung bình ${reviews.averageRating.toFixed(2)}/5.`,
      evidence: [
        `Tỷ lệ tiêu cực ${pct(rate)} (${negativeCount}/${reviews.total}); trung bình ${reviews.averageRating.toFixed(2)}/5.`,
        `Phân bố: ${reviews.distribution[5]}×5★, ${reviews.distribution[4]}×4★, ${reviews.distribution[3]}×3★, ${reviews.distribution[2]}×2★, ${reviews.distribution[1]}×1★.`,
      ],
      actions: [
        { label: 'Đọc và phản hồi đánh giá tiêu cực', href: '/admin/reviews' },
        { label: 'Chuyển thành cơ hội cải thiện', href: '/admin/opportunities' },
      ],
      expectedImpact: 'Giảm tỷ lệ đánh giá tiêu cực và tăng niềm tin trước khi khách đi đến bước báo giá.',
      metrics: [
        { label: 'Tiêu cực', value: `${negativeCount}/${reviews.total} (${pct(rate)})` },
        { label: 'Điểm trung bình', value: `${reviews.averageRating.toFixed(2)}/5` },
      ],
    });
  }

  const deduped = new Map<string, RecommendationDraft>();
  for (const draft of drafts) {
    const existing = deduped.get(draft.id);
    if (!existing || draft.weight > existing.weight) deduped.set(draft.id, draft);
  }

  return [...deduped.values()]
    .sort((left, right) => right.weight - left.weight || left.id.localeCompare(right.id))
    .slice(0, MAX_RECOMMENDATIONS)
    .map((draft, index) => toRecommendation(draft, index + 1));
}

function buildExecutiveSummary(data: StrategyDataset, recommendations: readonly StrategyRecommendation[]): string {
  const days = data.window.days;
  const reviews = data.summary.reviews;
  const sales = data.summary.sales;

  if (!hasAnySignal(data)) {
    return `Chưa đủ dữ liệu trong ${days} ngày để phân tích chiến lược bán hàng: chưa có đánh giá công khai hoặc giao dịch nào được ghi nhận. Hệ thống không tạo khuyến nghị hay ước tính khi thiếu dữ liệu.`;
  }

  const sentences: string[] = [];
  const parts: string[] = [];
  if (reviews.total > 0) {
    parts.push(
      `${reviews.total} đánh giá công khai (trung bình ${reviews.averageRating.toFixed(2)}/5, ${pct(reviews.negativeRate)} tiêu cực, ${pct(reviews.replyCoverageRate)} đã phản hồi)`,
    );
  } else {
    parts.push('chưa có đánh giá công khai nào');
  }
  if (sales.quotes > 0 || sales.orders > 0) {
    parts.push(
      `${sales.orders} đơn từ ${sales.quotes} báo giá (chuyển đổi ${pct(sales.conversionRate)}, doanh thu ${formatVndSafe(sales.revenueVnd)})`,
    );
  } else {
    parts.push('chưa có báo giá hay đơn hàng nào');
  }
  sentences.push(`Trong cửa sổ ${days} ngày gần nhất ghi nhận ${parts.join(' và ')}.`);

  if (recommendations.length > 0) {
    const top = recommendations.slice(0, 2).map((item) => `"${item.title}"`).join('; ');
    sentences.push(
      `Có ${recommendations.length} khuyến nghị ưu tiên; trọng tâm là ${top}.`,
    );
  } else {
    sentences.push('Dữ liệu hiện có chưa đủ tín hiệu để tạo khuyến nghị ưu tiên; tiếp tục thu thập thêm đánh giá và giao dịch.');
  }
  if (data.dataQuality.truncated) {
    sentences.push(`Lưu ý: phân tích đánh giá đang giới hạn ở ${data.dataQuality.reviewCap} đánh giá mới nhất.`);
  }
  return sentences.join(' ');
}

export function buildDeterministicBrief(
  data: StrategyDataset,
  recommendations: readonly StrategyRecommendation[],
): StrategyBrief {
  const days = data.window.days;
  const reviews = data.summary.reviews;
  const sales = data.summary.sales;
  const empty = !hasAnySignal(data);

  const priorities: StrategyPriority[] = empty
    ? []
    : recommendations.slice(0, 4).map((recommendation) => ({
        title: recommendation.title,
        rationale: recommendation.summary,
        actions: recommendation.actions.map((action) => `${action.label} (${action.href})`),
      }));

  const risks: string[] = [];
  if (data.dataQuality.truncated) {
    risks.push(
      `Dữ liệu đánh giá bị giới hạn ở ${data.dataQuality.reviewCap} đánh giá mới nhất; các mẫu ít đánh giá có thể chưa được phản ánh đầy đủ.`,
    );
  }
  if (empty) {
    risks.push(`Chưa có đánh giá công khai hoặc báo giá/đơn hàng trong cửa sổ ${days} ngày.`);
  } else {
    if (reviews.total === 0) {
      risks.push('Chưa có đánh giá công khai để đánh giá trải nghiệm khách hàng.');
    }
    if (sales.quotes === 0 && sales.orders === 0) {
      risks.push(`Chưa có báo giá hoặc đơn hàng trong ${days} ngày nên chưa thể đánh giá tỷ lệ chuyển đổi.`);
    }
    if (reviews.total >= 3 && reviews.negativeRate >= 0.25) {
      const negative = reviews.distribution[1] + reviews.distribution[2];
      risks.push(`Tỷ lệ đánh giá tiêu cực đang ở mức ${pct(reviews.negativeRate)} (${negative}/${reviews.total}).`);
    }
    if (reviews.total >= 3 && reviews.replyCoverageRate < 0.5) {
      risks.push(`Tỷ lệ phản hồi đánh giá công khai còn thấp (${pct(reviews.replyCoverageRate)}).`);
    }
    const topHigh = recommendations.find((recommendation) => recommendation.severity === 'HIGH');
    if (topHigh) risks.push(`Rủi ro ưu tiên: ${topHigh.title}.`);
    if (recommendations.length === 0) {
      risks.push('Mẫu dữ liệu hiện tại còn mỏng nên chưa đủ tín hiệu để xếp hạng khuyến nghị.');
    }
  }
  if (risks.length === 0) {
    risks.push('Chưa phát hiện rủi ro nghiêm trọng từ dữ liệu hiện có; tiếp tục theo dõi định kỳ.');
  }

  const next30Days: string[] = [];
  if (empty) {
    next30Days.push('Thu thập đánh giá từ khách đã mua xe và ghi nhận báo giá/đơn hàng để có dữ liệu phân tích.');
    next30Days.push('Theo dõi lại báo cáo chiến lược bán hàng khi dữ liệu đánh giá và giao dịch đã đủ.');
  } else if (recommendations.length === 0) {
    next30Days.push('Tiếp tục thu thập thêm đánh giá công khai và giao dịch trong 30 ngày tới.');
    next30Days.push('Đọc lại báo cáo khi có thêm dữ liệu để xác định ưu tiên hành động.');
  } else {
    for (const recommendation of recommendations.slice(0, 4)) {
      const action = recommendation.actions[0];
      next30Days.push(
        action
          ? `${action.label} (${action.href}) theo ưu tiên "${recommendation.title}".`
          : `Theo dõi ưu tiên "${recommendation.title}".`,
      );
    }
  }

  return {
    source: 'deterministic',
    model: null,
    executiveSummary: buildExecutiveSummary(data, recommendations),
    priorities,
    risks: risks.slice(0, 5),
    next30Days: next30Days.slice(0, 5),
  };
}

export interface BuiltSalesStrategy {
  recommendations: StrategyRecommendation[];
  brief: StrategyBrief;
}

export function buildSalesStrategy(data: StrategyDataset): BuiltSalesStrategy {
  const recommendations = buildStrategyRecommendations(data);
  return {
    recommendations,
    brief: buildDeterministicBrief(data, recommendations),
  };
}

