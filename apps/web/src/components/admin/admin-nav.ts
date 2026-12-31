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
  Mail,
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

export type AdminNavGroup =
  | "Tổng quan"
  | "Khách hàng & bán hàng"
  | "Tài chính & vận hành"
  | "Tiếp thị & nội dung"
  | "Hệ thống";

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  "Tổng quan",
  "Khách hàng & bán hàng",
  "Tài chính & vận hành",
  "Tiếp thị & nội dung",
  "Hệ thống",
];

export type AdminNavItem = {
  href: string;
  label: string;
  /** Lucide icon shown in the Stitch command sidebar. */
  icon: LucideIcon;
  /** Sidebar group heading. */
  group: AdminNavGroup;
  exact?: boolean;
  /** Roles allowed to see this menu item. Defaults to ADMIN + DEALER_MANAGER if omitted. */
  roles?: string[];
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Tổng quan", icon: LayoutDashboard, group: "Tổng quan", exact: true, roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/seller", label: "KPI Đại lý", icon: BarChart3, group: "Tổng quan", roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/analytics", label: "Thống kê", icon: ChartLine, group: "Tổng quan", roles: ["ADMIN"] },

  { href: "/admin/customers", label: "Khách hàng", icon: Users, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/referrals", label: "Giới thiệu", icon: Gift, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/reviews", label: "Đánh giá", icon: Star, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/test-drives", label: "Lái thử", icon: CalendarCheck, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/service", label: "Hậu mãi", icon: Wrench, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/trade-in", label: "Định giá xe cũ", icon: ArrowLeftRight, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },
  { href: "/admin/sellers", label: "Người bán", icon: BadgeCheck, group: "Khách hàng & bán hàng", roles: ["ADMIN", "DEALER_MANAGER"] },
  { href: "/admin/dealers", label: "Showroom", icon: Store, group: "Khách hàng & bán hàng", roles: ["ADMIN"] },

  { href: "/admin/finance", label: "Tài chính", icon: Wallet, group: "Tài chính & vận hành", roles: ["ADMIN"] },
  { href: "/admin/finance/owner", label: "Tài chính chủ DN", icon: Briefcase, group: "Tài chính & vận hành", roles: ["ADMIN"] },
  { href: "/admin/fees", label: "Thuế & phí", icon: ReceiptText, group: "Tài chính & vận hành", roles: ["ADMIN"] },
  { href: "/admin/inventory", label: "Kho xe", icon: Boxes, group: "Tài chính & vận hành", roles: ["ADMIN"] },
  { href: "/admin/dealer-scorecard", label: "Điểm đại lý", icon: Award, group: "Tài chính & vận hành", roles: ["ADMIN"] },

  { href: "/admin/marketing", label: "Tiếp thị", icon: Megaphone, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },
  { href: "/admin/emails", label: "Email", icon: Mail, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },
  { href: "/admin/marketing-pacing", label: "Nhịp ngân sách", icon: Gauge, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },
  { href: "/admin/promotion-analytics", label: "Hiệu quả khuyến mãi", icon: Percent, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },
  { href: "/admin/seo", label: "SEO & nội dung", icon: Search, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },
  { href: "/admin/cms", label: "Nội dung CMS", icon: FileText, group: "Tiếp thị & nội dung", roles: ["ADMIN"] },

  { href: "/admin/catalog", label: "Danh mục xe", icon: Car, group: "Hệ thống", roles: ["ADMIN"] },
  { href: "/admin/assistant", label: "Trợ lý AI", icon: Bot, group: "Hệ thống", roles: ["ADMIN"] },
  { href: "/admin/feature-flags", label: "Cờ tính năng", icon: Flag, group: "Hệ thống", roles: ["ADMIN"] },
  { href: "/admin/audit", label: "Nhật ký", icon: History, group: "Hệ thống", roles: ["ADMIN"] },
  { href: "/admin/operations", label: "Vận hành", icon: Settings, group: "Hệ thống", roles: ["ADMIN"] },
];
