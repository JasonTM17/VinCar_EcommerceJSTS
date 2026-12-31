import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Thống kê của tôi",
  description:
    "Theo dõi chi tiêu, thanh toán, hoàn cọc, tiết kiệm coupon và hoạt động thành viên của tài khoản Lạc Việt EV.",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: "./",
  },
};

export default function MeStatsLayout({ children }: { children: ReactNode }) {
  return children;
}
