/**
 * Shared contracts and pure helpers for the AI consult history UI and
 * follow-up suggestions. Kept framework-free so node:test can import it
 * directly and malformed API payloads can never crash rendering or leak
 * unsafe citation links.
 */
import { isSafeInternalPath } from "../../lib/formatters.ts";

export const CONSULT_HISTORY_PAGE_SIZE = 10;
export const CONSULT_HISTORY_MAX_LIMIT = 50;
export const CONSULT_HISTORY_MAX_PAGE = 1_000;
export const CONSULT_HISTORY_SEARCH_MAX = 100;
export const CONSULT_HISTORY_MAX_CITATIONS = 20;
export const CONSULT_HISTORY_API_PATH = "/admin/assistant/consults";
export const CONSULT_HISTORY_EXPORT_PATH = "/admin/assistant/consults/export.csv";

export const CONSULT_HISTORY_MODES = ["llm", "extractive"] as const;
export type ConsultHistoryMode = (typeof CONSULT_HISTORY_MODES)[number];

export type ConsultHistoryCitation = {
  sourceType: string;
  sourceKey: string;
  title: string;
  href: string | null;
};

export type ConsultHistoryRow = {
  id: string;
  question: string;
  answer: string;
  mode: string;
  citations: ConsultHistoryCitation[] | null;
  createdAt: string;
  user: { name: string } | null;
};

export type ConsultHistoryResponse = {
  items: ConsultHistoryRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
};

export type ConsultHistoryParamsInput = {
  q?: string | null;
  mode?: string | null;
  page?: number;
  limit?: number;
};

function safeCitationHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!isSafeInternalPath(href)) return null;
  if (href.includes("\\") || /[\u0000-\u001f\u007f\s]/.test(href)) return null;
  return href;
}

export function normalizeConsultHistorySearch(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CONSULT_HISTORY_SEARCH_MAX);
}

export function normalizeConsultHistoryMode(raw: unknown): ConsultHistoryMode | "" {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (trimmed === "llm" || trimmed === "extractive") return trimmed;
  return "";
}

export function normalizeConsultHistoryPage(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return 1;
  const int = Math.trunc(n);
  return Math.min(CONSULT_HISTORY_MAX_PAGE, Math.max(1, int));
}

export function normalizeConsultHistoryLimit(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return CONSULT_HISTORY_PAGE_SIZE;
  const int = Math.trunc(n);
  return Math.min(CONSULT_HISTORY_MAX_LIMIT, Math.max(1, int));
}

/** Encodes the paged history request; page/limit are always present so the
 * server returns the paged envelope instead of the legacy array. */
export function buildConsultHistoryParams(input: ConsultHistoryParamsInput = {}): string {
  const params = new URLSearchParams();
  const q = normalizeConsultHistorySearch(input.q);
  const mode = normalizeConsultHistoryMode(input.mode);
  if (q) params.set("q", q);
  if (mode) params.set("mode", mode);
  params.set("page", String(normalizeConsultHistoryPage(input.page)));
  params.set("limit", String(normalizeConsultHistoryLimit(input.limit)));
  return params.toString();
}

export function buildConsultHistoryPath(input: ConsultHistoryParamsInput = {}): string {
  return `${CONSULT_HISTORY_API_PATH}?${buildConsultHistoryParams(input)}`;
}

export function buildConsultHistoryExportPath(input: Omit<ConsultHistoryParamsInput, "page" | "limit"> = {}): string {
  const params = new URLSearchParams();
  const q = normalizeConsultHistorySearch(input.q);
  const mode = normalizeConsultHistoryMode(input.mode);
  if (q) params.set("q", q);
  if (mode) params.set("mode", mode);
  const query = params.toString();
  return query ? `${CONSULT_HISTORY_EXPORT_PATH}?${query}` : CONSULT_HISTORY_EXPORT_PATH;
}

function toPositiveInt(raw: unknown, fallback: number, max: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const int = Math.trunc(n);
  if (int < 1) return fallback;
  return Math.min(max, int);
}

function normalizeConsultHistoryRow(raw: unknown): ConsultHistoryRow | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return null;
  const question = typeof record.question === "string" ? record.question : "";
  const answer = typeof record.answer === "string" ? record.answer : "";
  const mode = typeof record.mode === "string" ? record.mode : "";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
  const userRaw = record.user;
  let user: { name: string } | null = null;
  if (userRaw && typeof userRaw === "object") {
    const name = (userRaw as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) user = { name: name.trim() };
  }
  const rawCitations = Array.isArray(record.citations) ? record.citations : [];
  const citations: ConsultHistoryCitation[] = [];
  for (const entry of rawCitations) {
    if (citations.length >= CONSULT_HISTORY_MAX_CITATIONS) break;
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    citations.push({
      sourceType: typeof item.sourceType === "string" ? item.sourceType : "",
      sourceKey: typeof item.sourceKey === "string" ? item.sourceKey : "",
      title,
      href: safeCitationHref(item.href),
    });
  }
  return {
    id,
    question,
    answer,
    mode,
    citations: citations.length > 0 ? citations : null,
    createdAt,
    user,
  };
}

/** Accepts either the paged envelope or the legacy array response. */
export function normalizeConsultHistoryResponse(raw: unknown): ConsultHistoryResponse {
  const rawItems = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).items)
      ? ((raw as Record<string, unknown>).items as unknown[])
      : [];
  const items = rawItems
    .map(normalizeConsultHistoryRow)
    .filter((row): row is ConsultHistoryRow => row !== null);

  if (Array.isArray(raw)) {
    const limit = Math.max(CONSULT_HISTORY_PAGE_SIZE, items.length);
    const total = items.length;
    const totalPages = total === 0 ? 1 : Math.ceil(total / limit);
    return { items, total, page: 1, limit, totalPages, hasMore: false };
  }

  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const limit = toPositiveInt(record.limit, CONSULT_HISTORY_PAGE_SIZE, CONSULT_HISTORY_MAX_LIMIT);
  const page = toPositiveInt(record.page, 1, CONSULT_HISTORY_MAX_PAGE);
  const totalNumber = typeof record.total === "number" ? record.total : Number(record.total);
  const total = Number.isFinite(totalNumber) && totalNumber >= 0 ? Math.trunc(totalNumber) : items.length;
  const totalPagesNumber = typeof record.totalPages === "number" ? record.totalPages : Number(record.totalPages);
  const computedPages = total === 0 ? 1 : Math.ceil(total / limit);
  const totalPages =
    Number.isFinite(totalPagesNumber) && totalPagesNumber >= 1 ? Math.trunc(totalPagesNumber) : computedPages;
  const hasMore = typeof record.hasMore === "boolean" ? record.hasMore : page < totalPages;
  return { items, total, page, limit, totalPages, hasMore };
}

function questionKey(value: string | null | undefined): string {
  return normalizeConsultHistorySearch(value ?? "").toLocaleLowerCase("vi");
}

function uniqueQuestions(candidates: readonly string[], lastQuestion: string | null | undefined, max: number): string[] {
  const seen = new Set<string>();
  const lastKey = questionKey(lastQuestion);
  if (lastKey) seen.add(lastKey);
  const result: string[] = [];
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    const key = questionKey(trimmed);
    if (!trimmed || trimmed.length > 800 || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= max) break;
  }
  return result;
}

export type RoleConsultFollowUpInput = {
  endpoint?: string | null;
  lastQuestion?: string | null;
  answer?: string | null;
  brief?: unknown;
};

/** Client-only follow-up chips derived from the current answer and brief. */
export function buildRoleConsultFollowUps(input: RoleConsultFollowUpInput): string[] {
  const endpoint = typeof input.endpoint === "string" ? input.endpoint : "";
  const isSeller = endpoint.includes("/seller");
  const answer = typeof input.answer === "string" ? input.answer : "";
  const brief =
    input.brief && typeof input.brief === "object" ? (input.brief as Record<string, unknown>) : null;
  const candidates: string[] = [];

  if (isSeller) {
    const refundsRequested = typeof brief?.refundsRequested === "number" ? brief.refundsRequested : 0;
    if (refundsRequested > 0 || /hoàn cọc|refund/i.test(answer)) {
      candidates.push("Đơn nào đang chờ hoàn cọc cần showroom xử lý trước?");
    }
    const inStock = typeof brief?.inStockUnits === "number" ? brief.inStockUnits : null;
    if ((inStock !== null && inStock <= 5) || /tồn kho|hết hàng/i.test(answer)) {
      candidates.push("Mẫu xe nào đang thiếu tồn kho cần bổ sung?");
    }
    if (/payout|chi trả|thanh toán/i.test(answer) || typeof brief?.pendingPayoutVnd === "string") {
      candidates.push("Khoản payout nào sắp đến hạn cần theo dõi?");
    }
    candidates.push(
      "Đơn nào đang chờ xử lý cần ưu tiên hôm nay?",
      "Lịch lái thử sắp tới cần chuẩn bị gì cho showroom?",
    );
  } else {
    if (/hoàn cọc|refund|đặt cọc|tiền cọc/i.test(answer)) {
      candidates.push("Khoản cọc hoặc hoàn cọc nào của tôi cần xử lý tiếp?");
    }
    if (/lái thử|test drive/i.test(answer)) {
      candidates.push("Tôi cần chuẩn bị gì cho lịch lái thử sắp tới?");
    }
    if (/báo giá|quote/i.test(answer)) {
      candidates.push("Báo giá nào của tôi sắp hết hạn và cần gia hạn?");
    }
    if (/coupon|voucher|ưu đãi|giảm giá/i.test(answer)) {
      candidates.push("Tôi còn ưu đãi hoặc coupon nào nên dùng không?");
    }
    if (/bảo hành|pin|sạc/i.test(answer)) {
      candidates.push("Chính sách bảo hành pin và sạc áp dụng cho xe của tôi thế nào?");
    }
    candidates.push(
      "Bước tiếp theo tôi nên làm với đơn hàng của mình?",
      "Tôi có thể tiết kiệm thêm chi phí nào?",
    );
  }

  return uniqueQuestions(candidates, input.lastQuestion, 4);
}

export type AdminFollowUpInput = {
  lastQuestion?: string | null;
  answer?: string | null;
  snapshot?: {
    revenueOpportunities?: unknown;
    riskAlerts?: unknown;
    refundsRequested?: unknown;
    outOfStockModels?: unknown;
  } | null;
};

/** Admin follow-up chips grounded in the snapshot signals and latest answer. */
export function buildAdminFollowUps(input: AdminFollowUpInput): string[] {
  const answer = typeof input.answer === "string" ? input.answer : "";
  const snapshot = input.snapshot && typeof input.snapshot === "object" ? input.snapshot : null;
  const opportunities = Array.isArray(snapshot?.revenueOpportunities) ? snapshot.revenueOpportunities : [];
  const outOfStock = Array.isArray(snapshot?.outOfStockModels) ? snapshot.outOfStockModels : [];
  const refundsRequested = typeof snapshot?.refundsRequested === "number" ? snapshot.refundsRequested : 0;
  const candidates: string[] = [];

  if (opportunities.length > 0) {
    candidates.push("Làm thế nào để triển khai cơ hội tăng doanh thu đứng đầu?");
  }
  if (refundsRequested > 0 || /hoàn cọc|refund/i.test(answer)) {
    candidates.push("Hàng chờ hoàn cọc nên xử lý theo thứ tự nào?");
  }
  if (outOfStock.length > 0 || /tồn kho|hết hàng/i.test(answer)) {
    candidates.push("Dòng xe nào cần bổ sung tồn kho trước?");
  }
  if (/marketing|tiếp thị|quảng cáo|roas/i.test(answer)) {
    candidates.push("Chiến dịch marketing nào nên tăng ngân sách?");
  }
  if (/doanh thu|gmv/i.test(answer)) {
    candidates.push("Doanh thu 7 ngày qua thay đổi thế nào?");
  }
  if (/showroom|đại lý|dealer/i.test(answer)) {
    candidates.push("Showroom nào đang dẫn đầu và vì sao?");
  }
  candidates.push("Cơ hội tăng doanh thu nào đáng làm trước?", "Rủi ro nào cần xử lý trong tuần này?");

  return uniqueQuestions(candidates, input.lastQuestion, 4);
}

/** Clipboard API first, then a hidden textarea + execCommand fallback for
 * browsers without clipboard permission or a secure context. */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path below.
  }
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, area.value.length);
    const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

const CLIENT_API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*=(?:utf8'')?([^;]+)/i.exec(header);
  if (utf8Match) {
    const raw = utf8Match[1]?.trim().replace(/^"|"$/g, "") ?? "";
    if (raw) {
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  const plain = plainMatch?.[1]?.trim() ?? "";
  return plain || null;
}

async function csvErrorMessageFrom(res: Response): Promise<string> {
  const fallback = `Tải xuống thất bại (HTTP ${res.status}).`;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object") {
      const message = (body as { message?: unknown }).message;
      if (typeof message === "string" && message) return message;
      if (Array.isArray(message) && message.every((item) => typeof item === "string") && message.length > 0) {
        return message.join(", ");
      }
    }
  } catch {
    // Non-JSON error body: use the status text fallback.
  }
  return res.statusText ? `Tải xuống thất bại (HTTP ${res.status}: ${res.statusText}).` : fallback;
}

/** Authenticated CSV download (bearer token in header, never in the URL). */
export async function downloadConsultHistoryCsv(
  path: string,
  token: string | null | undefined,
  fallbackFileName = "assistant-consults.csv",
): Promise<void> {
  const url = /^https?:\/\//i.test(path) ? path : `${CLIENT_API_BASE}${path}`;
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) throw new Error(await csvErrorMessageFrom(res));
  // Read raw bytes: Response.text() strips the API's leading UTF-8 BOM, which
  // Excel on a Vietnamese locale needs to decode diacritics correctly.
  const bytes = await res.arrayBuffer();
  const blob = new Blob([bytes], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileNameFromDisposition(res.headers.get("Content-Disposition")) ?? fallbackFileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
}
