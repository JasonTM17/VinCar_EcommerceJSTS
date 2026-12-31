/**
 * Public demo accounts shown on the login page for presentation/demo use.
 * These credentials are already documented in docs/demo-accounts.md and are
 * seeded synthetic demo data only. Set NEXT_PUBLIC_DEMO_ACCOUNTS=false at build
 * time to hide the quick-login panel in a non-demo deployment.
 */
export type DemoAccount = {
  id: string;
  role: "ADMIN" | "DEALER_MANAGER" | "SELLER" | "CUSTOMER";
  roleLabel: string;
  email: string;
  password: string;
  destination: string;
  note: string;
};

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    id: "admin",
    role: "ADMIN",
    roleLabel: "Quản trị viên",
    email: "admin@autonova.local",
    password: "Admin123!",
    destination: "/admin",
    note: "Toàn bộ quản trị, tài chính, kho, marketing và AI",
  },
  {
    id: "manager",
    role: "DEALER_MANAGER",
    roleLabel: "Quản lý đại lý",
    email: "manager@autonova.local",
    password: "Manager123!",
    destination: "/admin",
    note: "Admin giới hạn theo showroom được phân công",
  },
  {
    id: "seller",
    role: "SELLER",
    roleLabel: "Nhân viên bán hàng",
    email: "seller@autonova.local",
    password: "Seller123!",
    destination: "/seller",
    note: "Cổng bán hàng và chỉ số showroom",
  },
  {
    id: "customer",
    role: "CUSTOMER",
    roleLabel: "Khách hàng",
    email: "customer@autonova.local",
    password: "Customer123!",
    destination: "/",
    note: "Mua xe, giỏ hàng, gợi ý xe và đặt cọc",
  },
  {
    id: "customer-rich",
    role: "CUSTOMER",
    roleLabel: "Khách hàng demo",
    email: "demo.customer001@autonova.local",
    password: "Customer123!",
    destination: "/me",
    note: "Lịch sử đơn, đánh giá và hạng thành viên phong phú",
  },
];

export function demoAccountsVisible(raw: string | undefined = process.env.NEXT_PUBLIC_DEMO_ACCOUNTS): boolean {
  return raw !== "false";
}

export function demoLoginDestination(account: DemoAccount, next: string | null | undefined): string {
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
    return next;
  }
  return account.destination;
}
