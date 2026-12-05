-- Public accessory catalog: genuine accessories need optional merchandise copy
-- and imagery beyond the priced trim-option engine. Compatibility intentionally
-- remains trim-scoped through the existing TrimOption.trimId relation — an
-- accessory is compatible exactly with the trim that owns the option row — so
-- no join table or pricing duplication is introduced. Both columns are nullable
-- and additive; existing option rows keep working with no backfill.
ALTER TABLE "TrimOption" ADD COLUMN "description" TEXT;

ALTER TABLE "TrimOption" ADD COLUMN "imageUrl" TEXT;
