import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Cộng đồng trạm sạc",
  description:
    "Tra cứu bản đồ cộng đồng trạm sạc xe điện, hướng dẫn lắp trạm sạc tại nhà và cập nhật mạng lưới trạm sạc nhanh trên cả nước.",
  path: "/charging",
});

export default function ChargingLayout({ children }: { children: ReactNode }) {
  return children;
}
