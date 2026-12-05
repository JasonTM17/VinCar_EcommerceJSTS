import { apiErrorMessageVi } from "../../lib/api-error-vi.ts";

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function formatReviewDateVi(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return dateFormatter.format(new Date(timestamp));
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
