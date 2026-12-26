import { CreditCard, Wallet } from "lucide-react";
import { formatVND } from "@/lib/formatters";

/**
 * "Tài chính của bạn" summary card for the customer portal.
 *
 * The shape mirrors GET /me/finance. Every field is optional (and null-tolerant)
 * so a partial, legacy, or slightly different payload can never crash the
 * portal page: missing values degrade to 0 / "—" instead of throwing.
 */

export interface FinanceTotals {
  orders?: number | null;
  activeOrders?: number | null;
  deliveredOrders?: number | null;
  cancelledOrders?: number | null;
  totalOrderValueVnd?: string | null;
  totalDepositsPaidVnd?: string | null;
  pendingRefundsVnd?: string | null;
  couponSavingsVnd?: string | null;
}

export interface RecentPayment {
  id?: string;
  orderId?: string;
  orderStatus?: string | null;
  amountVnd?: string | null;
  status?: string | null;
  createdAt?: string | null;
}

export interface FinanceSummary {
  totals?: FinanceTotals | null;
  recentPayments?: RecentPayment[] | null;
}

interface BadgeStyle {
  label: string;
  className: string;
}

const FALLBACK_BADGE_CLASS = "bg-slate-100 text-slate-600 border-slate-200";

/**
 * Order status values used by the API (orders/payments services).
 * Colors follow the platform-wide mapping: pending → amber, deposit paid /
 * approved → sky, delivered → sky, cancelled → red.
 */
const ORDER_STATUS_BADGES: Record<string, BadgeStyle> = {
  PENDING_DEPOSIT: { label: "Chờ đặt cọc", className: "bg-amber-50 text-amber-700 border-amber-200" },
  DEPOSIT_PAID: { label: "Đã đặt cọc", className: "bg-sky-50 text-sky-700 border-sky-200" },
  ALLOCATED: { label: "Đã phân bổ", className: "bg-sky-50 text-sky-700 border-sky-200" },
  DELIVERED: { label: "Đã giao", className: "bg-sky-50 text-sky-700 border-sky-200" },
  CANCELLED: { label: "Đã hủy", className: "bg-red-50 text-red-700 border-red-200" },
};

/** Payment status values used by the API (CREATED → SUCCEEDED / REFUND_PENDING). */
const PAYMENT_STATUS_BADGES: Record<string, BadgeStyle> = {
  CREATED: { label: "Chờ thanh toán", className: "bg-amber-50 text-amber-700 border-amber-200" },
  PENDING: { label: "Chờ thanh toán", className: "bg-amber-50 text-amber-700 border-amber-200" },
  REFUND_PENDING: { label: "Chờ hoàn cọc", className: "bg-amber-50 text-amber-700 border-amber-200" },
  SUCCEEDED: { label: "Thành công", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  PAID: { label: "Thành công", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  REFUNDED: { label: "Đã hoàn cọc", className: FALLBACK_BADGE_CLASS },
  FAILED: { label: "Thất bại", className: "bg-red-50 text-red-700 border-red-200" },
  EXPIRED: { label: "Đã hết hạn", className: "bg-red-50 text-red-700 border-red-200" },
};

/**
 * Money is parsed with Number() purely for display through formatVND.
 * Guards against non-numeric strings (formatVND would throw on NaN).
 */
function safeVnd(value: string | number | null | undefined): string {
  const n = Number(value ?? "0");
  return formatVND(Number.isFinite(n) ? n : 0);
}

/** Defensive counter: tolerates missing values and numeric strings. */
function safeCount(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Same date format the portal page uses elsewhere (vi-VN locale date). */
function safeDate(value: string | null | undefined): string {
  const raw = value ?? "";
  if (!raw) return "—";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("vi-VN");
}

/** Compact display id, e.g. "cm5xk2p9q8r1" → "#K2P9Q8R1": last 8 chars, like the seller portal. */
function shortOrderId(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "—";
  if (raw.startsWith("seed-demo-")) {
    return `#${raw.slice("seed-demo-".length).toUpperCase()}`;
  }
  return `#${raw.slice(-8).toUpperCase()}`;
}

function StatusBadge({
  status,
  badges,
}: {
  status: string | null | undefined;
  badges: Record<string, BadgeStyle>;
}) {
  const raw = (status ?? "").trim();
  if (!raw) return null;
  const badge: BadgeStyle | undefined = badges[raw];
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${
        badge?.className ?? FALLBACK_BADGE_CLASS
      }`}
    >
      {badge?.label ?? "Đang xử lý"}
    </span>
  );
}

export function FinanceSummaryCard({ finance }: { finance: FinanceSummary }) {
  const totals: FinanceTotals = finance.totals ?? {};
  const rawPayments = finance.recentPayments;
  const recentPayments = (Array.isArray(rawPayments) ? rawPayments : [])
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.createdAt ?? "");
      const tb = Date.parse(b.createdAt ?? "");
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return tb - ta;
    })
    .slice(0, 5);

  const tiles = [
    {
      label: "Tổng giá trị đơn hàng",
      value: safeVnd(totals.totalOrderValueVnd ?? "0"),
      valueClassName: "text-slate-900",
    },
    {
      label: "Tiền cọc đã thanh toán",
      value: safeVnd(totals.totalDepositsPaidVnd ?? "0"),
      valueClassName: "text-[#003F87]",
    },
    {
      label: "Tiết kiệm từ coupon",
      value: safeVnd(totals.couponSavingsVnd ?? "0"),
      valueClassName: "text-emerald-700",
    },
    {
      label: "Hoàn cọc đang chờ",
      value: safeVnd(totals.pendingRefundsVnd ?? "0"),
      valueClassName: "text-amber-700",
    },
  ];

  return (
    <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 shadow-sm">
      {/* Card header + one-line order summary */}
      <div className="flex items-center gap-3 pb-4 mb-5 border-b border-slate-100">
        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0066CC] flex items-center justify-center shrink-0">
          <Wallet className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-sm sm:text-base font-black text-slate-900">Tài chính của bạn</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            <span className="font-bold text-slate-700">{safeCount(totals.orders ?? 0)} đơn</span>
            <span> · </span>
            <span className="font-bold text-slate-700">{safeCount(totals.activeOrders ?? 0)} đang xử lý</span>
            <span> · </span>
            <span className="font-bold text-slate-700">{safeCount(totals.deliveredOrders ?? 0)} đã giao</span>
            <span> · </span>
            <span className="font-bold text-slate-700">{safeCount(totals.cancelledOrders ?? 0)} đã huỷ</span>
          </p>
        </div>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="bg-slate-50 rounded-xl p-4 border border-slate-100">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">{tile.label}</p>
            <p className={`text-sm sm:text-base font-extrabold ${tile.valueClassName}`}>{tile.value}</p>
          </div>
        ))}
      </div>

      {/* Recent payments */}
      <div className="mt-5 pt-5 border-t border-slate-100">
        <div className="flex items-center gap-2 mb-3">
          <CreditCard className="w-4 h-4 text-slate-500" aria-hidden="true" />
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Thanh toán gần đây</h3>
        </div>
        {recentPayments.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center">
            <CreditCard className="w-6 h-6 text-slate-300" aria-hidden="true" />
            <p className="text-xs font-bold text-slate-600">Chưa có giao dịch thanh toán nào.</p>
            <p className="text-[11px] text-slate-500">
              Giao dịch đặt cọc gần đây của bạn sẽ hiển thị tại đây.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {recentPayments.map((payment, index) => (
              <li
                key={payment.id ?? `payment-${index}`}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 bg-slate-50 rounded-xl border border-slate-100 px-4 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold font-mono text-[#003F87]">{shortOrderId(payment.orderId)}</span>
                  <StatusBadge status={payment.orderStatus} badges={ORDER_STATUS_BADGES} />
                  <StatusBadge status={payment.status} badges={PAYMENT_STATUS_BADGES} />
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-500">{safeDate(payment.createdAt)}</span>
                  <span className="text-xs font-extrabold text-slate-900">{safeVnd(payment.amountVnd ?? "0")}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Loading placeholder for FinanceSummaryCard: same card shape (header, 4 stat
 * tiles, a few payment rows) so the portal page does not shift when data lands.
 */
export function FinanceSummaryCardSkeleton() {
  return (
    <div
      className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      aria-busy="true"
      aria-label="Đang tải tổng quan tài chính"
    >
      <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
        <div className="h-10 w-10 shrink-0 rounded-xl bg-slate-200" />
        <div className="space-y-2">
          <div className="h-4 w-36 rounded-lg bg-slate-200" />
          <div className="h-3 w-56 rounded-lg bg-slate-200" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="mb-2 h-3 w-24 rounded-lg bg-slate-200" />
            <div className="h-5 w-20 rounded-lg bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="mt-5 border-t border-slate-100 pt-5">
        <div className="mb-3 h-3 w-32 rounded-lg bg-slate-200" />
        <ul className="space-y-2">
          {Array.from({ length: 3 }, (_, index) => (
            <li
              key={index}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5"
            >
              <div className="h-4 w-40 rounded-lg bg-slate-200" />
              <div className="h-4 w-28 rounded-lg bg-slate-200" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
