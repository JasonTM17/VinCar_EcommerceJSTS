import type { ReactNode } from "react";
import { TopBanner } from "@/components/common/TopBanner";
import { Header } from "@/components/common/Header";
import { Footer } from "@/components/common/Footer";

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <TopBanner />
      <Header />
      <div className="flex-1">{children}</div>
      <Footer />
    </div>
  );
}
