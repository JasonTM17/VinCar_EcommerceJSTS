-- Additive only: personal-assigned coupons, loyalty voucher redemptions and
-- chatbot callback leads. Existing Coupon rows keep assignedUserId NULL and
-- existing chat sessions/reviews are untouched.

ALTER TABLE "Coupon" ADD COLUMN "assignedUserId" TEXT;

ALTER TABLE "Coupon"
  ADD CONSTRAINT "Coupon_assignedUserId_fkey"
  FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Coupon_assignedUserId_status_endsAt_idx" ON "Coupon"("assignedUserId", "status", "endsAt");

CREATE TABLE "LoyaltyRedemption" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL,
  "rewardKey" text NOT NULL,
  "rewardLabel" text NOT NULL,
  "pointsCost" integer NOT NULL,
  "couponId" text,
  "couponCode" text,
  "discountVnd" bigint NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "LoyaltyRedemption_couponId_key" ON "LoyaltyRedemption"("couponId");
CREATE INDEX "LoyaltyRedemption_userId_createdAt_idx" ON "LoyaltyRedemption"("userId", "createdAt");
CREATE INDEX "LoyaltyRedemption_createdAt_idx" ON "LoyaltyRedemption"("createdAt");

ALTER TABLE "LoyaltyRedemption"
  ADD CONSTRAINT "LoyaltyRedemption_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LoyaltyRedemption"
  ADD CONSTRAINT "LoyaltyRedemption_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ChatLead" (
  "id" text PRIMARY KEY,
  "sessionId" text,
  "userId" text,
  "name" text NOT NULL,
  "phone" text NOT NULL,
  "phoneKey" text NOT NULL,
  "email" text,
  "message" text,
  "modelSlug" text,
  "modelName" text,
  "status" text NOT NULL DEFAULT 'NEW',
  "dealerId" text,
  "note" text,
  "consent" boolean NOT NULL DEFAULT false,
  "contactedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "ChatLead_status_createdAt_idx" ON "ChatLead"("status", "createdAt");
CREATE INDEX "ChatLead_dealerId_status_createdAt_idx" ON "ChatLead"("dealerId", "status", "createdAt");
CREATE INDEX "ChatLead_userId_createdAt_idx" ON "ChatLead"("userId", "createdAt");
CREATE INDEX "ChatLead_phoneKey_modelSlug_status_createdAt_idx" ON "ChatLead"("phoneKey", "modelSlug", "status", "createdAt");
CREATE INDEX "ChatLead_createdAt_idx" ON "ChatLead"("createdAt");

ALTER TABLE "ChatLead"
  ADD CONSTRAINT "ChatLead_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "ChatSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ChatLead"
  ADD CONSTRAINT "ChatLead_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ChatLead"
  ADD CONSTRAINT "ChatLead_dealerId_fkey"
  FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
