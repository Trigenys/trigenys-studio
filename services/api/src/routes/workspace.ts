import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { authorize } from "../auth/middleware.ts";
import { decide, readableProducts, type Principal } from "../auth/rbac.ts";
import {
  alert,
  ALERT_PRIORITIES,
  comment,
  delivery,
  product,
  task,
  TASK_STATES,
  taskTransition,
  user,
  watchAction,
  type TaskState,
} from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemSchema } from "../problem.ts";

const problemResponse = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});

const security: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];

// Every signed-in member with at least one product role may use these views;
// each query is narrowed to the products the principal can read.
const anyMember = authorize("product.read", () => ({ type: "workspace" }));

// Work is finished, or stopped for good, in these states.
const CLOSED_STATES: TaskState[] = ["published", "measured", "rejected"];

const DAY = 24 * 60 * 60 * 1000;

const inScope = (column: Parameters<typeof inArray>[0], scope: string[] | null): SQL | undefined =>
  scope === null ? undefined : scope.length ? inArray(column, scope) : sql`false`;

// Products where the principal may decide an approval (admin or reviewer).
function reviewableProducts(p: Principal): string[] | null {
  const grants = p.grants.filter((g) => g.role === "admin" || g.role === "reviewer");
  if (grants.some((g) => g.productId === null)) return null;
  return [...new Set(grants.map((g) => g.productId!))];
}

// ------------------------------------------------------- command center

const TaskRefSchema = z.object({
  id: z.uuid(),
  productId: z.string(),
  title: z.string(),
  state: z.enum(TASK_STATES),
  dueAt: z.iso.datetime().nullable(),
  assigneeId: z.string().nullable(),
});

const CommandCenterSchema = z
  .object({
    generatedAt: z.iso.datetime(),
    products: z.number().int(),
    tasks: z.object({
      open: z.number().int(),
      late: z.number().int().openapi({ description: "Open tasks past their due date" }),
      assignedToMe: z.number().int(),
      awaitingApproval: z.number().int(),
      byState: z.record(z.enum(TASK_STATES), z.number().int()),
    }),
    alerts: z.object({
      active: z.number().int().openapi({ description: "Open or acknowledged" }),
      byPriority: z.record(z.enum(ALERT_PRIORITIES), z.number().int()),
    }),
    publishing: z.object({
      scheduledNext7Days: z.number().int(),
      failed: z.number().int(),
    }),
    upcoming: z.array(TaskRefSchema).openapi({ description: "Next open tasks by due date" }),
    activity: z
      .array(
        z.object({
          at: z.iso.datetime(),
          taskId: z.uuid(),
          taskTitle: z.string(),
          productId: z.string(),
          fromState: z.enum(TASK_STATES),
          toState: z.enum(TASK_STATES),
          actor: z.object({ id: z.string(), name: z.string() }).nullable(),
          reason: z.string().nullable(),
        }),
      )
      .openapi({ description: "Latest state changes, newest first" }),
  })
  .openapi("CommandCenter");

const commandCenterRoute = createRoute({
  method: "get",
  path: "/command-center",
  tags: ["workspace"],
  summary: "Executive overview across the products the caller can read",
  security,
  middleware: [anyMember] as const,
  request: {
    query: z.object({
      since: z.iso.datetime({ offset: true }).optional().openapi({ description: "Only activity after this instant (e.g. last visit)" }),
    }),
  },
  responses: {
    200: { description: "Overview", content: { "application/json": { schema: CommandCenterSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("No product role"),
  },
});

// ---------------------------------------------------------------- inbox

export const INBOX_KINDS = ["alert", "approval", "assignment", "comment"] as const;

const InboxItemSchema = z
  .object({
    id: z.string().openapi({ description: "`<kind>:<source id>`, stable across calls" }),
    kind: z.enum(INBOX_KINDS),
    priority: z.enum(ALERT_PRIORITIES),
    title: z.string(),
    detail: z.string(),
    productId: z.string(),
    taskId: z.uuid(),
    at: z.iso.datetime(),
  })
  .openapi("InboxItem");

const inboxRoute = createRoute({
  method: "get",
  path: "/inbox",
  tags: ["workspace"],
  summary: "What needs the caller's attention: alerts, approvals, assignments and recent comments",
  description:
    "Derived from live state: an item leaves the inbox when its cause is handled (alert acknowledged or resolved, approval decided, task closed). Comments are those of the last 14 days on tasks the caller is assigned to or created, written by someone else.",
  security,
  middleware: [anyMember] as const,
  request: {
    query: z.object({
      kind: z.enum(INBOX_KINDS).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(100),
    }),
  },
  responses: {
    200: {
      description: "Items, most urgent first",
      content: { "application/json": { schema: z.object({ items: z.array(InboxItemSchema), counts: z.record(z.enum(INBOX_KINDS), z.number().int()) }).openapi("Inbox") } },
    },
    401: problemResponse("No valid session"),
    403: problemResponse("No product role"),
  },
});

// --------------------------------------------------------------- search

export const SEARCH_TYPES = ["product", "task", "comment", "watch_action"] as const;

const SearchHitSchema = z
  .object({
    type: z.enum(SEARCH_TYPES),
    id: z.string(),
    title: z.string(),
    snippet: z.string(),
    productId: z.string().nullable(),
    taskId: z.uuid().nullable(),
  })
  .openapi("SearchHit");

const searchRoute = createRoute({
  method: "get",
  path: "/search",
  tags: ["workspace"],
  summary: "Search products, tasks, comments and (admins) watch actions the caller can read",
  security,
  middleware: [anyMember] as const,
  request: {
    query: z.object({
      q: z.string().trim().min(2).max(100),
      types: z
        .string()
        .optional()
        .openapi({ description: `Comma-separated subset of ${SEARCH_TYPES.join(", ")}` }),
      limit: z.coerce.number().int().min(1).max(50).default(20).openapi({ description: "Per type" }),
    }),
  },
  responses: {
    200: {
      description: "Hits grouped by type, in that order",
      content: { "application/json": { schema: z.object({ query: z.string(), hits: z.array(SearchHitSchema) }).openapi("SearchResult") } },
    },
    400: problemResponse("Query too short or too long"),
    401: problemResponse("No valid session"),
    403: problemResponse("No product role"),
  },
});

const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

function snippet(text: string, q: string, width = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(q.toLowerCase());
  if (flat.length <= width) return flat;
  const start = Math.max(0, Math.min(at < 0 ? 0 : at - 40, flat.length - width));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + width)}${start + width < flat.length ? "…" : ""}`;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const workspaceRoutes = new OpenAPIHono<AppEnv>()
  .openapi(commandCenterRoute, async (c) => {
    const db = c.var.db;
    const me = c.var.principal!;
    const scope = readableProducts(me);
    const now = new Date();
    const { since } = c.req.valid("query");
    const liveTask = and(isNull(task.archivedAt), inScope(task.productId, scope));
    const openTask = and(liveTask, notInArray(task.state, CLOSED_STATES));

    const [products, byStateRows, [late], [mine], alertRows, [scheduled], [failed], upcoming, activity] = await Promise.all([
      db.select({ n: count() }).from(product).where(inScope(product.id, scope)),
      db.select({ state: task.state, n: count() }).from(task).where(liveTask).groupBy(task.state),
      db.select({ n: count() }).from(task).where(and(openTask, lt(task.dueAt, now))),
      db.select({ n: count() }).from(task).where(and(openTask, eq(task.assigneeId, me.userId))),
      db
        .select({ priority: alert.priority, n: count() })
        .from(alert)
        .where(and(ne(alert.state, "resolved"), inScope(alert.productId, scope)))
        .groupBy(alert.priority),
      db
        .select({ n: count() })
        .from(delivery)
        .innerJoin(task, eq(task.id, delivery.taskId))
        .where(and(eq(delivery.status, "scheduled"), gte(delivery.scheduledAt, now), lt(delivery.scheduledAt, new Date(now.getTime() + 7 * DAY)), liveTask)),
      db
        .select({ n: count() })
        .from(delivery)
        .innerJoin(task, eq(task.id, delivery.taskId))
        .where(and(eq(delivery.status, "failed"), liveTask)),
      db.select().from(task).where(and(openTask, gte(task.dueAt, now))).orderBy(asc(task.dueAt)).limit(5),
      db
        .select({ t: taskTransition, title: task.title, productId: task.productId, actorName: user.name })
        .from(taskTransition)
        .innerJoin(task, eq(task.id, taskTransition.taskId))
        .leftJoin(user, eq(user.id, taskTransition.actorId))
        .where(and(inScope(task.productId, scope), since ? gte(taskTransition.createdAt, new Date(since)) : undefined))
        .orderBy(desc(taskTransition.createdAt))
        .limit(15),
    ]);

    const byState = Object.fromEntries(TASK_STATES.map((s) => [s, 0])) as Record<TaskState, number>;
    for (const row of byStateRows) byState[row.state] = row.n;
    const byPriority = { p1: 0, p2: 0, p3: 0 };
    for (const row of alertRows) byPriority[row.priority] = row.n;

    return c.json(
      {
        generatedAt: now.toISOString(),
        products: products[0]?.n ?? 0,
        tasks: {
          open: TASK_STATES.filter((s) => !CLOSED_STATES.includes(s)).reduce((sum, s) => sum + byState[s], 0),
          late: late?.n ?? 0,
          assignedToMe: mine?.n ?? 0,
          awaitingApproval: byState.awaiting_approval,
          byState,
        },
        alerts: { active: byPriority.p1 + byPriority.p2 + byPriority.p3, byPriority },
        publishing: { scheduledNext7Days: scheduled?.n ?? 0, failed: failed?.n ?? 0 },
        upcoming: upcoming.map((t) => ({ id: t.id, productId: t.productId, title: t.title, state: t.state, dueAt: iso(t.dueAt), assigneeId: t.assigneeId })),
        activity: activity.map(({ t, title, productId, actorName }) => ({
          at: t.createdAt.toISOString(),
          taskId: t.taskId,
          taskTitle: title,
          productId,
          fromState: t.fromState,
          toState: t.toState,
          actor: t.actorId ? { id: t.actorId, name: actorName ?? "" } : null,
          reason: t.reason,
        })),
      },
      200,
    );
  })
  .openapi(inboxRoute, async (c) => {
    const db = c.var.db;
    const me = c.var.principal!;
    const scope = readableProducts(me);
    const reviewScope = reviewableProducts(me);
    const { kind, limit } = c.req.valid("query");
    const want = (k: (typeof INBOX_KINDS)[number]) => !kind || kind === k;
    const now = new Date();
    const liveTask = and(isNull(task.archivedAt), inScope(task.productId, scope));
    type Item = z.infer<typeof InboxItemSchema>;

    const [alerts, approvals, assignments, comments] = await Promise.all([
      want("alert")
        ? db
            .select()
            .from(alert)
            .where(and(eq(alert.state, "open"), inScope(alert.productId, scope)))
            .orderBy(asc(alert.priority), desc(alert.firstSeenAt))
            .limit(limit)
        : [],
      want("approval") && (reviewScope === null || reviewScope.length)
        ? db
            .select()
            .from(task)
            .where(and(liveTask, eq(task.state, "awaiting_approval"), inScope(task.productId, reviewScope)))
            .orderBy(asc(task.dueAt), asc(task.updatedAt))
            .limit(limit)
        : [],
      want("assignment")
        ? db
            .select()
            .from(task)
            .where(and(liveTask, eq(task.assigneeId, me.userId), notInArray(task.state, CLOSED_STATES)))
            .orderBy(asc(task.dueAt), desc(task.priority))
            .limit(limit)
        : [],
      want("comment")
        ? db
            .select({ comment, title: task.title, productId: task.productId, author: user.name })
            .from(comment)
            .innerJoin(task, eq(task.id, comment.taskId))
            .leftJoin(user, eq(user.id, comment.authorId))
            .where(
              and(
                liveTask,
                or(eq(task.assigneeId, me.userId), eq(task.createdBy, me.userId)),
                or(isNull(comment.authorId), ne(comment.authorId, me.userId)),
                gte(comment.createdAt, new Date(now.getTime() - 14 * DAY)),
              ),
            )
            .orderBy(desc(comment.createdAt))
            .limit(limit)
        : [],
    ]);

    const lateness = (due: Date | null): Item["priority"] => (due && due < now ? "p1" : due && due.getTime() - now.getTime() < 2 * DAY ? "p2" : "p3");
    const items: Item[] = [
      ...alerts.map((a) => ({
        id: `alert:${a.id}`,
        kind: "alert" as const,
        priority: a.priority,
        title: a.title,
        detail: a.detail,
        productId: a.productId,
        taskId: a.taskId,
        at: a.firstSeenAt.toISOString(),
      })),
      ...approvals.map((t) => ({
        id: `approval:${t.id}`,
        kind: "approval" as const,
        priority: lateness(t.dueAt),
        title: t.title,
        detail: "Awaiting your approval",
        productId: t.productId,
        taskId: t.id,
        at: t.updatedAt.toISOString(),
      })),
      ...assignments.map((t) => ({
        id: `assignment:${t.id}`,
        kind: "assignment" as const,
        priority: lateness(t.dueAt),
        title: t.title,
        detail: `State: ${t.state}`,
        productId: t.productId,
        taskId: t.id,
        at: (t.dueAt ?? t.updatedAt).toISOString(),
      })),
      ...comments.map(({ comment: m, title, productId, author }) => ({
        id: `comment:${m.id}`,
        kind: "comment" as const,
        priority: "p3" as const,
        title,
        detail: `${author ?? "Someone"}: ${snippet(m.body, "", 140)}`,
        productId,
        taskId: m.taskId,
        at: m.createdAt.toISOString(),
      })),
    ];
    items.sort((a, b) => a.priority.localeCompare(b.priority) || b.at.localeCompare(a.at));
    const counts = Object.fromEntries(INBOX_KINDS.map((k) => [k, items.filter((i) => i.kind === k).length])) as Record<
      (typeof INBOX_KINDS)[number],
      number
    >;
    return c.json({ items: items.slice(0, limit), counts }, 200);
  })
  .openapi(searchRoute, async (c) => {
    const db = c.var.db;
    const me = c.var.principal!;
    const scope = readableProducts(me);
    const { q, types, limit } = c.req.valid("query");
    const requested = new Set(types ? types.split(",").map((t) => t.trim()) : SEARCH_TYPES);
    const want = (t: (typeof SEARCH_TYPES)[number]) => requested.has(t);
    const pattern = likePattern(q);
    const canWatch = decide("watch.read", me, { type: "watch" }).allowed;

    const [products, tasks, comments, actions] = await Promise.all([
      want("product")
        ? db
            .select()
            .from(product)
            .where(and(inScope(product.id, scope), or(ilike(product.name, pattern), ilike(product.id, pattern))))
            .orderBy(product.name)
            .limit(limit)
        : [],
      want("task")
        ? db
            .select()
            .from(task)
            .where(and(isNull(task.archivedAt), inScope(task.productId, scope), or(ilike(task.title, pattern), ilike(task.brief, pattern))))
            .orderBy(desc(task.updatedAt))
            .limit(limit)
        : [],
      want("comment")
        ? db
            .select({ comment, title: task.title, productId: task.productId })
            .from(comment)
            .innerJoin(task, eq(task.id, comment.taskId))
            .where(and(isNull(task.archivedAt), inScope(task.productId, scope), ilike(comment.body, pattern)))
            .orderBy(desc(comment.createdAt))
            .limit(limit)
        : [],
      want("watch_action") && canWatch
        ? db
            .select()
            .from(watchAction)
            .where(or(ilike(watchAction.title, pattern), ilike(watchAction.detail, pattern)))
            .orderBy(desc(watchAction.createdAt))
            .limit(limit)
        : [],
    ]);

    return c.json(
      {
        query: q,
        hits: [
          ...products.map((p) => ({ type: "product" as const, id: p.id, title: p.name, snippet: p.id, productId: p.id, taskId: null })),
          ...tasks.map((t) => ({
            type: "task" as const,
            id: t.id,
            title: t.title,
            snippet: snippet(t.brief || t.title, q),
            productId: t.productId,
            taskId: t.id,
          })),
          ...comments.map(({ comment: m, title, productId }) => ({
            type: "comment" as const,
            id: m.id,
            title,
            snippet: snippet(m.body, q),
            productId,
            taskId: m.taskId,
          })),
          ...actions.map((a) => ({
            type: "watch_action" as const,
            id: a.id,
            title: a.title,
            snippet: snippet(a.detail || a.title, q),
            productId: null,
            taskId: null,
          })),
        ],
      },
      200,
    );
  });
