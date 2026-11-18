import React, { useState } from 'react';
import { CampaignHighlightSection } from '../components/home/CampaignHighlightSection';
import { EcosystemSection } from '../components/home/EcosystemSection';
import { HeroStage } from '../components/home/HeroStage';
import { NearestStoreSection } from '../components/home/NearestStoreSection';
import { RecommendationsSection } from '../components/home/RecommendationsSection';
import { VehicleLineupSection } from '../components/home/VehicleLineupSection';
import { LoanCalculator } from '../components/studio/LoanCalculator';
import { VehicleCategory } from '../types/api';

interface HomePageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onOpenTestDrive }) => {
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | VehicleCategory>('ALL');

  return (
    <main className="bg-white">
      <HeroStage
        onOpenTestDrive={onOpenTestDrive}
        onSelectCategory={setSelectedCategory}
      />
      <CampaignHighlightSection onOpenTestDrive={onOpenTestDrive} />
      <VehicleLineupSection
        activeCategory={selectedCategory}
        onChangeCategory={setSelectedCategory}
        onOpenTestDrive={onOpenTestDrive}
      />
      <NearestStoreSection onOpenTestDrive={onOpenTestDrive} />
      <RecommendationsSection onOpenTestDrive={onOpenTestDrive} />
      <EcosystemSection />
      <LoanCalculator />
    </main>
  );
};
