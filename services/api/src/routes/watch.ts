import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Db, Tx } from "../db/client.ts";
import { WATCH_ACTION_STATUSES, watchAction, watchReport } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { sha256Text, stableStringify } from "../visuals/canonical.ts";
import {
  WATCH_ACTION_STATUS,
  WatchCounterSchema,
  WatchLinkSchema,
  WatchReportInputSchema,
  WatchSectionSchema,
  type WatchReportInput,
} from "../watch/contract.ts";
import { idParam, jsonBody, problemResponse, security } from "./tasks.ts";

// ---------------------------------------------------------------------------
// Watch (veille): structured reports pushed by an external agent. One report
// per (source, reportDate): an identical re-send writes nothing, a changed one
// replaces the content and bumps the version. Priority actions keep the
// status a person gave them across re-sends. See ADR 0018.
// ---------------------------------------------------------------------------

const iso = z.iso.datetime();
const day = z.iso.date();

export const WatchActionSchema = z
  .object({
    id: z.uuid(),
    reportId: z.uuid(),
    key: z.string(),
    position: z.number().int(),
    title: z.string(),
    detail: z.string(),
    dueOn: day.nullable(),
    links: z.array(WatchLinkSchema),
    status: z.enum(WATCH_ACTION_STATUSES),
    completedBy: z.string().nullable(),
    completedAt: iso.nullable(),
  })
  .openapi("WatchAction");

const reportFields = {
  id: z.uuid(),
  source: z.string(),
  reportDate: day,
  title: z.string(),
  periodStart: day.nullable(),
  periodEnd: day.nullable(),
  summary: z.string(),
  counters: z.array(WatchCounterSchema),
  version: z.number().int(),
  receivedAt: iso,
  updatedAt: iso,
};

export const WatchReportSummarySchema = z
  .object({ ...reportFields, actionsOpen: z.number().int(), actionsTotal: z.number().int() })
  .openapi("WatchReportSummary");

export const WatchReportSchema = z
  .object({ ...reportFields, sections: z.array(WatchSectionSchema), actions: z.array(WatchActionSchema) })
  .openapi("WatchReport");

export const WatchIngestResultSchema = z
  .object({ outcome: z.enum(["created", "updated", "unchanged"]), report: WatchReportSchema })
  .openapi("WatchIngestResult");

export const WatchActionWithReportSchema = WatchActionSchema.extend({
  report: z.object({ id: z.uuid(), source: z.string(), reportDate: day, title: z.string() }),
}).openapi("WatchActionWithReport");

const ListReportsQuery = z.object({
  source: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(30),
});

const ListActionsQuery = z.object({
  status: z.enum(WATCH_ACTION_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const SetActionStatusSchema = z.object({ status: WATCH_ACTION_STATUS }).openapi("SetWatchActionStatus");

type ReportRow = typeof watchReport.$inferSelect;
type ActionRow = typeof watchAction.$inferSelect;

const serialiseAction = (a: ActionRow) => ({
  id: a.id,
  reportId: a.reportId,
  key: a.key,
  position: a.position,
  title: a.title,
  detail: a.detail,
  dueOn: a.dueOn,
  links: a.links,
  status: a.status,
  completedBy: a.completedBy,
  completedAt: a.completedAt?.toISOString() ?? null,
});

const serialiseHead = (r: ReportRow) => ({
  id: r.id,
  source: r.source,
  reportDate: r.reportDate,
  title: r.title,
  periodStart: r.periodStart,
  periodEnd: r.periodEnd,
  summary: r.summary,
  counters: r.counters,
  version: r.version,
  receivedAt: r.receivedAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

// ---------------------------------------------------------------------------
// Ingestion
// ---------------------------------------------------------------------------

// A key that survives re-sends: the one the agent gave, else the normalised
// title (accents, case and spacing do not change the action).
async function actionKey(a: WatchReportInput["actions"][number]): Promise<string> {
  if (a.key) return a.key;
  const normalised = a.title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
  return `t-${(await sha256Text(normalised)).slice(0, 16)}`;
}

async function reconcileActions(tx: Tx, reportId: string, actions: WatchReportInput["actions"]) {
  const desired = await Promise.all(actions.map(async (a, position) => ({ ...a, position, key: await actionKey(a) })));
  const keys = desired.map((a) => a.key);
  if (new Set(keys).size !== keys.length) throw new ProblemError(400, "Duplicate action", { detail: "Two actions share the same key or title" });
  for (const a of desired) {
    const values = { position: a.position, title: a.title, detail: a.detail ?? "", dueOn: a.dueOn ?? null, links: a.links };
    await tx
      .insert(watchAction)
      .values({ reportId, key: a.key, ...values })
      // Description only: status and completion stay as the person left them.
      .onConflictDoUpdate({ target: [watchAction.reportId, watchAction.key], set: values });
  }
  // Only open actions the report no longer lists go away; a done one is history.
  const stale: SQL[] = [eq(watchAction.reportId, reportId), eq(watchAction.status, "open")];
  if (keys.length) stale.push(notInArray(watchAction.key, keys));
  await tx.delete(watchAction).where(and(...stale));
}

async function loadReport(db: Db, id: string) {
  const [row] = await db.select().from(watchReport).where(eq(watchReport.id, id));
  if (!row) throw new ProblemError(404, "Unknown watch report");
  const actions = await db
    .select()
    .from(watchAction)
    .where(eq(watchAction.reportId, id))
    .orderBy(asc(watchAction.position), asc(watchAction.createdAt));
  return { ...serialiseHead(row), sections: row.sections, actions: actions.map(serialiseAction) };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const ingestReport = createRoute({
  method: "post",
  path: "/watch/reports",
  tags: ["watch"],
  summary: "Ingest a watch report; idempotent per (source, reportDate), an identical re-send writes nothing (audited)",
  security,
  middleware: [authorize("watch.write", () => ({ type: "watch_report" }))] as const,
  request: { body: jsonBody(WatchReportInputSchema) },
  responses: {
    201: { description: "Report created", content: { "application/json": { schema: WatchIngestResultSchema } } },
    200: { description: "Report updated, or unchanged when identical", content: { "application/json": { schema: WatchIngestResultSchema } } },
    400: problemResponse("Invalid body"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
  },
});

const listReports = createRoute({
  method: "get",
  path: "/watch/reports",
  tags: ["watch"],
  summary: "Watch reports, most recent report date first",
  security,
  middleware: [authorize("watch.read", () => ({ type: "watch_report" }))] as const,
  request: { query: ListReportsQuery },
  responses: {
    200: { description: "Reports", content: { "application/json": { schema: z.array(WatchReportSummarySchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
  },
});

const getReport = createRoute({
  method: "get",
  path: "/watch/reports/{id}",
  tags: ["watch"],
  summary: "One watch report with its sections and priority actions",
  security,
  middleware: [authorize("watch.read", () => ({ type: "watch_report" }))] as const,
  request: { params: idParam },
  responses: {
    200: { description: "Report", content: { "application/json": { schema: WatchReportSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
    404: problemResponse("Unknown watch report"),
  },
});

const listActions = createRoute({
  method: "get",
  path: "/watch/actions",
  tags: ["watch"],
  summary: "Priority actions across reports, earliest due date first",
  security,
  middleware: [authorize("watch.read", () => ({ type: "watch_action" }))] as const,
  request: { query: ListActionsQuery },
  responses: {
    200: { description: "Actions", content: { "application/json": { schema: z.array(WatchActionWithReportSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
  },
});

const setActionStatus = createRoute({
  method: "post",
  path: "/watch/actions/{id}/status",
  tags: ["watch"],
  summary: "Mark a priority action done or open again; a no-op when already in that status (audited)",
  security,
  middleware: [authorize("watch.write", () => ({ type: "watch_action" }))] as const,
  request: { params: idParam, body: jsonBody(SetActionStatusSchema) },
  responses: {
    200: { description: "Action", content: { "application/json": { schema: WatchActionSchema } } },
    400: problemResponse("Invalid body"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
    404: problemResponse("Unknown watch action"),
  },
});

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export const watchRoutes = new OpenAPIHono<AppEnv>()
  .openapi(ingestReport, async (c) => {
    const body = c.req.valid("json");
    const db = c.var.db;
    const fingerprint = await sha256Text(stableStringify(body));
    const [existing] = await db
      .select({ id: watchReport.id, fingerprint: watchReport.fingerprint })
      .from(watchReport)
      .where(and(eq(watchReport.source, body.source), eq(watchReport.reportDate, body.reportDate)));
    // Converged: same content for the same (source, date). Zero writes.
    if (existing?.fingerprint === fingerprint) {
      return c.json({ outcome: "unchanged" as const, report: await loadReport(db, existing.id) }, 200);
    }

    const content = {
      title: body.title,
      periodStart: body.periodStart ?? null,
      periodEnd: body.periodEnd ?? null,
      summary: body.summary ?? "",
      counters: body.counters,
      sections: body.sections,
      fingerprint,
    };
    const result = await audited(
      db,
      {
        actor: c.var.principal!,
        action: "watch.ingest",
        resource: { type: "watch_report", id: existing?.id },
        requestId: c.var.requestId,
        details: { source: body.source, reportDate: body.reportDate, fingerprint, actions: body.actions.length },
      },
      async (tx) => {
        const [row] = await tx
          .insert(watchReport)
          .values({ source: body.source, reportDate: body.reportDate, ...content })
          .onConflictDoUpdate({
            target: [watchReport.source, watchReport.reportDate],
            set: { ...content, version: sql`${watchReport.version} + 1`, updatedAt: sql`now()` },
            // A concurrent identical send already landed: leave it untouched.
            setWhere: sql`${watchReport.fingerprint} <> ${fingerprint}`,
          })
          .returning({ id: watchReport.id, inserted: sql<boolean>`(xmax = 0)` });
        if (!row) return { outcome: "unchanged" as const, id: existing!.id };
        await reconcileActions(tx, row.id, body.actions);
        return { outcome: row.inserted ? ("created" as const) : ("updated" as const), id: row.id };
      },
    );
    const report = await loadReport(db, result.id);
    return result.outcome === "created"
      ? c.json({ outcome: "created" as const, report }, 201)
      : c.json({ outcome: result.outcome, report }, 200);
  })

  .openapi(listReports, async (c) => {
    const q = c.req.valid("query");
    const db = c.var.db;
    const rows = await db
      .select()
      .from(watchReport)
      .where(q.source ? eq(watchReport.source, q.source) : undefined)
      .orderBy(desc(watchReport.reportDate), asc(watchReport.source))
      .limit(q.limit);
    const counts = rows.length
      ? await db
          .select({
            reportId: watchAction.reportId,
            total: sql<number>`count(*)::int`,
            open: sql<number>`count(*) filter (where ${watchAction.status} = 'open')::int`,
          })
          .from(watchAction)
          .where(inArray(watchAction.reportId, rows.map((r) => r.id)))
          .groupBy(watchAction.reportId)
      : [];
    const byReport = new Map(counts.map((r) => [r.reportId, r]));
    return c.json(
      rows.map((r) => ({ ...serialiseHead(r), actionsOpen: byReport.get(r.id)?.open ?? 0, actionsTotal: byReport.get(r.id)?.total ?? 0 })),
      200,
    );
  })

  .openapi(getReport, async (c) => c.json(await loadReport(c.var.db, c.req.valid("param").id), 200))

  .openapi(listActions, async (c) => {
    const q = c.req.valid("query");
    const rows = await c.var.db
      .select({ action: watchAction, report: { id: watchReport.id, source: watchReport.source, reportDate: watchReport.reportDate, title: watchReport.title } })
      .from(watchAction)
      .innerJoin(watchReport, eq(watchAction.reportId, watchReport.id))
      .where(q.status ? eq(watchAction.status, q.status) : undefined)
      .orderBy(sql`${watchAction.dueOn} asc nulls last`, desc(watchReport.reportDate), asc(watchAction.position))
      .limit(q.limit);
    return c.json(rows.map((r) => ({ ...serialiseAction(r.action), report: r.report })), 200);
  })

  .openapi(setActionStatus, async (c) => {
    const { id } = c.req.valid("param");
    const { status } = c.req.valid("json");
    const db = c.var.db;
    const [current] = await db.select().from(watchAction).where(eq(watchAction.id, id));
    if (!current) throw new ProblemError(404, "Unknown watch action");
    if (current.status === status) return c.json(serialiseAction(current), 200);
    const principal = c.var.principal!;
    const updated = await audited(
      db,
      { actor: principal, action: "watch.action.status", resource: { type: "watch_action", id }, requestId: c.var.requestId, details: { from: current.status, to: status } },
      async (tx) => {
        const [row] = await tx
          .update(watchAction)
          .set(
            status === "done"
              ? { status, completedBy: principal.userId, completedAt: sql`now()` }
              : { status, completedBy: null, completedAt: null },
          )
          .where(eq(watchAction.id, id))
          .returning();
        return row!;
      },
    );
    return c.json(serialiseAction(updated), 200);
  });
