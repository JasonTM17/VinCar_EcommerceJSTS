import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cấu hình xe theo nhu cầu",
  description:
    "Cấu hình xe điện theo nhu cầu: chọn phiên bản, màu ngoại thất và gói tùy chọn kèm dự toán giá bán trước khi đặt cọc trực tuyến.",
  alternates: {
    canonical: "./",
  },
};

export default function ConfiguratorLayout({ children }: { children: ReactNode }) {
  return children;
}
