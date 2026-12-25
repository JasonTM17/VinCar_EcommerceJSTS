import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Phí lăn bánh theo tỉnh",
  description:
    "Tính phí lăn bánh xe điện theo từng tỉnh thành gồm lệ phí trước bạ, đăng kiểm, bảo hiểm và phí đường bộ trước khi mua xe.",
  path: "/on-road",
});

export default function OnRoadLayout({ children }: { children: ReactNode }) {
  return children;
}
