-- Trade-in valuation requests ("xe cũ đổi xe mới"). Purely additive: one new
-- table plus its indexes and foreign keys. No existing table is altered,
-- dropped, or rewritten; the relation fields on User/Dealer are Prisma-only.
CREATE TABLE "TradeInRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dealerId" TEXT,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "mileageKm" INTEGER NOT NULL,
    "plate" TEXT,
    "conditionNotes" TEXT,
    "photos" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "offerVnd" BIGINT,
    "offerNote" TEXT,
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TradeInRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TradeInRequest_userId_createdAt_idx" ON "TradeInRequest"("userId", "createdAt");
CREATE INDEX "TradeInRequest_dealerId_status_createdAt_idx" ON "TradeInRequest"("dealerId", "status", "createdAt");
CREATE INDEX "TradeInRequest_status_createdAt_idx" ON "TradeInRequest"("status", "createdAt");

ALTER TABLE "TradeInRequest" ADD CONSTRAINT "TradeInRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeInRequest" ADD CONSTRAINT "TradeInRequest_dealerId_fkey" FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
