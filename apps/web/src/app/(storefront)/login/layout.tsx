import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Đăng nhập",
  description:
    "Đăng nhập tài khoản Lạc Việt ID để đặt cọc xe, theo dõi đơn hàng và nhận ưu đãi dành riêng cho thành viên.",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: "./",
  },
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
