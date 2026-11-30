import { HeroPosterSlider } from "@/components/home/HeroPosterSlider";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import { HomeCampaignSection } from "@/components/home/HomeCampaignSection";
import { HomeLineup } from "@/components/home/HomeLineup";
import { HomeChargingNetwork } from "@/components/home/HomeChargingNetwork";
import { HomePillars } from "@/components/home/HomePillars";
import { HomeCostCalculator } from "@/components/home/HomeCostCalculator";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main className="flex flex-col min-h-screen bg-white">
      <HeroPosterSlider />
      <MarketingBannerStrip />
      <HomeCampaignSection />
      <HomeLineup />
      <HomeChargingNetwork />
      <HomePillars />
      <HomeCostCalculator />
    </main>
  );
}
