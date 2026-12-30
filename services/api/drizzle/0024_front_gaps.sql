CREATE TABLE "automation_pause" (
	"key" text PRIMARY KEY NOT NULL,
	"reason" text,
	"paused_by" text,
	"paused_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_profile" (
	"user_id" text PRIMARY KEY NOT NULL,
	"title" text,
	"city" text,
	"presence" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_profile_presence_chk" CHECK (presence IN ('available', 'busy', 'away'))
);
--> statement-breakpoint
CREATE TABLE "organisation" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"legal_name" text,
	"trade_name" text,
	"legal_form" text,
	"registration_number" text,
	"tax_id" text,
	"address" text,
	"city" text,
	"country" text,
	"contact_email" text,
	"contact_phone" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organisation_singleton_chk" CHECK (id = 'default'),
	CONSTRAINT "organisation_country_chk" CHECK (country ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "user_favorite" (
	"user_id" text NOT NULL,
	"product_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "user_favorite_user_id_product_id_pk" PRIMARY KEY("user_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "status" text;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "series_key" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "reviewer_id" text;--> statement-breakpoint
ALTER TABLE "automation_pause" ADD CONSTRAINT "automation_pause_paused_by_user_id_fk" FOREIGN KEY ("paused_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_favorite" ADD CONSTRAINT "user_favorite_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_favorite" ADD CONSTRAINT "user_favorite_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_series_fk" FOREIGN KEY ("product_id","series_key") REFERENCES "public"."editorial_series"("product_id","series_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_reference_idx" ON "document" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "task_reviewer_idx" ON "task" USING btree ("reviewer_id");--> statement-breakpoint
CREATE INDEX "task_series_idx" ON "task" USING btree ("product_id","series_key");--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_status_chk" CHECK (status IN ('draft', 'in_review', 'approved', 'obsolete'));--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_reference_chk" CHECK (length(btrim(reference)) BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_language_chk" CHECK (language ~ '^[a-z]{2,3}(-[A-Z]{2})?$');--> statement-breakpoint
UPDATE "task" SET "series_key" = e."series_key" FROM "editorial_episode" e WHERE e."task_id" = "task"."id" AND e."product_id" = "task"."product_id" AND "task"."series_key" IS NULL;
