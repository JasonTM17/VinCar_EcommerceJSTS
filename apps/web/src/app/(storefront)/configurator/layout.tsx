import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Cấu hình xe theo nhu cầu",
  description:
    "Cấu hình xe điện theo nhu cầu: chọn phiên bản, màu ngoại thất và gói tùy chọn kèm dự toán giá bán trước khi đặt cọc trực tuyến.",
  path: "/configurator",
});

export default function ConfiguratorLayout({ children }: { children: ReactNode }) {
  return children;
}
