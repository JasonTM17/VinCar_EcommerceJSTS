CREATE TABLE "GarageDraft"(
 id text PRIMARY KEY,"ownerId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "modelId" text NOT NULL,"trimId" text NOT NULL,name text NOT NULL,selections jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1,"updatedAt" timestamp(3) NOT NULL
);
CREATE INDEX "GarageDraft_ownerId_updatedAt_idx" ON "GarageDraft"("ownerId","updatedAt");
CREATE TABLE "PriceWatch"(
 id text PRIMARY KEY,"ownerId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "trimId" text NOT NULL REFERENCES "VehicleTrim"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 enabled boolean NOT NULL DEFAULT true,"baselineVnd" bigint NOT NULL,"lastObservedVnd" bigint NOT NULL,
 version integer NOT NULL DEFAULT 1,"updatedAt" timestamp(3) NOT NULL
);
CREATE UNIQUE INDEX "PriceWatch_ownerId_trimId_key" ON "PriceWatch"("ownerId","trimId");
CREATE INDEX "PriceWatch_enabled_id_idx" ON "PriceWatch"(enabled,id);
