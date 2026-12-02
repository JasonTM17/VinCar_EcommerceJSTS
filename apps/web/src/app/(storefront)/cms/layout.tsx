import type { ReactNode } from "react";
import type { Metadata } from "next";

// Fallback metadata: /cms/[slug] pages override title/description/canonical
// via their own generateMetadata (self-canonical per article URL — there is no
// /cms index page, so a layout-level "./" would 404 every article canonical).
export const metadata: Metadata = {
  title: "Tin tức & khuyến mãi",
  description:
    "Tin tức xe điện, khuyến mãi và chương trình ưu đãi mới nhất từ Lạc Việt EV.",
};

export default function CmsLayout({ children }: { children: ReactNode }) {
  return children;
}
