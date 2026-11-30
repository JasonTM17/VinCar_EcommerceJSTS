"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar, Button, ConfigProvider, Layout, Menu, Space, Tag, theme } from "antd";
import type { MenuProps } from "antd";
import { LogoutOutlined, ShopOutlined } from "@ant-design/icons";
import { useAuth } from "@/hooks/useAuth";

/* ------------------------------------------------------------------ */
/* Formatting helpers (vi-VN)                                          */
/* ------------------------------------------------------------------ */

/** Formats a VND money string (BigInt is serialized to string by the API). */
export const vnd = (value: string) => `${Number(value).toLocaleString("vi-VN")} ₫`;

/** Auth token stored by the login page. */
export const sellerToken = () => localStorage.getItem("autonova_token");

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

export const formatDateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

/** vi-VN grouping for plain counters shown next to money values. */
export const count = (value: number) => value.toLocaleString("vi-VN");

/** 'YYYY-MM' -> 'MM/yyyy' (vi-VN), anything else stays as-is. */
export function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return match ? `${match[2]}/${match[1]}` : month;
}

/** Compact id shown in mono table cells: last 8 characters of the raw id. */
export function shortId(id: string): string {
  return id.slice(-8);
}

/* ------------------------------------------------------------------ */
/* API row types (payload shapes — do not change)                      */
/* ------------------------------------------------------------------ */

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
/* Status chips — ONE shared color mapping for the whole portal        */
/* ------------------------------------------------------------------ */

/** Shared status → antd Tag color mapping (orders, payouts, test drives, …). */
const STATUS_TAG_COLORS: Record<string, string> = {
  // green — healthy / successful
  RUNNING: "green",
  ACTIVE: "green",
  SUCCEEDED: "green",
  PAID: "green",
  PROCESSED: "green",
  // gold — waiting on an action
  PENDING: "gold",
  PENDING_DEPOSIT: "gold",
  REQUESTED: "gold",
  CREATED: "gold",
  // blue — approved / in progress
  APPROVED: "blue",
  DEPOSIT_PAID: "blue",
  ALLOCATED: "blue",
  DELIVERED: "blue",
  CONFIRMED: "blue",
  // default — inactive / hidden
  PAUSED: "default",
  DISABLED: "default",
  HIDDEN: "default",
  DRAFT: "default",
  // red — dead ends
  CANCELLED: "red",
  REJECTED: "red",
  FAILED: "red",
  EXPIRED: "red",
};

/** The single status chip helper reused by every seller page. */
export function statusTag(status: string) {
  return <Tag color={STATUS_TAG_COLORS[status] ?? "default"}>{status}</Tag>;
}

/* ------------------------------------------------------------------ */
/* Seller header (antd Layout) with active-route highlighting          */
/* ------------------------------------------------------------------ */

const SELLER_MENU_ITEMS: MenuProps["items"] = [
  { key: "/seller", label: <Link href="/seller">Tổng quan</Link> },
  { key: "/seller/orders", label: <Link href="/seller/orders">Đơn hàng</Link> },
  { key: "/seller/payouts", label: <Link href="/seller/payouts">Thanh toán</Link> },
  { key: "/", label: <Link href="/">Về cửa hàng</Link> },
];

/**
 * Active route for the header menu. "/seller" is exact-only so it does not
 * stay highlighted on child routes (same rule as the previous portal nav).
 */
function activeMenuKey(pathname: string): string {
  if (pathname === "/seller") return "/seller";
  if (pathname === "/seller/orders" || pathname.startsWith("/seller/orders/")) {
    return "/seller/orders";
  }
  if (pathname === "/seller/payouts" || pathname.startsWith("/seller/payouts/")) {
    return "/seller/payouts";
  }
  return "";
}

/**
 * Dark antd header for the seller portal: brand on the left, horizontal
 * Menu (Tổng quan / Đơn hàng / Thanh toán / Về cửa hàng) with the active
 * route rendered as a solid colorPrimary chip. Uses a nested ConfigProvider
 * (dark algorithm + colorPrimary #003F87) so the header theme is isolated
 * from the light page content below it.
 */
export function SellerHeader() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { user, logout } = useAuth();
  const selectedKey = activeMenuKey(pathname);

  return (
    <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: { colorPrimary: "#003F87" } }}>
      <Layout.Header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          display: "flex",
          alignItems: "center",
          gap: 16,
          paddingInline: 24,
          color: "#F5F3EE",
        }}
      >
        <Link
          href="/seller"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            color: "#F5F3EE",
            whiteSpace: "nowrap",
          }}
        >
          <ShopOutlined style={{ fontSize: 20, color: "#60A5FA" }} />
          <span style={{ fontSize: 16, fontWeight: 800, color: "#F5F3EE" }}>
            Cổng người bán <span style={{ opacity: 0.45 }}>·</span> Lạc Việt EV
          </span>
        </Link>
        <Menu
          mode="horizontal"
          theme="dark"
          items={SELLER_MENU_ITEMS}
          selectedKeys={selectedKey ? [selectedKey] : []}
          style={{ flex: 1, minWidth: 0, background: "transparent", borderBottom: "none" }}
        />
        {user ? (
          <Space size={8} align="center" style={{ flexShrink: 0 }}>
            <Avatar size={28} style={{ backgroundColor: "#0066CC", fontSize: 12, fontWeight: 800 }}>
              {user.name.slice(0, 1).toUpperCase()}
            </Avatar>
            <span className="hidden max-w-32 truncate text-xs font-semibold text-slate-200 sm:inline">
              {user.name}
            </span>
            <Button
              type="text"
              size="small"
              aria-label="Đăng xuất"
              style={{ color: "#e2e8f0" }}
              icon={<LogoutOutlined />}
              onClick={() => {
                logout();
                router.push("/login");
              }}
            />
          </Space>
        ) : null}
      </Layout.Header>
    </ConfigProvider>
  );
}

/**
 * Client-side Ant Design Layout shell for the seller portal so Layout.Content
 * stays behind a "use client" boundary instead of being evaluated in an RSC layout.
 */
export function SellerShell({ children }: { children: React.ReactNode }) {
  return (
    <Layout style={{ minHeight: "100vh", background: "#f1f5f9" }}>
      <SellerHeader />
      <Layout.Content>
        <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{children}</div>
      </Layout.Content>
    </Layout>
  );
}
