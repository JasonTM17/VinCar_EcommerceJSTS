import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { CampaignCapture } from "@/components/common/CampaignCapture";
import { Footer } from "@/components/common/Footer";
import { ChatWidgetGate } from "@/components/chat/ChatWidgetGate";
import { JsonLd } from "@/components/seo/JsonLd";
import { StorefrontShell } from "@/components/storefront/StorefrontShell";
import { LACVIET_INFO } from "@/lib/constants";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

// Only the storefront-specific canonical lives here; title/description/
// openGraph/twitter/metadataBase are inherited from the root layout.
export const metadata: Metadata = {
  alternates: {
    canonical: "./",
  },
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "AutoDealer",
  name: "Lạc Việt EV",
  url: SITE_URL,
  email: LACVIET_INFO.email,
  telephone: LACVIET_INFO.hotline.replace(/\s+/g, ""),
  contactPoint: {
    "@type": "ContactPoint",
    telephone: LACVIET_INFO.hotline.replace(/\s+/g, ""),
    contactType: "customer support",
    availableLanguage: "Vietnamese",
    areaServed: "VN",
  },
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
      <script
        dangerouslySetInnerHTML={{
          __html: `try{if(localStorage.getItem("lv-theme-mode")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}`,
        }}
      />
      <JsonLd data={organizationJsonLd} />
      <JsonLd data={websiteJsonLd} />
      <Suspense fallback={null}>
        <CampaignCapture />
      </Suspense>
      <StorefrontShell>{children}</StorefrontShell>
      <Footer />
      <ChatWidgetGate />
    </div>
  );
}
