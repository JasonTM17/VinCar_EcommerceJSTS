import type { ReactNode } from "react";
import type { Metadata } from "next";

// Fallback metadata: /cms/[slug] pages override title/description via their
// own generateMetadata. Canonical stays self-referential per article URL.
export const metadata: Metadata = {
  title: "Tin tức & khuyến mãi",
  description:
    "Tin tức xe điện, khuyến mãi và chương trình ưu đãi mới nhất từ AutoNova dành cho khách hàng mua xe VinFast.",
  alternates: {
    canonical: "./",
  },
};

export default function CmsLayout({ children }: { children: ReactNode }) {
  return children;
}
