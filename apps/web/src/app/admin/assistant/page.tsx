"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, App, Button, Card, Col, Descriptions, Input, Row, Select, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { CopyOutlined, DownloadOutlined, ReloadOutlined, SearchOutlined, SendOutlined } from "@ant-design/icons";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { isSafeInternalPath } from "@/lib/formatters";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { FormattedAnswer } from "@/components/common/FormattedAnswer";
import { useFeatureFlag } from "@/lib/feature-flags";
import {
  buildAdminFollowUps,
  buildConsultHistoryExportPath,
  buildConsultHistoryPath,
  CONSULT_HISTORY_PAGE_SIZE,
  CONSULT_HISTORY_SEARCH_MAX,
  copyTextWithFallback,
  downloadConsultHistoryCsv,
  normalizeConsultHistoryMode,
  normalizeConsultHistoryPage,
  normalizeConsultHistoryResponse,
  normalizeConsultHistorySearch,
  type ConsultHistoryMode,
  type ConsultHistoryResponse,
  type ConsultHistoryRow,
} from "@/components/consult/ai-consult-history";

const token = () => localStorage.getItem(STORAGE_KEYS.token);

type Citation = { sourceType: string; sourceKey: string; title: string; href: string | null };

/** Every opportunity is computed server-side with exact BigInt money; the UI
 * only formats it, so the screen and the assistant can never disagree. */
type Opportunity = {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  detail: string;
  impactVnd: string;
  action: string;
  href: string;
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

type ChatbotUsage = {
  sessionsTouched: number;
  userQuestions: number;
  ruleBasedReplies: number;
  groundedReplies: number;
  groundedLlmReplies: number;
  groundedExtractiveReplies: number;
  groundedWithCitation: number;
  consultsLlm: number;
  consultsExtractive: number;
  groundedRate: number | null;
  citationRate: number | null;
};

type RiskAlert = {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  detail: string;
  href: string;
};

type OrderStatusRow = { status: string; count: number; valueVnd?: string; depositVnd?: string };

type Snapshot = {
  windowDays: number;
  orderCount: number;
  grossValueVnd: string;
  depositValueVnd: string;
  outOfStockModels: string[];
  refundsRequested: number;
  activeCoupons: number;
  runningCampaigns: number;
  marketingSpendVnd: string;
  attributedValueVnd: string;
  marketingRoas?: number | null;
  /** Non-cancelled order value of the equal-length window before this one. */
  previousGrossValueVnd?: string | null;
  openQuotes?: { count: number; valueVnd: string };
  couponDiscountVnd?: string;
  ordersByStatus?: OrderStatusRow[];
  ordersLast7Days?: {
    windowDays: number;
    orderCount: number;
    grossValueVnd: string;
    depositValueVnd: string;
    byStatus?: OrderStatusRow[];
  };
  paymentsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  refundsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  refundsRequestedVnd?: string;
  activePromotions?: number;
  couponRedemptions?: number;
  couponUsage?: Array<{ code: string | null; name: string | null; redemptions: number; discountVnd: string }>;
  dealerPerformance?: Array<{ dealerName: string; orderCount: number; gmvVnd: string }>;
  modelPerformance?: Array<{ modelName: string; slug: string | null; orders: number; inStock: number }>;
  riskAlerts?: RiskAlert[];
  revenueOpportunities?: Opportunity[];
  asOfIso?: string;
  testDriveBookings: number;
  chatMessages: number;
  chatbotUsage?: ChatbotUsage;
};

type ConsultRow = ConsultHistoryRow;

const EXAMPLES = [
  "Cơ hội tăng doanh thu nào đáng làm trước?",
  "Nên ưu tiên dòng xe nào đang thiếu tồn kho?",
  "Chi tiếp thị so với giá trị đơn quy đổi thế nào?",
];

/** Only the flag-off 503 should point the admin at the feature-flag screen. */
const isAssistantDisabled = (error: string) => /feature flag|đang tắt|API 503/i.test(error);

const vnd = (value: string) => {
  try {
    return `${BigInt(value).toLocaleString("vi-VN")} ₫`;
  } catch {
    return `${Number(value).toLocaleString("vi-VN")} ₫`;
  }
};

const rateText = (rate: number | null | undefined) =>
  rate == null ? "—" : `${(rate * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;

function ModeDotChip({ mode }: { mode: string }) {
  const isLlm = mode === "llm";
  const color = isLlm ? "#3b9dff" : "#c0c7d4";
  return (
    <span
      className="admin-status-chip"
      style={{ color, backgroundColor: `${color}1a`, borderColor: `${color}40` }}
    >
      <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: color }} />
      <span className="truncate">{isLlm ? "Mô hình ngôn ngữ" : "Trích xuất"}</span>
    </span>
  );
}

function CitationList({ citations }: { citations: Citation[] | null | undefined }) {
  if (!citations || citations.length === 0) return null;
  return (
    <div role="list" aria-label="Nguồn tham chiếu" className="flex flex-wrap gap-1.5">
      {citations.map((citation, index) =>
        isSafeInternalPath(citation.href) ? (
          <Link
            key={`${citation.sourceType}-${citation.sourceKey}-${index}`}
            role="listitem"
            href={citation.href}
            className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-[#c0c7d4] transition-colors hover:border-[#3b9dff]/50 hover:bg-[#3b9dff]/10 hover:text-[#a2c9ff]"
          >
            <span className="tabular-nums">[{index + 1}]</span> {citation.title}
          </Link>
        ) : (
          <span
            key={`${citation.sourceType}-${citation.sourceKey}-${index}`}
            role="listitem"
            className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-[#8a919e]"
          >
            <span className="tabular-nums">[{index + 1}]</span> {citation.title}
          </span>
        ),
      )}
    </div>
  );
}

/** Copy-to-clipboard control with visible fallback messaging in a live region. */
function CopyAnswerButton({ text, label = "Sao chép câu trả lời" }: { text: string; label?: string }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("");

  useEffect(() => {
    setStatus("");
  }, [text]);

  async function copy() {
    if (!text) return;
    const ok = await copyTextWithFallback(text);
    setStatus(ok ? "copied" : "failed");
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="small"
        icon={<CopyOutlined />}
        disabled={!text}
        onClick={() => void copy()}
        aria-label={label}
        className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
      >
        {status === "copied" ? "Đã sao chép" : label}
      </Button>
      <span
        role="status"
        aria-live="polite"
        className={status ? "text-xs font-semibold text-[#8a919e]" : "sr-only"}
      >
        {status === "copied"
          ? "Đã sao chép câu trả lời."
          : status === "failed"
            ? "Không thể sao chép tự động. Vui lòng chọn văn bản và sao chép thủ công."
            : ""}
      </span>
    </span>
  );
}

const SEVERITY_UI: Record<Opportunity["severity"], { color: string; label: string }> = {
  HIGH: { color: "#ffb4ab", label: "Ưu tiên cao" },
  MEDIUM: { color: "#fbbf24", label: "Trung bình" },
  LOW: { color: "#c0c7d4", label: "Thấp" },
};

const asOfText = (iso: string | undefined) => {
  if (!iso) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleString("vi-VN");
};

const STATUS_VI: Record<string, string> = {
  PENDING_DEPOSIT: "Chờ đặt cọc",
  DEPOSIT_PAID: "Đã đặt cọc",
  ALLOCATED: "Đã phân bổ",
  DELIVERED: "Đã bàn giao",
  CANCELLED: "Đã hủy",
  CREATED: "Chờ thanh toán",
  SUCCEEDED: "Thành công",
  FAILED: "Thất bại",
  REFUND_PENDING: "Chờ hoàn tiền",
  REFUNDED: "Đã hoàn tiền",
  REQUESTED: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  PROCESSED: "Đã xử lý",
  REJECTED: "Từ chối",
  IN_STOCK: "Trong kho",
  RESERVED: "Đang giữ",
};

const statusVi = (status: string) => STATUS_VI[status] ?? status;

function BreakdownList({
  title,
  items,
}: {
  title: string;
  items: Array<{ key: string; label: string; meta: string }>;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-[#8a919e]">{title}</p>
      <ul className="mt-1.5 space-y-1">
        {items.map((item, index) => (
          <li
            key={`${item.key}-${index}`}
            className="flex items-baseline justify-between gap-3 text-xs text-[#c0c7d4]"
          >
            <span className="min-w-0 truncate">{item.label}</span>
            <span className="shrink-0 tabular-nums text-[#e2e6ee]">{item.meta}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ranked money-at-stake list. No LLM involved: the numbers come from the
 * server's deterministic engine, so they are auditable and free to load. */
function OpportunityList({ items, windowDays }: { items: Opportunity[]; windowDays: number }) {
  if (items.length === 0) {
    return <p className="text-xs text-[#8a919e]">Chưa có cơ hội nào vượt ngưỡng trong {windowDays} ngày gần nhất.</p>;
  }
  return (
    <ul className="divide-y divide-white/10">
      {items.map((entry) => {
        const ui = SEVERITY_UI[entry.severity] ?? SEVERITY_UI.LOW;
        return (
          <li
            key={`${entry.code}-${entry.title}`}
            className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="admin-status-chip"
                  style={{ color: ui.color, backgroundColor: `${ui.color}1a`, borderColor: `${ui.color}40` }}
                >
                  <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: ui.color }} />
                  <span>{ui.label}</span>
                </span>
                <strong className="text-sm text-[#e2e6ee]">{entry.title}</strong>
                <span className="text-sm font-semibold tabular-nums text-[#a2c9ff]">{vnd(entry.impactVnd)}</span>
              </div>
              <p className="mt-1 text-xs text-[#8a919e]">{entry.detail}</p>
              <p className="mt-1 text-xs text-[#c0c7d4]">{entry.action}</p>
            </div>
            <Button
              type="link"
              href={isSafeInternalPath(entry.href) && entry.href.startsWith("/admin") ? entry.href : "/admin"}
              aria-label={`Mở trang xử lý: ${entry.title}`}
              className="shrink-0 px-0 sm:px-2"
            >
              Xử lý
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export default function AdminAssistantPage() {
  const { message } = App.useApp();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [history, setHistory] = useState<ConsultHistoryResponse>(() => normalizeConsultHistoryResponse(null));
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<ConsultResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [error, setError] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [modeDraft, setModeDraft] = useState<ConsultHistoryMode | "">("");
  const [modeFilter, setModeFilter] = useState<ConsultHistoryMode | "">("");
  const [historyPage, setHistoryPage] = useState(1);
  const [expandedRowKeys, setExpandedRowKeys] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const historyRequestRef = useRef(0);
  // null = unknown (render; the API enforces the flag fail-closed), false = hide the consult form.
  const assistantEnabled = useFeatureFlag("RAG_ADMIN_ASSISTANT_ENABLED");

  const loadSnapshot = useCallback(async () => {
    // Only an explicit OFF skips the load. "Unknown" (null) still fetches: the
    // API enforces the flag fail-closed, and returning early there left the
    // page spinning forever whenever /feature-flags failed.
    if (assistantEnabled === false) {
      setError("");
      setLoaded(true);
      return;
    }
    setError("");
    try {
      const snap = await apiFetch<Snapshot>("/admin/assistant/snapshot", { token: token() });
      setSnapshot(snap);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, [assistantEnabled]);

  const loadHistory = useCallback(
    async (params: { q: string; mode: ConsultHistoryMode | ""; page: number }) => {
      const requestId = ++historyRequestRef.current;
      if (assistantEnabled === false) {
        setHistory(normalizeConsultHistoryResponse(null));
        setHistoryError("");
        setHistoryLoading(false);
        setHistoryLoaded(true);
        return;
      }
      setHistoryLoading(true);
      setHistoryError("");
      try {
        const path = buildConsultHistoryPath({
          q: params.q,
          mode: params.mode,
          page: params.page,
          limit: CONSULT_HISTORY_PAGE_SIZE,
        });
        const raw = await apiFetch<unknown>(path, { token: token() });
        if (requestId !== historyRequestRef.current) return;
        setHistory(normalizeConsultHistoryResponse(raw));
      } catch (e) {
        if (requestId !== historyRequestRef.current) return;
        setHistoryError(apiErrorMessageVi(e));
      } finally {
        if (requestId === historyRequestRef.current) {
          setHistoryLoading(false);
          setHistoryLoaded(true);
        }
      }
    },
    [assistantEnabled],
  );

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    void loadHistory({ q: searchQuery, mode: modeFilter, page: historyPage });
  }, [loadHistory, searchQuery, modeFilter, historyPage]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  function applyHistoryFilters() {
    const nextQ = normalizeConsultHistorySearch(searchDraft);
    const nextMode = normalizeConsultHistoryMode(modeDraft);
    setSearchQuery(nextQ);
    setModeFilter(nextMode);
    setHistoryPage(1);
    if (nextQ === searchQuery && nextMode === modeFilter && historyPage === 1) {
      void loadHistory({ q: nextQ, mode: nextMode, page: 1 });
    }
  }

  function resetHistoryFilters() {
    setSearchDraft("");
    setModeDraft("");
    setSearchQuery("");
    setModeFilter("");
    setHistoryPage(1);
    if (searchQuery === "" && modeFilter === "" && historyPage === 1) {
      void loadHistory({ q: "", mode: "", page: 1 });
    }
  }

  async function exportHistory() {
    if (exporting || assistantEnabled === false) return;
    setExporting(true);
    setError("");
    try {
      const path = buildConsultHistoryExportPath({ q: searchQuery, mode: modeFilter });
      await downloadConsultHistoryCsv(path, token());
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setExporting(false);
    }
  }

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch<ConsultResult>("/admin/assistant/consult", {
        method: "POST",
        token: token(),
        timeoutMs: 30_000,
        body: JSON.stringify({ question: trimmed }),
      });
      setResult(response);
      setQuestion("");
      setSnapshot(response.snapshot);
      setExpandedRowKeys([]);
      setHistoryPage(1);
      if (historyPage === 1) {
        void loadHistory({ q: searchQuery, mode: modeFilter, page: 1 });
      }
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  const followUps = useMemo(
    () =>
      result
        ? buildAdminFollowUps({ lastQuestion: result.question, answer: result.answer, snapshot })
        : [],
    [result, snapshot],
  );

  const columns: TableProps<ConsultRow>["columns"] = [
    {
      title: "Thời gian",
      dataIndex: "createdAt",
      width: 160,
      render: (value: string) => new Date(value).toLocaleString("vi-VN"),
    },
    { title: "Câu hỏi", dataIndex: "question", ellipsis: true },
    {
      title: "Chế độ",
      dataIndex: "mode",
      width: 120,
      render: (value: string) =>
        <ModeDotChip mode={value} />,
    },
    {
      title: "Người hỏi",
      dataIndex: ["user", "name"],
      width: 140,
      render: (value: string | null) => value ?? "—",
    },
  ];

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title="Trợ lý AI quản trị"
        extra={snapshot ? <StatusDotChip status={snapshot.refundsRequested > 0 ? "PENDING" : "COMPLETED"} label={`${snapshot.refundsRequested} hoàn cọc chờ duyệt`} /> : null}
      >
        {assistantEnabled === false ? (
          <Alert
            type="warning"
            showIcon
            title="Trợ lý AI đang tắt"
            description="Bật cờ tính năng RAG_ADMIN_ASSISTANT_ENABLED trong mục Cờ tính năng để sử dụng trợ lý."
          />
        ) : (
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          <Input.TextArea
            aria-label="Câu hỏi cho trợ lý AI"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={800}
            rows={3}
            placeholder="Đặt câu hỏi về số liệu kinh doanh, tồn kho, tiếp thị hoặc chính sách nội bộ…"
            disabled={busy}
          />
          <Space wrap>
            <Button
              type="primary"
              icon={<SendOutlined />}
              loading={busy}
              disabled={question.trim().length === 0}
              onClick={() => void ask(question)}
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
            >
              Tư vấn
            </Button>
            {EXAMPLES.map((example) => (
              <Button
                key={example}
                size="small"
                onClick={() => setQuestion(example)}
                disabled={busy}
                className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
              >
                {example}
              </Button>
            ))}
          </Space>
        </Space>
        )}
      </Card>

      {snapshot?.revenueOpportunities ? (
        <Card
          title="Cơ hội tăng doanh thu"
          extra={
            <span className="text-xs text-[#8a919e]">
              {snapshot.windowDays} ngày
              {asOfText(snapshot.asOfIso) ? ` · số liệu lúc ${asOfText(snapshot.asOfIso)}` : ""}
            </span>
          }
        >
          <OpportunityList items={snapshot.revenueOpportunities} windowDays={snapshot.windowDays} />
        </Card>
      ) : null}

      {loaded && error && !snapshot ? (
        isAssistantDisabled(error) ? (
          <Alert
            type="warning"
            showIcon
            title={error}
            description="Bật cờ tính năng RAG_ADMIN_ASSISTANT_ENABLED trong mục Cờ tính năng để sử dụng trợ lý."
          />
        ) : (
          <Alert type="error" showIcon title="Không tải được trợ lý AI" description={error} />
        )
      ) : null}

      {snapshot ? (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={14}>
            <Card title={`Số liệu ${snapshot.windowDays} ngày gần nhất`} size="small">
              <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
                <Descriptions.Item label="Đơn hàng">{snapshot.orderCount.toLocaleString("vi-VN")}</Descriptions.Item>
                <Descriptions.Item label="Tổng giá trị đơn">{vnd(snapshot.grossValueVnd)}</Descriptions.Item>
                <Descriptions.Item label="Tiền cọc">{vnd(snapshot.depositValueVnd)}</Descriptions.Item>
                {snapshot.ordersLast7Days ? (
                  <Descriptions.Item label={`${snapshot.ordersLast7Days.windowDays} ngày gần nhất`}>
                    {snapshot.ordersLast7Days.orderCount.toLocaleString("vi-VN")} đơn · {vnd(snapshot.ordersLast7Days.grossValueVnd)}
                  </Descriptions.Item>
                ) : null}
                <Descriptions.Item label="Lái thử">{snapshot.testDriveBookings.toLocaleString("vi-VN")}</Descriptions.Item>
                <Descriptions.Item label="Tin nhắn tư vấn">{snapshot.chatMessages.toLocaleString("vi-VN")}</Descriptions.Item>
                <Descriptions.Item label="Chi tiếp thị">{vnd(snapshot.marketingSpendVnd)}</Descriptions.Item>
                <Descriptions.Item label="Giá trị quy đổi">{vnd(snapshot.attributedValueVnd)}</Descriptions.Item>
                <Descriptions.Item label="Doanh thu/chi phí quảng cáo">
                  {snapshot.marketingRoas == null
                    ? "—"
                    : `${snapshot.marketingRoas.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}×`}
                </Descriptions.Item>
                <Descriptions.Item label="Mã giảm giá đang chạy">{snapshot.activeCoupons}</Descriptions.Item>
                <Descriptions.Item label="Khuyến mãi đang chạy">
                  {snapshot.activePromotions != null ? snapshot.activePromotions.toLocaleString("vi-VN") : "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Chiến dịch đang chạy">{snapshot.runningCampaigns}</Descriptions.Item>
                <Descriptions.Item label="Lượt dùng coupon">
                  {snapshot.couponRedemptions != null ? snapshot.couponRedemptions.toLocaleString("vi-VN") : "—"}
                </Descriptions.Item>
              </Descriptions>
              <p className="mt-2 text-xs text-[#8a919e]">
                Dòng chưa có xe tồn:{" "}
                <span className="text-[#c0c7d4]">
                  {snapshot.outOfStockModels.length > 0 ? snapshot.outOfStockModels.join(", ") : "—"}
                </span>
              </p>
            </Card>
          </Col>
          <Col xs={24} xl={10}>
            <Card title={`Trợ lý khách hàng & truy xuất tri thức · ${snapshot.windowDays} ngày`} size="small">
              {snapshot.chatbotUsage ? (
                <Descriptions size="small" column={1}>
                  <Descriptions.Item label="Phiên">{snapshot.chatbotUsage.sessionsTouched.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Câu hỏi">{snapshot.chatbotUsage.userQuestions.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Trả lời luật">{snapshot.chatbotUsage.ruleBasedReplies.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Trả lời có truy xuất">{snapshot.chatbotUsage.groundedReplies.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Trả lời bằng mô hình ngôn ngữ">{snapshot.chatbotUsage.groundedLlmReplies.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Trả lời trích xuất">{snapshot.chatbotUsage.groundedExtractiveReplies.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Trả lời có trích dẫn">{snapshot.chatbotUsage.groundedWithCitation.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Tư vấn bằng mô hình ngôn ngữ">{snapshot.chatbotUsage.consultsLlm.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Tư vấn trích xuất">{snapshot.chatbotUsage.consultsExtractive.toLocaleString("vi-VN")}</Descriptions.Item>
                  <Descriptions.Item label="Tỷ lệ truy xuất">{rateText(snapshot.chatbotUsage.groundedRate)}</Descriptions.Item>
                  <Descriptions.Item label="Tỷ lệ trích dẫn">{rateText(snapshot.chatbotUsage.citationRate)}</Descriptions.Item>
                </Descriptions>
              ) : null}
            </Card>
          </Col>
        </Row>
      ) : null}

      {snapshot ? (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={12}>
            <Card title="Đơn, thanh toán & hoàn cọc" size="small">
              <div className="grid gap-4 sm:grid-cols-2">
                <BreakdownList
                  title="Đơn theo trạng thái"
                  items={(snapshot.ordersByStatus ?? []).map((row) => ({
                    key: row.status,
                    label: statusVi(row.status),
                    meta: `${row.count.toLocaleString("vi-VN")} đơn${row.valueVnd ? ` · ${vnd(row.valueVnd)}` : ""}`,
                  }))}
                />
                <BreakdownList
                  title="Thanh toán theo trạng thái"
                  items={(snapshot.paymentsByStatus ?? []).map((row) => ({
                    key: row.status,
                    label: statusVi(row.status),
                    meta: `${row.count.toLocaleString("vi-VN")} · ${vnd(row.amountVnd)}`,
                  }))}
                />
                <BreakdownList
                  title="Hoàn cọc theo trạng thái"
                  items={(snapshot.refundsByStatus ?? []).map((row) => ({
                    key: row.status,
                    label: statusVi(row.status),
                    meta: `${row.count.toLocaleString("vi-VN")} · ${vnd(row.amountVnd)}`,
                  }))}
                />
              </div>
              {snapshot.refundsRequestedVnd ? (
                <p className="mt-3 text-xs text-[#8a919e]">
                  Giá trị hoàn cọc chờ duyệt:{" "}
                  <span className="text-[#e2e6ee]">{vnd(snapshot.refundsRequestedVnd)}</span>
                </p>
              ) : null}
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card title="Khuyến mãi, showroom & dòng xe" size="small">
              <div className="grid gap-4 sm:grid-cols-2">
                <BreakdownList
                  title="Coupon dùng nhiều"
                  items={(snapshot.couponUsage ?? []).map((row) => ({
                    key: row.code ?? row.name ?? "coupon",
                    label: row.code ? `${row.code}${row.name ? ` · ${row.name}` : ""}` : row.name ?? "Coupon",
                    meta: `${row.redemptions.toLocaleString("vi-VN")} lượt · ${vnd(row.discountVnd)}`,
                  }))}
                />
                <BreakdownList
                  title="Showroom dẫn đầu"
                  items={(snapshot.dealerPerformance ?? []).map((row) => ({
                    key: row.dealerName,
                    label: row.dealerName,
                    meta: `${row.orderCount.toLocaleString("vi-VN")} đơn · ${vnd(row.gmvVnd)}`,
                  }))}
                />
                <BreakdownList
                  title="Dòng xe bán chạy"
                  items={(snapshot.modelPerformance ?? []).map((row) => ({
                    key: row.slug ?? row.modelName,
                    label: row.modelName,
                    meta: `${row.orders.toLocaleString("vi-VN")} đơn · tồn ${row.inStock.toLocaleString("vi-VN")}`,
                  }))}
                />
              </div>
            </Card>
          </Col>
          <Col xs={24}>
            <Card title="Rủi ro cần theo dõi" size="small">
              {snapshot.riskAlerts && snapshot.riskAlerts.length > 0 ? (
                <ul className="divide-y divide-white/10">
                  {snapshot.riskAlerts.map((alert) => {
                    const ui = SEVERITY_UI[alert.severity] ?? SEVERITY_UI.LOW;
                    return (
                      <li
                        key={alert.code}
                        className="flex flex-col gap-2 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="admin-status-chip"
                              style={{ color: ui.color, backgroundColor: `${ui.color}1a`, borderColor: `${ui.color}40` }}
                            >
                              <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: ui.color }} />
                              <span>{ui.label}</span>
                            </span>
                            <strong className="text-sm text-[#e2e6ee]">{alert.title}</strong>
                          </div>
                          <p className="mt-1 text-xs text-[#8a919e]">{alert.detail}</p>
                        </div>
                        <Button
                          type="link"
                          href={isSafeInternalPath(alert.href) && alert.href.startsWith("/admin") ? alert.href : "/admin"}
                          aria-label={`Mở trang xử lý: ${alert.title}`}
                          className="shrink-0 px-0 sm:px-2"
                        >
                          Xử lý
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-[#8a919e]">Chưa có cảnh báo rủi ro nào trong {snapshot.windowDays} ngày.</p>
              )}
            </Card>
          </Col>
        </Row>
      ) : null}

      {result ? (
        <Card
          title="Kết quả tư vấn"
          extra={
            <Space size={8} wrap>
              <CopyAnswerButton text={result.answer} />
              <ModeDotChip mode={result.mode} />
            </Space>
          }
        >
          <Typography.Paragraph
            style={{ whiteSpace: "pre-line", marginBottom: result.citations && result.citations.length > 0 ? 12 : 0 }}
          >
            <FormattedAnswer text={result.answer} />
          </Typography.Paragraph>
          {result.citations && result.citations.length > 0 ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-[#8a919e]">
                Nguồn tham chiếu ({result.citations.length})
              </summary>
              <div className="mt-1.5">
                <CitationList citations={result.citations} />
              </div>
            </details>
          ) : null}
          {result.snapshot ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-[#8a919e]">
                Số liệu đã dùng ({result.snapshot.windowDays} ngày
                {asOfText(result.snapshot.asOfIso) ? ` · ${asOfText(result.snapshot.asOfIso)}` : ""})
              </summary>
              <p className="mt-1.5 text-xs text-[#c0c7d4]">
                {result.snapshot.orderCount.toLocaleString("vi-VN")} đơn · tổng giá trị{" "}
                {vnd(result.snapshot.grossValueVnd)} · tiền cọc {vnd(result.snapshot.depositValueVnd)}
              </p>
            </details>
          ) : null}
          {followUps.length > 0 ? (
            <div className="mt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#8a919e]">Câu hỏi tiếp theo</p>
              <Space wrap className="mt-1.5">
                {followUps.map((prompt) => (
                  <Button
                    key={prompt}
                    size="small"
                    disabled={busy}
                    onClick={() => setQuestion(prompt)}
                    className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
                  >
                    {prompt}
                  </Button>
                ))}
              </Space>
            </div>
          ) : null}
        </Card>
      ) : null}

      {assistantEnabled !== false ? (
      <Card
        title="Lịch sử tư vấn"
        size="small"
        extra={
          <Space size={8} wrap>
            <span className="text-xs text-[#8a919e]">{history.total.toLocaleString("vi-VN")} lượt</span>
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              onClick={() => void exportHistory()}
              aria-label="Xuất lịch sử tư vấn ra CSV"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
            >
              Xuất CSV
            </Button>
          </Space>
        }
      >
        <Space wrap size="small" style={{ marginBottom: 12 }}>
          <Input
            aria-label="Tìm trong lịch sử tư vấn"
            placeholder="Tìm theo câu hỏi hoặc câu trả lời…"
            allowClear
            prefix={<SearchOutlined />}
            maxLength={CONSULT_HISTORY_SEARCH_MAX}
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onPressEnter={applyHistoryFilters}
            style={{ width: 280 }}
          />
          <Select
            aria-label="Lọc theo chế độ trả lời"
            allowClear
            placeholder="Chế độ"
            value={modeDraft || undefined}
            onChange={(value) => setModeDraft(normalizeConsultHistoryMode(value))}
            options={[
              { value: "llm", label: "Mô hình ngôn ngữ" },
              { value: "extractive", label: "Trích xuất" },
            ]}
            style={{ width: 190 }}
          />
          <Button
            type="primary"
            icon={<SearchOutlined />}
            loading={historyLoading}
            onClick={applyHistoryFilters}
            className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
          >
            Tìm
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={resetHistoryFilters}
            className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
          >
            Xóa bộ lọc
          </Button>
          {expandedRowKeys.length > 0 ? (
            <Button
              onClick={() => setExpandedRowKeys([])}
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2"
            >
              Bỏ chọn dòng
            </Button>
          ) : null}
        </Space>
        {historyError ? (
          <Alert
            type="error"
            showIcon
            title="Không tải được lịch sử tư vấn"
            description={historyError}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <Table<ConsultRow>
          rowKey="id"
          size="small"
          loading={!historyLoaded || historyLoading}
          columns={columns}
          dataSource={history.items}
          pagination={{
            current: history.page,
            pageSize: history.limit,
            total: history.total,
            showSizeChanger: false,
            hideOnSinglePage: history.total <= history.limit,
            onChange: (page) => setHistoryPage(normalizeConsultHistoryPage(page)),
          }}
          expandable={{
            expandedRowKeys,
            onExpandedRowsChange: (keys) => setExpandedRowKeys(keys.map(String)),
            expandedRowRender: (row) => (
              <div className="max-w-2xl">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#8a919e]">Câu trả lời</span>
                  <CopyAnswerButton text={row.answer} label="Sao chép" />
                </div>
                <Typography.Paragraph style={{ whiteSpace: "pre-line", marginBottom: row.citations?.length ? 8 : 0 }}>
                  <FormattedAnswer text={row.answer} />
                </Typography.Paragraph>
                {row.citations && row.citations.length > 0 ? (
                  <details>
                    <summary className="cursor-pointer text-xs font-semibold text-[#8a919e]">
                      Nguồn tham chiếu ({row.citations.length})
                    </summary>
                    <div className="mt-1.5">
                      <CitationList citations={row.citations} />
                    </div>
                  </details>
                ) : null}
              </div>
            ),
          }}
          locale={{
            emptyText: historyLoaded ? <TableEmpty title="Chưa có lượt tư vấn nào" hint="Đặt câu hỏi phía trên để bắt đầu." /> : undefined,
          }}
        />
      </Card>
      ) : null}
    </Space>
  );
}
