import { CampaignHero } from "@/components/storefront/CampaignHero";
import { CatalogShowcase } from "@/components/storefront/CatalogShowcase";
import { PurchasePath } from "@/components/home/PurchasePath";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import { HomeCampaignSection } from "@/components/home/HomeCampaignSection";
import { HomeLineup } from "@/components/home/HomeLineup";
import { HomeChargingNetwork } from "@/components/home/HomeChargingNetwork";
import { HomePillars } from "@/components/home/HomePillars";
import { HomeCostCalculator } from "@/components/home/HomeCostCalculator";

// No server-side fetch here: every section is a client component that loads
// its data in the browser, so the page can be prerendered statically.
export default function Home() {
  return (
    <main className="flex min-h-screen flex-col bg-transparent">
      <CampaignHero />
      <PurchasePath />
      <CatalogShowcase />
      <MarketingBannerStrip />
      <HomeCampaignSection />
      <HomeLineup />
      <HomeChargingNetwork />
      <HomePillars />
      <HomeCostCalculator />
    </main>
  );
}
