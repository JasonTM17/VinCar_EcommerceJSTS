import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dịch vụ hậu mãi",
  description:
    "Dịch vụ hậu mãi xe điện: bảo dưỡng định kỳ, sửa chữa, Mobile Service lưu động và chính sách bảo hành lên đến 10 năm hoặc 200.000 km.",
  alternates: {
    canonical: "./",
  },
};

export default function ServicesLayout({ children }: { children: ReactNode }) {
  return children;
}
