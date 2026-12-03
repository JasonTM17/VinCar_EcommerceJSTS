-- Storefront catalog fields used by the public vehicle payload and VR showroom.
ALTER TABLE "VehicleModel" ADD COLUMN "segment" TEXT;
ALTER TABLE "VehicleModel" ADD COLUMN "bodyStyle" TEXT;
ALTER TABLE "VehicleModel" ADD COLUMN "cardImage" TEXT;
ALTER TABLE "VehicleModel" ADD COLUMN "heroImage" TEXT;
ALTER TABLE "VehicleModel" ADD COLUMN "gallery" JSONB;
ALTER TABLE "VehicleModel" ADD COLUMN "specGroups" JSONB;
ALTER TABLE "VehicleModel" ADD COLUMN "listing" JSONB;

ALTER TABLE "VehicleTrim" ADD COLUMN "powerHp" INTEGER;
ALTER TABLE "VehicleTrim" ADD COLUMN "accelLabel" TEXT;

ALTER TABLE "ExteriorColor" ADD COLUMN "imageUrl" TEXT;

ALTER TABLE "Dealer" ADD COLUMN "vrUrl" TEXT;
