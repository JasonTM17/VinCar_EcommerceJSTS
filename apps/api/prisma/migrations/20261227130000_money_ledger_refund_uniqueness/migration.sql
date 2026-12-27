-- DB-level idempotency constraints for money postings:
-- 1) LedgerEntry.marker (@unique) replaces note-text matching for accruals,
--    reversals, and payouts so manual ADJUSTMENT notes can never suppress a
--    real order reversal.
-- 2) Refund.orderId (@unique) enforces at most one refund row per order.

ALTER TABLE "LedgerEntry" ADD COLUMN IF NOT EXISTS "marker" TEXT;

-- Backfill deterministic markers idempotently on earliest row per key so any
-- pre-existing duplicates cannot abort the migration.
WITH ranked_accruals AS (
  SELECT "id", 'ACCRUAL:' || "orderId" AS m,
         ROW_NUMBER() OVER (PARTITION BY "orderId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "LedgerEntry"
  WHERE "marker" IS NULL AND "type" = 'COMMISSION_ACCRUAL' AND "orderId" IS NOT NULL
)
UPDATE "LedgerEntry" le
SET "marker" = ra.m
FROM ranked_accruals ra
WHERE le."id" = ra."id" AND ra.rn = 1;

WITH ranked_reversals AS (
  SELECT "id", 'REVERSAL:' || "orderId" AS m,
         ROW_NUMBER() OVER (PARTITION BY "orderId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "LedgerEntry"
  WHERE "marker" IS NULL
    AND "type" = 'ADJUSTMENT'
    AND "direction" = 'DEBIT'
    AND "orderId" IS NOT NULL
    AND "note" = 'Reversal for order ' || "orderId"
)
UPDATE "LedgerEntry" le
SET "marker" = rr.m
FROM ranked_reversals rr
WHERE le."id" = rr."id" AND rr.rn = 1;

WITH ranked_payouts AS (
  SELECT "id", 'PAYOUT:' || "payoutId" AS m,
         ROW_NUMBER() OVER (PARTITION BY "payoutId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "LedgerEntry"
  WHERE "marker" IS NULL AND "type" = 'PAYOUT' AND "payoutId" IS NOT NULL
)
UPDATE "LedgerEntry" le
SET "marker" = rp.m
FROM ranked_payouts rp
WHERE le."id" = rp."id" AND rp.rn = 1;

CREATE UNIQUE INDEX IF NOT EXISTS "LedgerEntry_marker_key" ON "LedgerEntry"("marker");

DROP INDEX IF EXISTS "Refund_orderId_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "Refund_orderId_key" ON "Refund"("orderId");
