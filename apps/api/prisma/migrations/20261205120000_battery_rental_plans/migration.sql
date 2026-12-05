-- Battery rental ("thuê pin") subscription plans. Purely additive: a new
-- table with its own indexes, no change to any existing table, so running it
-- against production data is zero-risk.
CREATE TABLE "BatteryRentalPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthlyFeeVnd" BIGINT NOT NULL,
    "batteryValueVnd" BIGINT NOT NULL,
    "minRangeKm" INTEGER,
    "maxRangeKm" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatteryRentalPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BatteryRentalPlan_code_key" ON "BatteryRentalPlan"("code");
CREATE INDEX "BatteryRentalPlan_status_idx" ON "BatteryRentalPlan"("status");
