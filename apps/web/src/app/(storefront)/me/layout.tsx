import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Trang cá nhân",
  description:
    "Quản lý tài khoản, theo dõi đơn hàng đặt cọc và cập nhật thông tin cá nhân của bạn trên Lạc Việt EV.",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: "./",
  },
};

export default function MeLayout({ children }: { children: ReactNode }) {
  return children;
}
