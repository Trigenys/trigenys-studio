ALTER TABLE "rnd_dossier" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "rnd_dossier" ADD COLUMN "success_criterion" text;--> statement-breakpoint
ALTER TABLE "rnd_dossier" ADD COLUMN "architecture_decision" jsonb;--> statement-breakpoint
ALTER TABLE "rnd_dossier" ADD CONSTRAINT "rnd_dossier_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;