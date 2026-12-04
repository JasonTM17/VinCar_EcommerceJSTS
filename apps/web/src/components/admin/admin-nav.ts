import type { ComponentType } from "react";
import {
  BarChartOutlined,
  CarOutlined,
  DashboardOutlined,
  FileTextOutlined,
  FlagOutlined,
  LineChartOutlined,
  RobotOutlined,
  RocketOutlined,
  SettingOutlined,
  ShopOutlined,
  AuditOutlined,
  HomeOutlined,
  WalletOutlined,
} from "@ant-design/icons";

export type AdminNavItem = {
  href: string;
  label: string;
  /** Icon antd hiển thị trong Menu của AdminShell. */
  antdIcon: ComponentType;
  exact?: boolean;
  /** Roles allowed to see this menu item. Defaults to ADMIN + DEALER_MANAGER if omitted. */
  roles?: string[];
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Tổng quan", antdIcon: DashboardOutlined, exact: true, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/seller", label: "KPI Đại lý", antdIcon: BarChartOutlined, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/catalog", label: "Danh mục xe", antdIcon: CarOutlined, roles: ["ADMIN"] },
  { href: "/admin/marketing", label: "Marketing", antdIcon: RocketOutlined, roles: ["ADMIN"] },
  { href: "/admin/analytics", label: "Thống kê", antdIcon: LineChartOutlined, roles: ["ADMIN"] },
  { href: "/admin/finance", label: "Tài chính", antdIcon: WalletOutlined, roles: ["ADMIN"] },
  { href: "/admin/sellers", label: "Người bán", antdIcon: ShopOutlined, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/cms", label: "Nội dung CMS", antdIcon: FileTextOutlined, roles: ["ADMIN"] },
  { href: "/admin/assistant", label: "Trợ lý AI", antdIcon: RobotOutlined, roles: ["ADMIN"] },
  { href: "/admin/feature-flags", label: "Feature flags", antdIcon: FlagOutlined, roles: ["ADMIN"] },
  { href: "/admin/dealers", label: "Showroom", antdIcon: HomeOutlined, roles: ["ADMIN"] },
  { href: "/admin/audit", label: "Nhật ký", antdIcon: AuditOutlined, roles: ["ADMIN"] },
  { href: "/admin/operations", label: "Vận hành", antdIcon: SettingOutlined, roles: ["ADMIN"] },
];
