import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

// Hub metadata for /cms; /cms/[slug] pages override title/description/canonical
// via their own generateMetadata (self-canonical per article URL).
export const metadata = storefrontPageMetadata({
  title: "Tin tức & chính sách xe điện",
  description:
    "Tin tức xe điện, khuyến mãi, chính sách bảo hành, hướng dẫn đặt cọc, thuê pin và lái thử mới nhất từ Lạc Việt EV.",
  path: "/cms",
});

export default function CmsLayout({ children }: { children: ReactNode }) {
  return children;
}
