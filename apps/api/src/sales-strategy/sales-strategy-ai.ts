import { redactQuote } from '../rag/rag-review-digest';
import type {
  AiBriefPayload,
  SalesStrategyReport,
  StrategyBrief,
  StrategyPriority,
} from './sales-strategy.types';

/**
 * Prompt construction and response validation for the AI strategic brief.
 *
 * Grounding rules: only computed aggregates, anonymized topic/model summaries
 * and deterministic recommendations are sent. No reviewer names, emails,
 * phones, user ids or raw review bodies are included; the deterministic
 * report itself does not carry them either.
 */

const MAX_PRIORITIES = 4;
const MAX_ACTIONS_PER_PRIORITY = 3;
const MAX_RISKS = 5;
const MAX_NEXT_DAYS = 5;
const MAX_SUMMARY_CHARS = 2_000;
const MAX_TITLE_CHARS = 160;
const MAX_RATIONALE_CHARS = 800;
const MAX_ACTION_CHARS = 240;
const MAX_RISK_CHARS = 400;
const MAX_NEXT_CHARS = 300;

export function buildAiBriefPrompt(report: SalesStrategyReport): { system: string; user: string } {
  const system = [
    'Bạn là Giám đốc kinh doanh của AutoNova, nền tảng bán xe điện.',
    'Nhiệm vụ: đưa ra định hướng chiến lược bán hàng dựa DUY NHẤT trên dữ liệu tổng hợp được cung cấp.',
    'Quy tắc bắt buộc:',
    '- Chỉ được trích dẫn các con số có mặt trong dữ liệu đầu vào; không bịa thêm số liệu, doanh thu, tỷ lệ hay mức tăng trưởng.',
    '- Trả lời hoàn toàn bằng tiếng Việt, ngắn gọn, ưu tiên hành động cụ thể.',
    '- Không nhắc tên, email, số điện thoại khách hàng; không tạo dữ liệu cá nhân.',
    '- Chỉ trả về một JSON hợp lệ, không markdown, không chữ ngoài JSON, đúng cấu trúc:',
    '{"executiveSummary":"string","priorities":[{"title":"string","rationale":"string","actions":["string"]}],"risks":["string"],"next30Days":["string"]}',
    `- Giới hạn: tối đa ${MAX_PRIORITIES} priorities (mỗi priority tối đa ${MAX_ACTIONS_PER_PRIORITY} actions), ${MAX_RISKS} risks, ${MAX_NEXT_DAYS} next30Days.`,
  ].join('\n');

  const payload = {
    window: report.window,
    dataQuality: report.dataQuality,
    summary: report.summary,
    topics: report.topics.slice(0, 8),
    models: report.models.slice(0, 12).map((model) => ({
      slug: model.slug,
      name: model.name,
      category: model.category,
      review: model.review,
      aspects: model.aspects.slice(0, 4),
      sales: model.sales,
      inventory: model.inventory,
      priorityScore: model.priorityScore,
    })),
    recommendations: report.recommendations.map((recommendation) => ({
      id: recommendation.id,
      rank: recommendation.rank,
      title: recommendation.title,
      theme: recommendation.theme,
      severity: recommendation.severity,
      confidence: recommendation.confidence,
      modelSlug: recommendation.modelSlug,
      summary: recommendation.summary,
      evidence: recommendation.evidence,
      metrics: recommendation.metrics,
      expectedImpact: recommendation.expectedImpact,
    })),
  };

  const user = [
    'Dữ liệu chiến lược bán hàng đã tính sẵn (chỉ dùng các số này):',
    JSON.stringify(payload),
    'Hãy viết bản tóm tắt chiến lược bằng tiếng Việt theo đúng JSON schema đã nêu.',
  ].join('\n');

  return { system, user };
}

function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return redactQuote(
    value
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' '),
  )
    .trim()
    .slice(0, maxLength);
}

function sanitizeStringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const text = sanitizeText(item, maxLength);
    if (text) result.push(text);
    if (result.length >= maxItems) break;
  }
  return result;
}

function parseJsonObject(content: string): Record<string, unknown> | null {
  let text = content.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Validates and sanitizes the LLM JSON response into the strict brief payload
 * shape. Returns null on malformed/empty output so the caller can fall back to
 * the deterministic brief without ever throwing.
 */
export function parseAiBriefPayload(content: string): AiBriefPayload | null {
  if (typeof content !== 'string' || content.trim() === '') return null;
  const parsed = parseJsonObject(content);
  if (!parsed) return null;

  const executiveSummary = sanitizeText(parsed.executiveSummary, MAX_SUMMARY_CHARS);
  if (!executiveSummary) return null;
  if (!Array.isArray(parsed.priorities) || !Array.isArray(parsed.risks) || !Array.isArray(parsed.next30Days)) {
    return null;
  }

  const priorities: StrategyPriority[] = [];
  for (const item of parsed.priorities) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const title = sanitizeText(record.title, MAX_TITLE_CHARS);
    const rationale = sanitizeText(record.rationale, MAX_RATIONALE_CHARS);
    const actions = sanitizeStringArray(record.actions, MAX_ACTIONS_PER_PRIORITY, MAX_ACTION_CHARS);
    if (!title || !rationale || actions.length === 0) continue;
    priorities.push({ title, rationale, actions });
    if (priorities.length >= MAX_PRIORITIES) break;
  }
  if (priorities.length === 0) return null;

  return {
    executiveSummary,
    priorities,
    risks: sanitizeStringArray(parsed.risks, MAX_RISKS, MAX_RISK_CHARS),
    next30Days: sanitizeStringArray(parsed.next30Days, MAX_NEXT_DAYS, MAX_NEXT_CHARS),
  };
}

export function buildLlmBrief(payload: AiBriefPayload, model: string): StrategyBrief {
  return {
    source: 'llm',
    model,
    executiveSummary: payload.executiveSummary,
    priorities: payload.priorities,
    risks: payload.risks,
    next30Days: payload.next30Days,
  };
}
