import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Thu cũ đổi mới xe điện — Định giá nhanh, nhận báo giá",
  description:
    "Gửi thông tin xe cũ để nhận báo giá thu cũ đổi mới xe điện Lạc Việt EV nhanh chóng; giá trị xe cũ được trừ trực tiếp vào đơn hàng xe mới.",
  path: "/trade-in",
});

export default function TradeInLayout({ children }: { children: ReactNode }) {
  return children;
}
