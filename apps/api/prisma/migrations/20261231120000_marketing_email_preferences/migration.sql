-- Additive only: explicit opt-in for promotional occasion emails (default OFF).
-- Transactional lifecycle emails (account, orders, test drives, service
-- appointments) do not depend on this column.
ALTER TABLE "User" ADD COLUMN "marketingEmail" BOOLEAN NOT NULL DEFAULT false;
