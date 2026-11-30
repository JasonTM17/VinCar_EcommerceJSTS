import { HeroPosterSlider } from "@/components/home/HeroPosterSlider";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import { HomeLineup } from "@/components/home/HomeLineup";
import { HomeCostCalculator } from "@/components/home/HomeCostCalculator";
import { HomeChargingNetwork } from "@/components/home/HomeChargingNetwork";
import { HomeCampaignSection } from "@/components/home/HomeCampaignSection";
import { HomePillars } from "@/components/home/HomePillars";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main className="flex flex-col min-h-screen">
      {/* 1. Hero Showcase with VF 7 & VF 3 */}
      <HeroPosterSlider />

      {/* Marketing promo strip (HOME_STRIP banners) */}
      <MarketingBannerStrip />

      {/* 2. Complete EV Lineup with Category Tabs & Battery Toggle */}
      <HomeLineup />

      {/* 3. Interactive Battery & Operating Cost Savings Calculator */}
      <HomeCostCalculator />

      {/* 4. Brand story and campaign media */}
      <HomeCampaignSection />

      {/* 5. V-GREEN Nationwide Charging Network & Map */}
      <HomeChargingNetwork />

      {/* 6. "Mãnh liệt Tinh thần Việt Nam" Strategic Policies & Test Drive CTA */}
      <HomePillars />
    </main>
  );
}
