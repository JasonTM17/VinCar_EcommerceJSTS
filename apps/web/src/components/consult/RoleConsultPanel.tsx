"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { isSafeInternalPath } from "@/lib/formatters";
import { buildRoleConsultFollowUps, copyTextWithFallback } from "./ai-consult-history";

type Citation = { title: string; href?: string | null };

type BuyerOrderBrief = {
  orderCode?: string;
  vehicleName: string;
  trimName?: string | null;
  status: string;
  amountVnd: string;
  discountVnd?: string;
  depositVnd?: string;
  createdAt?: string;
  dealerName: string;
  couponCode?: string | null;
  paymentStatus?: string | null;
  paymentAmountVnd?: string | null;
  refundStatus?: string | null;
  refundAmountVnd?: string | null;
  reservationStatus?: string | null;
  vin?: string | null;
};

type BuyerBrief = {
  audience: "buyer";
  orderCount: number;
  openOrderCount: number;
  depositDueVnd: string;
  upcomingTestDrives: number;
  activeQuotes: number;
  recentOrders: BuyerOrderBrief[];
};

type SellerBrief = {
  audience: "seller";
  dealerName: string;
  orderCount: number;
  openOrderCount: number;
  gmvVnd: string;
  inStockUnits: number;
  upcomingTestDrives: number;
  pendingPayoutVnd: string;
  ordersByStatus?: Array<{ status: string; count: number; valueVnd: string }>;
  paymentsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  refundsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  inventoryByStatus?: Array<{ status: string; count: number }>;
  recentOrders?: Array<{
    orderCode: string;
    status: string;
    vehicleName: string;
    trimName?: string | null;
    amountVnd: string;
    discountVnd: string;
    depositVnd: string;
    createdAt: string;
    couponCode?: string | null;
    paymentStatus?: string | null;
    paymentAmountVnd?: string | null;
    refundStatus?: string | null;
    refundAmountVnd?: string | null;
  }>;
};

type ConsultResult = {
  answer: string;
  mode: "llm" | "extractive";
  citations: Citation[];
  brief?: BuyerBrief | SellerBrief | null;
};

const ORDER_STATUS_VI: Record<string, string> = {
  PENDING_DEPOSIT: "chờ đặt cọc",
  DEPOSIT_PAID: "đã đặt cọc",
  ALLOCATED: "đã phân bổ xe",
  DELIVERED: "đã bàn giao",
  CANCELLED: "đã hủy",
};

const PAYMENT_STATUS_VI: Record<string, string> = {
  CREATED: "chờ thanh toán",
  SUCCEEDED: "thành công",
  FAILED: "thất bại",
  REFUND_PENDING: "chờ hoàn tiền",
  REFUNDED: "đã hoàn tiền",
};

const REFUND_STATUS_VI: Record<string, string> = {
  REQUESTED: "chờ duyệt",
  APPROVED: "đã duyệt",
  PROCESSED: "đã chi trả",
  REJECTED: "bị từ chối",
};

const INVENTORY_STATUS_VI: Record<string, string> = {
  IN_STOCK: "trong kho",
  IN_TRANSIT: "đang vận chuyển",
  PREORDER: "đặt trước",
  RESERVED: "đang giữ",
  ALLOCATED: "đã phân bổ",
  SOLD: "đã bán",
};

function vnd(value: string): string {
  try {
    return `${BigInt(value).toLocaleString("vi-VN")} ₫`;
  } catch {
    return `${value} ₫`;
  }
}

function hasAmount(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    return BigInt(value) !== 0n;
  } catch {
    return false;
  }
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

function OrderHeader({ order }: { order: BuyerOrderBrief | NonNullable<SellerBrief["recentOrders"]>[number] }) {
  const status = ORDER_STATUS_VI[order.status] ?? order.status;
  const code = order.orderCode ? `#${order.orderCode} · ` : "";
  const trim = order.trimName ? ` ${order.trimName}` : "";
  return (
    <span className="font-semibold text-slate-800">
      {code}
      {order.vehicleName}
      {trim} — {status} · {vnd(order.amountVnd)}
    </span>
  );
}

function OrderFacts({
  order,
}: {
  order: BuyerOrderBrief | NonNullable<SellerBrief["recentOrders"]>[number];
}) {
  const facts: string[] = [];
  if (order.createdAt) facts.push(`ngày ${order.createdAt}`);
  if (hasAmount(order.discountVnd)) facts.push(`giảm ${vnd(order.discountVnd!)}`);
  if (hasAmount(order.depositVnd)) facts.push(`cọc ${vnd(order.depositVnd!)}`);
  if (order.couponCode) facts.push(`coupon ${order.couponCode}`);
  if (order.paymentStatus) {
    const label = PAYMENT_STATUS_VI[order.paymentStatus] ?? order.paymentStatus;
    const amount = hasAmount(order.paymentAmountVnd) ? ` (${vnd(order.paymentAmountVnd!)})` : "";
    facts.push(`thanh toán ${label}${amount}`);
  }
  if (order.refundStatus) {
    const label = REFUND_STATUS_VI[order.refundStatus] ?? order.refundStatus;
    const amount = hasAmount(order.refundAmountVnd) ? ` (${vnd(order.refundAmountVnd!)})` : "";
    facts.push(`hoàn cọc ${label}${amount}`);
  }
  if ("vin" in order && order.vin) facts.push(`VIN ${order.vin}`);
  if ("dealerName" in order && order.dealerName) facts.push(order.dealerName);
  return facts.length > 0 ? <span className="mt-0.5 block text-[11px] text-slate-500">{facts.join(" · ")}</span> : null;
}

function BriefDetails({ brief }: { brief: BuyerBrief | SellerBrief }) {
  if (brief.audience === "buyer") {
    return (
      <div className="mt-4 border-t border-slate-100 pt-3">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Đơn đã tạo" value={`${brief.orderCount.toLocaleString("vi-VN")} (đang xử lý ${brief.openOrderCount.toLocaleString("vi-VN")})`} />
          <Stat label="Cọc còn phải trả" value={vnd(brief.depositDueVnd)} />
          <Stat label="Báo giá hiệu lực" value={brief.activeQuotes.toLocaleString("vi-VN")} />
          <Stat label="Lịch lái thử" value={brief.upcomingTestDrives.toLocaleString("vi-VN")} />
        </dl>
        {brief.recentOrders.length > 0 ? (
          <div className="mt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Đơn gần đây</p>
            <ul className="mt-1.5 divide-y divide-slate-100">
              {brief.recentOrders.map((order, index) => (
                <li key={`${order.orderCode ?? "order"}-${index}`} className="py-2 first:pt-0 last:pb-0">
                  <OrderHeader order={order} />
                  <OrderFacts order={order} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Đơn showroom" value={`${brief.orderCount.toLocaleString("vi-VN")} (đang xử lý ${brief.openOrderCount.toLocaleString("vi-VN")})`} />
        <Stat label="GMV chưa hủy" value={vnd(brief.gmvVnd)} />
        <Stat label="Tồn kho sẵn bán" value={brief.inStockUnits.toLocaleString("vi-VN")} />
        <Stat label="Lái thử từ hôm nay" value={brief.upcomingTestDrives.toLocaleString("vi-VN")} />
        <Stat label="Payout đang chờ" value={vnd(brief.pendingPayoutVnd)} />
      </dl>
      {brief.ordersByStatus && brief.ordersByStatus.some((row) => row.count > 0) ? (
        <p className="mt-3 text-[11px] text-slate-500">
          Đơn theo trạng thái:{" "}
          <span className="text-slate-700">
            {brief.ordersByStatus
              .filter((row) => row.count > 0)
              .map((row) => `${ORDER_STATUS_VI[row.status] ?? row.status} ${row.count} (${vnd(row.valueVnd)})`)
              .join(" · ")}
          </span>
        </p>
      ) : null}
      {brief.paymentsByStatus && brief.paymentsByStatus.length > 0 ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Thanh toán:{" "}
          <span className="text-slate-700">
            {brief.paymentsByStatus
              .map((row) => `${PAYMENT_STATUS_VI[row.status] ?? row.status} ${row.count} (${vnd(row.amountVnd)})`)
              .join(" · ")}
          </span>
        </p>
      ) : null}
      {brief.refundsByStatus && brief.refundsByStatus.length > 0 ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Hoàn cọc:{" "}
          <span className="text-slate-700">
            {brief.refundsByStatus
              .map((row) => `${REFUND_STATUS_VI[row.status] ?? row.status} ${row.count} (${vnd(row.amountVnd)})`)
              .join(" · ")}
          </span>
        </p>
      ) : null}
      {brief.inventoryByStatus && brief.inventoryByStatus.length > 0 ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Tồn kho:{" "}
          <span className="text-slate-700">
            {brief.inventoryByStatus
              .map((row) => `${INVENTORY_STATUS_VI[row.status] ?? row.status} ${row.count}`)
              .join(" · ")}
          </span>
        </p>
      ) : null}
      {brief.recentOrders && brief.recentOrders.length > 0 ? (
        <div className="mt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Đơn gần đây của showroom</p>
          <ul className="mt-1.5 divide-y divide-slate-100">
            {brief.recentOrders.map((order, index) => (
              <li key={`${order.orderCode}-${index}`} className="py-2 first:pt-0 last:pb-0">
                <OrderHeader order={order} />
                <OrderFacts order={order} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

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
  const [lastQuestion, setLastQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [mode, setMode] = useState<"llm" | "extractive" | null>(null);
  const [brief, setBrief] = useState<BuyerBrief | SellerBrief | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [copyStatus, setCopyStatus] = useState<"" | "copied" | "failed">("");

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
    setCopyStatus("");
    setLastQuestion(trimmed);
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
      setMode(result.mode === "llm" || result.mode === "extractive" ? result.mode : null);
      setBrief(result.brief ?? null);
      setCitations(result.citations ?? []);
      setQuestion("");
    } catch (err) {
      setAnswer("");
      setMode(null);
      setBrief(null);
      setCitations([]);
      if (err instanceof ApiError && err.status === 429) setCooldownSeconds(30);
      setError(apiErrorMessageVi(err));
    } finally {
      setPending(false);
    }
  }

  async function copyAnswer() {
    if (!answer) return;
    const ok = await copyTextWithFallback(answer);
    setCopyStatus(ok ? "copied" : "failed");
  }

  const followUps = answer
    ? buildRoleConsultFollowUps({ endpoint, lastQuestion, answer, brief })
    : [];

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
            className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#003F87] hover:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:opacity-50"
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
          className="rounded-xl bg-[#003F87] px-4 text-xs font-bold text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
        >
          {pending ? "Đang soạn" : cooldownSeconds > 0 ? `Thử lại sau ${cooldownSeconds}s` : "Hỏi"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      {answer && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Câu trả lời</span>
              {mode && (
                <span
                  aria-label={`Chế độ trả lời: ${mode === "llm" ? "LLM" : "Trích xuất"}`}
                  className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                    mode === "llm"
                      ? "border-blue-200 bg-blue-50 text-[#003F87]"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                  }`}
                >
                  {mode === "llm" ? "LLM" : "Trích xuất"}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void copyAnswer()}
              disabled={!answer}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-[#003F87] hover:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:opacity-50"
            >
              {copyStatus === "copied" ? "Đã sao chép" : "Sao chép câu trả lời"}
            </button>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-800">{answer}</p>
          <p
            role="status"
            aria-live="polite"
            className={copyStatus ? "mt-1 text-[11px] font-semibold text-slate-600" : "sr-only"}
          >
            {copyStatus === "copied"
              ? "Đã sao chép câu trả lời."
              : copyStatus === "failed"
                ? "Không thể sao chép tự động. Vui lòng chọn văn bản và sao chép thủ công."
                : ""}
          </p>
        </div>
      )}
      {brief && <BriefDetails brief={brief} />}
      {citations.length > 0 && (
        <div role="list" aria-label="Nguồn tham chiếu" className="mt-3 flex flex-wrap gap-1.5">
          {citations.map((citation, index) =>
            isSafeInternalPath(citation.href) ? (
              <Link
                key={`${citation.href}-${index}`}
                href={citation.href}
                title={citation.title}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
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
      {answer && followUps.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Câu hỏi tiếp theo</p>
          <div role="group" aria-label="Câu hỏi tiếp theo" className="mt-1.5 flex flex-wrap gap-2">
            {followUps.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={pending || cooldownSeconds > 0}
                onClick={() => setQuestion(prompt)}
                className="inline-flex min-h-11 items-center rounded-full border border-slate-200 bg-slate-50/80 px-3 py-2 text-left text-xs font-semibold text-[#003F87] hover:border-[#003F87] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
