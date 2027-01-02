import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Identity: tables owned by Better Auth (core schema + passkey plugin).
// Column names follow the Better Auth Drizzle generator so the adapter maps
// them without configuration. Changes here go through the adapter contract.
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    index("account_user_id_idx").on(t.userId),
    // One Studio user per external identity (e.g. Trigenys Auth `sub`).
    uniqueIndex("account_provider_account_idx").on(t.providerId, t.accountId),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at"),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkey_user_id_idx").on(t.userId), index("passkey_credential_id_idx").on(t.credentialID)],
);

// ---------------------------------------------------------------------------
// Authorization: explicit role assignments, optionally scoped to a product.
// A null product means the role applies to every product.
// ---------------------------------------------------------------------------

export const ROLES = ["admin", "operator", "reviewer"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_SOURCES = ["local", "idp"] as const;

export const roleAssignment = pgTable(
  "role_assignment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    productId: text("product_id"),
    grantedBy: text("granted_by").references(() => user.id, { onDelete: "set null" }),
    // "local": granted in the Studio (POST /roles). "idp": copied from the
    // `roles` claim of Trigenys Auth and reconciled at each connection; only
    // those rows are ever removed by the reconciliation.
    source: text("source", { enum: ROLE_SOURCES }).notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("role_assignment_user_id_idx").on(t.userId),
    // One row per (user, role, product); the empty string stands in for "all products".
    uniqueIndex("role_assignment_unique_idx").on(t.userId, t.role, sql`coalesce(${t.productId}, '')`),
  ],
);

// ---------------------------------------------------------------------------
// Audit: append-only journal. UPDATE and DELETE are rejected by a trigger
// installed by the migration (0001_audit_append_only.sql), whatever the role.
// ---------------------------------------------------------------------------

export const AUDIT_OUTCOMES = ["allowed", "denied"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const auditEvent = pgTable(
  "audit_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    outcome: text("outcome", { enum: AUDIT_OUTCOMES }).notNull(),
    details: jsonb("details").$type<Record<string, unknown>>(),
    requestId: text("request_id"),
  },
  (t) => [index("audit_event_at_idx").on(t.at), index("audit_event_actor_id_idx").on(t.actorId)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  passkeys: many(passkey),
  roles: many(roleAssignment),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

export const passkeyRelations = relations(passkey, ({ one }) => ({
  user: one(user, { fields: [passkey.userId], references: [user.id] }),
}));

export const roleAssignmentRelations = relations(roleAssignment, ({ one }) => ({
  user: one(user, { fields: [roleAssignment.userId], references: [user.id] }),
}));

// ---------------------------------------------------------------------------
// Products and the editorial pipeline. States are identifiers; the pipeline
// definition (src/pipeline/definition.ts) says which transitions exist, who may
// take them and under which guard. Labels belong to the clients.
// ---------------------------------------------------------------------------

// Product typology (owner decision 2026-12-08), independent of maturity and
// business model. null = not classified yet: existing rows are never guessed.
export const PRODUCT_TYPES = ["PRODUCT", "SHARED_SERVICE", "INTERNAL_PLATFORM", "MEDIA", "R_AND_D"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const product = pgTable("product", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type", { enum: PRODUCT_TYPES }),
  // External SEO Monitor page for the product (link only; metrics come through the port).
  seoMonitorUrl: text("seo_monitor_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const TASK_STATES = [
  "qualifying",
  "preparing",
  "reviewing",
  "visuals",
  "awaiting_approval",
  "approved",
  "scheduled",
  "published",
  "measured",
  "needs_fix",
  "rejected",
  "failed",
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export const task = pgTable(
  "task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    brief: text("brief").notNull().default(""),
    state: text("state", { enum: TASK_STATES }).notNull().default("qualifying"),
    priority: integer("priority").notNull().default(0),
    dueAt: timestamp("due_at", { withTimezone: true }),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    // Editorial series of the same product; the episode link stays in editorial_episode.
    seriesKey: text("series_key"),
    // BCP 47 tag of the content; null = not stated.
    language: text("language"),
    // Who is expected to review; informative, the pipeline still checks roles.
    reviewerId: text("reviewer_id").references(() => user.id, { onDelete: "set null" }),
    // Optimistic concurrency: every mutation bumps it and clients send it back.
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    index("task_product_state_idx").on(t.productId, t.state),
    uniqueIndex("task_product_id_id_idx").on(t.productId, t.id),
    index("task_assignee_idx").on(t.assigneeId),
    index("task_due_at_idx").on(t.dueAt),
    index("task_reviewer_idx").on(t.reviewerId),
    index("task_series_idx").on(t.productId, t.seriesKey),
    foreignKey({ name: "task_series_fk", columns: [t.productId, t.seriesKey], foreignColumns: [editorialSeries.productId, editorialSeries.seriesKey] }).onDelete("restrict"),
    check("task_language_chk", sql`language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'`),
  ],
);

export const contentVersion = pgTable(
  "content_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    channel: text("channel").notNull(),
    body: text("body").notNull(),
    contentHash: text("content_hash").notNull(),
    aiAssisted: boolean("ai_assisted").notNull().default(false),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("content_version_task_n_idx").on(t.taskId, t.n)],
);

export const comment = pgTable(
  "comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("comment_task_idx").on(t.taskId)],
);

export const APPROVAL_DECISIONS = ["approved", "rejected"] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

// An approval is bound to what was approved: the content version and the
// asset set, by hash. Publication re-checks both against the current state.
export const approval = pgTable(
  "approval",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    contentVersionId: uuid("content_version_id")
      .notNull()
      .references(() => contentVersion.id, { onDelete: "restrict" }),
    contentHash: text("content_hash").notNull(),
    assetSetHash: text("asset_set_hash").notNull(),
    approverId: text("approver_id").references(() => user.id, { onDelete: "set null" }),
    decision: text("decision", { enum: APPROVAL_DECISIONS }).notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("approval_task_idx").on(t.taskId)],
);

export const taskTransition = pgTable(
  "task_transition",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    fromState: text("from_state", { enum: TASK_STATES }).notNull(),
    toState: text("to_state", { enum: TASK_STATES }).notNull(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("task_transition_task_idx").on(t.taskId), index("task_transition_to_state_idx").on(t.toState, t.createdAt)],
);

// Replay store for Idempotency-Key: one row per (key, actor); the fingerprint
// detects a key reused for a different request.
export const idempotencyKey = pgTable(
  "idempotency_key",
  {
    key: text("key").notNull(),
    actorId: text("actor_id").notNull(),
    scope: text("scope").notNull(),
    fingerprint: text("fingerprint").notNull(),
    status: integer("status").notNull(),
    body: jsonb("body"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.actorId] })],
);

// ---------------------------------------------------------------------------
// Editorial dossier: sources attached to a task and audited assistant runs.
// ---------------------------------------------------------------------------

export const SOURCE_ORIGINS = ["manual", "radar", "cms"] as const;
export type SourceOrigin = (typeof SOURCE_ORIGINS)[number];

export const taskSource = pgTable(
  "task_source",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    origin: text("origin").$type<SourceOrigin>().notNull().default("manual"),
    title: text("title").notNull(),
    url: text("url"),
    note: text("note").notNull().default(""),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("task_source_task_idx").on(t.taskId)],
);

export const AI_ACTIONS = ["propose", "fix", "summarize", "adapt"] as const;
export type AiAction = (typeof AI_ACTIONS)[number];
export const AI_INTERACTION_STATUSES = ["proposed", "accepted", "dismissed"] as const;
export type AiInteractionStatus = (typeof AI_INTERACTION_STATUSES)[number];

// Every assistant run is kept with what it saw (context refs, input hash),
// what it produced and what became of it. An output only becomes content
// through an explicit accept, which creates a new content_version.
export const aiInteraction = pgTable(
  "ai_interaction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    action: text("action").$type<AiAction>().notNull(),
    channel: text("channel").notNull(),
    instruction: text("instruction").notNull().default(""),
    model: text("model").notNull(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    contextRefs: jsonb("context_refs").$type<string[]>().notNull().default([]),
    inputHash: text("input_hash").notNull(),
    output: text("output").notNull(),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    status: text("status").$type<AiInteractionStatus>().notNull().default("proposed"),
    acceptedVersionId: uuid("accepted_version_id").references(() => contentVersion.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("ai_interaction_task_idx").on(t.taskId)],
);

export const IMPORT_ORIGINS = ["cms", "radar"] as const;
export type ImportOrigin = (typeof IMPORT_ORIGINS)[number];
export const IMPORT_STATUSES = ["new", "linked", "ignored"] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

// What the CMS and the radar hand over, one row per (origin, external ref).
// A sync upserts the description and keeps the decision (status, task):
// replaying it never duplicates nor resets what an operator did.
export const importItem = pgTable(
  "import_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    origin: text("origin").$type<ImportOrigin>().notNull(),
    externalRef: text("external_ref").notNull(),
    title: text("title").notNull(),
    url: text("url"),
    summary: text("summary").notNull().default(""),
    sources: jsonb("sources").$type<string[]>().notNull().default([]),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    status: text("status").$type<ImportStatus>().notNull().default("new"),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "set null" }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("import_item_origin_ref_idx").on(t.origin, t.externalRef), index("import_item_status_idx").on(t.status, t.observedAt)],
);

// ---------------------------------------------------------------------------
// Visuals: formats are data, brand kits are versioned and immutable once
// approved, assets are content-addressed renders bound to a kit by hash.
// ---------------------------------------------------------------------------

export type VisualLayout = {
  padding: number;
  titleSize: number;
  subtitleSize: number;
  logoHeight: number;
  logoPosition: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  titleMaxLines: number;
};

export const visualFormat = pgTable("visual_format", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  channel: text("channel"),
  layout: jsonb("layout").$type<VisualLayout>().notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const BRAND_KIT_STATUSES = ["draft", "approved", "retired"] as const;
export type BrandKitStatus = (typeof BRAND_KIT_STATUSES)[number];
export type BrandPalette = { primary: string; secondary: string; background: string; text: string; accent?: string };

export const brandKit = pgTable(
  "brand_kit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    n: integer("n").notNull(),
    name: text("name").notNull(),
    status: text("status").$type<BrandKitStatus>().notNull().default("draft"),
    palette: jsonb("palette").$type<BrandPalette>().notNull(),
    fontFamily: text("font_family").notNull(),
    defaultTitle: text("default_title"),
    mentions: text("mentions").notNull().default(""),
    logoKey: text("logo_key").notNull(),
    logoMime: text("logo_mime").notNull(),
    logoHash: text("logo_hash").notNull(),
    logoBytes: integer("logo_bytes").notNull(),
    // sha256 of the canonical kit description (palette, font, texts, logo hash).
    kitHash: text("kit_hash").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("brand_kit_product_n_idx").on(t.productId, t.n),
    uniqueIndex("brand_kit_one_approved_idx").on(t.productId).where(sql`status = 'approved'`),
  ],
);

export const VISUAL_STATUSES = ["active", "discarded"] as const;
export type VisualStatus = (typeof VISUAL_STATUSES)[number];

export const visualAsset = pgTable(
  "visual_asset",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    formatId: text("format_id")
      .notNull()
      .references(() => visualFormat.id, { onDelete: "restrict" }),
    // External artwork does not assert that it was rendered from a brand kit.
    brandKitId: uuid("brand_kit_id").references(() => brandKit.id, { onDelete: "restrict" }),
    brandKitHash: text("brand_kit_hash"),
    contentVersionId: uuid("content_version_id").references(() => contentVersion.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    subtitle: text("subtitle").notNull().default(""),
    brief: text("brief").notNull().default(""),
    variant: integer("variant").notNull(),
    renderer: text("renderer").notNull(),
    mime: text("mime").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    contentHash: text("content_hash").notNull(),
    storageKey: text("storage_key").notNull(),
    byteSize: integer("byte_size").notNull(),
    status: text("status").$type<VisualStatus>().notNull().default("active"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    discardedBy: text("discarded_by").references(() => user.id, { onDelete: "set null" }),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("visual_asset_task_format_variant_idx").on(t.taskId, t.formatId, t.variant),
    uniqueIndex("visual_asset_active_hash_idx").on(t.taskId, t.contentHash).where(sql`status = 'active'`),
    index("visual_asset_task_status_idx").on(t.taskId, t.status),
    check("visual_asset_kit_provenance_chk", sql`(renderer = 'upload-png@1' AND brand_kit_id IS NULL AND brand_kit_hash IS NULL) OR (renderer <> 'upload-png@1' AND brand_kit_id IS NOT NULL AND brand_kit_hash IS NOT NULL)`),
  ],
);

// ---------------------------------------------------------------------------
// Publishing: explicit social account mapping per product and channel, and an
// outbox of deliveries handed to the publisher. Nothing is ever cross-posted
// by inference: a delivery targets exactly one mapped account, and the account
// channel must equal the channel of the approved content version.
// ---------------------------------------------------------------------------

export const SOCIAL_PROVIDERS = ["buffer", "mock"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export const socialAccount = pgTable(
  "social_account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    channel: text("channel").notNull(),
    provider: text("provider").$type<SocialProvider>().notNull(),
    // The provider's own identifier of the channel (Buffer channel id).
    externalRef: text("external_ref").notNull(),
    handle: text("handle").notNull(),
    displayName: text("display_name").notNull(),
    active: boolean("active").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("social_account_provider_ref_idx").on(t.productId, t.provider, t.externalRef),
    index("social_account_product_channel_idx").on(t.productId, t.channel),
  ],
);

export const DELIVERY_STATUSES = ["draft", "scheduled", "sending", "handed_off", "sent", "failed", "cancelled"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const delivery = pgTable(
  "delivery",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    socialAccountId: uuid("social_account_id")
      .notNull()
      .references(() => socialAccount.id, { onDelete: "restrict" }),
    contentVersionId: uuid("content_version_id")
      .notNull()
      .references(() => contentVersion.id, { onDelete: "restrict" }),
    approvalId: uuid("approval_id")
      .notNull()
      .references(() => approval.id, { onDelete: "restrict" }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    status: text("status").$type<DeliveryStatus>().notNull().default("draft"),
    // sha256(task:account:version:approval): stable across retries, different
    // as soon as the approved content changes.
    idempotencyKey: text("idempotency_key").notNull(),
    externalId: text("external_id"),
    permalink: text("permalink"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    // Lease held while a provider call is in flight; an expired lease is
    // reconciled, never re-sent blindly.
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("delivery_active_target_idx").on(t.taskId, t.socialAccountId).where(sql`status <> 'cancelled'`),
    uniqueIndex("delivery_idempotency_key_idx").on(t.idempotencyKey),
    uniqueIndex("delivery_external_id_idx").on(t.externalId).where(sql`external_id IS NOT NULL`),
    index("delivery_status_scheduled_idx").on(t.status, t.scheduledAt),
    index("delivery_task_idx").on(t.taskId),
    index("delivery_sent_at_idx").on(t.sentAt),
  ],
);

export const ATTEMPT_TRIGGERS = ["cron", "manual", "retry"] as const;
export type AttemptTrigger = (typeof ATTEMPT_TRIGGERS)[number];
export const ATTEMPT_OUTCOMES = ["handed_off", "sent", "retryable_error", "fatal_error", "reconciled", "unknown"] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

// Append-only send history: one row per provider call (or per refusal
// decided before the call), kept whatever the delivery becomes.
export const deliveryAttempt = pgTable(
  "delivery_attempt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => delivery.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    trigger: text("trigger").$type<AttemptTrigger>().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    outcome: text("outcome").$type<AttemptOutcome>(),
    externalId: text("external_id"),
    error: text("error"),
    retryAfterS: integer("retry_after_s"),
  },
  (t) => [uniqueIndex("delivery_attempt_n_idx").on(t.deliveryId, t.n)],
);

// ---------------------------------------------------------------------------
// Reporting: contractual objectives per product (monthly, against operational
// counts) and verified metric snapshots (append-only, one per provider,
// target and measurement time). Mock providers never write here.
// ---------------------------------------------------------------------------

export const OBJECTIVE_METRICS = ["tasks_completed", "articles_published", "deliveries_sent"] as const;
export type ObjectiveMetric = (typeof OBJECTIVE_METRICS)[number];

export const contractObjective = pgTable(
  "contract_objective",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    metric: text("metric").$type<ObjectiveMetric>().notNull(),
    taskType: text("task_type"),
    channel: text("channel"),
    period: text("period").notNull().default("month"),
    target: integer("target").notNull(),
    active: boolean("active").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("contract_objective_target_check", sql`${t.target} > 0`),
    uniqueIndex("contract_objective_scope_idx")
      .on(t.productId, t.metric, sql`coalesce(${t.taskType}, '')`, sql`coalesce(${t.channel}, '')`, t.period)
      .where(sql`active`),
  ],
);

export const METRIC_TARGET_KINDS = ["deliverable", "url"] as const;
export type MetricTargetKind = (typeof METRIC_TARGET_KINDS)[number];

export const metricSnapshot = pgTable(
  "metric_snapshot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    targetKind: text("target_kind").$type<MetricTargetKind>().notNull(),
    targetRef: text("target_ref").notNull(),
    deliveryId: uuid("delivery_id").references(() => delivery.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
    metrics: jsonb("metrics").$type<Record<string, number>>().notNull().default({}),
  },
  (t) => [
    uniqueIndex("metric_snapshot_dedupe_idx").on(t.provider, t.targetKind, t.targetRef, t.measuredAt),
    index("metric_snapshot_target_idx").on(t.targetKind, t.targetRef, t.fetchedAt),
    index("metric_snapshot_product_idx").on(t.productId, t.measuredAt),
  ],
);

// ---------------------------------------------------------------------------
// Alerts (ADR 0011): derived state written by one reconciler. An alert names
// one thing that needs a human decision and points at the task to fix; the
// partial unique index keeps one unresolved alert per dedup key. Alerts are
// acknowledged by people and resolved by the reconciler only.
// ---------------------------------------------------------------------------

export const ALERT_KINDS = ["task_blocked", "content_fix", "approval_required", "publication_failed"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const ALERT_PRIORITIES = ["p1", "p2", "p3"] as const;
export type AlertPriority = (typeof ALERT_PRIORITIES)[number];
export const ALERT_STATES = ["open", "acknowledged", "resolved"] as const;
export type AlertState = (typeof ALERT_STATES)[number];

export const alert = pgTable(
  "alert",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ALERT_KINDS }).notNull(),
    priority: text("priority", { enum: ALERT_PRIORITIES }).notNull(),
    state: text("state", { enum: ALERT_STATES }).notNull().default("open"),
    dedupKey: text("dedup_key").notNull(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    deliveryId: uuid("delivery_id").references(() => delivery.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    facts: jsonb("facts").$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    acknowledgedBy: text("acknowledged_by").references(() => user.id, { onDelete: "set null" }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolution: text("resolution"),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    uniqueIndex("alert_active_dedup_idx").on(t.dedupKey).where(sql`state <> 'resolved'`),
    index("alert_product_state_priority_idx").on(t.productId, t.state, t.priority),
    index("alert_task_idx").on(t.taskId),
  ],
);

export const NOTIFICATION_EMAIL_MODES = ["off", "immediate"] as const;
export type NotificationEmailMode = (typeof NOTIFICATION_EMAIL_MODES)[number];

// Per-user, per-kind e-mail preference. Absent row = the default of the kind.
export const notificationPreference = pgTable(
  "notification_preference",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ALERT_KINDS }).notNull(),
    email: text("email", { enum: NOTIFICATION_EMAIL_MODES }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("notification_preference_user_kind_idx").on(t.userId, t.kind)],
);

// Per-user display preferences. Absent row or null column = the organisation
// default (see routes/preferences.ts); only explicit choices are stored.
export const userPreference = pgTable("user_preference", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  timeZone: text("time_zone"),
  currency: text("currency"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// What a person has already read in their inbox. The inbox itself is derived
// from live state, so an item is named by its `<kind>:<source id>`; a mark
// older than the item's latest change no longer counts.
export const inboxRead = pgTable(
  "inbox_read",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

export const AUTOMATION_OUTCOMES = ["success", "failure"] as const;
export type AutomationOutcome = (typeof AUTOMATION_OUTCOMES)[number];

// One row per finished run of a scheduled job, pruned after the retention
// window (automations/runs.ts). A run skipped by configuration writes nothing.
export const automationRun = pgTable(
  "automation_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    outcome: text("outcome", { enum: AUTOMATION_OUTCOMES }).notNull(),
    error: text("error"),
  },
  (t) => [index("automation_run_started_idx").on(t.startedAt), index("automation_run_key_started_idx").on(t.key, t.startedAt)],
);

export const DISPATCH_STATUSES = ["pending", "sending", "sent", "failed", "skipped"] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];

// What a dispatch row announces: an open alert (ADR 0011) or a task that was
// just assigned to its recipient (ADR 0013).
export const NOTIFICATION_KINDS = ["alert", "task_assigned"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

// At-most-once e-mail outbox: one row per (alert, recipient, priority), sent
// by the notifier with a lease, retried with backoff, never sent twice.
export const notificationDispatch = pgTable(
  "notification_dispatch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull().default("alert"),
    // Set for an alert notice; null for a task assignment.
    alertId: uuid("alert_id").references(() => alert.id, { onDelete: "cascade" }),
    // Set for a task assignment notice.
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    channel: text("channel").notNull().default("email"),
    dedupKey: text("dedup_key").notNull(),
    status: text("status", { enum: DISPATCH_STATUSES }).notNull().default("pending"),
    priority: text("priority", { enum: ALERT_PRIORITIES }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    lastError: text("last_error"),
    provider: text("provider"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("notification_dispatch_dedup_idx").on(t.dedupKey),
    index("notification_dispatch_status_idx").on(t.status, t.nextRetryAt),
    index("notification_dispatch_alert_idx").on(t.alertId),
    index("notification_dispatch_task_idx").on(t.taskId),
    check(
      "notification_dispatch_subject_chk",
      sql`(kind = 'alert' AND alert_id IS NOT NULL) OR (kind = 'task_assigned' AND task_id IS NOT NULL)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Watch (veille): structured reports pushed by an external agent, one per
// (source, report date). Not editorial: no product, task or alert link.
// ---------------------------------------------------------------------------

export const WATCH_ITEM_KINDS = ["job", "prospect", "funding", "event", "tender", "partnership", "email_followup", "other"] as const;
export type WatchItemKind = (typeof WATCH_ITEM_KINDS)[number];
export const WATCH_ACTION_STATUSES = ["open", "done"] as const;
export type WatchActionStatus = (typeof WATCH_ACTION_STATUSES)[number];

export type WatchLink = { label: string; url: string };
export type WatchCounter = { label: string; value: number };
export type WatchItem = {
  kind: WatchItemKind;
  title: string;
  organization?: string;
  status?: string;
  amount?: { value: number; currency: string; qualifier?: string };
  dueOn?: string;
  startsOn?: string;
  endsOn?: string;
  location?: string;
  notes?: string;
  links: WatchLink[];
};
export type WatchSection = { title: string; items: WatchItem[] };

// Re-sending the same (source, date) replaces the content when its
// fingerprint differs and writes nothing when it does not.
export const watchReport = pgTable(
  "watch_report",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    reportDate: date("report_date", { mode: "string" }).notNull(),
    title: text("title").notNull(),
    periodStart: date("period_start", { mode: "string" }),
    periodEnd: date("period_end", { mode: "string" }),
    summary: text("summary").notNull().default(""),
    counters: jsonb("counters").$type<WatchCounter[]>().notNull().default([]),
    sections: jsonb("sections").$type<WatchSection[]>().notNull().default([]),
    fingerprint: text("fingerprint").notNull(),
    version: integer("version").notNull().default(1),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("watch_report_source_date_idx").on(t.source, t.reportDate), index("watch_report_date_idx").on(t.reportDate)],
);

// Priority actions of a report. The key is stable across re-sends so a
// re-ingestion keeps what a person already marked done.
export const watchAction = pgTable(
  "watch_action",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => watchReport.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    dueOn: date("due_on", { mode: "string" }),
    links: jsonb("links").$type<WatchLink[]>().notNull().default([]),
    status: text("status").$type<WatchActionStatus>().notNull().default("open"),
    completedBy: text("completed_by").references(() => user.id, { onDelete: "set null" }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("watch_action_report_key_idx").on(t.reportId, t.key), index("watch_action_status_idx").on(t.status, t.dueOn)],
);

// Editorial intent: content and approval remain owned by the task pipeline.
export const editorialSeries = pgTable("editorial_series", {
  productId: text("product_id").notNull(),
  seriesKey: text("series_key").notNull(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ name: "editorial_series_pk", columns: [t.productId, t.seriesKey] }),

  foreignKey({ name: "editorial_series_product_fk", columns: [t.productId], foreignColumns: [product.id] }).onDelete("restrict"),
  check("editorial_series_key_chk", sql`series_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
  check("editorial_series_title_chk", sql`length(btrim(title)) BETWEEN 1 AND 200`),
]);

export const editorialSeason = pgTable("editorial_season", {
  productId: text("product_id").notNull(),
  seriesKey: text("series_key").notNull(),
  season: integer("season").notNull(),
  timeZone: text("time_zone").notNull(),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ name: "editorial_season_pk", columns: [t.productId, t.seriesKey, t.season] }),

  foreignKey({ name: "editorial_season_series_fk", columns: [t.productId, t.seriesKey], foreignColumns: [editorialSeries.productId, editorialSeries.seriesKey] }).onDelete("restrict"),
  check("editorial_season_number_chk", sql`season BETWEEN 1 AND 9999`),
  check("editorial_season_version_chk", sql`version > 0`),
  check("editorial_season_zone_chk", sql`length(btrim(time_zone)) BETWEEN 1 AND 100`),
]);

export const editorialEpisode = pgTable("editorial_episode", {
  productId: text("product_id").notNull(),
  seriesKey: text("series_key").notNull(),
  season: integer("season").notNull(),
  episodeKey: text("episode_key").notNull(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  brief: text("brief").notNull(),
  prepareAt: timestamp("prepare_at", { withTimezone: true }).notNull(),
  reviewBy: timestamp("review_by", { withTimezone: true }).notNull(),
  publishAt: timestamp("publish_at", { withTimezone: true }).notNull(),
  taskId: uuid("task_id"),
  cmsRef: text("cms_ref"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancellationReason: text("cancellation_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ name: "editorial_episode_pk", columns: [t.productId, t.seriesKey, t.season, t.episodeKey] }),
  uniqueIndex("editorial_episode_position_idx").on(t.productId, t.seriesKey, t.season, t.position),
  uniqueIndex("editorial_episode_publish_idx").on(t.productId, t.seriesKey, t.season, t.publishAt),
  uniqueIndex("editorial_episode_task_idx").on(t.taskId),
  uniqueIndex("editorial_episode_cms_idx").on(t.cmsRef),
  index("editorial_episode_due_idx").on(t.productId, t.prepareAt),
  foreignKey({ name: "editorial_episode_season_fk", columns: [t.productId, t.seriesKey, t.season], foreignColumns: [editorialSeason.productId, editorialSeason.seriesKey, editorialSeason.season] }).onDelete("restrict"),
  foreignKey({ name: "editorial_episode_task_scope_fk", columns: [t.productId, t.taskId], foreignColumns: [task.productId, task.id] }).onDelete("restrict"),
  check("editorial_episode_key_chk", sql`episode_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
  check("editorial_episode_position_chk", sql`position BETWEEN 1 AND 100`),
  check("editorial_episode_title_chk", sql`length(btrim(title)) BETWEEN 1 AND 200`),
  check("editorial_episode_brief_chk", sql`length(btrim(brief)) BETWEEN 1 AND 19000`),
  check("editorial_episode_window_chk", sql`prepare_at <= review_by AND review_by < publish_at`),
  check("editorial_episode_cms_chk", sql`cms_ref IS NULL OR length(btrim(cms_ref)) BETWEEN 1 AND 200`),
  check("editorial_episode_cancel_chk", sql`(cancelled_at IS NULL AND cancellation_reason IS NULL) OR (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND length(btrim(cancellation_reason)) BETWEEN 1 AND 2000 AND task_id IS NULL AND cms_ref IS NULL)`),
]);

 // Production attempt history; every claim is serialized on the season row.
export const editorialProductionLease = pgTable("editorial_production_lease", {
  productId: text("product_id").notNull(),
  seriesKey: text("series_key").notNull(),
  season: integer("season").notNull(),
  episodeKey: text("episode_key").notNull(),
  fence: integer("fence").notNull(),
  runId: uuid("run_id").notNull(),
  ownerId: text("owner_id").notNull(),
  acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  releasedAt: timestamp("released_at", { withTimezone: true }),
}, (t) => [
  primaryKey({ name: "editorial_lease_pk", columns: [t.productId, t.seriesKey, t.season, t.episodeKey, t.fence] }),
  uniqueIndex("editorial_lease_run_idx").on(t.productId, t.seriesKey, t.season, t.episodeKey, t.runId),
  foreignKey({ name: "editorial_lease_episode_fk", columns: [t.productId, t.seriesKey, t.season, t.episodeKey], foreignColumns: [editorialEpisode.productId, editorialEpisode.seriesKey, editorialEpisode.season, editorialEpisode.episodeKey] }).onDelete("restrict"),
  check("editorial_lease_fence_chk", sql`fence > 0`),
  check("editorial_lease_owner_chk", sql`length(btrim(owner_id)) BETWEEN 1 AND 200`),
  check("editorial_lease_window_chk", sql`acquired_at < expires_at AND (released_at IS NULL OR (released_at >= acquired_at AND released_at < expires_at))`),
]);

// Document library (GAP-09): general documents beyond editorial content.
// Temporary local implementation on the MediaStore port until Trigenys Storage
// is qualified (see docs/backend/HANDOFF.md); bytes never live in the database.
export const DOCUMENT_CATEGORIES = ["product_sheet", "specification", "financial", "legal", "other"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_STATUSES = ["draft", "in_review", "approved", "obsolete"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const document = pgTable(
  "document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // null: organisation-wide document, readable by any member, written by a global admin.
    productId: text("product_id").references(() => product.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    category: text("category").$type<DocumentCategory>().notNull().default("other"),
    // null = never stated (documents older than the field), not "draft".
    status: text("status", { enum: DOCUMENT_STATUSES }),
    // Human reference such as "DOC-2026-014", unique across the library.
    reference: text("reference"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("document_product_idx").on(t.productId, t.updatedAt),
    uniqueIndex("document_reference_idx").on(t.reference),
    check("document_title_chk", sql`length(btrim(${t.title})) BETWEEN 1 AND 200`),
    check("document_status_chk", sql`status IN ('draft', 'in_review', 'approved', 'obsolete')`),
    check("document_reference_chk", sql`length(btrim(reference)) BETWEEN 1 AND 60`),
  ],
);

export const documentVersion = pgTable(
  "document_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => document.id, { onDelete: "restrict" }),
    n: integer("n").notNull(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("document_version_n_idx").on(t.documentId, t.n),
    check("document_version_bytes_chk", sql`${t.bytes} > 0`),
  ],
);

// ---------------------------------------------------------------------------
// Product deliverables: what is owed, the proof of each acceptance criterion
// and the sign-offs. Not to be confused with a "deliverable" metric target,
// which is a published post.
// ---------------------------------------------------------------------------

export const DELIVERABLE_STATUSES = ["in_review", "accepted", "rejected"] as const;
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number];
export const CI_STATES = ["success", "failure", "pending"] as const;

// A criterion is met when it carries a proof: there is no separate flag to contradict it.
export type DeliverableCriterion = { label: string; proof: string | null };
// `ci` is never accepted from a client: it stays "pending" until a verified source sets it.
export type DeliverablePullRequest = { repository: string; number: number; title: string; ci: (typeof CI_STATES)[number] };
export type DeliverableMetadata = {
  version: string | null;
  commit: string | null;
  e2eScenarios: number | null;
  p95LatencyMs: number | null;
};

export const deliverable = pgTable(
  "deliverable",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    status: text("status", { enum: DELIVERABLE_STATUSES }).notNull().default("in_review"),
    // Always read and replaced as a whole, under `version`.
    criteria: jsonb("criteria").$type<DeliverableCriterion[]>().notNull(),
    pullRequests: jsonb("pull_requests").$type<DeliverablePullRequest[]>().notNull().default([]),
    metadata: jsonb("metadata").$type<DeliverableMetadata>().notNull(),
    // Sign-offs required, in display order.
    steps: jsonb("steps").$type<string[]>().notNull(),
    // Evidence revision: bumped by every edit, never by a sign-off. A sign-off
    // only counts for the revision it was given on.
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("deliverable_product_created_idx").on(t.productId, t.createdAt)],
);

export const deliverableValidation = pgTable(
  "deliverable_validation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliverableId: uuid("deliverable_id")
      .notNull()
      .references(() => deliverable.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    step: text("step").notNull(),
    decision: text("decision", { enum: APPROVAL_DECISIONS }).notNull(),
    comment: text("comment"),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // One decision per step and revision, whatever the concurrency.
  (t) => [uniqueIndex("deliverable_validation_step_idx").on(t.deliverableId, t.version, t.step)],
);

export const RND_STAGES = ["exploration", "prototype", "transfer"] as const;
export type RndBenchmark = { label: string; result: string | null };
export type RndDecision = { reference: string; url: string | null };

export const rndDossier = pgTable(
  "rnd_dossier",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    stage: text("stage", { enum: RND_STAGES }).notNull().default("exploration"),
    // Product ids and benchmarks: always read and replaced as a whole, under `version`.
    scope: jsonb("scope").$type<string[]>().notNull(),
    benchmarks: jsonb("benchmarks").$type<RndBenchmark[]>().notNull().default([]),
    // null = not stated, which is not the same as zero.
    budgetXaf: bigint("budget_xaf", { mode: "number" }),
    ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
    successCriterion: text("success_criterion"),
    // No decision register yet: a reference such as "ADR 0016", with its link.
    architectureDecision: jsonb("architecture_decision").$type<RndDecision>(),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("rnd_dossier_created_idx").on(t.createdAt)],
);

// Business registers: rows typed in by a person, never seeded. null = not stated.
// Same life cycle for all of them (see registers/register.ts), hence the shared columns.
const registerColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
const productRef = () => text("product_id").references(() => product.id, { onDelete: "restrict" });
const personRef = (name: string) => text(name).references(() => user.id, { onDelete: "set null" });
const xaf = (name: string) => bigint(name, { mode: "number" });

export const CRM_STAGES = ["prospect", "qualification", "quote_sent", "active", "lost"] as const;
export const QUOTE_STATUSES = ["draft", "sent", "signed"] as const;
export type NamedRole = { name: string; role: string };
export type CrmQuote = { label: string; amountXaf: number; status: (typeof QUOTE_STATUSES)[number] };

export const crmOpportunity = pgTable(
  "crm_opportunity",
  {
    ...registerColumns(),
    account: text("account").notNull(),
    summary: text("summary").notNull(),
    productId: productRef(),
    stage: text("stage", { enum: CRM_STAGES }).notNull(),
    amountXaf: xaf("amount_xaf"),
    probabilityPct: integer("probability_pct"),
    ownerId: personRef("owner_id"),
    reference: text("reference"),
    deadline: date("deadline"),
    contact: jsonb("contact").$type<NamedRole>(),
    // Always read and replaced as a whole, under `version`.
    components: jsonb("components").$type<NamedRole[]>().notNull().default([]),
    team: jsonb("team").$type<NamedRole[]>().notNull().default([]),
    quotes: jsonb("quotes").$type<CrmQuote[]>().notNull().default([]),
    documents: jsonb("documents").$type<{ name: string; received: boolean }[]>().notNull().default([]),
    risks: jsonb("risks").$type<string[]>().notNull().default([]),
  },
  (t) => [index("crm_opportunity_created_idx").on(t.createdAt)],
);

export const TENDER_STATUSES = ["watching", "preparing", "submitted", "won", "lost"] as const;
export const crmTender = pgTable(
  "crm_tender",
  {
    ...registerColumns(),
    title: text("title").notNull(),
    buyer: text("buyer").notNull(),
    reference: text("reference"),
    deadline: date("deadline"),
    status: text("status", { enum: TENDER_STATUSES }).notNull(),
    amountXaf: xaf("amount_xaf"),
    url: text("url"),
  },
  (t) => [index("crm_tender_created_idx").on(t.createdAt)],
);

export const SIGNAL_STATUSES = ["to_qualify", "qualified", "watching"] as const;
export const watchSignal = pgTable(
  "watch_signal",
  {
    ...registerColumns(),
    title: text("title").notNull(),
    city: text("city"),
    sector: text("sector").notNull(),
    amountXaf: xaf("amount_xaf"),
    source: text("source").notNull(),
    url: text("url"),
    status: text("status", { enum: SIGNAL_STATUSES }).notNull(),
  },
  (t) => [index("watch_signal_created_idx").on(t.createdAt)],
);

export const COMPETITOR_TONES = ["success", "warn", "neutral"] as const;
export const watchCompetitor = pgTable(
  "watch_competitor",
  {
    ...registerColumns(),
    title: text("title").notNull(),
    sector: text("sector").notNull(),
    position: text("position").notNull(),
    tone: text("tone", { enum: COMPETITOR_TONES }).notNull(),
    facts: jsonb("facts").$type<{ label: string; value: string | null }[]>().notNull().default([]),
  },
  (t) => [index("watch_competitor_created_idx").on(t.createdAt)],
);

// One statement per product and month; `month` is "YYYY-MM".
export const financeEntry = pgTable(
  "finance_entry",
  {
    ...registerColumns(),
    month: text("month").notNull(),
    productId: productRef().notNull(),
    revenueXaf: xaf("revenue_xaf"),
    infraCostXaf: xaf("infra_cost_xaf"),
    note: text("note"),
  },
  (t) => [uniqueIndex("finance_entry_month_product_idx").on(t.month, t.productId)],
);

export const financeSubscription = pgTable("finance_subscription", {
  ...registerColumns(),
  label: text("label").notNull(),
  detail: text("detail"),
  monthlyXaf: xaf("monthly_xaf"),
});

export const DEPENDENCY_STATES = ["active", "planned", "blocking"] as const;
export const portfolioDependency = pgTable(
  "portfolio_dependency",
  {
    productId: text("product_id").notNull().references(() => product.id, { onDelete: "cascade" }),
    service: text("service").notNull(),
    state: text("state", { enum: DEPENDENCY_STATES }).notNull(),
    updatedBy: personRef("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.service] })],
);

export const AI_AGENT_STATUSES = ["active", "paused", "planned"] as const;
export const aiAgent = pgTable("ai_agent", {
  ...registerColumns(),
  name: text("name").notNull(),
  mission: text("mission").notNull(),
  rule: text("rule").notNull(),
  supervisorId: personRef("supervisor_id"),
  status: text("status", { enum: AI_AGENT_STATUSES }).notNull(),
});

export const aiPlaybook = pgTable("ai_playbook", {
  ...registerColumns(),
  title: text("title").notNull(),
  agentName: text("agent_name").notNull(),
  revision: text("revision").notNull(),
  url: text("url"),
});

// A declared rule: `enforced` is what a person states, the API does not enforce it.
export const aiGuardrail = pgTable("ai_guardrail", {
  ...registerColumns(),
  label: text("label").notNull(),
  enforced: boolean("enforced").notNull(),
  monthlyCapXaf: xaf("monthly_cap_xaf"),
});

export const ADR_STATUSES = ["proposed", "accepted", "superseded"] as const;
export const engineeringAdr = pgTable("engineering_adr", {
  ...registerColumns(),
  reference: text("reference").notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: ADR_STATUSES }).notNull(),
  productId: productRef(),
  decidedAt: date("decided_at"),
  url: text("url"),
});

// Legal identity of the organisation: a single row, created by the first
// write. null = not stated; nothing is guessed or defaulted.
export const organisation = pgTable(
  "organisation",
  {
    id: text("id").primaryKey().default("default"),
    legalName: text("legal_name"),
    tradeName: text("trade_name"),
    legalForm: text("legal_form"),
    registrationNumber: text("registration_number"),
    taxId: text("tax_id"),
    address: text("address"),
    city: text("city"),
    country: text("country"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    version: integer("version").notNull().default(1),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  () => [
    check("organisation_singleton_chk", sql`id = 'default'`),
    check("organisation_country_chk", sql`country ~ '^[A-Z]{2}$'`),
  ],
);

export const PRESENCES = ["available", "busy", "away"] as const;

// Presence is declared by the person, never inferred from their activity.
export const memberProfile = pgTable(
  "member_profile",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title"),
    city: text("city"),
    presence: text("presence", { enum: PRESENCES }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  () => [check("member_profile_presence_chk", sql`presence IN ('available', 'busy', 'away')`)],
);

export const userFavorite = pgTable(
  "user_favorite",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
);

// A row means "paused"; resuming deletes it. History lives in the audit trail.
export const automationPause = pgTable("automation_pause", {
  key: text("key").primaryKey(),
  reason: text("reason"),
  pausedBy: text("paused_by").references(() => user.id, { onDelete: "set null" }),
  pausedAt: timestamp("paused_at", { withTimezone: true }).defaultNow().notNull(),
});
