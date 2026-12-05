-- Insurance options ("bảo hiểm") ride the existing TrimOption engine. The
-- original table prices arbitrary options but has no category/type, so the
-- only schema addition is a classifier column plus its lookup index. Existing
-- rows are physical/feature add-ons and therefore read as ACCESSORY through the
-- column default; no existing option is deleted or manually reclassified.
ALTER TABLE "TrimOption" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'ACCESSORY';

CREATE INDEX "TrimOption_trimId_category_idx" ON "TrimOption"("trimId", "category");
