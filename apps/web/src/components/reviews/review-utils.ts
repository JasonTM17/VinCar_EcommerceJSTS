import { apiErrorMessageVi } from "../../lib/api-error-vi.ts";
import { REVIEW_REPLY_MAX_LENGTH, REVIEW_REPLY_MIN_LENGTH } from "./review-types.ts";

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export const REVIEW_REPLY_INVALID_MESSAGE = `REVIEW_REPLY_INVALID: Nội dung phản hồi phải từ ${REVIEW_REPLY_MIN_LENGTH} đến ${REVIEW_REPLY_MAX_LENGTH} ký tự.`;

export function formatReviewDateVi(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return dateFormatter.format(new Date(timestamp));
}

export function formatReviewDateTimeVi(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return dateTimeFormatter.format(new Date(timestamp));
}

/**
 * Official admin reply display value: only a real, non-blank string counts as
 * a reply. Trimming keeps the stored value aligned with the API contract while
 * internal line breaks are preserved.
 */
export function normalizeAdminReply(reply: unknown): string | null {
  if (typeof reply !== "string") return null;
  const trimmed = reply.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Client-side mirror of the API reply contract (trimmed 3..1000 characters).
 * Keeps invalid input from becoming a pointless request; server failures still
 * map through `reviewMutationErrorMessageVi`.
 */
export function validateAdminReplyInput(raw: unknown): { value: string; error: string } {
  if (typeof raw !== "string") return { value: "", error: REVIEW_REPLY_INVALID_MESSAGE };
  const value = raw.trim();
  if (value.length < REVIEW_REPLY_MIN_LENGTH || value.length > REVIEW_REPLY_MAX_LENGTH) {
    return { value, error: REVIEW_REPLY_INVALID_MESSAGE };
  }
  return { value, error: "" };
}

export function formatRatingVi(value: number): string {
  return value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

function serverMessageFromDetails(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const details = (error as { details?: unknown }).details;
  if (!details || typeof details !== "object") return null;
  const message = (details as { message?: unknown }).message;
  if (typeof message === "string" && message.length > 0) return message;
  if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
    return message.join("; ");
  }
  return null;
}

/**
 * Review domain errors are intentionally Vietnamese machine-prefixed server
 * messages. They are safer and more precise than a status-bucket fallback —
 * most importantly REVIEW_NOT_ELIGIBLE, which explains the verified-buyer rule.
 */
export function reviewMutationErrorMessageVi(error: unknown): string {
  const serverMessage = serverMessageFromDetails(error);
  if (serverMessage?.startsWith("REVIEW_")) return serverMessage;
  return apiErrorMessageVi(error);
}
