import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, eq, inArray, isNull, max, sql, type SQL } from "drizzle-orm";
import { authorize } from "../auth/middleware.ts";
import { readableProducts } from "../auth/rbac.ts";
import { approval, APPROVAL_DECISIONS, task, taskTransition, user } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { newestFirst, olderThan } from "../pagination.ts";
import { ProblemSchema } from "../problem.ts";
import { reviewableProducts } from "./workspace.ts";

const problemResponse = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});

const security: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];

const inScope = (column: Parameters<typeof inArray>[0], scope: string[] | null): SQL | undefined =>
  scope === null ? undefined : scope.length ? inArray(column, scope) : sql`false`;

export const APPROVAL_QUEUE_STATES = ["pending", "decided"] as const;

const ApprovalQueueItemSchema = z
  .object({
    id: z.string().openapi({ description: "Approval id once decided, task id while pending" }),
    state: z.enum(APPROVAL_QUEUE_STATES),
    taskId: z.uuid(),
    taskTitle: z.string(),
    productId: z.string(),
    dueAt: z.iso.datetime().nullable(),
    at: z.iso.datetime().openapi({ description: "When it was submitted (pending) or decided" }),
    decision: z.enum(APPROVAL_DECISIONS).nullable(),
    comment: z.string().nullable(),
    decidedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  })
  .openapi("ApprovalQueueItem");

const approvalsRoute = createRoute({
  method: "get",
  path: "/approvals",
  tags: ["pipeline"],
  summary: "Approvals across products: those the caller can decide, or those already decided",
  description:
    "`pending`: tasks awaiting approval on products where the caller is a reviewer or an admin, by due date. `decided`: decisions on every product the caller can read, newest first; page with `before` and `beforeId` = the `at` and `id` of the last item received. Decide with `POST /tasks/{id}/approvals`.",
  security,
  middleware: [authorize("product.read", () => ({ type: "workspace" }))] as const,
  request: {
    query: z.object({
      state: z.enum(APPROVAL_QUEUE_STATES).default("pending"),
      before: z.iso.datetime({ offset: true }).optional().openapi({ description: "Only with state=decided" }),
      beforeId: z.uuid().optional().openapi({ description: "With before: keeps decisions sharing that timestamp" }),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  },
  responses: {
    200: { description: "Approvals", content: { "application/json": { schema: z.array(ApprovalQueueItemSchema) } } },
    400: problemResponse("Invalid query"),
    401: problemResponse("No valid session"),
    403: problemResponse("No product role"),
  },
});

export const approvalRoutes = new OpenAPIHono<AppEnv>().openapi(approvalsRoute, async (c) => {
  const db = c.var.db;
  const me = c.var.principal!;
  const { state, before, beforeId, limit } = c.req.valid("query");
  const readable = and(isNull(task.archivedAt), inScope(task.productId, readableProducts(me)));

  if (state === "pending") {
    const tasks = await db
      .select()
      .from(task)
      .where(and(readable, eq(task.state, "awaiting_approval"), inScope(task.productId, reviewableProducts(me))))
      .orderBy(asc(task.dueAt), asc(task.updatedAt))
      .limit(limit);
    const submissions = tasks.length
      ? await db
          .select({ taskId: taskTransition.taskId, at: max(taskTransition.createdAt) })
          .from(taskTransition)
          .where(and(eq(taskTransition.toState, "awaiting_approval"), inArray(taskTransition.taskId, tasks.map((t) => t.id))))
          .groupBy(taskTransition.taskId)
      : [];
    const submittedAt = new Map(submissions.map((s) => [s.taskId, s.at]));
    return c.json(
      tasks.map((t) => ({
        id: t.id,
        state,
        taskId: t.id,
        taskTitle: t.title,
        productId: t.productId,
        dueAt: t.dueAt?.toISOString() ?? null,
        at: (submittedAt.get(t.id) ?? t.updatedAt).toISOString(),
        decision: null,
        comment: null,
        decidedBy: null,
      })),
      200,
    );
  }

  const rows = await db
    .select({ a: approval, title: task.title, productId: task.productId, dueAt: task.dueAt, approver: user.name })
    .from(approval)
    .innerJoin(task, eq(task.id, approval.taskId))
    .leftJoin(user, eq(user.id, approval.approverId))
    .where(and(readable, olderThan(approval.createdAt, approval.id, before, beforeId)))
    .orderBy(...newestFirst(approval.createdAt, approval.id))
    .limit(limit);
  return c.json(
    rows.map(({ a, title, productId, dueAt, approver }) => ({
      id: a.id,
      state,
      taskId: a.taskId,
      taskTitle: title,
      productId,
      dueAt: dueAt?.toISOString() ?? null,
      at: a.createdAt.toISOString(),
      decision: a.decision,
      comment: a.comment,
      decidedBy: a.approverId ? { id: a.approverId, name: approver ?? "" } : null,
    })),
    200,
  );
});
