-- Lạc Việt EV rebrand: migrate user-facing vehicle slugs from the pre-rebrand
-- vf-* scheme to lv-* in place. UPDATEs preserve row identity, so trims,
-- vehicle units, quotes, orders, test drives, saved vehicles and promotion
-- attachments never lose their links. Every statement is idempotent: re-running
-- it after the rows already carry lv-* values is a no-op. Nothing is dropped.
--
-- Slug mapping:
--   vf-3      -> lv-mini-m4     vf-7 -> lv-sport-gt
--   vf-5-plus -> lv-urban-c5    vf-8 -> lv-sedan-s8
--   vf-6      -> lv-5-suv       vf-9 -> lv-7-mpv
--   vf-cargo  -> lv-cargo-v9

-- 1. Vehicle model slugs (unique column; lv-* targets cannot pre-exist in a
--    pre-rebrand database, and the NOT EXISTS guard keeps reseeding edge cases
--    from hard-failing the deploy).
UPDATE "VehicleModel" SET "slug" = 'lv-mini-m4' WHERE "slug" = 'vf-3' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-mini-m4');
UPDATE "VehicleModel" SET "slug" = 'lv-urban-c5' WHERE "slug" = 'vf-5-plus' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-urban-c5');
UPDATE "VehicleModel" SET "slug" = 'lv-5-suv' WHERE "slug" = 'vf-6' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-5-suv');
UPDATE "VehicleModel" SET "slug" = 'lv-sport-gt' WHERE "slug" = 'vf-7' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-sport-gt');
UPDATE "VehicleModel" SET "slug" = 'lv-sedan-s8' WHERE "slug" = 'vf-8' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-sedan-s8');
UPDATE "VehicleModel" SET "slug" = 'lv-7-mpv' WHERE "slug" = 'vf-9' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-7-mpv');
UPDATE "VehicleModel" SET "slug" = 'lv-cargo-v9' WHERE "slug" = 'vf-cargo' AND NOT EXISTS (SELECT 1 FROM "VehicleModel" WHERE "slug" = 'lv-cargo-v9');

-- 2. The pre-rebrand display name of the legacy-alias sedan.
UPDATE "VehicleModel" SET "name" = 'LV-Sedan S8' WHERE "name" = 'VF 8' AND "slug" IN ('vf-8', 'lv-sedan-s8');

-- 3. The single marque. The old fixture brand row ('autonova') is intentionally
--    left in place: it has no status column, keeps referring only to the retired
--    fixture model below, and never serializes because no PUBLISHED model uses it.
UPDATE "Brand" SET "slug" = 'lac-viet-ev', "name" = 'Lạc Việt EV' WHERE "slug" = 'vinfast' AND NOT EXISTS (SELECT 1 FROM "Brand" WHERE "slug" = 'lac-viet-ev');

-- 4. Retire the pre-rebrand fixture model. ARCHIVED (not deleted) so historical
--    quotes, orders, test drives and inventory rows keep resolving with zero
--    foreign-key risk; the public catalog only serves PUBLISHED rows, so it
--    disappears from every user-facing surface and /vehicles/nova-v8 404s.
UPDATE "VehicleModel" SET "status" = 'ARCHIVED' WHERE "slug" = 'nova-v8' AND "status" <> 'ARCHIVED';

-- 5. Retire the brand-leaking demo promotion attached to the fixture model and
--    detach the remaining demo promotions from it (the seed re-attaches them to
--    lv-sedan-s8). Promotions carry no financial links — orders never reference
--    them — so deleting this fixture row cannot corrupt order history.
DELETE FROM "PromotionExcludedTrim" WHERE "promotionId" IN (SELECT "id" FROM "Promotion" WHERE "code" = 'NOVA5');
DELETE FROM "PromotionModel" WHERE "promotionId" IN (SELECT "id" FROM "Promotion" WHERE "code" = 'NOVA5');
DELETE FROM "Promotion" WHERE "code" = 'NOVA5';
DELETE FROM "PromotionModel" WHERE "modelId" IN (SELECT "id" FROM "VehicleModel" WHERE "slug" = 'nova-v8');
DELETE FROM "PromotionExcludedTrim" WHERE "trimId" IN (SELECT "id" FROM "VehicleTrim" WHERE "modelId" IN (SELECT "id" FROM "VehicleModel" WHERE "slug" = 'nova-v8'));

-- 6. Test-drive bookings store the model slug as plain text.
UPDATE "TestDrive" SET "modelSlug" = 'lv-mini-m4' WHERE "modelSlug" = 'vf-3';
UPDATE "TestDrive" SET "modelSlug" = 'lv-urban-c5' WHERE "modelSlug" = 'vf-5-plus';
UPDATE "TestDrive" SET "modelSlug" = 'lv-5-suv' WHERE "modelSlug" = 'vf-6';
UPDATE "TestDrive" SET "modelSlug" = 'lv-sport-gt' WHERE "modelSlug" = 'vf-7';
UPDATE "TestDrive" SET "modelSlug" = 'lv-sedan-s8' WHERE "modelSlug" = 'vf-8';
UPDATE "TestDrive" SET "modelSlug" = 'lv-7-mpv' WHERE "modelSlug" = 'vf-9';
UPDATE "TestDrive" SET "modelSlug" = 'lv-cargo-v9' WHERE "modelSlug" = 'vf-cargo';
-- Retired fixture bookings: the slug renders verbatim in the customer garage,
-- so it must not surface the pre-rebrand fixture brand either.
UPDATE "TestDrive" SET "modelSlug" = 'lv-sedan-s8' WHERE "modelSlug" = 'nova-v8';

-- 7. JSON and text columns that embed slugs, /vehicles/<slug> links or
--    /assets/cars/**/vf-*.webp asset paths. The replace chain is ordered
--    longest-first so 'vf-5-plus'/'vf-cargo' can never be partially matched by
--    a shorter slug, and no vf-* slug is a prefix of another. Columns without
--    any match are skipped by the regex filter so large tables stay untouched.
UPDATE "Quote" SET "config" = replace(replace(replace(replace(replace(replace(replace(
  "config"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "config"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "Quote" SET "snapshot" = replace(replace(replace(replace(replace(replace(replace(
  "snapshot"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "snapshot"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsPage" SET "blocks" = replace(replace(replace(replace(replace(replace(replace(
  "blocks"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "blocks"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsRevision" SET "blocks" = replace(replace(replace(replace(replace(replace(replace(
  "blocks"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "blocks"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "VehicleModel" SET "gallery" = replace(replace(replace(replace(replace(replace(replace(
  "gallery"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "gallery" IS NOT NULL AND "gallery"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- Plain text columns (asset paths, links, rendered copy).
UPDATE "VehicleModel" SET "cardImage" = replace(replace(replace(replace(replace(replace(replace(
  "cardImage", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "cardImage" IS NOT NULL AND "cardImage" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "VehicleModel" SET "heroImage" = replace(replace(replace(replace(replace(replace(replace(
  "heroImage", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "heroImage" IS NOT NULL AND "heroImage" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "ExteriorColor" SET "imageUrl" = replace(replace(replace(replace(replace(replace(replace(
  "imageUrl", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "imageUrl" IS NOT NULL AND "imageUrl" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "Banner" SET "imageUrl" = replace(replace(replace(replace(replace(replace(replace(
  "imageUrl", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "imageUrl" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "Banner" SET "linkUrl" = replace(replace(replace(replace(replace(replace(replace(
  "linkUrl", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "linkUrl" IS NOT NULL AND "linkUrl" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsPage" SET "seoTitle" = replace(replace(replace(replace(replace(replace(replace(
  "seoTitle", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "seoTitle" IS NOT NULL AND "seoTitle" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsPage" SET "seoDescription" = replace(replace(replace(replace(replace(replace(replace(
  "seoDescription", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "seoDescription" IS NOT NULL AND "seoDescription" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsRevision" SET "seoTitle" = replace(replace(replace(replace(replace(replace(replace(
  "seoTitle", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "seoTitle" IS NOT NULL AND "seoTitle" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "CmsRevision" SET "seoDescription" = replace(replace(replace(replace(replace(replace(replace(
  "seoDescription", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "seoDescription" IS NOT NULL AND "seoDescription" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- Chat history is re-rendered for signed-in users: stored vehicle cards in
-- metadata and any /vehicles/vf-* links in message text must not dead-end.
UPDATE "ChatMessage" SET "metadata" = replace(replace(replace(replace(replace(replace(replace(
  "metadata"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "metadata" IS NOT NULL AND "metadata"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "ChatMessage" SET "content" = replace(replace(replace(replace(replace(replace(replace(
  "content", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "content" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- Pending outbox events can still carry model slugs to the notification fan-out.
UPDATE "OutboxEvent" SET "payload" = replace(replace(replace(replace(replace(replace(replace(
  "payload"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "payload"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "Notification" SET "title" = replace(replace(replace(replace(replace(replace(replace(
  "title", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "title" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "Notification" SET "body" = replace(replace(replace(replace(replace(replace(replace(
  "body", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "body" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- Admin assistant citations link back to vehicle pages.
UPDATE "AssistantConsult" SET "citations" = replace(replace(replace(replace(replace(replace(replace(
  "citations"::text,
  'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')::jsonb
WHERE "citations" IS NOT NULL AND "citations"::text ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "AssistantConsult" SET "answer" = replace(replace(replace(replace(replace(replace(replace(
  "answer", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "answer" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- 8. RAG index rows: vehicle source keys are model slugs and hrefs are vehicle
--    URLs. The index rebuilds from catalog data on the next sync, but rewriting
--    here closes the window between deploy and reindex.
UPDATE "RagDocument" SET "sourceKey" = 'lv-mini-m4' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-3';
UPDATE "RagDocument" SET "sourceKey" = 'lv-urban-c5' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-5-plus';
UPDATE "RagDocument" SET "sourceKey" = 'lv-5-suv' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-6';
UPDATE "RagDocument" SET "sourceKey" = 'lv-sport-gt' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-7';
UPDATE "RagDocument" SET "sourceKey" = 'lv-sedan-s8' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-8';
UPDATE "RagDocument" SET "sourceKey" = 'lv-7-mpv' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-9';
UPDATE "RagDocument" SET "sourceKey" = 'lv-cargo-v9' WHERE "sourceType" = 'vehicle' AND "sourceKey" = 'vf-cargo';

UPDATE "RagDocument" SET "href" = replace(replace(replace(replace(replace(replace(replace(
  "href", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "href" IS NOT NULL AND "href" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

UPDATE "RagChunk" SET "content" = replace(replace(replace(replace(replace(replace(replace(
  "content", 'vf-5-plus', 'lv-urban-c5'), 'vf-cargo', 'lv-cargo-v9'), 'vf-3', 'lv-mini-m4'), 'vf-6', 'lv-5-suv'), 'vf-7', 'lv-sport-gt'), 'vf-8', 'lv-sedan-s8'), 'vf-9', 'lv-7-mpv')
WHERE "content" ~ 'vf-(5-plus|cargo|3|6|7|8|9)';

-- 9. Legacy brand strings in color names and the seeded admin display name
--    (both converge on reseed too, but the user-facing window closes here).
UPDATE "ExteriorColor" SET "name" = replace("name", 'VinFast', 'Lạc Việt') WHERE "name" LIKE '%VinFast%';
UPDATE "User" SET "name" = 'Admin Lạc Việt EV' WHERE "email" = 'admin@autonova.local' AND "name" = 'Admin VinFast';
