/**
 * Pure, framework-free helpers for order-detail actions shared by the customer
 * dialog, seller drawer and admin drawer. Kept dependency-light so Node's test
 * runner imports this file directly (type stripping) without a bundler.
 */
import {
  normalizeConsultQuestion,
  normalizeStatsAiAnswer,
  statsAiModeLabel,
  type StatsAiCitation,
  type StatsAiMode,
} from "../../lib/role-stats-ai.ts";

export type { StatsAiCitation, StatsAiMode };

export const ORDER_REFUND_REVIEW_ROLES = ["ADMIN", "DEALER_MANAGER"] as const;
export type OrderRefundReviewAction = "approve" | "reject";

/**
 * Refund approval/rejection is a staff action. The admin drawer is only
 * mounted for ADMIN / DEALER_MANAGER, so an omitted role defaults to allowed;
 * an explicit role outside those two hides the controls.
 */
export function canReviewOrderRefunds(role?: string | null): boolean {
  if (role === undefined || role === null || role.trim() === "") return true;
  return (ORDER_REFUND_REVIEW_ROLES as readonly string[]).includes(role.trim().toUpperCase());
}

export function isRequestedRefundStatus(status: string | null | undefined): boolean {
  return (status ?? "").trim().toUpperCase() === "REQUESTED";
}

export function pendingRefundRequests<T extends { status: string }>(refunds: readonly T[]): T[] {
  return refunds.filter((refund) => isRequestedRefundStatus(refund.status));
}

export function adminRefundReviewApiPath(refundId: string, action: OrderRefundReviewAction): string {
  const id = typeof refundId === "string" ? refundId.trim() : "";
  if (!id) throw new RangeError("Refund id is required");
  if (action !== "approve" && action !== "reject") {
    throw new RangeError("Unsupported refund review action");
  }
  return `/admin/refunds/${encodeURIComponent(id)}/${action}`;
}

/** `{ note? }` contract: an empty note is omitted instead of sent blank. */
export function buildAdminRefundReviewBody(note?: string | null): { note?: string } {
  const trimmed = typeof note === "string" ? note.trim() : "";
  return trimmed ? { note: trimmed } : {};
}

/** Seller handover is only offered while the order is ALLOCATED. */
export function canSellerDeliverOrder(status: string | null | undefined): boolean {
  return (status ?? "").trim().toUpperCase() === "ALLOCATED";
}

/** The delivery endpoint accepts an optional audit note; the drawer sends `{}`. */
export function buildSellerDeliverBody(): Record<string, never> {
  return {};
}

export type OrderAiSurface = "customer" | "seller" | "admin";

export const ORDER_AI_SURFACES = ["customer", "seller", "admin"] as const;
export const ORDER_AI_DEFAULT_QUESTION =
  "Giải thích trạng thái đơn hàng này và bước tiếp theo cần làm";

const ORDER_AI_FEATURE_FLAGS: Record<OrderAiSurface, string> = {
  customer: "RAG_ROLE_CONSULT_ENABLED",
  seller: "RAG_ROLE_CONSULT_ENABLED",
  admin: "RAG_ADMIN_ASSISTANT_ENABLED",
};

function assertOrderAiSurface(surface: unknown): asserts surface is OrderAiSurface {
  if (typeof surface !== "string" || !(ORDER_AI_SURFACES as readonly string[]).includes(surface)) {
    throw new RangeError("Unsupported order AI surface");
  }
}

export function orderAiFeatureFlag(surface: OrderAiSurface): string {
  assertOrderAiSurface(surface);
  return ORDER_AI_FEATURE_FLAGS[surface];
}

/**
 * Endpoint builders for the order-aware consult routes. Buyer/seller stay
 * behind RAG_ROLE_CONSULT_ENABLED, admin behind RAG_ADMIN_ASSISTANT_ENABLED;
 * the server still enforces role/scope/flag fail-closed.
 */
export function buildOrderAiConsultPath(surface: OrderAiSurface, dealerId?: string | null): string {
  assertOrderAiSurface(surface);
  if (surface === "customer") return "/consult/buyer";
  if (surface === "seller") {
    const cleanDealerId = typeof dealerId === "string" ? dealerId.trim() : "";
    return cleanDealerId ? `/consult/seller?dealerId=${encodeURIComponent(cleanDealerId)}` : "/consult/seller";
  }
  return "/admin/assistant/consult";
}

/** Builds `{ question, orderId }` after the shared validation/normalization. */
export function buildOrderAiRequestBody(
  question: unknown,
  orderId: unknown,
): { question: string; orderId: string } | null {
  const normalizedQuestion = normalizeConsultQuestion(question);
  const normalizedOrderId = typeof orderId === "string" ? orderId.trim().slice(0, 128) : "";
  if (!normalizedQuestion || !normalizedOrderId) return null;
  return { question: normalizedQuestion, orderId: normalizedOrderId };
}

export type NormalizedOrderAiAnswer = {
  answer: string;
  mode: StatsAiMode | null;
  citations: StatsAiCitation[];
  orderId: string | null;
};

/**
 * Normalizes the consult response with the shared stats-answer rules (safe
 * internal citation links, no invented mode) and reads an optional echoed
 * `orderId` defensively so an older backend that omits it still renders.
 */
export function normalizeOrderAiAnswer(raw: unknown): NormalizedOrderAiAnswer {
  const base = normalizeStatsAiAnswer(raw);
  let orderId: string | null = null;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const value = (raw as Record<string, unknown>).orderId;
    if (typeof value === "string" && value.trim().length > 0) orderId = value.trim().slice(0, 128);
  }
  return { answer: base.answer, mode: base.mode, citations: base.citations, orderId };
}

export function orderAiModeLabel(mode: StatsAiMode | null | undefined): string {
  return statsAiModeLabel(mode);
}

export interface ClipboardDocumentLike {
  createElement: (tag: string) => ClipboardTextareaLike;
  body: { appendChild: (node: ClipboardTextareaLike) => void } | null;
  execCommand?: (command: string) => boolean;
}

export interface ClipboardTextareaLike {
  value: string;
  style: Record<string, string>;
  setAttribute: (name: string, value: string) => void;
  select?: () => void;
  setSelectionRange?: (start: number, end: number) => void;
  focus?: () => void;
  remove?: () => void;
}

export interface ClipboardEnvironment {
  navigator?: { clipboard?: { writeText?: (text: string) => Promise<void> } } | null;
  document?: ClipboardDocumentLike | null;
}

/**
 * Copies text with the async Clipboard API when available and falls back to a
 * temporary hidden textarea + execCommand("copy"). Never throws; resolves
 * false when neither path exists (insecure context, missing API, etc.).
 */
export async function copyTextToClipboard(text: string, env?: ClipboardEnvironment): Promise<boolean> {
  const value = typeof text === "string" ? text : "";
  if (!value) return false;

  const nav =
    env?.navigator !== undefined
      ? env.navigator
      : typeof navigator !== "undefined"
        ? (navigator as unknown as ClipboardEnvironment["navigator"])
        : null;
  const doc =
    env?.document !== undefined
      ? env.document
      : typeof document !== "undefined"
        ? (document as unknown as ClipboardDocumentLike)
        : null;

  const clipboard = nav?.clipboard;
  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(value);
      return true;
    } catch {
      // Permission denied / unavailable clipboard: try the legacy path.
    }
  }

  if (!doc || !doc.body || typeof doc.createElement !== "function" || typeof doc.execCommand !== "function") {
    return false;
  }

  let textarea: ClipboardTextareaLike | null = null;
  try {
    textarea = doc.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "0";
    textarea.style.opacity = "0";
    doc.body.appendChild(textarea);
    textarea.focus?.();
    textarea.select?.();
    textarea.setSelectionRange?.(0, value.length);
    return doc.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    try {
      textarea?.remove?.();
    } catch {
      // Ignore cleanup failures from a detached node.
    }
  }
}

/**
 * Opens the browser print dialog for the active order detail sheet and toggles
 * `html.order-printing` so the print stylesheet isolates only that surface.
 */
export function printOrderDetail(win?: (Window & { print?: () => void }) | null): boolean {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
        ? window
        : null;
  if (!target || typeof target.print !== "function") return false;

  const root = typeof document !== "undefined" ? document.documentElement : null;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    root?.classList.remove("order-printing");
    try {
      target.removeEventListener?.("afterprint", cleanup);
    } catch {
      // Ignore engines without event support.
    }
  };

  root?.classList.add("order-printing");
  if (typeof target.addEventListener === "function") {
    target.addEventListener("afterprint", cleanup);
    setTimeout(cleanup, 500);
  }
  try {
    target.print();
    return true;
  } catch {
    cleanup();
    return false;
  }
}
