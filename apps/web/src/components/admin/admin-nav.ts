export type AdminNavItem = {
  href: string;
  label: string;
  icon: string;
  exact?: boolean;
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Tổng quan", icon: "dashboard", exact: true },
  { href: "/admin/catalog", label: "Danh mục xe", icon: "directions_car" },
  { href: "/admin/marketing", label: "Marketing", icon: "campaign" },
  { href: "/admin/finance", label: "Tài chính", icon: "account_balance" },
  { href: "/admin/sellers", label: "Người bán", icon: "storefront" },
  { href: "/admin/cms", label: "Nội dung CMS", icon: "web" },
  { href: "/admin/operations", label: "Vận hành", icon: "settings_suggest" },
];
