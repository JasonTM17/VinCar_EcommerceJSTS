"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Alert, Avatar, Button, ConfigProvider, Layout, Menu, Select, Space, Tag, theme, Typography } from "antd";
import type { MenuProps } from "antd";
import { DashboardOutlined, HomeOutlined, LogoutOutlined, ShopOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { statusLabelVi } from "@/components/admin/antd/StatusTag";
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
export const sellerToken = () => localStorage.getItem(STORAGE_KEYS.token);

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

export type DealerOption = { id: string; name: string; province?: string; city?: string };

const SELLER_SCOPE_STORAGE_KEY = STORAGE_KEYS.sellerScopeDealer;

/**
 * Resolves dealer scope across `/seller`, `/seller/orders`, `/seller/service`,
 * `/seller/trade-in`, `/seller/stats`, `/seller/inventory`, and `/seller/payouts`:
 * - SELLER uses their JWT-bound dealer directly (needsManagerScope = false).
 * - ADMIN may inspect any active showroom.
 * - DEALER_MANAGER is locked to the dealer bound to their account. The binding
 *   is resolved through an UNPARAMETERIZED `/selling/overview` call because the
 *   backend applies the same dealer-scope rule there; foreign URL/storage ids
 *   are discarded and surfaced as a Vietnamese notice instead of being probed.
 *
 * The hook is fail-closed: if the scope cannot be resolved it returns
 * `ready=false`, an empty dealer list, and `scopeError`. Pages must not fire a
 * scoped `/selling/*` request in that state (and must never fall back to a
 * hard-coded dealer id).
 */
export function useSellerDealerScope() {
  const { user } = useAuth();
  const needsManagerScope = user?.role === "ADMIN" || user?.role === "DEALER_MANAGER";
  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [dealerId, setDealerId] = useState<string>("");
  const [ready, setReady] = useState<boolean>(false);
  const [scopeError, setScopeError] = useState<string>("");
  const [scopeNotice, setScopeNotice] = useState<string>("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    if (!needsManagerScope) {
      setDealers([]);
      setDealerId("");
      setScopeError("");
      setScopeNotice("");
      setReady(true);
      return;
    }

    const role = user.role;
    let cancelled = false;
    setReady(false);
    setDealers([]);
    setDealerId("");
    setScopeError("");
    setScopeNotice("");

    async function resolveScope() {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlDealer = params.get("dealerId") ?? "";
        const stored = localStorage.getItem(SELLER_SCOPE_STORAGE_KEY) ?? "";
        const requested = urlDealer || stored;
        let rows: DealerOption[] = [];
        let picked = "";
        let notice = "";

        if (role === "DEALER_MANAGER") {
          // resolveDealerId() on the API pins DEALER_MANAGER to their bound
          // dealer when dealerId is absent. Never trust URL/localStorage here.
          const overview = await apiFetch<SellerOverview>("/selling/overview", { token: sellerToken() });
          rows = [overview.dealer];
          picked = overview.dealer.id;
          if (requested && requested !== picked) {
            notice = "Tài khoản quản lý đại lý chỉ xem được phòng trưng bày được gán; hệ thống đã chuyển về phòng trưng bày của bạn.";
          }
        } else {
          const list = await apiFetch<DealerOption[]>("/dealers");
          rows = (Array.isArray(list) ? list : []).filter((dealer) => dealer?.id && dealer?.name);
          if (rows.length === 0) {
            if (!cancelled) {
              setScopeError("Chưa có phòng trưng bày hoạt động để giám sát. Vui lòng tạo hoặc kích hoạt đại lý trước.");
            }
            return;
          }
          picked =
            (urlDealer && rows.some((d) => d.id === urlDealer) && urlDealer) ||
            (stored && rows.some((d) => d.id === stored) && stored) ||
            rows[0].id;
        }

        if (cancelled || !picked) return;
        setDealers(rows);
        setDealerId(picked);
        setScopeNotice(notice);
        localStorage.setItem(SELLER_SCOPE_STORAGE_KEY, picked);
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        setDealers([]);
        setDealerId("");
        setReady(false);
        setScopeError(
          apiErrorMessageVi(err, {
            403:
              role === "DEALER_MANAGER"
                ? "Tài khoản quản lý đại lý chưa được gắn với phòng trưng bày hợp lệ. Vui lòng liên hệ quản trị viên."
                : "Tài khoản hiện tại không thể xác định phạm vi phòng trưng bày.",
          }),
        );
      }
    }

    void resolveScope();
    return () => {
      cancelled = true;
    };
  }, [user, needsManagerScope, reloadKey]);

  const selectDealer = (nextId: string) => {
    // The manager picker is display-only. Guard the state transition as well
    // so a stale option or console-driven event cannot widen the client scope.
    if (user?.role === "DEALER_MANAGER") return;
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
    scopeError,
    scopeNotice,
    retryScope: () => setReloadKey((value) => value + 1),
    ready: needsManagerScope ? ready && Boolean(dealerId) && !scopeError : Boolean(user),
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
  locked = false,
  notice = "",
  error = "",
  onRetry,
}: {
  dealers: DealerOption[];
  dealerId: string;
  onSelect: (id: string) => void;
  locked?: boolean;
  notice?: string;
  error?: string;
  onRetry?: () => void;
}) {
  if (error) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không xác định được phạm vi phòng trưng bày"
        description={error}
        action={
          onRetry ? (
            <Button size="small" onClick={onRetry}>
              Thử lại
            </Button>
          ) : undefined
        }
      />
    );
  }
  if (dealers.length === 0) return null;
  return (
    <div className="space-y-2">
      {notice && <Alert type="warning" showIcon title={notice} />}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-700">
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            Chế độ giám sát đại lý
          </Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {locked ? "Phòng trưng bày được gán:" : "Đang xem số liệu bán hàng theo phòng trưng bày:"}
          </Typography.Text>
        </div>
        <Select
          value={dealerId}
          onChange={onSelect}
          options={dealers.map((d) => ({ label: d.name, value: d.id }))}
          style={{ minWidth: 260 }}
          disabled={locked}
          aria-label={locked ? "Phòng trưng bày được gán" : "Chọn phòng trưng bày theo dõi"}
        />
      </div>
    </div>
  );
}

/** True when manager scope resolution failed and selling data must stay hidden. */
export function isSellerScopeBlocked(scope: Pick<ReturnType<typeof useSellerDealerScope>, "needsManagerScope" | "scopeError">) {
  return scope.needsManagerScope && Boolean(scope.scopeError);
}

/** Single wiring point for the showroom picker/error/notice across seller pages. */
export function DealerScopeGate({ scope }: { scope: ReturnType<typeof useSellerDealerScope> }) {
  if (!scope.needsManagerScope) return null;
  return (
    <DealerScopeBar
      dealers={scope.dealers}
      dealerId={scope.dealerId}
      onSelect={scope.selectDealer}
      locked={scope.role === "DEALER_MANAGER"}
      notice={scope.scopeNotice}
      error={scope.scopeError}
      onRetry={scope.retryScope}
    />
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
  /** AT_DEALER on every legacy row; AT_HOME means staff drive out to the customer. */
  deliveryMode?: string;
  homeAddress?: string | null;
  homeWard?: string | null;
  homeDistrict?: string | null;
  homeCity?: string | null;
};

/** vi-VN badge copy for the delivery mode — raw enum codes never render. */
export const TEST_DRIVE_MODE_LABEL: Record<string, string> = {
  AT_DEALER: "Tại showroom",
  AT_HOME: "Tại nhà",
};

/** One-line customer address for an AT_HOME row; empty string when nothing usable is stored. */
export function testDriveHomeAddressLine(drive: SellerTestDrive): string {
  return [drive.homeAddress, drive.homeWard, drive.homeDistrict, drive.homeCity]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter((part) => part.length > 0)
    .join(", ");
}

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
  const key = status.trim().toUpperCase();
  return <Tag color={STATUS_TAG_COLORS[key] ?? "default"}>{statusLabelVi(key)}</Tag>;
}

/* ------------------------------------------------------------------ */
/* Seller header (antd Layout) with active-route highlighting          */
/* ------------------------------------------------------------------ */

// Plain labels: rc-menu renders role=menuitem, so embedding <Link> would nest
// an anchor inside the menuitem (two tab stops) and duplicate announcements.
const SELLER_MENU_ITEMS: MenuProps["items"] = [
  { key: "/seller", label: "Tổng quan" },
  { key: "/seller/orders", label: "Đơn hàng" },
  { key: "/seller/service", label: "Bảo dưỡng" },
  { key: "/seller/trade-in", label: "Thu cũ đổi mới" },
  { key: "/seller/stats", label: "Hiệu suất" },
  { key: "/seller/inventory", label: "Tồn kho" },
  { key: "/seller/payouts", label: "Thanh toán" },
  { key: "/", label: "Về cửa hàng" },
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
  if (pathname === "/seller/service" || pathname.startsWith("/seller/service/")) {
    return "/seller/service";
  }
  if (pathname === "/seller/trade-in" || pathname.startsWith("/seller/trade-in/")) {
    return "/seller/trade-in";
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
      ? [{ key: "/admin", icon: <DashboardOutlined />, label: "Bảng Quản trị" }]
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
          gap: 12,
          paddingInline: "clamp(12px, 4vw, 24px)",
          color: "#F5F3EE",
        }}
      >
        <Link
          href="/seller"
          aria-label="Cổng người bán Lạc Việt EV"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            color: "#F5F3EE",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          <ShopOutlined style={{ fontSize: 20, color: "#60A5FA" }} />
          <span className="hidden min-[440px]:inline" style={{ fontSize: 16, fontWeight: 800, color: "#F5F3EE" }}>
            Cổng người bán
            <span className="hidden md:inline">
              {" "}
              <span style={{ opacity: 0.45 }}>·</span> Lạc Việt EV
            </span>
          </span>
        </Link>
        <Menu
          mode="horizontal"
          theme="dark"
          items={menuItems}
          selectedKeys={selectedKey ? [selectedKey] : []}
          onClick={({ key }) => {
            if (key !== pathname) router.push(key);
          }}
          style={{ flex: 1, minWidth: 0, overflow: "hidden", background: "transparent", borderBottom: "none" }}
        />
        <Link
          href="/"
          aria-label="Về cửa hàng"
          title="Về cửa hàng"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E10]"
        >
          <HomeOutlined style={{ fontSize: 18 }} aria-hidden />
        </Link>
        {user ? (
          <Space size={8} align="center" style={{ flexShrink: 0 }}>
            {(user.role === "ADMIN" || user.role === "DEALER_MANAGER" || user.role === "SELLER") && (
              <span className="hidden sm:inline-flex">
                <Tag color={user.role === "ADMIN" ? "blue" : user.role === "DEALER_MANAGER" ? "cyan" : "green"} style={{ marginInlineEnd: 0 }}>
                  {user.role === "ADMIN" ? "Quản trị viên" : user.role === "DEALER_MANAGER" ? "Quản lý đại lý" : "Người bán"}
                </Tag>
              </span>
            )}
            <Avatar size={28} style={{ backgroundColor: "#0066CC", fontSize: 12, fontWeight: 800 }}>
              {user.name.slice(0, 1).toUpperCase()}
            </Avatar>
            <span className="hidden max-w-32 truncate text-xs font-semibold text-slate-200 sm:inline">
              {user.name}
            </span>
            <Button
              type="text"
              aria-label="Đăng xuất"
              style={{ color: "#e2e8f0", minWidth: 44, minHeight: 44 }}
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

/** Page labels used for the document's single h1 and seller route headings. */
const SELLER_PAGE_TITLES: Record<string, string> = {
  "/seller": "Tổng quan",
  "/seller/orders": "Đơn hàng",
  "/seller/service": "Bảo dưỡng",
  "/seller/trade-in": "Thu cũ đổi mới",
  "/seller/stats": "Hiệu suất",
  "/seller/inventory": "Tồn kho",
  "/seller/payouts": "Thanh toán",
};

function sellerPageTitle(pathname: string): string {
  if (SELLER_PAGE_TITLES[pathname]) return SELLER_PAGE_TITLES[pathname];
  const match = Object.keys(SELLER_PAGE_TITLES)
    .filter((href) => href !== "/seller")
    .sort((a, b) => b.length - a.length)
    .find((href) => pathname === href || pathname.startsWith(`${href}/`));
  return match ? SELLER_PAGE_TITLES[match] : "Cổng người bán";
}

/**
 * Client-side Ant Design Layout shell for the seller portal so Layout.Content
 * stays behind a "use client" boundary instead of being evaluated in an RSC layout.
 */
export function SellerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/seller";
  return (
    <Layout className="seller-portal" style={{ minHeight: "100vh", background: "#f1f5f9" }}>
      <a href="#seller-main" className="skip-link">
        Bỏ qua tới nội dung chính
      </a>
      <SellerHeader />
      <Layout.Content id="seller-main" tabIndex={-1} style={{ outline: "none" }}>
        <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <h1 className="sr-only">{sellerPageTitle(pathname)}</h1>
          {children}
        </div>
      </Layout.Content>
    </Layout>
  );
}
