"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { FormattedAnswer } from "@/components/common/FormattedAnswer";
import { useAuth } from "@/hooks/useAuth";
import {
  buildRoleConsultPath,
  normalizeConsultQuestion,
  normalizeStatsAiAnswer,
  statsAiModeLabel,
  type NormalizedStatsAiAnswer,
  type RoleConsultEndpoint,
  type StatsAiCitation,
} from "@/lib/role-stats-ai";

export type RoleStatsAiPanelProps = {
  endpoint: RoleConsultEndpoint;
  prompts: string[];
  title?: string;
  detail?: string;
  dealerId?: string | null;
  className?: string;
};

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1";
const FOCUS_RING_OFFSET = `${FOCUS_RING} focus-visible:ring-offset-2`;

function CitationList({ citations }: { citations: StatsAiCitation[] }) {
  if (citations.length === 0) return null;
  return (
    <ul aria-label="Nguồn tham chiếu" className="flex flex-wrap gap-1.5">
      {citations.map((citation, index) => (
        <li key={`${citation.href ?? "source"}-${index}`} className="max-w-full">
          {citation.href ? (
            <Link
              href={citation.href}
              title={citation.title}
              className={`inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 transition-colors hover:border-[#003F87] hover:text-[#003F87] ${FOCUS_RING}`}
            >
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
 * Reusable AI analysis section for the seller and customer statistics pages.
 * The server enforces role/dealer scope and the RAG flag; this panel only
 * renders when a client token exists, never persists answers/question text,
 * and resets everything whenever the token or dealer scope changes.
 */
export function RoleStatsAiPanel({
  endpoint,
  prompts,
  title,
  detail,
  dealerId,
  className,
}: RoleStatsAiPanelProps) {
  const { token, loading: authLoading } = useAuth();
  const titleId = useId();
  const inputId = useId();
  const promptsLabelId = useId();

  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<NormalizedStatsAiAnswer | null>(null);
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

  // A different user/token or a different dealer scope must never see the
  // previous context's answer; also cancels any in-flight request.
  useEffect(() => {
    requestRef.current += 1;
    setPending(false);
    setQuestion("");
    setError("");
    setResult(null);
    setLastAsked("");
    setStatusMessage("");
    setCooldownSeconds(0);
  }, [token, dealerId, endpoint]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setTimeout(() => setCooldownSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  const resolvedTitle =
    title ?? (endpoint === "/consult/seller" ? "Phân tích AI hiệu suất bán hàng" : "Phân tích AI chi tiêu của tôi");
  const resolvedDetail =
    detail ??
    (endpoint === "/consult/seller"
      ? "Chỉ dùng đơn, tồn kho, lịch lái thử và khoản chi trả của phạm vi đại lý đang xem."
      : "Chỉ dùng đơn hàng, thanh toán, hoàn cọc, coupon và thành viên của tài khoản này.");

  if (authLoading || !token) return null;

  const disabled = pending || cooldownSeconds > 0;
  const activeToken = token;

  function isCurrent(requestToken: string, requestId: number): boolean {
    return mountedRef.current && tokenRef.current === requestToken && requestRef.current === requestId;
  }

  async function ask(rawText: string) {
    const trimmed = normalizeConsultQuestion(rawText);
    if (!trimmed || disabled) return;
    const requestId = ++requestRef.current;
    const requestToken = activeToken;
    setPending(true);
    setError("");
    setResult(null);
    setLastAsked(trimmed);
    setStatusMessage("Đang phân tích số liệu…");
    try {
      const dealerScope = endpoint === "/consult/seller" ? dealerId : null;
      const path = buildRoleConsultPath(endpoint, dealerScope);
      const raw = await apiFetch<unknown>(path, {
        method: "POST",
        token: requestToken,
        timeoutMs: 30_000,
        body: JSON.stringify({ question: trimmed }),
      });
      if (!isCurrent(requestToken, requestId)) return;
      const normalized = normalizeStatsAiAnswer(raw);
      if (!normalized.answer) {
        setResult(null);
        setError("Chưa nhận được nội dung phân tích. Vui lòng thử lại.");
        setStatusMessage("");
        return;
      }
      setResult(normalized);
      setQuestion("");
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

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={pending}
      className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${className ?? ""}`}
    >
      <div className="flex items-start gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0066CC]"
          aria-hidden="true"
        >
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-semibold text-slate-950">
            {resolvedTitle}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">{resolvedDetail}</p>
        </div>
      </div>

      <div className="mt-4">
        <p
          id={promptsLabelId}
          className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        >
          Gợi ý phân tích
        </p>
        <div
          role="group"
          aria-labelledby={promptsLabelId}
          className="mt-2 flex flex-wrap gap-2"
        >
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={disabled}
              onClick={() => void ask(prompt)}
              className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50/80 px-4 py-2 text-left text-xs font-semibold text-[#003F87] transition-colors hover:border-[#003F87] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
            >
              {prompt}
            </button>
          ))}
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
          Câu hỏi phân tích số liệu
        </label>
        <input
          id={inputId}
          type="text"
          value={question}
          maxLength={800}
          disabled={disabled}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Hỏi về số liệu của bạn…"
          className={`min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#003F87] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
        />
        <button
          type="submit"
          disabled={disabled || question.trim().length === 0}
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#003F87] px-5 text-xs font-bold text-white transition-colors hover:bg-[#0066CC] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          )}
          {pending ? "Đang phân tích…" : cooldownSeconds > 0 ? `Thử lại sau ${cooldownSeconds}s` : "Phân tích"}
        </button>
      </form>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={
          pending ? "mt-3 flex items-center gap-2 text-xs font-semibold text-slate-500" : "sr-only"
        }
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0066CC]" aria-hidden="true" /> : null}
        <span>{statusMessage}</span>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3"
        >
          <p className="flex items-start gap-2 text-xs font-semibold text-red-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
          {lastAsked ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void ask(lastAsked)}
              className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING_OFFSET}`}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Thử lại
            </button>
          ) : null}
        </div>
      ) : null}

      <div aria-live="polite" aria-atomic="false" className="mt-4">
        {result ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Kết quả phân tích
              </h3>
              {result.mode ? (
                <span
                  aria-label={`Chế độ trả lời: ${statsAiModeLabel(result.mode)}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                    result.mode === "llm"
                      ? "border-blue-200 bg-blue-50 text-[#003F87]"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                  }`}
                >
                  {statsAiModeLabel(result.mode)}
                </span>
              ) : null}
            </div>
            {lastAsked ? (
              <p className="mt-2 break-words text-xs font-semibold text-slate-600">{lastAsked}</p>
            ) : null}
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-slate-800">
              <FormattedAnswer text={result.answer} />
            </p>
            {result.citations.length > 0 ? (
              <div className="mt-3">
                <CitationList citations={result.citations} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
