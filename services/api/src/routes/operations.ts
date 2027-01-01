import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, count, desc, eq, gte, inArray, isNull, lt, max, ne, notInArray, sql, sum, type SQL } from "drizzle-orm";
import { reconcileAlerts } from "../alerts/reconcile.ts";
import { recordRun, RUN_RETENTION_DAYS } from "../automations/runs.ts";
import { audited, recordAudit } from "../auth/audit.ts";
import { directoryConfigFromEnv } from "../auth/directory.ts";
import { authorize } from "../auth/middleware.ts";
import { readableProducts } from "../auth/rbac.ts";
import {
  AI_INTERACTION_STATUSES,
  aiInteraction,
  alert,
  AUTOMATION_OUTCOMES,
  automationPause,
  automationRun,
  contractObjective,
  delivery,
  deliveryAttempt,
  metricSnapshot,
  product,
  PRODUCT_TYPES,
  task,
  taskTransition,
  user,
  type TaskState,
} from "../db/schema.ts";
import type { Db } from "../db/client.ts";
import type { AppEnv, Bindings } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { integrationModes } from "../integrations/registry.ts";
import { newestFirst, olderThan } from "../pagination.ts";
import { ProblemError, ProblemSchema } from "../problem.ts";
import { dispatch } from "../publishing/dispatch.ts";
import { alertTuning, dispatchTuning } from "../publishing/scheduled.ts";
import { idempotencyHeader, jsonBody } from "./tasks.ts";

const problemResponse = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});

const security: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];
const CLOSED_STATES: TaskState[] = ["published", "measured", "rejected"];
const DAY = 24 * 60 * 60 * 1000;

const inScope = (column: Parameters<typeof inArray>[0], scope: string[] | null): SQL | undefined =>
  scope === null ? undefined : scope.length ? inArray(column, scope) : sql`false`;

const toCounts = <K extends string>(rows: { key: K; n: number }[]) => new Map(rows.map((r) => [r.key, Number(r.n)]));

// ------------------------------------------------------------- portfolio

const PortfolioEntrySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    type: z.enum(PRODUCT_TYPES).nullable().openapi({ description: "Typology; null = not classified" }),
    seoMonitorUrl: z.string().nullable(),
    tasks: z.object({
      open: z.number().int(),
      late: z.number().int(),
      awaitingApproval: z.number().int(),
      publishedLast30Days: z.number().int(),
    }),
    alerts: z.object({ active: z.number().int(), p1: z.number().int() }),
    publishing: z.object({ scheduled: z.number().int(), failed: z.number().int() }),
    activeObjectives: z.number().int(),
    lastActivityAt: z.iso.datetime().nullable().openapi({ description: "Latest task state change" }),
    health: z.enum(["ok", "watch", "at_risk"]).openapi({ description: "at_risk: a P1 alert or a failed publication; watch: late work" }),
  })
  .openapi("PortfolioEntry");

const portfolioRoute = createRoute({
  method: "get",
  path: "/portfolio",
  tags: ["workspace"],
  summary: "One health line per product the caller can read",
  security,
  middleware: [authorize("product.read", () => ({ type: "portfolio" }))] as const,
  responses: {
    200: { description: "Products, by name", content: { "application/json": { schema: z.array(PortfolioEntrySchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("No product role"),
  },
});

// ---------------------------------------------------------- AI operations

const AiOperationsSchema = z
  .object({
    window: z.object({ from: z.iso.datetime(), to: z.iso.datetime(), days: z.number().int() }),
    totals: z.object({
      interactions: z.number().int(),
      byStatus: z.record(z.enum(AI_INTERACTION_STATUSES), z.number().int()),
      acceptanceRate: z.number().nullable().openapi({ description: "accepted / (accepted + dismissed); null without decisions" }),
      tokensIn: z.number().int(),
      tokensOut: z.number().int(),
    }),
    byModel: z.array(z.object({ model: z.string(), interactions: z.number().int(), tokensIn: z.number().int(), tokensOut: z.number().int() })),
    byAction: z.array(z.object({ action: z.string(), interactions: z.number().int(), accepted: z.number().int() })),
    byDay: z.array(z.object({ day: z.string().openapi({ example: "2026-12-07" }), interactions: z.number().int(), tokens: z.number().int() })),
    recent: z.array(
      z.object({
        id: z.uuid(),
        taskId: z.uuid(),
        taskTitle: z.string(),
        productId: z.string(),
        action: z.string(),
        model: z.string(),
        status: z.enum(AI_INTERACTION_STATUSES),
        tokensIn: z.number().int(),
        tokensOut: z.number().int(),
        actor: z.object({ id: z.string(), name: z.string() }).nullable(),
        createdAt: z.iso.datetime(),
      }),
    ),
  })
  .openapi("AiOperations");

const aiRoute = createRoute({
  method: "get",
  path: "/ai/operations",
  tags: ["workspace"],
  summary: "Assistant usage, acceptance and token consumption over a window",
  security,
  middleware: [authorize("report.read", () => ({ type: "ai" }))] as const,
  request: { query: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) },
  responses: {
    200: { description: "Usage", content: { "application/json": { schema: AiOperationsSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("No reporting role"),
  },
});

// ------------------------------------------------------------ automations

const AutomationSchema = z
  .object({
    key: z.string(),
    label: z.string(),
    schedule: z.string().openapi({ description: "When the Worker cron runs it" }),
    state: z.enum(["active", "probe", "disabled"]),
    mode: z.enum(["mock", "live"]).nullable().openapi({ description: "Connector mode the job relies on, if any" }),
    lastActivityAt: z.iso.datetime().nullable().openapi({ description: "Latest effect recorded in the database; null when not traceable" }),
    paused: z
      .object({ at: z.iso.datetime(), by: z.object({ id: z.string(), name: z.string() }).nullable(), reason: z.string().nullable() })
      .nullable()
      .openapi({ description: "Set while an administrator paused the job; `state` stays the configured one" }),
    runnable: z.boolean().openapi({ description: "Can be run on demand now: no real external service involved, and not paused" }),
  })
  .openapi("Automation");

const automationsRoute = createRoute({
  method: "get",
  path: "/automations",
  tags: ["workflows"],
  summary: "Scheduled jobs of the Worker, their state and latest recorded effect (global admin)",
  security,
  middleware: [authorize("workflow.read", () => ({ type: "workflow" }))] as const,
  responses: {
    200: { description: "Jobs", content: { "application/json": { schema: z.array(AutomationSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not a global administrator"),
  },
});

const keyParam = z.object({ key: z.string().min(1).openapi({ example: "alerts.reconcile" }) });
const automationResource = (c: { req: { param(name: "key"): string | undefined } }) => ({ type: "automation", id: c.req.param("key") });
const automationErrors = {
  401: problemResponse("No valid session"),
  403: problemResponse("Not a global administrator"),
  404: problemResponse("Unknown automation"),
};

const pauseRoute = createRoute({
  method: "post",
  path: "/automations/{key}/pause",
  tags: ["workflows"],
  summary: "Pause a scheduled job from its next run (global admin, audited)",
  description: "A run already started finishes. Pausing a paused job changes nothing. Only the schedule is paused, not the manual routes doing similar work.",
  security,
  middleware: [authorize("automation.manage", automationResource)] as const,
  request: {
    params: keyParam,
    body: jsonBody(z.object({ reason: z.string().trim().min(1).max(500).optional() }).strict().openapi("PauseAutomation")),
  },
  responses: {
    200: { description: "Current state", content: { "application/json": { schema: AutomationSchema } } },
    400: problemResponse("Invalid request"),
    ...automationErrors,
  },
});

const resumeRoute = createRoute({
  method: "post",
  path: "/automations/{key}/resume",
  tags: ["workflows"],
  summary: "Resume a paused job (global admin, audited); no effect when it is not paused",
  security,
  middleware: [authorize("automation.manage", automationResource)] as const,
  request: { params: keyParam },
  responses: {
    200: { description: "Current state", content: { "application/json": { schema: AutomationSchema } } },
    ...automationErrors,
  },
});

const runRoute = createRoute({
  method: "post",
  path: "/automations/{key}/run",
  tags: ["workflows"],
  summary: "Run a job now, without any real external service (global admin, audited, Idempotency-Key)",
  description:
    "publishing.dispatch runs with the mock publisher only. alerts.reconcile updates the alerts and sends nothing itself. Any other job, and publishing in live mode, is refused with 422.",
  security,
  middleware: [authorize("automation.manage", automationResource)] as const,
  request: { params: keyParam, headers: idempotencyHeader },
  responses: {
    200: {
      description: "Finished run",
      content: {
        "application/json": {
          schema: z.object({ key: z.string(), report: z.record(z.string(), z.unknown()) }).openapi("AutomationRunResult"),
        },
      },
    },
    ...automationErrors,
    409: problemResponse("The job is paused"),
    422: problemResponse("The job needs a real external service, or Idempotency-Key reused"),
  },
});

const AutomationRunSchema = z
  .object({
    id: z.uuid(),
    key: z.string(),
    label: z.string(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    durationMs: z.number().int(),
    outcome: z.enum(AUTOMATION_OUTCOMES),
    error: z.string().nullable(),
  })
  .openapi("AutomationRun");

const automationRunsRoute = createRoute({
  method: "get",
  path: "/automations/runs",
  tags: ["workflows"],
  summary: "Finished runs of the scheduled jobs, newest first (global admin)",
  description: `Recorded since this route exists and kept ${RUN_RETENTION_DAYS} days. A run skipped by configuration is not recorded. Page with \`before\` and \`beforeId\` = the \`startedAt\` and \`id\` of the last run received.`,
  security,
  middleware: [authorize("workflow.read", () => ({ type: "workflow" }))] as const,
  request: {
    query: z.object({
      key: z.string().min(1).optional(),
      outcome: z.enum(AUTOMATION_OUTCOMES).optional(),
      before: z.iso.datetime({ offset: true }).optional(),
      beforeId: z.uuid().optional().openapi({ description: "With before: keeps runs sharing that timestamp" }),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  },
  responses: {
    200: { description: "Runs", content: { "application/json": { schema: z.array(AutomationRunSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not a global administrator"),
  },
});

const flag = (value: string | undefined): "active" | "probe" | "disabled" =>
  value === "probe" ? "probe" : value === "true" ? "active" : "disabled";

// Mirrors the scheduled handler in src/index.ts: the five-minute cron always
// runs dispatch, alerts, metrics and directory; the rest are hourly and flagged.
function automationCatalogue(env: Bindings) {
  const modes = integrationModes(env);
  return [
    { key: "publishing.dispatch", label: "Publishing outbox", schedule: "every 30 minutes", state: "active" as const, mode: modes.publisher },
    { key: "alerts.reconcile", label: "Alert reconciliation", schedule: "every 30 minutes", state: "active" as const, mode: null },
    { key: "metrics.refresh", label: "Verified metrics refresh", schedule: "every 30 minutes (batched)", state: "active" as const, mode: modes.metrics },
    { key: "directory.sync", label: "Trigenys Auth directory sync", schedule: "every 30 minutes", state: directoryConfigFromEnv(env) ? ("active" as const) : ("disabled" as const), mode: null },
    {
      key: "roadmaps.refresh",
      label: "AppFactory roadmaps refresh",
      schedule: "hourly",
      state: env.ROADMAP_SYNC_ENABLED === "probe" ? ("probe" as const) : ("active" as const),
      mode: null,
    },
    { key: "roadmaps.reconcile", label: "GitHub reconciliation refresh", schedule: "hourly", state: flag(env.RECONCILIATION_SYNC_ENABLED), mode: null },
    { key: "workflows.probe", label: "Workflow broker preflight", schedule: "hourly", state: env.WORKFLOW_DISPATCH_ENABLED === "probe" ? ("probe" as const) : ("disabled" as const), mode: null },
  ];
}

type Job = ReturnType<typeof automationCatalogue>[number];

function knownJob(env: Bindings, key: string): Job {
  const job = automationCatalogue(env).find((j) => j.key === key);
  if (!job) throw new ProblemError(404, "Unknown automation");
  return job;
}

// On demand, only jobs that stay inside the database or use a mock connector.
const runsLocally = (job: Job) => job.key === "alerts.reconcile" || (job.key === "publishing.dispatch" && job.mode === "mock");

async function describeJobs(db: Db, jobs: Job[]): Promise<z.infer<typeof AutomationSchema>[]> {
  const [[dispatched], [alerts], [metrics], pauses] = await Promise.all([
    db.select({ at: max(deliveryAttempt.startedAt) }).from(deliveryAttempt),
    db.select({ at: max(alert.firstSeenAt) }).from(alert),
    db.select({ at: max(metricSnapshot.fetchedAt) }).from(metricSnapshot),
    db
      .select({ key: automationPause.key, reason: automationPause.reason, at: automationPause.pausedAt, byId: user.id, byName: user.name })
      .from(automationPause)
      .leftJoin(user, eq(user.id, automationPause.pausedBy)),
  ]);
  const last: Record<string, string | null> = {
    "publishing.dispatch": iso(dispatched?.at),
    "alerts.reconcile": iso(alerts?.at),
    "metrics.refresh": iso(metrics?.at),
  };
  return jobs.map((job) => {
    const p = pauses.find((x) => x.key === job.key);
    return {
      ...job,
      lastActivityAt: last[job.key] ?? null,
      paused: p ? { at: p.at.toISOString(), by: p.byId ? { id: p.byId, name: p.byName ?? "" } : null, reason: p.reason } : null,
      runnable: !p && runsLocally(job),
    };
  });
}

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

export const operationsRoutes = new OpenAPIHono<AppEnv>()
  .openapi(portfolioRoute, async (c) => {
    const db = c.var.db;
    const scope = readableProducts(c.var.principal!);
    const now = new Date();
    const live = and(isNull(task.archivedAt), inScope(task.productId, scope));
    const open = and(live, notInArray(task.state, CLOSED_STATES));
    const byProduct = (n: SQL<number>) => ({ key: task.productId, n });

    const [products, openRows, lateRows, waitingRows, publishedRows, alertRows, p1Rows, scheduledRows, failedRows, objectiveRows, activityRows] =
      await Promise.all([
        db.select().from(product).where(inScope(product.id, scope)).orderBy(product.name),
        db.select(byProduct(count())).from(task).where(open).groupBy(task.productId),
        db.select(byProduct(count())).from(task).where(and(open, lt(task.dueAt, now))).groupBy(task.productId),
        db.select(byProduct(count())).from(task).where(and(live, eq(task.state, "awaiting_approval"))).groupBy(task.productId),
        db
          .select({ key: task.productId, n: count() })
          .from(taskTransition)
          .innerJoin(task, eq(task.id, taskTransition.taskId))
          .where(and(live, eq(taskTransition.toState, "published"), gte(taskTransition.createdAt, new Date(now.getTime() - 30 * DAY))))
          .groupBy(task.productId),
        db.select({ key: alert.productId, n: count() }).from(alert).where(and(ne(alert.state, "resolved"), inScope(alert.productId, scope))).groupBy(alert.productId),
        db
          .select({ key: alert.productId, n: count() })
          .from(alert)
          .where(and(ne(alert.state, "resolved"), eq(alert.priority, "p1"), inScope(alert.productId, scope)))
          .groupBy(alert.productId),
        db.select(byProduct(count())).from(delivery).innerJoin(task, eq(task.id, delivery.taskId)).where(and(live, eq(delivery.status, "scheduled"))).groupBy(task.productId),
        db.select(byProduct(count())).from(delivery).innerJoin(task, eq(task.id, delivery.taskId)).where(and(live, eq(delivery.status, "failed"))).groupBy(task.productId),
        db
          .select({ key: contractObjective.productId, n: count() })
          .from(contractObjective)
          .where(and(eq(contractObjective.active, true), inScope(contractObjective.productId, scope)))
          .groupBy(contractObjective.productId),
        db
          .select({ key: task.productId, at: max(taskTransition.createdAt) })
          .from(taskTransition)
          .innerJoin(task, eq(task.id, taskTransition.taskId))
          .where(inScope(task.productId, scope))
          .groupBy(task.productId),
      ]);

    const [openN, lateN, waitingN, publishedN, alertN, p1N, scheduledN, failedN, objectiveN] = [
      openRows,
      lateRows,
      waitingRows,
      publishedRows,
      alertRows,
      p1Rows,
      scheduledRows,
      failedRows,
      objectiveRows,
    ].map((rows) => toCounts(rows as { key: string; n: number }[]));
    const lastActivity = new Map(activityRows.map((r) => [r.key, r.at]));

    return c.json(
      products.map((p) => {
        const get = (m: Map<string, number> | undefined) => m?.get(p.id) ?? 0;
        const tasks = { open: get(openN), late: get(lateN), awaitingApproval: get(waitingN), publishedLast30Days: get(publishedN) };
        const alerts = { active: get(alertN), p1: get(p1N) };
        const publishing = { scheduled: get(scheduledN), failed: get(failedN) };
        const health = alerts.p1 > 0 || publishing.failed > 0 ? "at_risk" : tasks.late > 0 ? "watch" : "ok";
        return {
          id: p.id,
          name: p.name,
          type: p.type,
          seoMonitorUrl: p.seoMonitorUrl,
          tasks,
          alerts,
          publishing,
          activeObjectives: get(objectiveN),
          lastActivityAt: iso(lastActivity.get(p.id)),
          health: health as "ok" | "watch" | "at_risk",
        };
      }),
      200,
    );
  })
  .openapi(aiRoute, async (c) => {
    const db = c.var.db;
    const scope = readableProducts(c.var.principal!);
    const { days } = c.req.valid("query");
    const to = new Date();
    const from = new Date(to.getTime() - days * DAY);
    const where = and(gte(aiInteraction.createdAt, from), inScope(task.productId, scope));
    const tokensIn = sql<number>`coalesce(${sum(aiInteraction.tokensIn)}, 0)::int`;
    const tokensOut = sql<number>`coalesce(${sum(aiInteraction.tokensOut)}, 0)::int`;
    const day = sql<string>`to_char(${aiInteraction.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
    const accepted = sql<number>`count(*) filter (where ${aiInteraction.status} = 'accepted')::int`;

    const [statusRows, modelRows, actionRows, dayRows, recent] = await Promise.all([
      db
        .select({ status: aiInteraction.status, n: count(), tokensIn, tokensOut })
        .from(aiInteraction)
        .innerJoin(task, eq(task.id, aiInteraction.taskId))
        .where(where)
        .groupBy(aiInteraction.status),
      db
        .select({ model: aiInteraction.model, interactions: count(), tokensIn, tokensOut })
        .from(aiInteraction)
        .innerJoin(task, eq(task.id, aiInteraction.taskId))
        .where(where)
        .groupBy(aiInteraction.model)
        .orderBy(desc(count())),
      db
        .select({ action: aiInteraction.action, interactions: count(), accepted })
        .from(aiInteraction)
        .innerJoin(task, eq(task.id, aiInteraction.taskId))
        .where(where)
        .groupBy(aiInteraction.action)
        .orderBy(desc(count())),
      db
        .select({ day, interactions: count(), tokens: sql<number>`(coalesce(${sum(aiInteraction.tokensIn)}, 0) + coalesce(${sum(aiInteraction.tokensOut)}, 0))::int` })
        .from(aiInteraction)
        .innerJoin(task, eq(task.id, aiInteraction.taskId))
        .where(where)
        .groupBy(day)
        .orderBy(day),
      db
        .select({ i: aiInteraction, title: task.title, productId: task.productId, actorName: user.name })
        .from(aiInteraction)
        .innerJoin(task, eq(task.id, aiInteraction.taskId))
        .leftJoin(user, eq(user.id, aiInteraction.actorId))
        .where(where)
        .orderBy(desc(aiInteraction.createdAt))
        .limit(20),
    ]);

    const byStatus = { proposed: 0, accepted: 0, dismissed: 0 };
    let totalIn = 0;
    let totalOut = 0;
    for (const r of statusRows) {
      byStatus[r.status] = Number(r.n);
      totalIn += Number(r.tokensIn);
      totalOut += Number(r.tokensOut);
    }
    const decided = byStatus.accepted + byStatus.dismissed;

    return c.json(
      {
        window: { from: from.toISOString(), to: to.toISOString(), days },
        totals: {
          interactions: byStatus.proposed + decided,
          byStatus,
          acceptanceRate: decided ? Math.round((byStatus.accepted / decided) * 1000) / 1000 : null,
          tokensIn: totalIn,
          tokensOut: totalOut,
        },
        byModel: modelRows.map((r) => ({ model: r.model, interactions: Number(r.interactions), tokensIn: Number(r.tokensIn), tokensOut: Number(r.tokensOut) })),
        byAction: actionRows.map((r) => ({ action: r.action, interactions: Number(r.interactions), accepted: Number(r.accepted) })),
        byDay: dayRows.map((r) => ({ day: r.day, interactions: Number(r.interactions), tokens: Number(r.tokens) })),
        recent: recent.map(({ i, title, productId, actorName }) => ({
          id: i.id,
          taskId: i.taskId,
          taskTitle: title,
          productId,
          action: i.action,
          model: i.model,
          status: i.status,
          tokensIn: i.tokensIn,
          tokensOut: i.tokensOut,
          actor: i.actorId ? { id: i.actorId, name: actorName ?? "" } : null,
          createdAt: i.createdAt.toISOString(),
        })),
      },
      200,
    );
  })
  .openapi(automationRunsRoute, async (c) => {
    const { key, outcome, before, beforeId, limit } = c.req.valid("query");
    const labels = new Map(automationCatalogue(c.env).map((job) => [job.key, job.label]));
    const rows = await c.var.db
      .select()
      .from(automationRun)
      .where(
        and(
          key ? eq(automationRun.key, key) : undefined,
          outcome ? eq(automationRun.outcome, outcome) : undefined,
          olderThan(automationRun.startedAt, automationRun.id, before, beforeId),
        ),
      )
      .orderBy(...newestFirst(automationRun.startedAt, automationRun.id))
      .limit(limit);
    return c.json(
      rows.map((r) => ({
        id: r.id,
        key: r.key,
        label: labels.get(r.key) ?? r.key,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt.toISOString(),
        durationMs: r.finishedAt.getTime() - r.startedAt.getTime(),
        outcome: r.outcome,
        error: r.error,
      })),
      200,
    );
  })
  .openapi(automationsRoute, async (c) => c.json(await describeJobs(c.var.db, automationCatalogue(c.env)), 200))
  .openapi(pauseRoute, async (c) => {
    const job = knownJob(c.env, c.req.valid("param").key);
    const reason = c.req.valid("json").reason ?? null;
    const db = c.var.db;
    const me = c.var.principal!;
    const isPaused = async () => (await db.select({ key: automationPause.key }).from(automationPause).where(eq(automationPause.key, job.key))).length > 0;
    if (!(await isPaused())) {
      await audited(
        db,
        { actor: me, action: "automation.pause", resource: { type: "automation", id: job.key }, requestId: c.var.requestId, details: { reason } },
        (tx) => tx.insert(automationPause).values({ key: job.key, reason, pausedBy: me.userId }).onConflictDoNothing(),
      );
    }
    return c.json((await describeJobs(db, [job]))[0]!, 200);
  })
  .openapi(resumeRoute, async (c) => {
    const job = knownJob(c.env, c.req.valid("param").key);
    const db = c.var.db;
    const [paused] = await db.select({ key: automationPause.key }).from(automationPause).where(eq(automationPause.key, job.key));
    if (paused) {
      await audited(
        db,
        { actor: c.var.principal!, action: "automation.resume", resource: { type: "automation", id: job.key }, requestId: c.var.requestId },
        (tx) => tx.delete(automationPause).where(eq(automationPause.key, job.key)),
      );
    }
    return c.json((await describeJobs(db, [job]))[0]!, 200);
  })
  .openapi(runRoute, async (c) => {
    const job = knownJob(c.env, c.req.valid("param").key);
    const db = c.var.db;
    const result = await idempotent(c, { key: job.key }, async () => {
      if (!runsLocally(job)) {
        throw new ProblemError(422, "Not runnable on demand", { detail: "This job calls a real external service; it only runs on its schedule" });
      }
      const [paused] = await db.select({ key: automationPause.key }).from(automationPause).where(eq(automationPause.key, job.key));
      if (paused) throw new ProblemError(409, "Automation paused", { detail: "Resume it before running it" });
      await recordAudit(db, {
        actor: c.var.principal!,
        action: "automation.run",
        resource: { type: "automation", id: job.key },
        outcome: "allowed",
        requestId: c.var.requestId,
      });
      const report = await recordRun<Record<string, unknown>>(() => db, job.key, async () =>
        job.key === "alerts.reconcile"
          ? { ...(await reconcileAlerts({ db, tuning: alertTuning(c.env) })) }
          : { ...(await dispatch({ db, publisher: c.var.integrations.publisher, trigger: "manual", ...dispatchTuning(c.env) })) },
      );
      return { status: 200 as const, body: { key: job.key, report } };
    });
    return c.json(result.body, result.status);
  });
