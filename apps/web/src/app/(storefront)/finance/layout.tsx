import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Mô phỏng vay trả góp",
  description:
    "Mô phỏng vay trả góp mua xe điện với lãi suất, số tiền trả trước và kỳ hạn linh hoạt để dự toán khoản thanh toán phù hợp ngân sách.",
  path: "/finance",
});

export default function FinanceLayout({ children }: { children: ReactNode }) {
  return children;
}
