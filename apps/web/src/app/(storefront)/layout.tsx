import type { ReactNode } from "react";
import type { Metadata } from "next";
import { TopBanner } from "@/components/common/TopBanner";
import { Header } from "@/components/common/Header";
import { Footer } from "@/components/common/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { JsonLd } from "@/components/seo/JsonLd";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    template: "%s | AutoNova",
    default: "AutoNova — Ô tô điện VinFast: Giá, đặt cọc & trả góp online",
  },
  description:
    "Showroom ô tô điện trực tuyến của AutoNova: bảng giá niêm yết xe VinFast, cấu hình chi tiết từng phiên bản, dự toán phí lăn bánh, vay trả góp và đặt cọc trực tuyến.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "AutoNova",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
  },
  alternates: {
    // Self-referential canonical: resolved per-page against the request path.
    canonical: "./",
  },
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "AutoNova",
  url: SITE_URL,
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "AutoNova",
  url: SITE_URL,
  potentialAction: {
    "@type": "SearchAction",
    target: `${SITE_URL}/vehicles?q={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
};

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={organizationJsonLd} />
      <JsonLd data={websiteJsonLd} />
      <TopBanner />
      <Header />
      <div className="flex-1">{children}</div>
      <Footer />
      <ChatWidget />
    </div>
  );
}
