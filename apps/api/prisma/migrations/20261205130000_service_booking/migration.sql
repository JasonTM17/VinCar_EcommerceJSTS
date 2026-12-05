-- After-sales service booking. Purely additive: two new tables, their indexes,
-- and foreign keys on those new tables only. No existing table is altered,
-- dropped, or rewritten.
CREATE TABLE "DealerServiceSlot" (
    "id" TEXT NOT NULL,
    "dealerId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "startTime" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "booked" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DealerServiceSlot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ServiceAppointment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dealerId" TEXT NOT NULL,
    "slotId" TEXT NOT NULL,
    "serviceType" TEXT NOT NULL,
    "vehiclePlate" TEXT NOT NULL,
    "modelSlug" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceAppointment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DealerServiceSlot_dealerId_date_startTime_key" ON "DealerServiceSlot"("dealerId", "date", "startTime");
CREATE INDEX "DealerServiceSlot_dealerId_date_idx" ON "DealerServiceSlot"("dealerId", "date");

CREATE UNIQUE INDEX "ServiceAppointment_slotId_userId_key" ON "ServiceAppointment"("slotId", "userId");
CREATE INDEX "ServiceAppointment_userId_createdAt_idx" ON "ServiceAppointment"("userId", "createdAt");
CREATE INDEX "ServiceAppointment_dealerId_status_scheduledAt_idx" ON "ServiceAppointment"("dealerId", "status", "scheduledAt");
CREATE INDEX "ServiceAppointment_dealerId_scheduledAt_idx" ON "ServiceAppointment"("dealerId", "scheduledAt");

ALTER TABLE "DealerServiceSlot" ADD CONSTRAINT "DealerServiceSlot_dealerId_fkey" FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceAppointment" ADD CONSTRAINT "ServiceAppointment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceAppointment" ADD CONSTRAINT "ServiceAppointment_dealerId_fkey" FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceAppointment" ADD CONSTRAINT "ServiceAppointment_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "DealerServiceSlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
