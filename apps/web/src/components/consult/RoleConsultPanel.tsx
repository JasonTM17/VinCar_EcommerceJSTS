"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";

type Citation = { title: string; href?: string | null };

type ConsultResult = {
  answer: string;
  mode: "llm" | "extractive";
  citations: Citation[];
};

export function RoleConsultPanel({
  title,
  detail,
  endpoint,
  prompts,
  dealerId,
}: {
  title: string;
  detail: string;
  endpoint: string;
  prompts: string[];
  dealerId?: string | null;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Rate-limited answers: a 429 starts a short client-side cooldown so a burst
  // of clicks cannot keep hammering the same throttled endpoint.
  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setTimeout(() => setCooldownSeconds((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || pending || cooldownSeconds > 0) return;
    setPending(true);
    setError("");
    try {
      const token = window.localStorage.getItem(STORAGE_KEYS.token);
      const path = dealerId ? `${endpoint}?dealerId=${encodeURIComponent(dealerId)}` : endpoint;
      const result = await apiFetch<ConsultResult>(path, {
        method: "POST",
        token,
        timeoutMs: 30_000,
        body: JSON.stringify({ question: trimmed }),
      });
      setAnswer(result.answer);
      setCitations(result.citations ?? []);
      setQuestion("");
    } catch (err) {
      setAnswer("");
      setCitations([]);
      if (err instanceof ApiError && err.status === 429) setCooldownSeconds(30);
      setError(apiErrorMessageVi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={pending || cooldownSeconds > 0}
            onClick={() => void ask(prompt)}
            className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#003F87] hover:border-[#003F87] disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <label className="sr-only" htmlFor={`${endpoint}-question`}>
          Câu hỏi tư vấn
        </label>
        <input
          id={`${endpoint}-question`}
          value={question}
          maxLength={800}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Hỏi theo dữ liệu của bạn"
          className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#003F87]"
        />
        <button
          type="submit"
          disabled={pending || cooldownSeconds > 0 || question.trim().length === 0}
          className="rounded-xl bg-[#003F87] px-4 text-xs font-bold text-white disabled:opacity-40"
        >
          {pending ? "Đang soạn" : cooldownSeconds > 0 ? `Thử lại sau ${cooldownSeconds}s` : "Hỏi"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      {answer && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-800">{answer}</p>}
      {citations.length > 0 && (
        <div role="list" aria-label="Nguồn tham chiếu" className="mt-3 flex flex-wrap gap-1.5">
          {citations.map((citation, index) =>
            citation.href && citation.href.startsWith("/") ? (
              <Link
                key={`${citation.href}-${index}`}
                href={citation.href}
                title={citation.title}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#003F87]"
              >
                <span className="shrink-0 tabular-nums">[{index + 1}]</span>
                <span className="truncate">{citation.title}</span>
              </Link>
            ) : (
              <span
                key={`${citation.title}-${index}`}
                title={citation.title}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600"
              >
                <span className="shrink-0 tabular-nums">[{index + 1}]</span>
                <span className="truncate">{citation.title}</span>
              </span>
            ),
          )}
        </div>
      )}
    </section>
  );
}
