import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, desc, eq, ne, notLike, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audited } from "../auth/audit.ts";
import { assertAssignable, notificationChannels, queueAssignmentNotice } from "../alerts/assignment.ts";
import { authorize } from "../auth/middleware.ts";
import { decide } from "../auth/rbac.ts";
import type { Db } from "../db/client.ts";
import { IMPORT_ORIGINS, IMPORT_STATUSES, importItem, product, task, taskSource, type ImportOrigin } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { IntegrationNotAvailableError } from "../integrations/registry.ts";
import type { CmsArticle, RadarTopic } from "../integrations/types.ts";
import { UpstreamError } from "../integrations/upstream.ts";
import { pipelineDefinition } from "../pipeline/definition.ts";
import { ProblemError } from "../problem.ts";
import { idParam, idempotencyHeader, jsonBody, problemResponse, security } from "./tasks.ts";

// ---------------------------------------------------------------------------
// Imports: what the CMS (Trigenys Insight) and the radar (Editorial OS) hand
// over. Pull-based, read-only upstream. A sync upserts descriptions keyed by
// (origin, external ref) and never touches an operator's decision; a human
// then turns an item into a task (with sources carrying provenance) or
// ignores it. Nothing is ever written back to the CMS.
// ---------------------------------------------------------------------------

const iso = z.iso.datetime();

export const ImportItemSchema = z
  .object({
    id: z.uuid(),
    origin: z.enum(IMPORT_ORIGINS),
    externalRef: z.string(),
    title: z.string(),
    url: z.string().nullable(),
    summary: z.string(),
    sources: z.array(z.string()),
    payload: z.record(z.string(), z.unknown()),
    observedAt: iso,
    status: z.enum(IMPORT_STATUSES),
    taskId: z.uuid().nullable(),
    decidedBy: z.string().nullable(),
    decidedAt: iso.nullable(),
    firstSeenAt: iso,
    syncedAt: iso,
  })
  .openapi("ImportItem");

const SyncImportsSchema = z
  .object({
    origin: z.enum([...IMPORT_ORIGINS, "all"]).default("all"),
    limit: z.number().int().min(1).max(200).default(50),
    since: iso.optional().openapi({ description: "Only items updated upstream after this instant" }),
    locale: z.enum(["fr", "en"]).optional(),
  })
  .openapi("SyncImports");

export const SyncReportSchema = z
  .object({
    origins: z.array(
      z.object({
        origin: z.enum(IMPORT_ORIGINS),
        fetched: z.number().int(),
        created: z.number().int(),
        updated: z.number().int(),
      }),
    ),
  })
  .openapi("SyncReport");

const LinkImportSchema = z
  .object({
    productId: z.string().min(1),
    type: z.string().min(1).max(40).default("post"),
    title: z.string().min(1).max(200).optional(),
    assigneeId: z.string().nullable().default(null),
  })
  .openapi("LinkImport");

const ListImportsQuery = z.object({
  origin: z.enum(IMPORT_ORIGINS).optional(),
  status: z.enum(IMPORT_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  locale: z.enum(["fr", "en"]).optional(),
  cmsVisibility: z.enum(["public", "private", "unknown"]).optional(),
});

type ImportRow = typeof importItem.$inferSelect;
const serialise = (r: ImportRow) => ({
  ...r,
  observedAt: r.observedAt.toISOString(),
  decidedAt: r.decidedAt?.toISOString() ?? null,
  firstSeenAt: r.firstSeenAt.toISOString(),
  syncedAt: r.syncedAt.toISOString(),
});

const importResource = async (c: Context<AppEnv>) => {
  const id = c.req.param("id") ?? "";
  const [row] = UUID.test(id) ? await c.var.db.select().from(importItem).where(eq(importItem.id, id)) : [];
  if (!row) throw new ProblemError(404, "Unknown import");
  return { type: "import" as const, id: row.id, productId: productOfOrigin(row.origin) };
};
// CMS articles belong to Trigenys Insight: reading, ignoring or synchronising
// them needs a role there. Radar proposals are not tied to a product yet; the
// link to a task is checked against the target product.
const CMS_PRODUCT = "insight";
const productOfOrigin = (origin: ImportOrigin) => (origin === "cms" ? CMS_PRODUCT : undefined);
const syncResource = async (c: Context<AppEnv>) => {
  const body = (await c.req.json().catch(() => ({}))) as { origin?: unknown };
  const origin = body.origin ?? "all";
  return { type: "import" as const, productId: origin === "cms" || origin === "all" ? CMS_PRODUCT : undefined };
};
const demoAllowed = (env: AppEnv["Bindings"]) => env.ALLOW_DEMO_IMPORTS === "true";
const demoRef = (ref: string) => ref.startsWith("mock-");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The task is created on the product named in the body: the writer must be
// allowed there, not merely on some product.
const productFromBody = async (c: Context<AppEnv>) => {
  const body = (await c.req.json().catch(() => ({}))) as { productId?: unknown };
  return { type: "task" as const, productId: typeof body.productId === "string" ? body.productId : "-" };
};

// ---------------------------------------------------------------------------
// Upstream → rows
// ---------------------------------------------------------------------------

type Incoming = Pick<ImportRow, "origin" | "externalRef" | "title" | "url" | "summary" | "sources" | "payload" | "observedAt">;

const fromArticle = (a: CmsArticle): Incoming => ({
  origin: "cms",
  externalRef: a.externalRef,
  title: a.title,
  url: a.url,
  summary: a.excerpt,
  sources: a.url ? [a.url] : [],
  // Latest revision status does not establish public visibility. Preserve
  // the explicit upstream fact (including false); legacy adapters stay unknown.
  payload: { locale: a.locale, status: a.status, publishedAt: a.publishedAt, updatedAt: a.updatedAt,
    ...(typeof a.isPublic === "boolean" ? { isPublic: a.isPublic } : {}) },
  observedAt: new Date(a.status === "published" && a.url ? (a.publishedAt ?? a.updatedAt) : a.updatedAt),
});

const fromTopic = (t: RadarTopic): Incoming => ({
  origin: "radar",
  externalRef: t.externalRef,
  title: t.title,
  url: null,
  summary: [t.angle, t.format ? `Format proposé : ${t.format}` : null].filter(Boolean).join("\n"),
  sources: t.sources,
  payload: { angle: t.angle, format: t.format, vertical: t.vertical, score: t.score, updatedAt: t.updatedAt },
  observedAt: new Date(t.observedAt),
});

async function upsertAll(db: Db, rows: Incoming[]) {
  let created = 0;
  let updated = 0;
  const now = new Date();
  // PostgreSQL cannot update the same conflict key twice in one INSERT.
  // Deduplicate at the persistence boundary and batch the inventory to avoid
  // hundreds of Worker-to-database round trips on the historical import.
  const unique = [...new Map(rows.map((row) => [JSON.stringify([row.origin, row.externalRef]), row])).values()];
  for (let offset = 0; offset < unique.length; offset += 50) {
    const batch = unique.slice(offset, offset + 50);
    const results = await db
      .insert(importItem)
      .values(batch.map((row) => ({ ...row, syncedAt: now })))
      .onConflictDoUpdate({
        target: [importItem.origin, importItem.externalRef],
        // Description only: status, task and decision stay as the operator left them.
        set: {
          title: sql`excluded.title`,
          url: sql`excluded.url`,
          summary: sql`excluded.summary`,
          sources: sql`excluded.sources`,
          payload: sql`excluded.payload`,
          observedAt: sql`excluded.observed_at`,
          syncedAt: sql`excluded.synced_at`,
        },
        // A slow concurrent Radar response must not replace a newer proposal.
        // Compare timestamps in PostgreSQL (including microseconds), not JS Date.
        // Legacy rows without an upstream timestamp can be initialized.
        // CMS behavior is deliberately unchanged.
        setWhere: sql`excluded.origin <> 'radar'
          OR ${importItem.payload}->>'updatedAt' IS NULL
          OR (excluded.payload->>'updatedAt')::timestamptz >=
             (${importItem.payload}->>'updatedAt')::timestamptz`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` });
    for (const res of results) {
      if (res.inserted) created += 1;
      else updated += 1;
    }
  }
  return { created, updated };
}

const provenance = (item: ImportRow) => {
  const date = item.observedAt.toISOString().slice(0, 10);
  const origin = item.origin === "cms" ? "CMS Trigenys Insight" : "radar Editorial OS";
  return `Origine : ${origin} (réf. ${item.externalRef}), ${item.origin === "cms" ? (item.payload.status === "published" && item.url ? "publié" : "mis à jour") : "observé"} le ${date}.`;
};

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const listImports = createRoute({
  method: "get",
  path: "/imports",
  tags: ["imports"],
  summary: "Items received from the CMS and the radar, most recent first",
  security,
  middleware: [authorize("content.read")] as const,
  request: { query: ListImportsQuery },
  responses: {
    200: { description: "Items", content: { "application/json": { schema: z.array(ImportItemSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
  },
});

const syncImports = createRoute({
  method: "post",
  path: "/imports/sync",
  tags: ["imports"],
  summary: "Pull recent items from the CMS and/or the radar (upsert, never resets decisions)",
  security,
  middleware: [authorize("content.write", syncResource)] as const,
  request: { body: jsonBody(SyncImportsSchema) },
  responses: {
    200: { description: "Per-origin counts", content: { "application/json": { schema: SyncReportSchema } } },
    400: problemResponse("Invalid body"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
    502: problemResponse("Upstream unavailable"),
    503: problemResponse("Integration not configured"),
  },
});

const getImport = createRoute({
  method: "get",
  path: "/imports/{id}",
  tags: ["imports"],
  summary: "One item, for preview before any editorial action",
  security,
  middleware: [authorize("content.read", importResource)] as const,
  request: { params: idParam },
  responses: {
    200: { description: "Item", content: { "application/json": { schema: ImportItemSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
    404: problemResponse("Unknown import"),
  },
});

const linkImport = createRoute({
  method: "post",
  path: "/imports/{id}/task",
  tags: ["imports"],
  summary: "Create a task from the item, with sources carrying its provenance (audited, Idempotency-Key)",
  security,
  middleware: [authorize("content.write", productFromBody)] as const,
  request: { params: idParam, body: jsonBody(LinkImportSchema), headers: idempotencyHeader },
  responses: {
    201: { description: "Item now linked to the created task", content: { "application/json": { schema: ImportItemSchema } } },
    400: problemResponse("Invalid body"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown import or product"),
    409: problemResponse("Item already linked or ignored"),
    422: problemResponse("Idempotency-Key reused for a different request, or assignee without access to the product"),
  },
});

const ignoreImport = createRoute({
  method: "post",
  path: "/imports/{id}/ignore",
  tags: ["imports"],
  summary: "Set the item aside without creating anything (audited)",
  security,
  middleware: [authorize("content.write", importResource)] as const,
  request: { params: idParam },
  responses: {
    200: { description: "Item ignored", content: { "application/json": { schema: ImportItemSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
    404: problemResponse("Unknown import"),
    409: problemResponse("Item already linked to a task"),
  },
});

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function itemOr404(db: Db, id: string) {
  const [row] = await db.select().from(importItem).where(eq(importItem.id, id));
  if (!row) throw new ProblemError(404, "Unknown import");
  return row;
}

export const importRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listImports, async (c) => {
    const q = c.req.valid("query");
    const where: SQL[] = [];
    if (!demoAllowed(c.env)) where.push(notLike(importItem.externalRef, "mock-%"));
    if (q.origin) where.push(eq(importItem.origin, q.origin));
    if (!decide("content.read", c.var.principal!, { type: "import", productId: CMS_PRODUCT }).allowed) where.push(ne(importItem.origin, "cms"));
    if (q.status) where.push(eq(importItem.status, q.status));
    if (q.locale) where.push(sql`${importItem.payload}->>'locale' = ${q.locale}`);
    // Latest revision status is independent of observed public visibility.
    // Only explicit JSON booleans are facts; missing, null and legacy values
    // are unknown. Filter persisted rows before applying the existing limit.
    if (q.cmsVisibility) {
      where.push(eq(importItem.origin, "cms"));
      const visibility = sql`${importItem.payload}->'isPublic'`;
      if (q.cmsVisibility === "unknown") {
        where.push(sql`jsonb_typeof(${visibility}) IS DISTINCT FROM 'boolean'`);
      } else {
        where.push(sql`${visibility} = ${q.cmsVisibility === "public" ? "true" : "false"}::jsonb`);
      }
    }
    const rows = await c.var.db
      .select()
      .from(importItem)
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(importItem.observedAt), desc(importItem.firstSeenAt))
      .limit(q.limit);
    return c.json(rows.map(serialise), 200);
  })

  .openapi(syncImports, async (c) => {
    const body = c.req.valid("json");
    const principal = c.var.principal!;
    const requested: ImportOrigin[] = body.origin === "all" ? [...IMPORT_ORIGINS] : [body.origin];
    const origins = requested.filter((origin) => demoAllowed(c.env) || (origin === "cms" ? c.var.integrations.cms.name !== "mock-cms" : c.var.integrations.radar.name !== "mock-radar"));
    if (!origins.length) throw new ProblemError(503, "No live source configured", { detail: "Connect the requested source before synchronizing operational data." });
    // Resolve upstream calls before opening the audit/write transaction.
    const incoming = await Promise.all(origins.map(async (origin) => {
      const query = { limit: body.limit, ...(body.since ? { since: body.since } : {}) };
      try {
        const rows = origin === "cms"
          ? (await c.var.integrations.cms.listArticles({ ...query, ...(body.locale ? { locale: body.locale } : {}) })).map(fromArticle)
          : (await c.var.integrations.radar.listProposals(query)).map(fromTopic);
        return { origin, rows: demoAllowed(c.env) ? rows : rows.filter((r) => !demoRef(r.externalRef)) };
      } catch (e) {
        if (e instanceof UpstreamError) throw new ProblemError(502, "Upstream unavailable", { detail: e.message });
        if (e instanceof IntegrationNotAvailableError) throw new ProblemError(503, "Integration not configured", { detail: e.message });
        throw e;
      }
    }));
    const report = await audited(
      c.var.db,
      { actor: principal, action: "import.sync", resource: { type: "service" }, requestId: c.var.requestId, details: { origins, limit: body.limit, locale: body.locale ?? "fr" } },
      async (tx) => {
        const out = [];
        for (const { origin, rows } of incoming) {
          const counts = await upsertAll(tx as unknown as Db, rows);
          out.push({ origin, fetched: rows.length, ...counts });
        }
        return { origins: out };
      },
    );
    return c.json(report, 200);
  })

  .openapi(getImport, async (c) => {
    const item = await itemOr404(c.var.db, c.req.valid("param").id);
    if (!demoAllowed(c.env) && demoRef(item.externalRef)) throw new ProblemError(404, "Unknown import");
    return c.json(serialise(item), 200);
  })

  .openapi(linkImport, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const principal = c.var.principal!;
    const result = await idempotent(c, { id, ...body }, async () => {
      const item = await itemOr404(c.var.db, id);
      if (!demoAllowed(c.env) && demoRef(item.externalRef)) throw new ProblemError(404, "Unknown import");
      if (item.status !== "new") throw new ProblemError(409, `Item already ${item.status}`);
      const [p] = await c.var.db.select({ id: product.id }).from(product).where(eq(product.id, body.productId));
      if (!p) throw new ProblemError(404, "Unknown product");
      if (item.origin === "cms" && body.productId !== CMS_PRODUCT) throw new ProblemError(409, "Insight CMS items belong to Trigenys Insight");
      const title = body.title ?? item.title.slice(0, 200);
      const row = await audited(
        c.var.db,
        {
          actor: principal,
          action: "import.link",
          resource: { type: "import", id, productId: body.productId },
          requestId: c.var.requestId,
          details: { origin: item.origin, externalRef: item.externalRef, type: body.type },
        },
        async (tx) => {
          if (body.assigneeId) await assertAssignable(tx, body.productId, body.assigneeId);
          const [created] = await tx
            .insert(task)
            .values({
              productId: body.productId,
              type: body.type,
              title,
              brief: [item.summary, provenance(item)].filter(Boolean).join("\n\n"),
              assigneeId: body.assigneeId,
              state: pipelineDefinition.initial,
              createdBy: principal.userId,
            })
            .returning();
          const sources =
            item.origin === "cms"
              ? [{ title: item.title, url: item.url, note: provenance(item) }]
              : [
                  { title: item.title, url: null, note: provenance(item) },
                  ...item.sources.map((url, i) => ({ title: `Source ${i + 1} du radar`, url, note: "" })),
                ];
          await tx.insert(taskSource).values(sources.map((s) => ({ taskId: created!.id, origin: item.origin, ...s, addedBy: principal.userId })));
          const [linked] = await tx
            .update(importItem)
            .set({ status: "linked", taskId: created!.id, decidedBy: principal.userId, decidedAt: new Date() })
            .where(and(eq(importItem.id, id), eq(importItem.status, "new")))
            .returning();
          if (!linked) throw new ProblemError(409, "Item already decided");
          await queueAssignmentNotice(tx, {
            taskId: created!.id,
            version: created!.version,
            assigneeId: created!.assigneeId,
            previousAssigneeId: null,
            actorId: principal.userId,
          }, notificationChannels(c.env, "task_assigned"));
          return linked;
        },
      );
      return { status: 201 as const, body: serialise(row) };
    });
    return c.json(result.body, result.status);
  })

  .openapi(ignoreImport, async (c) => {
    const { id } = c.req.valid("param");
    const principal = c.var.principal!;
    const item = await itemOr404(c.var.db, id);
    if (!demoAllowed(c.env) && demoRef(item.externalRef)) throw new ProblemError(404, "Unknown import");
    if (item.status === "linked") throw new ProblemError(409, "Item already linked to a task");
    if (item.status === "ignored") return c.json(serialise(item), 200);
    const row = await audited(
      c.var.db,
      { actor: principal, action: "import.ignore", resource: { type: "import", id }, requestId: c.var.requestId, details: { origin: item.origin, externalRef: item.externalRef } },
      async (tx) => {
        const [r] = await tx.update(importItem).set({ status: "ignored", decidedBy: principal.userId, decidedAt: new Date() }).where(and(eq(importItem.id, id), eq(importItem.status, "new"))).returning();
        if (r) return r;
        const [current] = await tx.select().from(importItem).where(eq(importItem.id, id));
        if (current?.status === "ignored") return current;
        throw new ProblemError(409, "Item already decided");
      },
    );
    return c.json(serialise(row), 200);
  });
