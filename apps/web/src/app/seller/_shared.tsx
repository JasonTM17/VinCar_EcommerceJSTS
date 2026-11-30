"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Formats a VND money string (BigInt is serialized to string by the API). */
export const vnd = (value: string) => `${Number(value).toLocaleString("vi-VN")} ₫`;

/** Auth token stored by the login page. */
export const sellerToken = () => localStorage.getItem("autonova_token");

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

export const formatDateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

/** vi-VN grouping for plain counters shown next to money values. */
export const count = (value: number) => value.toLocaleString("vi-VN");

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

/* ------------------------------------------------------------------ */
/* Status badges — ONE shared color mapping for the whole portal       */
/* ------------------------------------------------------------------ */

const EMERALD_BADGE = "bg-emerald-50 text-emerald-700 border-emerald-200";
const AMBER_BADGE = "bg-amber-50 text-amber-700 border-amber-200";
const SKY_BADGE = "bg-sky-50 text-sky-700 border-sky-200";
const SLATE_BADGE = "bg-slate-100 text-slate-600 border-slate-200";
const RED_BADGE = "bg-red-50 text-red-700 border-red-200";

/** Shared status → color mapping (orders, payouts, test drives, …). */
const STATUS_BADGE_STYLES: Record<string, string> = {
  // emerald — healthy / successful
  RUNNING: EMERALD_BADGE,
  ACTIVE: EMERALD_BADGE,
  SUCCEEDED: EMERALD_BADGE,
  PAID: EMERALD_BADGE,
  PROCESSED: EMERALD_BADGE,
  // amber — waiting on an action
  PENDING: AMBER_BADGE,
  PENDING_DEPOSIT: AMBER_BADGE,
  REQUESTED: AMBER_BADGE,
  CREATED: AMBER_BADGE,
  // sky — approved / in progress
  APPROVED: SKY_BADGE,
  DEPOSIT_PAID: SKY_BADGE,
  ALLOCATED: SKY_BADGE,
  DELIVERED: SKY_BADGE,
  CONFIRMED: SKY_BADGE,
  // slate — inactive / hidden
  PAUSED: SLATE_BADGE,
  DISABLED: SLATE_BADGE,
  HIDDEN: SLATE_BADGE,
  DRAFT: SLATE_BADGE,
  // red — dead ends
  CANCELLED: RED_BADGE,
  REJECTED: RED_BADGE,
  FAILED: RED_BADGE,
  EXPIRED: RED_BADGE,
};

/** The single badge helper reused by every seller page. */
export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
        STATUS_BADGE_STYLES[status] ?? SLATE_BADGE
      }`}
    >
      {status}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Loading skeletons — same layout as the real content                */
/* ------------------------------------------------------------------ */

/** Generic pulsing block; pass width/height/rounding classes for the shape. */
export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-slate-200 ${className}`} />;
}

/** KPI card skeleton grid with the same card shape as the loaded one. */
export function SkeletonKpiCards({
  count: cardCount = 5,
  className = "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={`grid gap-4 ${className}`}>
      {Array.from({ length: cardCount }, (_, index) => (
        <div key={index} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="h-8 w-8 rounded-lg" />
          </div>
          <SkeletonBlock className="mt-3 h-6 w-28" />
        </div>
      ))}
    </div>
  );
}

/** Pulsing <tr> rows to render inside an existing table <tbody>. */
export function SkeletonTableRows({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} className="border-t border-slate-100">
          {Array.from({ length: cols }, (_, col) => (
            <td key={col} className="px-3 py-3">
              <SkeletonBlock className="h-4 w-full max-w-[120px]" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Empty states — friendly, never a bare empty table                  */
/* ------------------------------------------------------------------ */

/** Shared empty state: icon + title + one-line hint on how to get data. */
export function EmptyState({
  icon,
  title,
  hint,
  className = "",
}: {
  icon: string;
  title: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center ${className}`}>
      <span className="material-symbols-outlined text-4xl text-slate-300" aria-hidden="true">
        {icon}
      </span>
      <p className="text-sm font-bold text-slate-700">{title}</p>
      {hint ? <p className="max-w-md text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Seller navigation with active-route highlighting                   */
/* ------------------------------------------------------------------ */

export type SellerNavLink = { href: string; label: string };

/** "/seller" is exact-only so it does not stay active on child routes. */
function isLinkActive(pathname: string, href: string): boolean {
  if (href === "/seller") return pathname === "/seller";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Header nav links for the seller portal; highlights the active route. */
export function SellerNavLinks({
  links,
  variant,
}: {
  links: SellerNavLink[];
  variant: "desktop" | "mobile";
}) {
  const pathname = usePathname() ?? "";

  if (variant === "mobile") {
    return (
      <nav
        className="flex items-center gap-2 overflow-x-auto border-t border-slate-100 px-4 py-2.5 text-xs font-semibold md:hidden"
        aria-label="Điều hướng cổng người bán"
      >
        {links.map((link) => {
          const active = isLinkActive(pathname, link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]/60 ${
                active
                  ? "bg-[#003F87] text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      className="hidden items-center gap-7 text-sm font-semibold md:flex"
      aria-label="Điều hướng cổng người bán"
    >
      {links.map((link) => {
        const active = isLinkActive(pathname, link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`border-b-2 pb-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]/60 ${
              active
                ? "border-[#00B4D8] text-[#003F87]"
                : "border-transparent text-slate-800 hover:text-[#003F87]"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
