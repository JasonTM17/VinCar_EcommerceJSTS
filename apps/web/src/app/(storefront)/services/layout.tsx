import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Dịch vụ hậu mãi",
  description:
    "Dịch vụ hậu mãi xe điện: bảo dưỡng định kỳ, sửa chữa, Mobile Service lưu động và chính sách bảo hành lên đến 10 năm hoặc 200.000 km.",
  path: "/services",
});

export default function ServicesLayout({ children }: { children: ReactNode }) {
  return children;
}
