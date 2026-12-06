ALTER TABLE "editorial_episode" ADD COLUMN "cancelled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "editorial_episode" ADD COLUMN "cancellation_reason" text;
--> statement-breakpoint
ALTER TABLE "editorial_episode" ADD CONSTRAINT "editorial_episode_cancel_chk" CHECK ((cancelled_at IS NULL AND cancellation_reason IS NULL) OR (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND length(btrim(cancellation_reason)) BETWEEN 1 AND 2000 AND task_id IS NULL AND cms_ref IS NULL));
