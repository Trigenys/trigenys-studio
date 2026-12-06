CREATE UNIQUE INDEX "task_product_id_id_idx" ON "task" USING btree ("product_id", "id");
--> statement-breakpoint
CREATE TABLE "editorial_series" (
  "product_id" text NOT NULL,
  "series_key" text NOT NULL,
  "title" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "editorial_series_pk" PRIMARY KEY ("product_id", "series_key"),
  CONSTRAINT "editorial_series_product_fk" FOREIGN KEY ("product_id") REFERENCES "product" ("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "editorial_series_key_chk" CHECK (series_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  CONSTRAINT "editorial_series_title_chk" CHECK (length(btrim(title)) BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "editorial_season" (
  "product_id" text NOT NULL,
  "series_key" text NOT NULL,
  "season" integer NOT NULL,
  "time_zone" text NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "editorial_season_pk" PRIMARY KEY ("product_id", "series_key", "season"),
  CONSTRAINT "editorial_season_series_fk" FOREIGN KEY ("product_id", "series_key") REFERENCES "editorial_series" ("product_id", "series_key") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "editorial_season_number_chk" CHECK (season BETWEEN 1 AND 9999),
  CONSTRAINT "editorial_season_version_chk" CHECK (version > 0),
  CONSTRAINT "editorial_season_zone_chk" CHECK (length(btrim(time_zone)) BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "editorial_episode" (
  "product_id" text NOT NULL,
  "series_key" text NOT NULL,
  "season" integer NOT NULL,
  "episode_key" text NOT NULL,
  "position" integer NOT NULL,
  "title" text NOT NULL,
  "brief" text NOT NULL,
  "prepare_at" timestamp with time zone NOT NULL,
  "review_by" timestamp with time zone NOT NULL,
  "publish_at" timestamp with time zone NOT NULL,
  "task_id" uuid,
  "cms_ref" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "editorial_episode_pk" PRIMARY KEY ("product_id", "series_key", "season", "episode_key"),
  CONSTRAINT "editorial_episode_season_fk" FOREIGN KEY ("product_id", "series_key", "season") REFERENCES "editorial_season" ("product_id", "series_key", "season") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "editorial_episode_task_scope_fk" FOREIGN KEY ("product_id", "task_id") REFERENCES "task" ("product_id", "id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "editorial_episode_key_chk" CHECK (episode_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  CONSTRAINT "editorial_episode_position_chk" CHECK (position BETWEEN 1 AND 100),
  CONSTRAINT "editorial_episode_title_chk" CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT "editorial_episode_brief_chk" CHECK (length(btrim(brief)) BETWEEN 1 AND 19000),
  CONSTRAINT "editorial_episode_window_chk" CHECK (prepare_at <= review_by AND review_by < publish_at),
  CONSTRAINT "editorial_episode_cms_chk" CHECK (cms_ref IS NULL OR length(btrim(cms_ref)) BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_episode_position_idx" ON "editorial_episode" USING btree ("product_id", "series_key", "season", "position");
--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_episode_publish_idx" ON "editorial_episode" USING btree ("product_id", "series_key", "season", "publish_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_episode_task_idx" ON "editorial_episode" USING btree ("task_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_episode_cms_idx" ON "editorial_episode" USING btree ("cms_ref");
--> statement-breakpoint
CREATE INDEX "editorial_episode_due_idx" ON "editorial_episode" USING btree ("product_id", "prepare_at");
