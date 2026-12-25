import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Đăng ký lái thử miễn phí",
  description:
    "Đăng ký lái thử xe điện Lạc Việt EV hoàn toàn miễn phí tại showroom gần bạn để trải nghiệm vận hành và công nghệ an toàn ADAS.",
  path: "/test-drive",
});

export default function TestDriveLayout({ children }: { children: ReactNode }) {
  return children;
}
