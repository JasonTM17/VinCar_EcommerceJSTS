"use client";

/** Formats a VND money string (BigInt is serialized to string by the API). */
export const vnd = (value: string) => `${Number(value).toLocaleString("vi-VN")} ₫`;

/** Auth token stored by the login page. */
export const sellerToken = () => localStorage.getItem("autonova_token");

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

export const formatDateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

/** Order row returned by GET /selling/orders (subset of fields used by the UI). */
export type SellerOrder = {
  id: string;
  status: string;
  amountVnd: string;
  discountVnd: string;
  depositVnd: string;
  createdAt: string;
  couponRedemption?: { coupon: { code: string } } | null;
};

/** Compact order row embedded in GET /selling/overview (no deposit/coupon data). */
export type SellerOverviewOrder = {
  id: string;
  status: string;
  amountVnd: string;
  discountVnd: string;
  createdAt: string;
};

/** Test drive row returned by GET /selling/test-drives (from today onward). */
export type SellerTestDrive = {
  id: string;
  slot: { date: string; startTime: string };
  user: { name: string };
};

export type SellerOverview = {
  dealer: { id: string; name: string; province: string; city: string; status: string };
  orders: {
    total: number;
    byStatus: Record<string, number>;
    depositPaid: number;
    delivered: number;
    cancelled: number;
  };
  money: {
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    balanceVnd: string;
    pendingPayoutsVnd: string;
  };
  inventory: {
    inStock: number;
    inTransit: number;
    preorder: number;
    reserved: number;
    allocated: number;
    sold: number;
  };
  testDrives: { upcoming: number; total: number };
  recentOrders: SellerOverviewOrder[];
};

export type SellerPayout = {
  id: string;
  periodStart: string;
  periodEnd: string;
  amountVnd: string;
  status: string;
  note?: string | null;
  createdAt: string;
};

export type MonthlyRevenue = {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
};

const ORDER_STATUS_STYLES: Record<string, string> = {
  PENDING_DEPOSIT: "bg-amber-50 text-amber-700 border-amber-200",
  DEPOSIT_PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  DELIVERED: "bg-blue-50 text-blue-700 border-blue-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

const PAYOUT_STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  APPROVED: "bg-blue-50 text-blue-700 border-blue-200",
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-red-50 text-red-700 border-red-200",
};

const FALLBACK_BADGE_STYLE = "bg-slate-100 text-slate-600 border-slate-200";

function StatusBadge({ status, styles }: { status: string; styles: Record<string, string> }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
        styles[status] ?? FALLBACK_BADGE_STYLE
      }`}
    >
      {status}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: string }) {
  return <StatusBadge status={status} styles={ORDER_STATUS_STYLES} />;
}

export function PayoutStatusBadge({ status }: { status: string }) {
  return <StatusBadge status={status} styles={PAYOUT_STATUS_STYLES} />;
}
