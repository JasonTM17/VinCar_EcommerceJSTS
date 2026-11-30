"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar, Button, Card, Grid, Layout, Menu, Spin, Tag, Typography } from "antd";
import { LockOutlined, LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, ShopOutlined } from "@ant-design/icons";
import { useAuth } from "@/hooks/useAuth";
import { ADMIN_NAV_ITEMS } from "./admin-nav";

const { Header, Sider, Content } = Layout;

const ADMIN_ROLES = new Set(["ADMIN", "DEALER_MANAGER"]);

function pageTitle(pathname: string): string {
  const item = [...ADMIN_NAV_ITEMS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((entry) => (entry.exact ? pathname === entry.href : pathname === entry.href || pathname.startsWith(`${entry.href}/`)));
  return item?.label ?? "Quản trị";
}

function isActive(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, token, loading, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const screens = Grid.useBreakpoint();
  const isMobile = screens.lg === false;
  const authorized = !!token && !!user && ADMIN_ROLES.has(user.role);

  useEffect(() => {
    if (!loading && !token) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, token, router, pathname]);

  const visibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => !item.roles || (user?.role ? item.roles.includes(user.role) : false)),
    [user?.role],
  );

  const menuItems = useMemo(
    () => [
      ...visibleNavItems.map((item) => ({
        key: item.href,
        icon: <item.antdIcon />,
        label: <Link href={item.href}>{item.label}</Link>,
      })),
      { type: "divider" as const, key: "admin-nav-divider" },
      {
        key: "/",
        icon: <ShopOutlined />,
        label: <Link href="/">Cửa hàng</Link>,
      },
    ],
    [visibleNavItems],
  );

  const selectedKey = useMemo(() => {
    const item = [...ADMIN_NAV_ITEMS]
      .sort((a, b) => b.href.length - a.href.length)
      .find((entry) => isActive(pathname, entry.href, entry.exact));
    return item?.href ?? "";
  }, [pathname]);

  if (loading || (!token && typeof window === "undefined")) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100">
        <Spin size="large" aria-label="Đang tải" />
      </main>
    );
  }

  if (!token) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <Typography.Text type="secondary" strong>
          Đang chuyển đến đăng nhập…
        </Typography.Text>
      </main>
    );
  }

  if (!authorized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <Card className="w-full max-w-md text-center" styles={{ body: { padding: 32 } }}>
          <LockOutlined style={{ fontSize: 48, color: "#94a3b8" }} aria-hidden="true" />
          <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
            Không có quyền truy cập
          </Typography.Title>
          <Typography.Text type="secondary">Tài khoản hiện tại không thuộc nhóm quản trị.</Typography.Text>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/">
              <Button>Cửa hàng</Button>
            </Link>
            <Button
              type="primary"
              onClick={() => {
                logout();
                router.push(`/login?next=${encodeURIComponent(pathname)}`);
              }}
            >
              Đổi tài khoản
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  return (
    <Layout style={{ background: "#f1f5f9", minHeight: "100vh" }}>
      <Sider
        theme="dark"
        width={224}
        collapsible
        collapsed={collapsed}
        onCollapse={(value) => setCollapsed(value)}
        breakpoint="lg"
        collapsedWidth={isMobile ? 0 : 80}
        style={{ position: "sticky", top: 0, height: "100vh", overflow: "auto" }}
      >
        <Link href="/admin" className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
          <img
            src="/assets/cars/ev-brand-mark.webp"
            alt="Lạc Việt EV"
            className="h-9 w-9 shrink-0 rounded-full border border-white/25 object-cover"
          />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-sm font-extrabold tracking-wide text-white">Lạc Việt Admin</span>
              <span className="block text-[11px] font-medium text-slate-400">Quản trị Showroom</span>
            </span>
          )}
        </Link>
        <Menu theme="dark" mode="inline" selectedKeys={selectedKey ? [selectedKey] : []} items={menuItems} />
      </Sider>

      <Layout style={{ background: "transparent" }}>
        <Header
          className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 backdrop-blur"
          style={{ background: "rgba(255, 255, 255, 0.95)", padding: "0 16px" }}
        >
          <Button
            type="text"
            aria-label={collapsed ? "Mở menu quản trị" : "Đóng menu quản trị"}
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed((value) => !value)}
          />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Lạc Việt EV Console</p>
            <h1 className="truncate text-base font-extrabold text-slate-900">{pageTitle(pathname)}</h1>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 sm:flex">
            <Avatar size={28} style={{ backgroundColor: "#003F87", fontSize: 12, fontWeight: 800 }}>
              {user?.name.slice(0, 1).toUpperCase()}
            </Avatar>
            <span className="max-w-40 truncate text-xs font-bold text-slate-700">{user?.name}</span>
            <Tag color={user?.role === "ADMIN" ? "blue" : "cyan"} style={{ marginInlineEnd: 0, fontSize: 10 }}>
              {user?.role === "ADMIN" ? "Hệ thống" : "Quản lý đại lý"}
            </Tag>
          </div>
          <Button
            type="text"
            aria-label="Đăng xuất"
            icon={<LogoutOutlined />}
            onClick={() => {
              logout();
              router.push("/login");
            }}
          />
        </Header>

        <Content className="p-4 sm:p-6 lg:p-8">{children}</Content>
      </Layout>
    </Layout>
  );
}
