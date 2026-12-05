-- One-time trade-in credit application at checkout. Purely additive: nullable
-- columns, indexes, CHECK constraints, and foreign keys only. Existing orders
-- and trade-in requests keep NULL credit/consumption fields; no data is
-- rewritten, deleted, or backfilled.

-- Current consumption marker on the accepted trade-in request. PostgreSQL
-- unique indexes allow multiple NULLs, so unconsumed credits are unaffected.
ALTER TABLE "TradeInRequest" ADD COLUMN "appliedOrderId" TEXT;
ALTER TABLE "TradeInRequest" ADD COLUMN "appliedAt" TIMESTAMP(3);

-- Historical order-money breakdown. Cancellation clears only the consumption
-- marker above; these columns remain on the cancelled order as audit evidence.
ALTER TABLE "Order" ADD COLUMN "tradeInCreditVnd" BIGINT;
ALTER TABLE "Order" ADD COLUMN "tradeInRequestId" TEXT;

CREATE UNIQUE INDEX "TradeInRequest_appliedOrderId_key" ON "TradeInRequest"("appliedOrderId");
CREATE INDEX "Order_tradeInRequestId_idx" ON "Order"("tradeInRequestId");

-- Prisma schema cannot express cross-column nullability or positive-money
-- invariants, so the migration encodes them directly. Credit amounts are
-- positive whenever present; each reference pair is either complete or absent.
ALTER TABLE "TradeInRequest" ADD CONSTRAINT "TradeInRequest_applied_credit_pair_check"
CHECK (
  ("appliedOrderId" IS NULL AND "appliedAt" IS NULL)
  OR ("appliedOrderId" IS NOT NULL AND "appliedAt" IS NOT NULL)
);

ALTER TABLE "Order" ADD CONSTRAINT "Order_tradeInCreditVnd_positive_check"
CHECK ("tradeInCreditVnd" IS NULL OR "tradeInCreditVnd" > 0);

ALTER TABLE "Order" ADD CONSTRAINT "Order_trade_in_credit_pair_check"
CHECK (
  ("tradeInCreditVnd" IS NULL AND "tradeInRequestId" IS NULL)
  OR ("tradeInCreditVnd" IS NOT NULL AND "tradeInRequestId" IS NOT NULL)
);

-- Both directions are real foreign keys. Order creation writes the order first
-- and then consumes the request inside the same transaction, so neither money
-- reference can point at a missing row.
ALTER TABLE "Order" ADD CONSTRAINT "Order_tradeInRequestId_fkey"
FOREIGN KEY ("tradeInRequestId") REFERENCES "TradeInRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TradeInRequest" ADD CONSTRAINT "TradeInRequest_appliedOrderId_fkey"
FOREIGN KEY ("appliedOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
