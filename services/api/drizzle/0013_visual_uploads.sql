ALTER TABLE "visual_asset" ALTER COLUMN "brand_kit_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "visual_asset" ALTER COLUMN "brand_kit_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "visual_asset" ADD CONSTRAINT "visual_asset_kit_provenance_chk" CHECK ((renderer = 'upload-png@1' AND brand_kit_id IS NULL AND brand_kit_hash IS NULL) OR (renderer <> 'upload-png@1' AND brand_kit_id IS NOT NULL AND brand_kit_hash IS NOT NULL));
