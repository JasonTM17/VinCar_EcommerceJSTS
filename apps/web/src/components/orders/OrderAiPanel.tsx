"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useFeatureFlag } from "@/lib/feature-flags";
import { FormattedAnswer } from "@/components/common/FormattedAnswer";
import {
  ORDER_AI_DEFAULT_QUESTION,
  buildOrderAiConsultPath,
  buildOrderAiRequestBody,
  normalizeOrderAiAnswer,
  orderAiFeatureFlag,
  orderAiModeLabel,
  type NormalizedOrderAiAnswer,
  type OrderAiSurface,
  type StatsAiCitation,
} from "@/components/orders/OrderDetailActions";

export interface OrderAiPanelProps {
  surface: OrderAiSurface;
  orderId: string;
  token: string | null;
  dealerId?: string | null;
  /** Optional staff role; the admin assistant is ADMIN-only. */
  role?: string | null;
  variant?: "light" | "dark";
  className?: string;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1";
const DARK_FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-1";

function CitationList({
  citations,
  dark,
}: {
  citations: StatsAiCitation[];
  dark: boolean;
}) {
  if (citations.length === 0) return null;
  const linkClass = dark
    ? `inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-3 text-[11px] font-semibold text-[#a2c9ff] transition-colors hover:border-[#3b9dff]/60 hover:text-[#d4e4fa] ${DARK_FOCUS_RING}`
    : `inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 transition-colors hover:border-[#003F87] hover:text-[#003F87] ${FOCUS_RING}`;
  return (
    <ul aria-label="Nguồn tham chiếu" className="flex flex-wrap gap-1.5">
      {citations.map((citation, index) => (
        <li key={`${citation.href ?? "source"}-${index}`} className="max-w-full">
          {citation.href ? (
            <Link href={citation.href} title={citation.title} className={linkClass}>
              <span className="shrink-0 tabular-nums">[{index + 1}]</span>
              <span className="truncate">{citation.title}</span>
            </Link>
          ) : (
            <span
              title={citation.title}
              className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600"
            >
              <span className="shrink-0 tabular-nums">[{index + 1}]</span>
              <span className="truncate">{citation.title}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Order-scoped AI analysis section for the customer dialog, seller drawer and
 * admin drawer. It never calls the API on open: the default question is only
 * prefilled and sent when the user submits. The client hides the section when
 * the relevant flag is explicitly off and the API enforces it fail-closed.
 */
export function OrderAiPanel({
  surface,
  orderId,
  token,
  dealerId,
  role,
  variant = "light",
  className,
}: OrderAiPanelProps) {
  const dark = variant === "dark";
  const flag = useFeatureFlag(orderAiFeatureFlag(surface));
  const titleId = useId();
  const inputId = useId();

  const [question, setQuestion] = useState(ORDER_AI_DEFAULT_QUESTION);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<NormalizedOrderAiAnswer | null>(null);
  const [lastAsked, setLastAsked] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const requestRef = useRef(0);
  const mountedRef = useRef(true);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
  }, []);

  // A different order, token or dealer scope must never show the previous
  // context's answer and cancels any in-flight request.
  useEffect(() => {
    requestRef.current += 1;
    setPending(false);
    setQuestion(ORDER_AI_DEFAULT_QUESTION);
    setError("");
    setResult(null);
    setLastAsked("");
    setStatusMessage("");
    setCooldownSeconds(0);
  }, [token, orderId, dealerId, surface]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setTimeout(() => setCooldownSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  // Hooks above run unconditionally; gates below follow the rules of hooks.
  if (flag === false) return null;
  if (surface === "admin" && typeof role === "string" && role.trim() !== "" && role.trim().toUpperCase() !== "ADMIN") {
    return null;
  }
  if (!token) return null;

  const activeToken = token;
  const disabled = pending || cooldownSeconds > 0;

  function isCurrent(requestToken: string, requestId: number): boolean {
    return mountedRef.current && tokenRef.current === requestToken && requestRef.current === requestId;
  }

  async function ask(rawText: string) {
    if (disabled) return;
    const payload = buildOrderAiRequestBody(rawText, orderId);
    if (!payload) {
      setError("Vui lòng nhập câu hỏi và mã đơn hàng hợp lệ.");
      setStatusMessage("");
      return;
    }
    const requestId = ++requestRef.current;
    const requestToken = activeToken;
    setPending(true);
    setError("");
    setResult(null);
    setLastAsked(payload.question);
    setStatusMessage("Đang phân tích đơn hàng…");
    try {
      const path = buildOrderAiConsultPath(surface, surface === "seller" ? dealerId : null);
      const raw = await apiFetch<unknown>(path, {
        method: "POST",
        token: requestToken,
        timeoutMs: 30_000,
        body: JSON.stringify(payload),
      });
      if (!isCurrent(requestToken, requestId)) return;
      const normalized = normalizeOrderAiAnswer(raw);
      if (!normalized.answer) {
        setResult(null);
        setError("Chưa nhận được nội dung phân tích. Vui lòng thử lại.");
        setStatusMessage("");
        return;
      }
      setResult(normalized);
      setQuestion(ORDER_AI_DEFAULT_QUESTION);
      setStatusMessage("Đã có kết quả phân tích.");
    } catch (err) {
      if (!isCurrent(requestToken, requestId)) return;
      setResult(null);
      if (err instanceof ApiError && err.status === 429) setCooldownSeconds(30);
      setError(apiErrorMessageVi(err));
      setStatusMessage("");
    } finally {
      if (isCurrent(requestToken, requestId)) setPending(false);
    }
  }

  const sectionClass = dark
    ? `admin-glass-card rounded-xl p-4 ${className ?? ""}`
    : `rounded-2xl border border-slate-200 bg-white p-4 ${className ?? ""}`;
  const headingClass = dark
    ? "text-[15px] font-semibold leading-[22px] text-[#d4e4fa]"
    : "text-base font-semibold text-slate-950";
  const iconWrapClass = dark
    ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3b9dff]/10 text-[#a2c9ff]"
    : "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0066CC]";
  const inputClass = dark
    ? `min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#010f1f]/60 px-3 text-sm text-[#d4e4fa] placeholder:text-[#8a919e] focus:border-[#3b9dff] disabled:cursor-not-allowed disabled:opacity-60 ${DARK_FOCUS_RING}`
    : `min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#003F87] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`;
  const submitClass = dark
    ? `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#3b9dff] px-5 text-xs font-bold text-[#01101f] transition-colors hover:bg-[#a2c9ff] disabled:cursor-not-allowed disabled:opacity-50 ${DARK_FOCUS_RING}`
    : `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#003F87] px-5 text-xs font-bold text-white transition-colors hover:bg-[#0066CC] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
  const errorClass = dark
    ? "mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3"
    : "mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3";
  const errorTextClass = dark
    ? "flex items-start gap-2 text-xs font-semibold text-[#ffb4ab]"
    : "flex items-start gap-2 text-xs font-semibold text-red-700";
  const retryClass = dark
    ? `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#d4e4fa] px-4 text-xs font-semibold text-[#0d1c2d] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 ${DARK_FOCUS_RING}`
    : `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
  const resultClass = dark
    ? "rounded-xl border border-white/10 bg-[#010f1f]/50 p-3"
    : "rounded-2xl border border-slate-200 bg-slate-50/70 p-4";
  const resultHeadingClass = dark
    ? "text-[11px] font-semibold uppercase tracking-wide text-[#8a919e]"
    : "text-[11px] font-semibold uppercase tracking-wide text-slate-500";
  const badgeClass =
    result?.mode === "llm"
      ? dark
        ? "border-[#3b9dff]/40 bg-[#3b9dff]/10 text-[#a2c9ff]"
        : "border-blue-200 bg-blue-50 text-[#003F87]"
      : dark
        ? "border-white/10 bg-white/[0.04] text-[#c0c7d4]"
        : "border-slate-200 bg-slate-100 text-slate-600";
  const answerTextClass = dark
    ? "mt-2 break-words text-sm leading-6 text-[#d4e4fa]"
    : "mt-2 break-words text-sm leading-6 text-slate-800";
  const askedClass = dark ? "mt-2 break-words text-xs font-semibold text-[#c0c7d4]" : "mt-2 break-words text-xs font-semibold text-slate-600";

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={pending}
      className={`no-print ${sectionClass}`}
      data-no-print="true"
    >
      <div className="flex items-start gap-3">
        <span className={iconWrapClass} aria-hidden="true">
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 id={titleId} className={headingClass}>
            Phân tích AI đơn hàng
          </h3>
        </div>
      </div>

      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          Câu hỏi phân tích đơn hàng
        </label>
        <input
          id={inputId}
          type="text"
          value={question}
          maxLength={800}
          disabled={disabled}
          onChange={(event) => setQuestion(event.target.value)}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={disabled || question.trim().length === 0}
          className={submitClass}
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          )}
          {pending ? "Đang phân tích…" : cooldownSeconds > 0 ? `Thử lại sau ${cooldownSeconds}s` : "Phân tích đơn"}
        </button>
      </form>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={
          pending
            ? dark
              ? "mt-3 flex items-center gap-2 text-xs font-semibold text-[#8a919e]"
              : "mt-3 flex items-center gap-2 text-xs font-semibold text-slate-500"
            : "sr-only"
        }
      >
        {pending ? (
          <Loader2
            className={dark ? "h-3.5 w-3.5 animate-spin text-[#a2c9ff]" : "h-3.5 w-3.5 animate-spin text-[#0066CC]"}
            aria-hidden="true"
          />
        ) : null}
        <span>{statusMessage}</span>
      </div>

      {error ? (
        <div role="alert" className={errorClass}>
          <p className={errorTextClass}>
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
          {lastAsked ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void ask(lastAsked)}
              className={retryClass}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Thử lại
            </button>
          ) : null}
        </div>
      ) : null}

      <div aria-live="polite" aria-atomic="false" className="mt-4">
        {result ? (
          <div className={resultClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className={resultHeadingClass}>Kết quả phân tích</h4>
              {result.mode ? (
                <span
                  aria-label={`Chế độ trả lời: ${orderAiModeLabel(result.mode)}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
                >
                  {orderAiModeLabel(result.mode)}
                </span>
              ) : null}
            </div>
            {lastAsked ? <p className={askedClass}>{lastAsked}</p> : null}
            <div className={answerTextClass}>
              <FormattedAnswer text={result.answer} />
            </div>
            {result.citations.length > 0 ? (
              <div className="mt-3">
                <CitationList citations={result.citations} dark={dark} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
