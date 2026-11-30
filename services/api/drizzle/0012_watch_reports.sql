CREATE TABLE "watch_action" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"due_on" date,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"completed_by" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "watch_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"report_date" date NOT NULL,
	"title" text NOT NULL,
	"period_start" date,
	"period_end" date,
	"summary" text DEFAULT '' NOT NULL,
	"counters" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "watch_action" ADD CONSTRAINT "watch_action_report_id_watch_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."watch_report"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_action" ADD CONSTRAINT "watch_action_completed_by_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "watch_action_report_key_idx" ON "watch_action" USING btree ("report_id","key");--> statement-breakpoint
CREATE INDEX "watch_action_status_idx" ON "watch_action" USING btree ("status","due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "watch_report_source_date_idx" ON "watch_report" USING btree ("source","report_date");--> statement-breakpoint
CREATE INDEX "watch_report_date_idx" ON "watch_report" USING btree ("report_date");