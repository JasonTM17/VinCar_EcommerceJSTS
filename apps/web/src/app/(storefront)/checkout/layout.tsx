import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Thanh toán đơn hàng",
  description:
    "Hoàn tất thanh toán đơn hàng đặt cọc xe điện với quy trình nhanh chóng và an toàn.",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: "./",
  },
};

export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return children;
}
