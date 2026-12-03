import React, { useState } from 'react';
import { CatalogShowcase } from '../components/home/CatalogShowcase';
import { HeroPosterSlider } from '../components/home/HeroPosterSlider';
import { NearestStoreSection } from '../components/home/NearestStoreSection';
import { LoanCalculator } from '../components/studio/LoanCalculator';

interface HomePageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onOpenTestDrive }) => {
  const [openDetailRequest, setOpenDetailRequest] = useState<{
    carId: string;
    nonce: number;
  } | null>(null);

  const handleOpenCarDetail = (carId: string) => {
    setOpenDetailRequest((prev) => ({ carId, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  return (
    <main className="bg-white">
      {/* 5-Slide Campaign Hero Carousel */}
      <HeroPosterSlider
        onOpenTestDrive={onOpenTestDrive}
        onOpenCarDetail={handleOpenCarDetail}
      />

      {/* Redesigned Vehicle Presentation Showcase (Sections 1 to 5) */}
      <CatalogShowcase
        onOpenTestDrive={onOpenTestDrive}
        openDetailRequest={openDetailRequest}
      />

      {/* Rest of the Page Kept Intact */}
      <NearestStoreSection onOpenTestDrive={onOpenTestDrive} />
      <LoanCalculator />
    </main>
  );
};
