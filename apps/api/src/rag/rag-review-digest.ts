/**
 * Customer-psychology analysis over published, verified-purchase reviews.
 *
 * The same analysis feeds two surfaces so they can never disagree:
 * - the RAG index, as a per-model "khách hàng nói gì" knowledge document, and
 * - the admin psychology report (`GET /admin/reviews/psychology`).
 *
 * Sentiment is derived from the star rating, never from an LLM guess: a review
 * that mentions an aspect contributes to that aspect's tally with its own
 * rating bucket (4-5 positive, 3 neutral, 1-2 negative). That keeps the
 * numbers auditable and stable, and the interpretation text describes the
 * pattern instead of inventing one.
 */

export interface ReviewFacts {
  rating: number;
  body: string;
  createdAt?: Date | string;
}

export interface AspectInsight {
  key: string;
  label: string;
  mentions: number;
  /** Share of all reviews that mention this aspect (0..1). */
  share: number;
  positive: number;
  neutral: number;
  negative: number;
  /** Average star rating of the reviews that mention the aspect. */
  averageRating: number;
  /** Directional reading of the aspect for this model. */
  tone: 'strength' | 'friction' | 'mixed';
  psychology: string;
}

export interface ReviewQuote {
  rating: number;
  text: string;
}

export interface PsychologyAnalysis {
  count: number;
  averageRating: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  aspects: AspectInsight[];
  strengths: AspectInsight[];
  frictions: AspectInsight[];
  quotes: ReviewQuote[];
}

interface AspectDefinition {
  key: string;
  label: string;
  /** Lower-case Vietnamese cue phrases; matching is whole-word on normalized text. */
  terms: readonly string[];
  /** What this concern says about the buyer's decision psychology. */
  psychology: string;
}

export const REVIEW_ASPECTS: readonly AspectDefinition[] = [
  {
    key: 'price',
    label: 'Giá & chi phí sở hữu',
    terms: ['giá', 'giá bán', 'ngân sách', 'trả góp', 'vay', 'chi phí', 'đặt cọc', 'thuê pin', 'đắt', 'rẻ', 'phí'],
    psychology: 'nhạy cảm về giá và tổng chi phí sở hữu; trả góp, thuê pin và chi phí sạc là đòn bẩy quyết định mua.',
  },
  {
    key: 'range',
    label: 'Tầm xa & sạc',
    terms: ['pin', 'quãng đường', 'tầm xa', 'tầm hoạt động', 'sạc', 'trạm sạc', 'sạc nhanh', 'hết pin', 'sạc tại nhà', 'cao tốc', 'đường xa'],
    psychology: 'lo lắng tầm xa (range anxiety) và độ phủ trạm sạc; an tâm tăng rõ khi có sạc tại nhà và lịch sạc nhanh ổn định.',
  },
  {
    key: 'family',
    label: 'Không gian & gia đình',
    terms: ['gia đình', 'vợ', 'chồng', 'con nhỏ', 'trẻ', 'người lớn', 'không gian', 'rộng', 'cốp', 'hành lý', 'ghế thứ ba', '7 chỗ', 'chỗ ngồi'],
    psychology: 'ưu tiên an toàn và không gian cho con nhỏ; ghế thứ ba, cốp và độ dễ lên xuống là tiêu chí chốt của nhóm mua vì gia đình.',
  },
  {
    key: 'service',
    label: 'Dịch vụ & đại lý',
    terms: ['dịch vụ', 'đại lý', 'showroom', 'nhân viên', 'tư vấn', 'thủ tục', 'giao xe', 'bàn giao', 'chăm sóc', 'hỗ trợ', 'bảo dưỡng'],
    psychology: 'niềm tin vào đại lý quyết định trải nghiệm sau mua; thủ tục giao xe và thái độ nhân viên tạo ấn tượng thương hiệu mạnh hơn thông số xe.',
  },
  {
    key: 'warranty',
    label: 'Bảo hành & hậu mãi',
    terms: ['bảo hành', 'sửa chữa', 'phụ tùng', 'cứu hộ', 'bảo dưỡng định kỳ', 'thay pin'],
    psychology: 'cần bảo đảm hậu mãi dài hạn để giảm cảm giác rủi ro khi chuyển từ xe xăng sang xe điện.',
  },
  {
    key: 'safety',
    label: 'An toàn',
    terms: ['an toàn', 'phanh', 'va chạm', 'cảnh báo', 'điểm mù', 'giữ làn', 'túi khí', 'cam 360', 'camera'],
    psychology: 'an toàn là điều kiện lọc (hygiene factor) chứ không phải điểm cộng; thiếu cảm giác an toàn là lý do loại xe ngay từ đầu.',
  },
  {
    key: 'design',
    label: 'Thiết kế & công nghệ',
    terms: ['thiết kế', 'ngoại thất', 'nội thất', 'đẹp', 'màn hình', 'công nghệ', 'tiện nghi', 'ghế da', 'trần kính', 'trang bị'],
    psychology: 'tự thể hiện và cảm xúc thẩm mỹ; nội thất, màn hình và chi tiết tiện nghi tạo ấn tượng ban đầu và lý do kể với người khác.',
  },
  {
    key: 'performance',
    label: 'Trải nghiệm lái',
    terms: ['tăng tốc', 'công suất', 'vận hành', 'cảm giác lái', 'êm', 'ồn', 'treo', 'gầm', 'độ bám', 'mạnh', 'vô lăng'],
    psychology: 'trải nghiệm lái hằng ngày quyết định sự hài lòng dài hạn; độ êm và độ ổn định được nhắc như bằng chứng của chất lượng.',
  },
  {
    key: 'resale',
    label: 'Giữ giá & đổi xe',
    terms: ['giữ giá', 'bán lại', 'đổi xe', 'mất giá', 'thu cũ', 'định giá'],
    psychology: 'tâm lý sợ mất giá của xe điện; chính sách thu cũ đổi mới và cam kết giá trị còn lại làm giảm sự do dư trước khi xuống tiền.',
  },
] as const;

const ASPECT_PATTERNS = REVIEW_ASPECTS.map((aspect) => ({
  aspect,
  patterns: aspect.terms.map((term) => ({ term, regex: wholeWordRegex(term) })),
}));

function wholeWordRegex(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'iu');
}

function normalize(text: string): string {
  return text
    .toLocaleLowerCase('vi')
    .replace(/\s+/g, ' ')
    .trim();
}

function emptyDistribution(): Record<'1' | '2' | '3' | '4' | '5', number> {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

function bucketOf(rating: number): 'positive' | 'neutral' | 'negative' {
  if (rating >= 4) return 'positive';
  if (rating === 3) return 'neutral';
  return 'negative';
}

/** Strips whitespace noise and anything that looks like a direct contact detail. */
export function redactQuote(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, '[liên hệ riêng]')
    .replace(/(?:\+84|0)(?:\s|\.|-)?\d{2,3}(?:\s|\.|-)?\d{2,3}(?:\s|\.|-)?\d{2,4}/g, '[liên hệ riêng]')
    .trim();
}

/** Trims a quote at a word boundary without cutting mid-sentence when avoidable. */
function trimQuote(body: string, limit = 240): string {
  const text = redactQuote(body);
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastBreak = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '));
  const head = lastBreak > limit / 2 ? cut.slice(0, lastBreak + 1) : cut.slice(0, cut.lastIndexOf(' '));
  return `${head.trim()}…`;
}

function pickQuote(reviews: readonly ReviewFacts[], accept: (rating: number) => boolean): ReviewQuote | null {
  let best: { rating: number; body: string } | null = null;
  for (const review of reviews) {
    if (!accept(review.rating)) continue;
    const body = review.body.trim();
    if (body.length < 40) continue;
    if (!best || body.length > best.body.length) best = { rating: review.rating, body };
  }
  return best ? { rating: best.rating, text: trimQuote(best.body) } : null;
}

/**
 * Deterministic psychology read of one model's reviews. Empty input yields an
 * honest empty analysis (count 0, no aspects, no quotes).
 */
export function analyzeReviewPsychology(reviews: readonly ReviewFacts[]): PsychologyAnalysis {
  const distribution = emptyDistribution();
  let ratingSum = 0;
  let valid = 0;
  const normalized: Array<{ rating: number; body: string; text: string }> = [];
  for (const review of reviews) {
    if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) continue;
    valid += 1;
    ratingSum += review.rating;
    distribution[String(review.rating) as keyof typeof distribution] += 1;
    normalized.push({ rating: review.rating, body: review.body, text: normalize(review.body) });
  }

  const aspects: AspectInsight[] = [];
  for (const { aspect, patterns } of ASPECT_PATTERNS) {
    let mentions = 0;
    let positive = 0;
    let neutral = 0;
    let negative = 0;
    let aspectRatingSum = 0;
    for (const review of normalized) {
      const hit = patterns.some(({ regex }) => regex.test(review.text));
      if (!hit) continue;
      mentions += 1;
      aspectRatingSum += review.rating;
      const bucket = bucketOf(review.rating);
      if (bucket === 'positive') positive += 1;
      else if (bucket === 'neutral') neutral += 1;
      else negative += 1;
    }
    if (mentions === 0) continue;
    const averageRating = aspectRatingSum / mentions;
    const positiveShare = positive / mentions;
    const negativeShare = negative / mentions;
    const tone: AspectInsight['tone'] =
      positiveShare >= 0.65 && negativeShare <= 0.12 ? 'strength' : negativeShare >= 0.10 || averageRating < 3.9 ? 'friction' : 'mixed';
    aspects.push({
      key: aspect.key,
      label: aspect.label,
      mentions,
      share: valid === 0 ? 0 : mentions / valid,
      positive,
      neutral,
      negative,
      averageRating,
      tone,
      psychology: aspect.psychology,
    });
  }
  aspects.sort((a, b) => b.mentions - a.mentions || a.key.localeCompare(b.key));

  const strengths = aspects.filter((aspect) => aspect.tone === 'strength').slice(0, 4);
  const frictionPool = aspects.filter((aspect) => aspect.tone === 'friction').slice(0, 4);
  // When no aspect crosses the friction bar, still surface the weakest ones so
  // a report never hides a 5% complaint tail behind a "no issues" empty list.
  const frictions = frictionPool.length > 0
    ? frictionPool
    : aspects
        .filter((aspect) => aspect.negative > 0)
        .slice()
        .sort((a, b) => b.negative - a.negative || a.averageRating - b.averageRating)
        .slice(0, 2);

  const quotes: ReviewQuote[] = [];
  const push = (quote: ReviewQuote | null) => {
    if (!quote || quotes.some((existing) => existing.text === quote.text)) return;
    quotes.push(quote);
  };
  push(pickQuote(normalized, (rating) => rating === 5));
  push(pickQuote(normalized, (rating) => rating === 4));
  push(pickQuote(normalized, (rating) => rating <= 2));
  if (quotes.length === 0) push(pickQuote(normalized, () => true));

  return {
    count: valid,
    averageRating: valid === 0 ? 0 : ratingSum / valid,
    distribution,
    aspects,
    strengths,
    frictions,
    quotes,
  };
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * Knowledge paragraphs for the RAG index. The text is Vietnamese because the
 * assistant and the storefront chatbot answer in Vietnamese, and it always
 * names the model so retrieval never confuses one vehicle with another.
 */
export function reviewDigestParagraphs(modelName: string, reviews: readonly ReviewFacts[]): string[] {
  const analysis = analyzeReviewPsychology(reviews);
  if (analysis.count === 0) return [];
  const distribution = analysis.distribution;
  const paragraphs: string[] = [
    `Khách hàng đã mua ${modelName} để lại ${analysis.count} đánh giá, điểm trung bình ${analysis.averageRating.toFixed(1)}/5: ${distribution[5]} đánh giá 5 sao, ${distribution[4]} đánh giá 4 sao, ${distribution[3]} đánh giá 3 sao, ${distribution[2]} đánh giá 2 sao và ${distribution[1]} đánh giá 1 sao.`,
  ];

  for (const aspect of analysis.aspects.slice(0, 4)) {
    paragraphs.push(
      `${aspect.label}: ${aspect.mentions} khách nhắc tới (${pct(aspect.share)} tổng đánh giá), gồm ${pct(aspect.positive / aspect.mentions)} đánh giá 4-5 sao và ${pct(aspect.negative / aspect.mentions)} đánh giá 1-2 sao; điểm trung bình của nhóm nhắc tới là ${aspect.averageRating.toFixed(1)}/5. ${aspect.psychology}`,
    );
  }

  if (analysis.strengths.length > 0) {
    paragraphs.push(
      `Động cơ tích cực nổi bật: ${analysis.strengths.map((aspect) => `${aspect.label} (${pct(aspect.positive / aspect.mentions)} đánh giá 4-5 sao)`).join('; ')}.`,
    );
  }
  if (analysis.frictions.length > 0) {
    paragraphs.push(
      `Điểm cần cải thiện theo tâm lý khách hàng: ${analysis.frictions.map((aspect) => `${aspect.label} (${pct(aspect.negative / aspect.mentions)} đánh giá 1-2 sao)`).join('; ')}.`,
    );
  }

  if (analysis.quotes.length > 0) {
    paragraphs.push(
      `Khách hàng nói: ${analysis.quotes.map((quote) => `“${quote.text}” (${quote.rating} sao)`).join(' ')}`,
    );
  }
  return paragraphs;
}

/** Title/href pair used by the RAG index so citations deep-link to the reviews section. */
export function reviewDigestTitle(modelName: string): string {
  return `Khách hàng nói gì về ${modelName}?`;
}
