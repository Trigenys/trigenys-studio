CREATE TABLE "editorial_production_lease" (
  "product_id" text NOT NULL,
  "series_key" text NOT NULL,
  "season" integer NOT NULL,
  "episode_key" text NOT NULL,
  "fence" integer NOT NULL,
  "run_id" uuid NOT NULL,
  "owner_id" text NOT NULL,
  "acquired_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "released_at" timestamp with time zone,
  CONSTRAINT "editorial_lease_pk" PRIMARY KEY ("product_id", "series_key", "season", "episode_key", "fence"),
  CONSTRAINT "editorial_lease_episode_fk" FOREIGN KEY ("product_id", "series_key", "season", "episode_key") REFERENCES "editorial_episode" ("product_id", "series_key", "season", "episode_key") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "editorial_lease_fence_chk" CHECK (fence > 0),
  CONSTRAINT "editorial_lease_owner_chk" CHECK (length(btrim(owner_id)) BETWEEN 1 AND 200),
  CONSTRAINT "editorial_lease_window_chk" CHECK (acquired_at < expires_at AND (released_at IS NULL OR (released_at >= acquired_at AND released_at < expires_at)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_lease_run_idx" ON "editorial_production_lease" USING btree ("product_id", "series_key", "season", "episode_key", "run_id");
