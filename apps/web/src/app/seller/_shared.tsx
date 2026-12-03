"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar, Button, ConfigProvider, Layout, Menu, Select, Space, Tag, theme, Typography } from "antd";
import type { MenuProps } from "antd";
import { DashboardOutlined, LogoutOutlined, ShopOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";

/* ------------------------------------------------------------------ */
/* Formatting helpers (vi-VN)                                          */
/* ------------------------------------------------------------------ */

/**
 * BigInt-safe VND display. The API serializes money BigInt as string; integer
 * digit strings are parsed via BigInt so no precision is lost through float.
 */
export const vnd = (value: string | number | bigint | null | undefined) => {
  if (value === null || value === undefined || value === "") return "0 ₫";
  let amount: bigint;
  if (typeof value === "bigint") amount = value;
  else if (typeof value === "number") amount = BigInt(Math.trunc(value));
  else if (/^-?\d+$/.test(value.trim())) amount = BigInt(value.trim());
  else {
    const parsed = Number(value);
    amount = Number.isFinite(parsed) ? BigInt(Math.trunc(parsed)) : 0n;
  }
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
};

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

/** Downloads an array of string/number rows as UTF-8 BOM CSV for Excel. */
export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const escapeCell = (v: string | number | null | undefined) => {
    let s = String(v ?? "");
    // Neutralize CSV formula injection: cells starting with = + - @ or tab
    // would be evaluated as formulas by spreadsheet apps — prefix with '.
    if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export type DealerOption = { id: string; name: string; province?: string; city?: string };

const SELLER_SCOPE_STORAGE_KEY = "autonova_seller_scope_dealer";

/**
 * Resolves dealer scope across `/seller`, `/seller/orders`, and `/seller/payouts`:
 * - SELLER uses their JWT-bound dealer directly (needsManagerScope = false).
 * - ADMIN / DEALER_MANAGER pick which dealer showroom to inspect via URL `?dealerId=`
 *   or persisted localStorage preference.
 */
export function useSellerDealerScope() {
  const { user } = useAuth();
  const needsManagerScope = user?.role === "ADMIN" || user?.role === "DEALER_MANAGER";
  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [dealerId, setDealerId] = useState<string>("");
  const [ready, setReady] = useState<boolean>(false);

  useEffect(() => {
    if (!user) return;
    if (!needsManagerScope) {
      setReady(true);
      return;
    }
    let cancelled = false;
    apiFetch<DealerOption[]>("/dealers")
      .then((list) => {
        if (cancelled) return;
        const rows = Array.isArray(list) ? list : [];
        setDealers(rows);
        const urlDealer = new URLSearchParams(window.location.search).get("dealerId") ?? "";
        const stored = localStorage.getItem(SELLER_SCOPE_STORAGE_KEY) ?? "";
        const picked =
          (urlDealer && rows.some((d) => d.id === urlDealer) && urlDealer) ||
          (stored && rows.some((d) => d.id === stored) && stored) ||
          rows[0]?.id ||
          "dealer-hcm";
        setDealerId(picked);
        localStorage.setItem(SELLER_SCOPE_STORAGE_KEY, picked);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setDealerId("dealer-hcm");
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, needsManagerScope]);

  const selectDealer = (nextId: string) => {
    setDealerId(nextId);
    if (typeof window !== "undefined") {
      localStorage.setItem(SELLER_SCOPE_STORAGE_KEY, nextId);
    }
  };

  return {
    role: user?.role ?? null,
    needsManagerScope,
    dealers,
    dealerId,
    selectDealer,
    ready: needsManagerScope ? ready && Boolean(dealerId) : Boolean(user),
  };
}

/** Appends `dealerId` for ADMIN / DEALER_MANAGER callers of `/selling/*`. */
export function buildSellingPath(
  path: string,
  dealerId: string | undefined,
  params?: Record<string, string | number | undefined>,
): string {
  const sp = new URLSearchParams();
  if (dealerId) sp.set("dealerId", dealerId);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}

export function DealerScopeBar({
  dealers,
  dealerId,
  onSelect,
}: {
  dealers: DealerOption[];
  dealerId: string;
  onSelect: (id: string) => void;
}) {
  if (dealers.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5">
      <div className="flex items-center gap-2 text-xs text-slate-700">
        <Tag color="blue" style={{ marginInlineEnd: 0 }}>
          Chế độ Giám sát Đại lý
        </Tag>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Đang xem số liệu bán hàng theo từng Showroom:
        </Typography.Text>
      </div>
      <Select
        value={dealerId}
        onChange={onSelect}
        options={dealers.map((d) => ({ label: d.name, value: d.id }))}
        style={{ minWidth: 260 }}
        aria-label="Chọn showroom theo dõi"
      />
    </div>
  );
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
  { key: "/seller/stats", label: <Link href="/seller/stats">Hiệu suất</Link> },
  { key: "/seller/inventory", label: <Link href="/seller/inventory">Tồn kho</Link> },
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
  if (pathname === "/seller/stats" || pathname.startsWith("/seller/stats/")) {
    return "/seller/stats";
  }
  if (pathname === "/seller/inventory" || pathname.startsWith("/seller/inventory/")) {
    return "/seller/inventory";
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
  const canViewAdmin = user?.role === "ADMIN" || user?.role === "DEALER_MANAGER";
  const menuItems: MenuProps["items"] = [
    ...SELLER_MENU_ITEMS!,
    ...(canViewAdmin
      ? [{ key: "/admin", icon: <DashboardOutlined />, label: <Link href="/admin">Bảng Quản trị</Link> }]
      : []),
  ];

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
          items={menuItems}
          selectedKeys={selectedKey ? [selectedKey] : []}
          style={{ flex: 1, minWidth: 0, background: "transparent", borderBottom: "none" }}
        />
        {user ? (
          <Space size={8} align="center" style={{ flexShrink: 0 }}>
            <Tag color={user.role === "ADMIN" ? "blue" : user.role === "DEALER_MANAGER" ? "cyan" : "green"} style={{ marginInlineEnd: 0 }}>
              {user.role === "ADMIN" ? "Admin" : user.role === "DEALER_MANAGER" ? "Quản lý đại lý" : "Seller"}
            </Tag>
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
