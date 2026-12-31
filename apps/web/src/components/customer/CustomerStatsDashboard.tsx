"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  BarChart3,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  Gift,
  Loader2,
  LockKeyhole,
  PiggyBank,
  RefreshCw,
  Repeat,
  RotateCcw,
  TrendingUp,
  Wallet,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ApiError, apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND } from "@/lib/formatters";
import {
  CustomerStatsAmountBars,
  CustomerStatsDonut,
  CustomerStatsMonthlyBars,
  CustomerStatsTrendChart,
} from "./CustomerStatsCharts";
import {
  CUSTOMER_STATS_PERIODS,
  DEFAULT_CUSTOMER_STATS_PERIOD,
  formatCountVi,
  formatDateVi,
  formatDateTimeVi,
  isEmptyCustomerStats,
  loyaltyTierLabel,
  normalizeCustomerStats,
  orderStatusLabel,
  ORDER_STATUS_COLORS,
  parseCustomerStatsPeriod,
  paymentStatusLabel,
  PAYMENT_STATUS_COLORS,
  refundStatusLabel,
  REFUND_STATUS_COLORS,
  voucherStatusLabel,
  type CustomerStatsPeriod,
  type NormalizedCustomerStats,
} from "./CustomerStatsModel";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

function shortOrderId(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "—";
  if (raw.startsWith("seed-demo-")) return `#${raw.slice("seed-demo-".length).toUpperCase()}`;
  return `#${raw.slice(-8).toUpperCase()}`;
}

function Badge({ label, className }: { label: string; className: string }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${className}`}>
      {label}
    </span>
  );
}

function OrderBadge({ status }: { status: string }) {
  const color = ORDER_STATUS_COLORS[status];
  const className = color
    ? status === "CANCELLED"
      ? "border-red-200 bg-red-50 text-red-700"
      : status === "DELIVERED"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : status === "PENDING_DEPOSIT"
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-sky-200 bg-sky-50 text-sky-700"
    : "border-slate-200 bg-slate-100 text-slate-600";
  return <Badge label={orderStatusLabel(status)} className={className} />;
}

function PaymentBadge({ status }: { status: string }) {
  const color = PAYMENT_STATUS_COLORS[status];
  const className = color
    ? status === "FAILED" || status === "EXPIRED"
      ? "border-red-200 bg-red-50 text-red-700"
      : status === "SUCCEEDED" || status === "PAID"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : "border-amber-200 bg-amber-50 text-amber-800"
    : "border-slate-200 bg-slate-100 text-slate-600";
  return <Badge label={paymentStatusLabel(status)} className={className} />;
}

function RefundBadge({ status }: { status: string }) {
  const color = REFUND_STATUS_COLORS[status];
  const className = color
    ? status === "PROCESSED"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "REJECTED"
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-amber-200 bg-amber-50 text-amber-800"
    : "border-slate-200 bg-slate-100 text-slate-600";
  return <Badge label={refundStatusLabel(status)} className={className} />;
}

function VoucherBadge({ status }: { status: string }) {
  const className =
    status === "AVAILABLE"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "USED"
        ? "border-slate-200 bg-slate-100 text-slate-600"
        : "border-red-200 bg-red-50 text-red-700";
  return <Badge label={voucherStatusLabel(status)} className={className} />;
}

function EmptyRow({ colSpan, children }: { colSpan: number; children: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-8 text-center text-xs font-semibold text-slate-500">
        {children}
      </td>
    </tr>
  );
}

function StatsTableShell({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div>
          <h3 className="text-sm font-black text-slate-900">{title}</h3>
          {hint ? <p className="mt-1 text-[11px] text-slate-500">{hint}</p> : null}
        </div>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function KpiTile({
  label,
  value,
  detail,
  icon,
  accent = "text-slate-900",
}: {
  label: string;
  value: string;
  detail?: string;
  icon: ReactNode;
  accent?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-slate-500">
          {icon}
        </span>
      </div>
      <p className={`mt-2 break-words text-lg font-extrabold tabular-nums sm:text-xl ${accent}`}>{value}</p>
      {detail ? <p className="mt-1 text-[11px] leading-snug text-slate-500">{detail}</p> : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-6">
      <span className="sr-only">Đang tải thống kê của bạn…</span>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 h-3 w-24 rounded bg-slate-200" />
            <div className="h-6 w-28 rounded bg-slate-200" />
            <div className="mt-2 h-3 w-36 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            aria-hidden="true"
          >
            <div className="mb-4 h-4 w-40 rounded bg-slate-200" />
            <div className="h-44 w-full rounded-xl bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}

function LoginRequired() {
  return (
    <main className="flex min-h-[70vh] items-center justify-center bg-[#FAFAFA] px-4 py-16">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-[#0066CC]">
          <LockKeyhole className="h-8 w-8" aria-hidden="true" />
        </div>
        <h1 className="font-display mb-2 text-2xl font-medium text-slate-950">Vui lòng đăng nhập Lạc Việt ID</h1>
        <p className="mb-6 text-xs leading-relaxed text-slate-500">
          Đăng nhập để xem thống kê chi tiêu, thanh toán, hoàn cọc và hoạt động thành viên của bạn.
        </p>
        <Link
          href="/login?next=/me/stats"
          className={`inline-flex min-h-11 w-full items-center justify-center rounded-full bg-slate-950 px-6 py-3 text-xs font-semibold text-white shadow transition-colors hover:bg-[#0066CC] ${FOCUS_RING}`}
        >
          Đăng nhập ngay
        </Link>
      </div>
    </main>
  );
}

export function CustomerStatsDashboard() {
  const { token, isLoggedIn, loading: authLoading, logout } = useAuth();
  const [months, setMonths] = useState<CustomerStatsPeriod>(DEFAULT_CUSTOMER_STATS_PERIOD);
  const [stats, setStats] = useState<NormalizedCustomerStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const retry = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    if (!token) {
      setStats(null);
      setLoading(false);
      setError("");
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    apiFetch<unknown>(`/me/finance?months=${months}`, { token })
      .then((res) => {
        if (!live) return;
        if (!res || typeof res !== "object") {
          setStats(null);
          setError("Dữ liệu thống kê không hợp lệ.");
          return;
        }
        setStats(normalizeCustomerStats(res, months));
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) logout();
        setStats(null);
        setError(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, months, reloadKey, logout]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAFAFA]">
        <div role="status" aria-live="polite" className="flex items-center gap-3 text-xs font-semibold text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-[#0066CC]" aria-hidden="true" />
          <span>Đang tải thông tin tài khoản…</span>
        </div>
      </div>
    );
  }

  if (!isLoggedIn || !token) return <LoginRequired />;

  const activeMonths = parseCustomerStatsPeriod(stats?.period.months ?? months);
  const empty = stats ? isEmptyCustomerStats(stats) : false;

  return (
    <div className="min-h-screen bg-[#FAFAFA] pb-20">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-[1440px] px-6 py-8 lg:px-16">
          <Link
            href="/me"
            className={`mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-full text-xs font-semibold text-slate-600 transition-colors hover:text-[#0066CC] ${FOCUS_RING}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Về trang cá nhân
          </Link>
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-[#0066CC]">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="font-display text-2xl font-medium tracking-tight text-slate-950 sm:text-3xl">
                  Thống kê của tôi
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Chi tiêu, thanh toán, hoàn cọc và hoạt động thành viên của tài khoản này.
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Khoảng thời gian thống kê"
              className="inline-flex shrink-0 flex-wrap gap-1 rounded-full border border-slate-200 bg-slate-50 p-1"
            >
              {CUSTOMER_STATS_PERIODS.map((option) => {
                const selected = option === months;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setMonths(option)}
                    className={`inline-flex min-h-11 items-center justify-center rounded-full px-4 text-xs font-bold transition-colors cursor-pointer ${FOCUS_RING} ${
                      selected
                        ? "bg-slate-950 text-white shadow-sm"
                        : "text-slate-600 hover:bg-white hover:text-slate-900"
                    }`}
                  >
                    {option} tháng
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto mt-6 max-w-[1440px] space-y-6 px-6 lg:px-16" aria-busy={loading}>
        {loading && stats ? (
          <p role="status" aria-live="polite" className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0066CC]" aria-hidden="true" />
            Đang cập nhật thống kê…
          </p>
        ) : null}

        {loading && !stats ? (
          <DashboardSkeleton />
        ) : error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-white p-5 shadow-sm"
          >
            <p className="text-xs font-semibold text-red-700">Không tải được thống kê của bạn. {error}</p>
            <button
              type="button"
              onClick={retry}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-slate-950 px-5 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer ${FOCUS_RING}`}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Thử lại
            </button>
          </div>
        ) : !stats ? null : (
          <>
            {empty ? (
              <section className="flex flex-col items-start gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                    <BarChart3 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-sm font-black text-slate-900">Chưa có dữ liệu thống kê</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Các chỉ số và biểu đồ sẽ xuất hiện sau khi bạn có đơn hàng, thanh toán hoặc hoạt động thành viên.
                    </p>
                  </div>
                </div>
                <Link
                  href="/vehicles"
                  className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-slate-950 px-5 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] ${FOCUS_RING}`}
                >
                  Khám phá xe
                </Link>
              </section>
            ) : null}

            {/* KPI cards */}
            <section aria-label="Chỉ số tổng quan" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
              <KpiTile
                label="Tổng giá trị đơn hàng"
                value={formatVND(stats.totals.totalOrderValueVnd)}
                detail={`${formatCountVi(stats.totals.orders)} đơn (không gồm đơn hủy)`}
                icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
                accent="text-slate-900"
              />
              <KpiTile
                label="Tiền cọc đã thanh toán"
                value={formatVND(stats.totals.totalDepositsPaidVnd)}
                detail="Chỉ giao dịch thành công"
                icon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                accent="text-[#003F87]"
              />
              <KpiTile
                label="Tiết kiệm từ coupon"
                value={formatVND(stats.totals.couponSavingsVnd)}
                detail={`${formatCountVi(stats.couponSavings.redemptions)} lượt dùng mã`}
                icon={<PiggyBank className="h-4 w-4" aria-hidden="true" />}
                accent="text-emerald-700"
              />
              <KpiTile
                label="Hoàn cọc đang chờ"
                value={formatVND(stats.totals.pendingRefundsVnd)}
                detail={`${formatCountVi(stats.refunds.pendingCount)} yêu cầu chờ xử lý`}
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                accent="text-amber-700"
              />
              <KpiTile
                label="Điểm & hạng thành viên"
                value={`${formatCountVi(stats.loyalty.points)} điểm · ${loyaltyTierLabel(stats.loyalty.tier, stats.loyalty.tierLabel)}`}
                detail={
                  stats.loyalty.nextTier
                    ? `Còn ${formatCountVi(stats.loyalty.nextTier.remainingPoints)} điểm đến hạng ${stats.loyalty.nextTier.tierLabel}`
                    : "Đã đạt hạng cao nhất"
                }
                icon={<Award className="h-4 w-4" aria-hidden="true" />}
                accent="text-amber-800"
              />
              <KpiTile
                label="Tổng số đơn hàng"
                value={formatCountVi(stats.totals.orders)}
                detail={`${formatCountVi(stats.totals.activeOrders)} đang xử lý · ${formatCountVi(
                  stats.totals.deliveredOrders,
                )} đã giao · ${formatCountVi(stats.totals.cancelledOrders)} đã hủy`}
                icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
                accent="text-slate-900"
              />
            </section>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="lg:col-span-2">
                <CustomerStatsTrendChart months={stats.months} />
              </div>

              <CustomerStatsDonut
                title="Phân bổ trạng thái đơn hàng"
                hint={`${activeMonths} tháng gần nhất`}
                items={stats.orderStatuses.map((row) => ({
                  label: orderStatusLabel(row.status),
                  value: row.count,
                  color: ORDER_STATUS_COLORS[row.status],
                }))}
                emptyLabel="Chưa có đơn hàng để phân bổ trạng thái."
              />

              <CustomerStatsAmountBars
                title="Trạng thái thanh toán"
                hint="Số giao dịch và giá trị theo trạng thái"
                ariaLabel="Biểu đồ thanh trạng thái thanh toán"
                rows={stats.paymentStatuses.map((row) => ({
                  key: row.status,
                  label: paymentStatusLabel(row.status),
                  count: row.count,
                  amountVnd: row.amountVnd,
                  color: PAYMENT_STATUS_COLORS[row.status],
                }))}
                emptyLabel="Chưa có giao dịch thanh toán nào."
              />

              <CustomerStatsAmountBars
                title="Trạng thái hoàn cọc"
                hint={`Tổng ${formatVND(stats.refunds.totalVnd)} · ${formatCountVi(stats.refunds.totalCount)} yêu cầu`}
                ariaLabel="Biểu đồ thanh trạng thái hoàn cọc"
                rows={stats.refunds.byStatus.map((row) => ({
                  key: row.status,
                  label: refundStatusLabel(row.status),
                  count: row.count,
                  amountVnd: row.amountVnd,
                  color: REFUND_STATUS_COLORS[row.status],
                }))}
                emptyLabel="Chưa có yêu cầu hoàn cọc nào."
              />

              <CustomerStatsMonthlyBars
                months={stats.months}
                field="couponSavingsVnd"
                title="Tiết kiệm từ coupon theo tháng"
                hint="Giá trị giảm giá đã áp dụng trên đơn không hủy"
                ariaLabel="Biểu đồ cột tiết kiệm từ coupon theo tháng"
                emptyLabel="Chưa có khoản tiết kiệm từ coupon trong kỳ này."
                color="#059669"
              />

              <CustomerStatsMonthlyBars
                months={stats.months}
                field="pendingRefundsVnd"
                title="Hoàn cọc phát sinh theo tháng"
                hint="Giá trị hoàn cọc đang chờ (REQUESTED)"
                ariaLabel="Biểu đồ cột hoàn cọc đang chờ theo tháng"
                emptyLabel="Chưa có yêu cầu hoàn cọc trong kỳ này."
                color="#d97706"
              />
            </div>

            {/* Ownership & loyalty highlights */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="ownership-title">
              <h2 id="ownership-title" className="mb-4 flex items-center gap-2 text-sm font-black text-slate-900">
                <Car className="h-4 w-4 text-[#0066CC]" aria-hidden="true" />
                Xe & hoạt động sở hữu
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Xe đã sở hữu</p>
                  <p className="mt-1.5 text-lg font-extrabold tabular-nums text-slate-900">
                    {formatCountVi(stats.ownership.ownedVehicles)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">Đơn đã giao</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Đơn đang xử lý</p>
                  <p className="mt-1.5 text-lg font-extrabold tabular-nums text-slate-900">
                    {formatCountVi(stats.ownership.activeOrders)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">Chưa hoàn tất</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Xe đã lưu</p>
                  <p className="mt-1.5 text-lg font-extrabold tabular-nums text-slate-900">
                    {formatCountVi(stats.ownership.savedVehicles)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">Danh sách yêu thích</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Lịch lái thử</p>
                  <p className="mt-1.5 text-lg font-extrabold tabular-nums text-slate-900">
                    {formatCountVi(stats.ownership.testDrives.total)}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    {stats.ownership.testDrives.byStatus.length > 0
                      ? stats.ownership.testDrives.byStatus
                          .map((row) => `${row.status} ${row.count}`)
                          .join(" · ")
                      : "Chưa có lịch"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Đánh giá xe</p>
                  <p className="mt-1.5 text-lg font-extrabold tabular-nums text-slate-900">
                    {formatCountVi(stats.ownership.reviews.total)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {formatCountVi(stats.ownership.reviews.published)} đang hiển thị
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <Repeat className="h-3 w-3" aria-hidden="true" />
                    Trade-in
                  </p>
                  <p className="mt-1.5 text-base font-extrabold tabular-nums text-emerald-700">
                    {formatVND(stats.tradeIn.totalCreditVnd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {formatCountVi(stats.tradeIn.ordersWithCredit)} đơn áp dụng
                  </p>
                </div>
              </div>

              <div className="mt-5 border-t border-slate-100 pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <Gift className="h-4 w-4" aria-hidden="true" />
                    Voucher đã đổi bằng điểm ({formatCountVi(stats.loyalty.vouchersRedeemed)})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Đã dùng {formatCountVi(stats.loyalty.redeemedPoints)} điểm · Tích lũy{" "}
                    {formatCountVi(stats.loyalty.lifetimePoints)} điểm
                  </span>
                </div>
                {stats.loyalty.recentRedemptions.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs font-semibold text-slate-500">
                    Bạn chưa đổi voucher nào bằng điểm.
                  </p>
                ) : (
                  <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {stats.loyalty.recentRedemptions.map((item) => (
                      <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="break-words text-xs font-bold text-slate-900">{item.rewardLabel}</p>
                          <VoucherBadge status={item.status} />
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {formatVND(item.discountVnd)} · {formatCountVi(item.pointsCost)} điểm
                        </p>
                        {item.couponCode ? (
                          <code className="mt-2 inline-block break-all rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-bold text-[#0066CC]">
                            {item.couponCode}
                          </code>
                        ) : null}
                        <p className="mt-2 text-[11px] text-slate-500">
                          Đổi ngày {formatDateVi(item.createdAt)}
                          {item.expiresAt ? ` · Hạn ${formatDateVi(item.expiresAt)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Tables */}
            <div className="grid grid-cols-1 gap-6">
              <StatsTableShell title="Đơn hàng gần đây" hint="10 đơn mới nhất của tài khoản">
                <table className="min-w-full text-left text-xs">
                  <caption className="sr-only">Danh sách đơn hàng gần đây của bạn</caption>
                  <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-bold">Mã đơn</th>
                      <th scope="col" className="px-4 py-3 font-bold">Trạng thái</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Giá trị</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Giảm giá</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Tiền cọc</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Trade-in</th>
                      <th scope="col" className="px-4 py-3 font-bold">Ngày tạo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.recentOrders.length === 0 ? (
                      <EmptyRow colSpan={7}>Chưa có đơn hàng nào.</EmptyRow>
                    ) : (
                      stats.recentOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/60">
                          <th scope="row" className="whitespace-nowrap px-4 py-3 font-mono font-bold text-[#003F87]">
                            {shortOrderId(order.id)}
                          </th>
                          <td className="px-4 py-3">
                            <OrderBadge status={order.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-extrabold tabular-nums text-slate-900">
                            {formatVND(order.amountVnd)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-emerald-700">
                            {formatVND(order.discountVnd)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                            {formatVND(order.depositVnd)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                            {order.tradeInCreditVnd === null ? "—" : formatVND(order.tradeInCreditVnd)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDateTimeVi(order.createdAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </StatsTableShell>

              <StatsTableShell title="Thanh toán gần đây" hint="10 giao dịch mới nhất của tài khoản">
                <table className="min-w-full text-left text-xs">
                  <caption className="sr-only">Danh sách giao dịch thanh toán gần đây của bạn</caption>
                  <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-bold">Mã đơn</th>
                      <th scope="col" className="px-4 py-3 font-bold">Trạng thái đơn</th>
                      <th scope="col" className="px-4 py-3 font-bold">Thanh toán</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Số tiền</th>
                      <th scope="col" className="px-4 py-3 font-bold">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.recentPayments.length === 0 ? (
                      <EmptyRow colSpan={5}>Chưa có giao dịch thanh toán nào.</EmptyRow>
                    ) : (
                      stats.recentPayments.map((payment) => (
                        <tr key={payment.id} className="hover:bg-slate-50/60">
                          <th scope="row" className="whitespace-nowrap px-4 py-3 font-mono font-bold text-[#003F87]">
                            {shortOrderId(payment.orderId)}
                          </th>
                          <td className="px-4 py-3">
                            <OrderBadge status={payment.orderStatus} />
                          </td>
                          <td className="px-4 py-3">
                            <PaymentBadge status={payment.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-extrabold tabular-nums text-slate-900">
                            {formatVND(payment.amountVnd)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                            {formatDateTimeVi(payment.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </StatsTableShell>

              <StatsTableShell title="Hoàn cọc gần đây" hint="10 yêu cầu hoàn cọc mới nhất của tài khoản">
                <table className="min-w-full text-left text-xs">
                  <caption className="sr-only">Danh sách yêu cầu hoàn cọc gần đây của bạn</caption>
                  <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-bold">Mã đơn</th>
                      <th scope="col" className="px-4 py-3 font-bold">Trạng thái đơn</th>
                      <th scope="col" className="px-4 py-3 font-bold">Hoàn cọc</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Số tiền</th>
                      <th scope="col" className="px-4 py-3 font-bold">Lý do</th>
                      <th scope="col" className="px-4 py-3 font-bold">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.recentRefunds.length === 0 ? (
                      <EmptyRow colSpan={6}>Chưa có yêu cầu hoàn cọc nào.</EmptyRow>
                    ) : (
                      stats.recentRefunds.map((refund) => (
                        <tr key={refund.id} className="hover:bg-slate-50/60">
                          <th scope="row" className="whitespace-nowrap px-4 py-3 font-mono font-bold text-[#003F87]">
                            {shortOrderId(refund.orderId)}
                          </th>
                          <td className="px-4 py-3">
                            <OrderBadge status={refund.orderStatus} />
                          </td>
                          <td className="px-4 py-3">
                            <RefundBadge status={refund.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-extrabold tabular-nums text-slate-900">
                            {formatVND(refund.amountVnd)}
                          </td>
                          <td className="max-w-[220px] px-4 py-3 text-slate-600">
                            <span className="line-clamp-2 break-words">{refund.reason || "—"}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                            {formatDateTimeVi(refund.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </StatsTableShell>
            </div>

            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Dữ liệu chỉ thuộc tài khoản của bạn
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Kỳ {activeMonths} tháng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <XCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Đơn hủy không tính vào chi tiêu
              </span>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
