-- Additive only: customer cart for vehicle trims, explicit opt-in for cart
-- discount emails (default OFF), and supporting indexes.
ALTER TABLE "User" ADD COLUMN "cartDealEmail" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CartItem" (
  id text PRIMARY KEY,
  "ownerId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "modelId" text NOT NULL REFERENCES "VehicleModel"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "trimId" text NOT NULL REFERENCES "VehicleTrim"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL
);

CREATE UNIQUE INDEX "CartItem_ownerId_trimId_key" ON "CartItem"("ownerId", "trimId");
CREATE INDEX "CartItem_ownerId_createdAt_idx" ON "CartItem"("ownerId", "createdAt");
CREATE INDEX "CartItem_modelId_idx" ON "CartItem"("modelId");
CREATE INDEX "CartItem_ownerId_updatedAt_idx" ON "CartItem"("ownerId", "updatedAt");
