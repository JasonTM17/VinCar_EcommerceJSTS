"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Input } from "antd";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useFeatureFlag } from "@/lib/feature-flags";
import { isSafeInternalPath } from "@/lib/formatters";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { FormattedAnswer } from "@/components/common/FormattedAnswer";

type Citation = { sourceType: string; sourceKey: string; title: string; href: string | null };

type Opportunity = {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  detail: string;
  impactVnd: string;
  action: string;
  href: string;
};

type RiskAlert = {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  detail: string;
  href: string;
};

type Snapshot = {
  windowDays: number;
  asOfIso?: string;
  revenueOpportunities?: Opportunity[];
  riskAlerts?: RiskAlert[];
};

type ConsultResult = {
  id: string;
  createdAt: string;
  question: string;
  answer: string;
  mode: "llm" | "extractive";
  citations: Citation[] | null;
  snapshot: Snapshot;
};

type InsightItem = {
  key: string;
  kind: "opportunity" | "risk";
  severity: Opportunity["severity"];
  title: string;
  detail: string;
  impactVnd?: string;
};

const SUGGESTED_PROMPTS = [
  "Doanh thu 30 ngày qua thay đổi thế nào?",
  "Cơ hội tăng doanh thu nào nên làm trước?",
  "Dòng xe nào đang thiếu tồn kho?",
  "Tình hình hoàn cọc cần xử lý ra sao?",
  "Chiến dịch marketing nào đang hiệu quả?",
  "Khách hàng nào có rủi ro hủy đơn?",
] as const;

const DEFAULT_TITLE = "Phân tích bằng AI";
const DEFAULT_SUBTITLE = "Quản trị viên · số liệu toàn hệ thống, không chứa dữ liệu khách hàng";
const DEFAULT_PLACEHOLDER = "Hỏi về doanh thu, tồn kho, tiếp thị hoặc rủi ro vận hành…";

export type AdminAiInsightPanelProps = {
  role?: string | null;
  title?: string;
  subtitle?: string;
  context?: string;
  contextNote?: string;
  prompts?: readonly string[];
  placeholder?: string;
  compact?: boolean;
};

const SEVERITY_UI: Record<Opportunity["severity"], { color: string; label: string }> = {
  HIGH: { color: "#ffb4ab", label: "Ưu tiên cao" },
  MEDIUM: { color: "#fbbf24", label: "Trung bình" },
  LOW: { color: "#c0c7d4", label: "Thấp" },
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

/** Only the flag-off 503 should point the admin at the feature-flag screen. */
const isAssistantDisabled = (error: string) => /feature flag|đang tắt|API 503/i.test(error);

const vnd = (value: string) => {
  try {
    return `${BigInt(value).toLocaleString("vi-VN")} ₫`;
  } catch {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? `${parsed.toLocaleString("vi-VN")} ₫` : "—";
  }
};

function normalizeCitations(value: unknown): Citation[] {
  if (!Array.isArray(value)) return [];
  const rows: Citation[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<Citation>;
    if (typeof entry.title !== "string" || entry.title.trim().length === 0) continue;
    if (typeof entry.sourceType !== "string" || typeof entry.sourceKey !== "string") continue;
    const href =
      typeof entry.href === "string" && entry.href.startsWith("/") && isSafeInternalPath(entry.href)
        ? entry.href
        : null;
    rows.push({
      sourceType: entry.sourceType,
      sourceKey: entry.sourceKey,
      title: entry.title,
      href,
    });
  }
  return rows;
}

function normalizeConsultResult(raw: ConsultResult | null | undefined): ConsultResult {
  const source = raw && typeof raw === "object" ? raw : ({} as Partial<ConsultResult>);
  const answer =
    typeof source.answer === "string" && source.answer.trim().length > 0
      ? source.answer
      : "Trợ lý chưa có nội dung trả lời cho câu hỏi này.";
  return {
    id: typeof source.id === "string" ? source.id : "",
    createdAt: typeof source.createdAt === "string" ? source.createdAt : "",
    question: typeof source.question === "string" ? source.question : "",
    answer,
    mode: source.mode === "llm" ? "llm" : "extractive",
    citations: normalizeCitations(source.citations),
    snapshot: normalizeSnapshot(source.snapshot) ?? { windowDays: 30 },
  };
}

function normalizeSnapshot(raw: Snapshot | null | undefined): Snapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const opportunities = Array.isArray(raw.revenueOpportunities)
    ? raw.revenueOpportunities.filter(
        (entry): entry is Opportunity =>
          entry && typeof entry === "object" && typeof entry.title === "string",
      )
    : [];
  const risks = Array.isArray(raw.riskAlerts)
    ? raw.riskAlerts.filter(
        (entry): entry is RiskAlert =>
          entry && typeof entry === "object" && typeof entry.title === "string",
      )
    : [];
  return {
    ...raw,
    windowDays: typeof raw.windowDays === "number" && raw.windowDays > 0 ? raw.windowDays : 30,
    revenueOpportunities: opportunities,
    riskAlerts: risks,
  };
}

/** Deterministic top signals: up to 3 revenue opportunities plus at most 1 risk
 * (capped at 4 items) so the embedded panel stays scannable on the dashboard. */
function buildTopInsights(snapshot: Snapshot | null): InsightItem[] {
  if (!snapshot) return [];
  const opportunities = (snapshot.revenueOpportunities ?? []).slice(0, 3).map((entry) => ({
    key: `opp-${entry.code}-${entry.title}`,
    kind: "opportunity" as const,
    severity: entry.severity in SEVERITY_UI ? entry.severity : ("LOW" as const),
    title: entry.title,
    detail: entry.detail,
    impactVnd: entry.impactVnd,
  }));
  const riskLimit = Math.min(3, 4 - opportunities.length);
  const risks = (snapshot.riskAlerts ?? []).slice(0, Math.max(0, riskLimit)).map((entry) => ({
    key: `risk-${entry.code}`,
    kind: "risk" as const,
    severity: entry.severity in SEVERITY_UI ? entry.severity : ("LOW" as const),
    title: entry.title,
    detail: entry.detail,
  }));
  return [...opportunities, ...risks];
}

function ModeBadge({ mode }: { mode: ConsultResult["mode"] }) {
  const isLlm = mode === "llm";
  const color = isLlm ? "#3b9dff" : "#c0c7d4";
  return (
    <span
      className="admin-status-chip"
      style={{ color, backgroundColor: `${color}1a`, borderColor: `${color}40` }}
    >
      <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: color }} />
      <span>{isLlm ? "Mô hình ngôn ngữ (LLM)" : "Trích xuất"}</span>
    </span>
  );
}

function CitationList({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null;
  return (
    <div role="list" aria-label="Nguồn tham chiếu" className="flex flex-wrap gap-1.5">
      {citations.map((citation, index) =>
        citation.href ? (
          <Link
            key={`${citation.sourceType}-${citation.sourceKey}-${index}`}
            role="listitem"
            href={citation.href}
            className="inline-flex min-h-11 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-[#c0c7d4] transition-colors hover:border-[#3b9dff]/50 hover:bg-[#3b9dff]/10 hover:text-[#a2c9ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
          >
            <span className="tabular-nums">[{index + 1}]</span>&nbsp;{citation.title}
          </Link>
        ) : (
          <span
            key={`${citation.sourceType}-${citation.sourceKey}-${index}`}
            role="listitem"
            className="inline-flex min-h-11 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-[#8a919e]"
          >
            <span className="tabular-nums">[{index + 1}]</span>&nbsp;{citation.title}
          </span>
        ),
      )}
    </div>
  );
}

function PromptButton({
  prompt,
  busy,
  ask,
}: {
  prompt: string;
  busy: boolean;
  ask: (text: string) => Promise<void>;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void ask(prompt)}
      className="inline-flex min-h-11 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-xs font-medium text-[#c0c7d4] transition-colors hover:border-[#3b9dff]/50 hover:bg-[#3b9dff]/10 hover:text-[#a2c9ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {prompt}
    </button>
  );
}

export function AdminAiInsightPanel({
  role,
  title = DEFAULT_TITLE,
  subtitle = DEFAULT_SUBTITLE,
  context,
  contextNote,
  prompts,
  placeholder = DEFAULT_PLACEHOLDER,
  compact = false,
}: AdminAiInsightPanelProps = {}) {
  const assistantEnabled = useFeatureFlag("RAG_ADMIN_ASSISTANT_ENABLED");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState("");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<ConsultResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [consultError, setConsultError] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");

  const disabledByError = isAssistantDisabled(snapshotError) || isAssistantDisabled(consultError);
  const showDisabled = assistantEnabled === false || disabledByError;
  const insights = useMemo(() => buildTopInsights(snapshot), [snapshot]);
  const activePrompts = prompts && prompts.length > 0 ? prompts : null;

  const loadSnapshot = useCallback(async () => {
    if (assistantEnabled === false) {
      setSnapshot(null);
      setSnapshotError("");
      setSnapshotLoading(false);
      return;
    }
    setSnapshotLoading(true);
    setSnapshotError("");
    try {
      const response = await apiFetch<Snapshot>("/admin/assistant/snapshot", { token: token() });
      setSnapshot(normalizeSnapshot(response));
    } catch (e) {
      setSnapshotError(apiErrorMessageVi(e));
    } finally {
      setSnapshotLoading(false);
    }
  }, [assistantEnabled]);

  useEffect(() => {
    if (role && role !== "ADMIN") return;
    void loadSnapshot();
  }, [loadSnapshot, role]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setConsultError("");
    setLastQuestion(trimmed);
    try {
      const response = await apiFetch<ConsultResult>("/admin/assistant/consult", {
        method: "POST",
        token: token(),
        timeoutMs: 30_000,
        body: JSON.stringify({ question: trimmed }),
      });
      const normalized = normalizeConsultResult(response);
      setResult(normalized);
      setQuestion("");
      if (normalized.snapshot) setSnapshot(normalized.snapshot);
    } catch (e) {
      setConsultError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  if (role && role !== "ADMIN") return null;

  return (
    <section
      aria-labelledby="admin-ai-insight-heading"
      aria-busy={busy || (snapshotLoading && !snapshot)}
      className={compact ? "admin-glass-card rounded-xl p-4" : "admin-glass-card rounded-xl p-5"}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            id="admin-ai-insight-heading"
            className="flex items-center gap-2 text-[15px] font-semibold leading-[22px] text-[#d4e4fa]"
          >
            <Sparkles aria-hidden size={18} className="shrink-0 text-[#a2c9ff]" />
            {title}
          </h2>
          <p className="mt-1 text-xs leading-[18px] text-[#8a919e]">{subtitle}</p>
          {context ? (
            <p className="mt-1.5 inline-flex max-w-full items-center rounded-full border border-[#3b9dff]/30 bg-[#3b9dff]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#a2c9ff]">
              {context}
            </p>
          ) : null}
          {contextNote ? (
            <p className="mt-1 text-xs leading-[18px] text-[#8a919e]">{contextNote}</p>
          ) : null}
        </div>
        <Link
          href="/admin/assistant"
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-xs font-semibold text-[#a2c9ff] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
        >
          Tư vấn chuyên sâu &amp; lịch sử
        </Link>
      </div>

      {showDisabled ? (
        <div className="mt-4">
          <Alert
            type="warning"
            showIcon
            title="Trợ lý AI đang tắt"
            description="Bật cờ tính năng RAG_ADMIN_ASSISTANT_ENABLED trong mục Cờ tính năng để sử dụng trợ lý."
          />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#8a919e]">
                {snapshotLoading && !snapshot ? "Đang tải tín hiệu…" : `Tín hiệu nổi bật${snapshot ? ` · ${snapshot.windowDays} ngày` : ""}`}
              </h3>
              {snapshotError ? (
                <Button
                  size="small"
                  className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
                  onClick={() => void loadSnapshot()}
                >
                  Thử lại
                </Button>
              ) : null}
            </div>

            {snapshotError && !disabledByError ? (
              <Alert type="error" showIcon title="Không tải được tín hiệu AI" description={snapshotError} />
            ) : snapshotLoading && !snapshot ? (
              <div className="space-y-2" aria-hidden>
                <div className="h-12 animate-pulse rounded-lg bg-white/5" />
                <div className="h-12 animate-pulse rounded-lg bg-white/5" />
              </div>
            ) : insights.length > 0 ? (
              <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {insights.map((entry) => {
                  const ui = SEVERITY_UI[entry.severity];
                  return (
                    <li
                      key={entry.key}
                      className="rounded-lg border border-white/8 bg-[#010f1f]/50 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="admin-status-chip"
                          style={{ color: ui.color, backgroundColor: `${ui.color}1a`, borderColor: `${ui.color}40` }}
                        >
                          <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: ui.color }} />
                          <span>{entry.kind === "risk" ? `Rủi ro · ${ui.label}` : ui.label}</span>
                        </span>
                        <strong className="min-w-0 text-sm font-semibold text-[#e2e6ee]">{entry.title}</strong>
                        {entry.impactVnd ? (
                          <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-[#a2c9ff]">
                            {vnd(entry.impactVnd)}
                          </span>
                        ) : null}
                      </div>
                      {entry.detail ? (
                        <p className="mt-1 text-xs leading-[18px] text-[#8a919e]">{entry.detail}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : snapshot ? (
              <p className="rounded-lg border border-dashed border-[#404752]/70 px-3 py-4 text-[13px] leading-[18px] text-[#8a919e]">
                Chưa có tín hiệu nổi bật trong {snapshot.windowDays} ngày.
              </p>
            ) : null}
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a919e]">
              Gợi ý câu hỏi
            </p>
            <div className="flex flex-wrap gap-2">
              {activePrompts === null
                ? SUGGESTED_PROMPTS.map((prompt) => (
                    <PromptButton key={prompt} prompt={prompt} busy={busy} ask={ask} />
                  ))
                : activePrompts.map((prompt) => (
                    <PromptButton key={prompt} prompt={prompt} busy={busy} ask={ask} />
                  ))}
            </div>
          </div>

          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(question);
            }}
          >
            <label htmlFor="admin-ai-insight-question" className="sr-only">
              Câu hỏi phân tích cho AI
            </label>
            <Input.TextArea
              id="admin-ai-insight-question"
              aria-label="Câu hỏi phân tích cho AI"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              maxLength={800}
              rows={2}
              placeholder={placeholder}
              disabled={busy}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="primary"
                htmlType="submit"
                loading={busy}
                disabled={busy || question.trim().length === 0}
                className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
              >
                Phân tích
              </Button>
              {busy ? (
                <span role="status" aria-live="polite" className="text-xs text-[#8a919e]">
                  Đang phân tích số liệu…
                </span>
              ) : null}
            </div>
          </form>

          {consultError && !disabledByError ? (
            <Alert
              type="error"
              showIcon
              title="Không phân tích được câu hỏi"
              description={consultError}
              action={
                lastQuestion ? (
                  <Button
                    size="small"
                    disabled={busy}
                    className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
                    onClick={() => void ask(lastQuestion)}
                  >
                    Thử lại
                  </Button>
                ) : null
              }
            />
          ) : null}

          <div aria-live="polite" aria-atomic="false">
            {result ? (
              <div className="rounded-lg border border-white/10 bg-[#010f1f]/60 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#8a919e]">
                    Kết quả phân tích
                  </h3>
                  <ModeBadge mode={result.mode} />
                </div>
                {result.question ? (
                  <p className="mb-2 text-xs font-medium text-[#c0c7d4]">{result.question}</p>
                ) : null}
                <p className="whitespace-pre-line text-sm leading-6 text-[#e2e6ee]">
                  <FormattedAnswer text={result.answer} />
                </p>
                <div className="mt-3">
                  <CitationList citations={result.citations ?? []} />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}

export default AdminAiInsightPanel;
