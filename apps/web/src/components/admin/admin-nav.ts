import type { ComponentType } from "react";
import {
  CarOutlined,
  DashboardOutlined,
  FileTextOutlined,
  FlagOutlined,
  RobotOutlined,
  RocketOutlined,
  SettingOutlined,
  ShopOutlined,
  WalletOutlined,
} from "@ant-design/icons";

export type AdminNavItem = {
  href: string;
  label: string;
  /** Icon antd hiển thị trong Menu của AdminShell. */
  antdIcon: ComponentType;
  exact?: boolean;
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Tổng quan", antdIcon: DashboardOutlined, exact: true },
  { href: "/admin/catalog", label: "Danh mục xe", antdIcon: CarOutlined },
  { href: "/admin/marketing", label: "Marketing", antdIcon: RocketOutlined },
  { href: "/admin/finance", label: "Tài chính", antdIcon: WalletOutlined },
  { href: "/admin/sellers", label: "Người bán", antdIcon: ShopOutlined },
  { href: "/admin/cms", label: "Nội dung CMS", antdIcon: FileTextOutlined },
  { href: "/admin/assistant", label: "Trợ lý AI", antdIcon: RobotOutlined },
  { href: "/admin/feature-flags", label: "Feature flags", antdIcon: FlagOutlined },
  { href: "/admin/operations", label: "Vận hành", antdIcon: SettingOutlined },
];
