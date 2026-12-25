import type { ReactNode } from "react";
import type { Metadata } from "next";

// /register redirects to the login/register dialog; keep it out of the index
// while still allowing crawlers to follow the redirect target.
export const metadata: Metadata = {
  title: "Đăng ký tài khoản",
  description: "Tạo tài khoản Lạc Việt ID để quản lý đơn đặt cọc, lái thử và ưu đãi xe điện Lạc Việt EV.",
  robots: {
    index: false,
    follow: true,
  },
};

export default function RegisterLayout({ children }: { children: ReactNode }) {
  return children;
}
