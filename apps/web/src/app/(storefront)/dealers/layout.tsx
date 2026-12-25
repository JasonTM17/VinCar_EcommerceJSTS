import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Hệ thống showroom trên toàn quốc",
  description:
    "Tìm hệ thống showroom Lạc Việt EV gần nhất trên toàn quốc để xem xe thực tế, lái thử và được đội ngũ chuyên viên tư vấn tận tình.",
  path: "/dealers",
});

export default function DealersLayout({ children }: { children: ReactNode }) {
  return children;
}
