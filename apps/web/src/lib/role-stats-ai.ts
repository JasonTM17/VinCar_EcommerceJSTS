/**
 * Shared contracts for the role statistics AI analysis panels wired to
 * `POST /consult/seller` and `POST /consult/buyer`. Kept framework-free so
 * node:test can import it directly and so malformed/partial API payloads can
 * never crash rendering or leak unsafe citation links.
 */
import { isSafeInternalPath } from "./formatters.ts";

export const ROLE_CONSULT_ENDPOINTS = ["/consult/seller", "/consult/buyer"] as const;
export type RoleConsultEndpoint = (typeof ROLE_CONSULT_ENDPOINTS)[number];

export type StatsAiMode = "llm" | "extractive";
export type StatsAiCitation = { title: string; href: string | null };
export type NormalizedStatsAiAnswer = {
  answer: string;
  mode: StatsAiMode | null;
  citations: StatsAiCitation[];
};

export const ROLE_STATS_AI_MAX_QUESTION_LENGTH = 800;
export const ROLE_STATS_AI_MAX_CITATIONS = 8;
export const SELLER_STATS_PERIOD_MONTHS = [3, 6, 12, 24] as const;

export function isRoleConsultEndpoint(value: unknown): value is RoleConsultEndpoint {
  return typeof value === "string" && (ROLE_CONSULT_ENDPOINTS as readonly string[]).includes(value);
}

/** Keeps only root-relative internal paths; external, protocol-relative and
 * backslash/control-char targets degrade to plain (non-link) citations. */
function safeCitationHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!isSafeInternalPath(href)) return null;
  if (href.includes("\\") || /[\u0000-\u001f\u007f\s]/.test(href)) return null;
  return href;
}

/**
 * Normalizes the consult response into the exact shape the UI renders.
 * Never invents a mode: unknown modes stay null so the badge is omitted
 * instead of mislabelled, and citations without a title are dropped.
 */
export function normalizeStatsAiAnswer(raw: unknown): NormalizedStatsAiAnswer {
  if (!raw || typeof raw !== "object") {
    return { answer: "", mode: null, citations: [] };
  }
  const record = raw as Record<string, unknown>;
  const answer = typeof record.answer === "string" ? record.answer.trim() : "";
  const mode = record.mode === "llm" || record.mode === "extractive" ? record.mode : null;
  const rawCitations = Array.isArray(record.citations) ? record.citations : [];
  const citations: StatsAiCitation[] = [];
  for (const entry of rawCitations) {
    if (citations.length >= ROLE_STATS_AI_MAX_CITATIONS) break;
    if (!entry || typeof entry !== "object") continue;
    const titleValue = (entry as { title?: unknown }).title;
    const title = typeof titleValue === "string" ? titleValue.trim() : "";
    if (!title) continue;
    citations.push({
      title,
      href: safeCitationHref((entry as { href?: unknown }).href),
    });
  }
  return { answer, mode, citations };
}

export function statsAiModeLabel(mode: StatsAiMode | null | undefined): string {
  if (mode === "llm") return "LLM";
  if (mode === "extractive") return "Extractive";
  return "";
}

/** Appends an encoded optional `dealerId` query only for seller consults. */
export function buildRoleConsultPath(endpoint: RoleConsultEndpoint, dealerId?: string | null): string {
  if (!isRoleConsultEndpoint(endpoint)) {
    throw new RangeError("Unsupported consult endpoint");
  }
  const cleanDealerId = typeof dealerId === "string" ? dealerId.trim() : "";
  if (!cleanDealerId) return endpoint;
  return `${endpoint}?dealerId=${encodeURIComponent(cleanDealerId)}`;
}

/** Mirrors the server's 800-char question limit and whitespace cleanup. */
export function normalizeConsultQuestion(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ROLE_STATS_AI_MAX_QUESTION_LENGTH);
}

export function normalizeSellerStatsMonths(value: unknown): number {
  const n = Number(value);
  return (SELLER_STATS_PERIOD_MONTHS as readonly number[]).includes(n) ? n : 6;
}

/** Seller-stat analysis suggestions, period-aware to match the page selector. */
export function sellerStatsPrompts(rawMonths: unknown): string[] {
  const months = normalizeSellerStatsMonths(rawMonths);
  return [
    `Phân tích doanh thu và biên lợi nhuận ${months} tháng gần đây`,
    "Đơn nào đang chờ xử lý cần ưu tiên?",
    "Mô hình nào đóng góp doanh thu cao nhất và tồn kho ra sao?",
    `Tình hình chi trả và hoàn cọc ${months} tháng qua thế nào?`,
  ];
}

/** Customer-stat analysis suggestions over spending, deposits/refunds, coupons and loyalty. */
export function buyerStatsPrompts(): string[] {
  return [
    "Phân tích xu hướng chi tiêu của tôi qua các tháng gần đây",
    "Tôi còn khoản cọc nào phải thanh toán hoặc hoàn cọc nào đang chờ?",
    "Tôi đã tiết kiệm bao nhiêu từ coupon?",
    "Điểm thành viên và voucher của tôi nên tận dụng thế nào?",
    "Bước tiếp theo tôi nên làm với đơn hàng của mình?",
  ];
}
