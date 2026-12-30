import { CampaignHero } from "@/components/storefront/CampaignHero";
import { CatalogShowcase } from "@/components/storefront/CatalogShowcase";
import { PurchasePath } from "@/components/home/PurchasePath";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import { HomeCampaignSection } from "@/components/home/HomeCampaignSection";
import { HomeLineup } from "@/components/home/HomeLineup";
import { Home3DShowcase } from "@/components/home/Home3DShowcase";
import {HomeResume} from "@/components/home/HomeResume";
import { HomeChargingNetwork } from "@/components/home/HomeChargingNetwork";
import { HomePillars } from "@/components/home/HomePillars";
import { HomeCostCalculator } from "@/components/home/HomeCostCalculator";
import { JsonLd } from "@/components/seo/JsonLd";
import { CAMPAIGN_ASSETS } from "@/lib/car-assets";
import { HERO_CAMPAIGNS } from "@/lib/storefront-ui";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

// Declared only on the page that actually shows the film (Google requires the
// video to be present where VideoObject is emitted).
const introFilmJsonLd = {
  "@context": "https://schema.org",
  "@type": "VideoObject",
  "@id": `${SITE_URL}/#intro-film`,
  name: "Phim giới thiệu Lạc Việt EV",
  description: "Hành trình từ studio đến đường trường: các mẫu xe điện thuần Việt thế hệ mới của Lạc Việt EV.",
  thumbnailUrl: `${SITE_URL}${CAMPAIGN_ASSETS.video.poster}`,
  contentUrl: `${SITE_URL}${CAMPAIGN_ASSETS.video.src}`,
  uploadDate: "2026-12-01T00:00:00+07:00",
  duration: "PT12.667S", // ffprobe: 12.666667 s
  publisher: { "@type": "Organization", name: "Lạc Việt EV", url: SITE_URL },
};

// No server-side fetch here: every section is a client component that loads
// its data in the browser, so the page can be prerendered statically.
export default function Home() {
  const hero = HERO_CAMPAIGNS[0];
  return (
    <main className="flex min-h-screen flex-col bg-transparent">
      {hero ? (
        <link
          rel="preload"
          as="image"
          href={hero.image}
          imageSrcSet={hero.srcSet}
          imageSizes="100vw"
          fetchPriority="high"
        />
      ) : null}
      <JsonLd data={introFilmJsonLd} />
      <MarketingBannerStrip placement="HOME_HERO" heading="Thông báo nổi bật" showSkeleton={false} />
      <CampaignHero />
      <PurchasePath />
      <HomeResume/>
      <CatalogShowcase />
      <MarketingBannerStrip />
      <HomeCampaignSection />
      <HomeLineup />
      <Home3DShowcase />
      <HomeChargingNetwork />
      <HomePillars />
      <HomeCostCalculator />
    </main>
  );
}
