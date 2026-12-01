ALTER TABLE "artworks" ADD COLUMN "generation_number" integer;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "client_request_id" text;--> statement-breakpoint
ALTER TABLE "characters" ADD COLUMN "presentation" text DEFAULT 'neutral' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "artworks_profile_request_uq" ON "artworks" USING btree ("profile_id","client_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "artworks_profile_generation_number_uq" ON "artworks" USING btree ("profile_id","generation_number");--> statement-breakpoint
-- Backfill: existing finished artworks keep counting towards the free-generation limit.
UPDATE "artworks" a SET "generation_number" = n.rn
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "profile_id" ORDER BY "created_at", "id") AS rn
  FROM "artworks" WHERE "status" IN ('ready', 'needs_review')
) n
WHERE a."id" = n."id";
