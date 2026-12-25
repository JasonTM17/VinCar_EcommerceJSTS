import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Đặt lịch bảo dưỡng & sửa chữa xe điện trực tuyến",
  description:
    "Đặt lịch bảo dưỡng định kỳ, kiểm tra pin, cập nhật phần mềm và sửa chữa xe điện Lạc Việt EV tại showroom gần nhất chỉ trong vài bước.",
  path: "/service",
});

export default function ServiceLayout({ children }: { children: ReactNode }) {
  return children;
}
