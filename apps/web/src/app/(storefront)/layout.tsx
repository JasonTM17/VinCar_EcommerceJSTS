import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { CampaignCapture } from "@/components/common/CampaignCapture";
import { Footer } from "@/components/common/Footer";
import { ChatWidgetGate } from "@/components/chat/ChatWidgetGate";
import { JsonLd } from "@/components/seo/JsonLd";
import { StorefrontShell } from "@/components/storefront/StorefrontShell";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

// Only the storefront-specific canonical lives here; title/description/
// openGraph/twitter/metadataBase are inherited from the root layout.
export const metadata: Metadata = {
  alternates: {
    canonical: "./",
  },
};

const organization = organizationJsonLd(SITE_URL);
const website = websiteJsonLd(SITE_URL);

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <script
        dangerouslySetInnerHTML={{
          __html: `try{if(localStorage.getItem("lv-theme-mode")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}`,
        }}
      />
      <JsonLd data={organization} />
      <JsonLd data={website} />
      <Suspense fallback={null}>
        <CampaignCapture />
      </Suspense>
      <StorefrontShell>{children}</StorefrontShell>
      <Footer />
      <ChatWidgetGate />
    </div>
  );
}
