import {
  ArrowLeftRight,
  Award,
  BadgeCheck,
  BarChart3,
  Bot,
  Boxes,
  Briefcase,
  CalendarCheck,
  Car,
  ChartLine,
  FileText,
  Flag,
  Gauge,
  Gift,
  History,
  LayoutDashboard,
  Megaphone,
  Percent,
  ReceiptText,
  Search,
  Settings,
  Star,
  Store,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type AdminNavItem = {
  href: string;
  label: string;
  /** Lucide icon shown in the Stitch command sidebar. */
  icon: LucideIcon;
  exact?: boolean;
  /** Roles allowed to see this menu item. Defaults to ADMIN + DEALER_MANAGER if omitted. */
  roles?: string[];
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Tổng quan", icon: LayoutDashboard, exact: true, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/seller", label: "KPI Đại lý", icon: BarChart3, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/catalog", label: "Danh mục xe", icon: Car, roles: ["ADMIN"] },
  { href: "/admin/marketing", label: "Tiếp thị", icon: Megaphone, roles: ["ADMIN"] },
  { href: "/admin/marketing-pacing", label: "Nhịp ngân sách", icon: Gauge, roles: ["ADMIN"] },
  { href: "/admin/promotion-analytics", label: "Hiệu quả khuyến mãi", icon: Percent, roles: ["ADMIN"] },
  { href: "/admin/seo", label: "SEO & nội dung", icon: Search, roles: ["ADMIN"] },
  { href: "/admin/customers", label: "Khách hàng", icon: Users, roles: ["ADMIN"] },
  { href: "/admin/referrals", label: "Giới thiệu", icon: Gift, roles: ["ADMIN"] },
  { href: "/admin/reviews", label: "Đánh giá", icon: Star, roles: ["ADMIN"] },
  { href: "/admin/analytics", label: "Thống kê", icon: ChartLine, roles: ["ADMIN"] },
  { href: "/admin/finance", label: "Tài chính", icon: Wallet, roles: ["ADMIN"] },
  { href: "/admin/finance/owner", label: "Tài chính chủ DN", icon: Briefcase, roles: ["ADMIN"] },
  { href: "/admin/fees", label: "Thuế & phí", icon: ReceiptText, roles: ["ADMIN"] },
  { href: "/admin/inventory", label: "Kho xe", icon: Boxes, roles: ["ADMIN"] },
  { href: "/admin/service", label: "Hậu mãi", icon: Wrench, roles: ["ADMIN"] },
  { href: "/admin/test-drives", label: "Lái thử", icon: CalendarCheck, roles: ["ADMIN"] },
  { href: "/admin/dealer-scorecard", label: "Điểm đại lý", icon: Award, roles: ["ADMIN"] },
  { href: "/admin/sellers", label: "Người bán", icon: BadgeCheck, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/cms", label: "Nội dung CMS", icon: FileText, roles: ["ADMIN"] },
  { href: "/admin/assistant", label: "Trợ lý AI", icon: Bot, roles: ["ADMIN"] },
  { href: "/admin/feature-flags", label: "Cờ tính năng", icon: Flag, roles: ["ADMIN"] },
  { href: "/admin/dealers", label: "Showroom", icon: Store, roles: ["ADMIN"] },
  { href: "/admin/trade-in", label: "Định giá xe cũ", icon: ArrowLeftRight, roles: ["ADMIN"] },
  { href: "/admin/audit", label: "Nhật ký", icon: History, roles: ["ADMIN"] },
  { href: "/admin/operations", label: "Vận hành", icon: Settings, roles: ["ADMIN"] },
];
