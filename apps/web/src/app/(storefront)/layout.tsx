import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Header } from "@/components/common/Header";
import { Footer } from "@/components/common/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { JsonLd } from "@/components/seo/JsonLd";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    template: "%s | Lạc Việt EV",
    default: "LẠC VIỆT EV — Showroom Ô Tô Điện Thuần Việt",
  },
  description:
    "Showroom ô tô điện thuần Việt Lạc Việt EV: bảng giá niêm yết, cấu hình từng phiên bản, xoay 3D, dự toán phí lăn bánh, trả góp và đặt cọc trực tuyến.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Lạc Việt EV",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
  },
  alternates: {
    canonical: "./",
  },
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Lạc Việt EV",
  url: SITE_URL,
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Lạc Việt EV",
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
      <Header />
      <div className="flex-1">{children}</div>
      <Footer />
      <ChatWidget />
    </div>
  );
}
