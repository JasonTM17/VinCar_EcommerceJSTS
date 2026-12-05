-- Verified-purchase vehicle reviews. Purely additive: one new table plus its
-- indexes and foreign keys. No existing table is altered, dropped, or rewritten;
-- the relation fields on User/VehicleModel are Prisma-only.
CREATE TABLE "VehicleReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vehicleModelId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleReview_rating_check" CHECK ("rating" >= 1 AND "rating" <= 5),
    CONSTRAINT "VehicleReview_status_check" CHECK ("status" IN ('PUBLISHED', 'HIDDEN')),
    CONSTRAINT "VehicleReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VehicleReview_userId_vehicleModelId_key" ON "VehicleReview"("userId", "vehicleModelId");
CREATE INDEX "VehicleReview_vehicleModelId_status_createdAt_idx" ON "VehicleReview"("vehicleModelId", "status", "createdAt");
CREATE INDEX "VehicleReview_userId_createdAt_idx" ON "VehicleReview"("userId", "createdAt");

ALTER TABLE "VehicleReview" ADD CONSTRAINT "VehicleReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VehicleReview" ADD CONSTRAINT "VehicleReview_vehicleModelId_fkey" FOREIGN KEY ("vehicleModelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
