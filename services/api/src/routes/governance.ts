import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, desc, eq, gte, inArray, lt, lte, or, type SQL } from "drizzle-orm";
import { authorize } from "../auth/middleware.ts";
import { AUDIT_OUTCOMES, auditEvent, ROLE_SOURCES, ROLES, roleAssignment, user } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { integrationStatus } from "../integrations/registry.ts";
import { ProblemError, ProblemSchema } from "../problem.ts";

const problemResponse = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});

const security: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];

// ---------------------------------------------------------------- audit trail

const AuditEventSchema = z
  .object({
    id: z.uuid(),
    at: z.iso.datetime(),
    actor: z
      .object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable() })
      .nullable()
      .openapi({ description: "null for system actions (scheduled jobs, webhooks)" }),
    action: z.string(),
    resourceType: z.string(),
    resourceId: z.string().nullable(),
    outcome: z.enum(AUDIT_OUTCOMES),
    details: z.record(z.string(), z.unknown()).nullable(),
    requestId: z.string().nullable(),
  })
  .openapi("AuditEvent");

const AuditPageSchema = z
  .object({
    items: z.array(AuditEventSchema),
    nextCursor: z.string().nullable().openapi({ description: "Pass back as `cursor` for the next (older) page" }),
  })
  .openapi("AuditEventPage");

const AuditQuerySchema = z.object({
  actorId: z.string().min(1).optional(),
  action: z.string().min(1).optional().openapi({ description: "Exact action, or a prefix ending with `.` (e.g. `role.`)" }),
  resourceType: z.string().min(1).optional(),
  resourceId: z.string().min(1).optional(),
  outcome: z.enum(AUDIT_OUTCOMES).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// Keyset cursor on (at, id), newest first: stable under concurrent inserts.
function encodeCursor(at: string, id: string): string {
  return btoa(`${at}|${id}`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCursor(cursor: string): { at: string; id: string } {
  try {
    const raw = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const [at, id] = raw.split("|");
    if (!at || !id || Number.isNaN(Date.parse(at))) throw new Error("bad cursor");
    return { at: new Date(at).toISOString(), id };
  } catch {
    throw new ProblemError(400, "Invalid cursor", { detail: "Use the nextCursor value of a previous page." });
  }
}

const auditRoute = createRoute({
  method: "get",
  path: "/audit-events",
  tags: ["governance"],
  summary: "Read the audit trail, newest first (global admin)",
  security,
  middleware: [authorize("audit.read", () => ({ type: "audit" }))] as const,
  request: { query: AuditQuerySchema },
  responses: {
    200: { description: "One page of audit events", content: { "application/json": { schema: AuditPageSchema } } },
    400: problemResponse("Invalid filter or cursor"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not a global administrator"),
  },
});

// --------------------------------------------------------------- directory

const MemberSchema = z
  .object({
    userId: z.string(),
    name: z.string(),
    email: z.string(),
    image: z.string().nullable(),
    createdAt: z.iso.datetime(),
    grants: z.array(
      z.object({
        id: z.uuid(),
        role: z.enum(ROLES),
        productId: z.string().nullable(),
        source: z.enum(ROLE_SOURCES),
      }),
    ),
  })
  .openapi("DirectoryMember");

const membersRoute = createRoute({
  method: "get",
  path: "/directory/members",
  tags: ["identity"],
  summary: "List known users with their role grants (admin)",
  security,
  middleware: [authorize("role.read", () => ({ type: "role" }))] as const,
  responses: {
    200: { description: "Members, by name", content: { "application/json": { schema: z.array(MemberSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not an admin"),
  },
});

// ------------------------------------------------------------ integrations

const IntegrationStatusSchema = z
  .object({
    kind: z.string(),
    mode: z.enum(["mock", "live"]),
    ready: z.boolean().openapi({ description: "false when a live mode lacks a binding or secret" }),
    problem: z.string().nullable().openapi({ description: "Names the missing configuration, never its value" }),
  })
  .openapi("IntegrationStatus");

const integrationsRoute = createRoute({
  method: "get",
  path: "/integrations/status",
  tags: ["governance"],
  summary: "Which connectors run live or mocked, and whether they are configured (global admin)",
  security,
  middleware: [authorize("audit.read", () => ({ type: "integration" }))] as const,
  responses: {
    200: {
      description: "One entry per connector",
      content: { "application/json": { schema: z.array(IntegrationStatusSchema) } },
    },
    401: problemResponse("No valid session"),
    403: problemResponse("Not a global administrator"),
  },
});

export const governanceRoutes = new OpenAPIHono<AppEnv>()
  .openapi(auditRoute, async (c) => {
    const q = c.req.valid("query");
    const where: SQL[] = [];
    if (q.actorId) where.push(eq(auditEvent.actorId, q.actorId));
    if (q.action) {
      where.push(
        q.action.endsWith(".")
          ? and(gte(auditEvent.action, q.action), lt(auditEvent.action, `${q.action}￿`))!
          : eq(auditEvent.action, q.action),
      );
    }
    if (q.resourceType) where.push(eq(auditEvent.resourceType, q.resourceType));
    if (q.resourceId) where.push(eq(auditEvent.resourceId, q.resourceId));
    if (q.outcome) where.push(eq(auditEvent.outcome, q.outcome));
    if (q.from) where.push(gte(auditEvent.at, new Date(q.from)));
    if (q.to) where.push(lte(auditEvent.at, new Date(q.to)));
    if (q.cursor) {
      const { at, id } = decodeCursor(q.cursor);
      const atDate = new Date(at);
      where.push(or(lt(auditEvent.at, atDate), and(eq(auditEvent.at, atDate), lt(auditEvent.id, id)))!);
    }
    const rows = await c.var.db
      .select({ event: auditEvent, actorName: user.name, actorEmail: user.email })
      .from(auditEvent)
      .leftJoin(user, eq(user.id, auditEvent.actorId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(auditEvent.at), desc(auditEvent.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return c.json(
      {
        items: page.map(({ event: e, actorName, actorEmail }) => ({
          id: e.id,
          at: e.at.toISOString(),
          actor: e.actorId ? { id: e.actorId, name: actorName, email: actorEmail } : null,
          action: e.action,
          resourceType: e.resourceType,
          resourceId: e.resourceId,
          outcome: e.outcome,
          details: e.details ?? null,
          requestId: e.requestId,
        })),
        nextCursor: rows.length > q.limit && last ? encodeCursor(last.event.at.toISOString(), last.event.id) : null,
      },
      200,
    );
  })
  .openapi(membersRoute, async (c) => {
    const users = await c.var.db.select().from(user).orderBy(user.name);
    const grants = users.length
      ? await c.var.db
          .select()
          .from(roleAssignment)
          .where(inArray(roleAssignment.userId, users.map((u) => u.id)))
      : [];
    return c.json(
      users.map((u) => ({
        userId: u.id,
        name: u.name,
        email: u.email,
        image: u.image ?? null,
        createdAt: u.createdAt.toISOString(),
        grants: grants
          .filter((g) => g.userId === u.id)
          .map((g) => ({ id: g.id, role: g.role, productId: g.productId, source: g.source })),
      })),
      200,
    );
  })
  .openapi(integrationsRoute, (c) => c.json(integrationStatus(c.env), 200));
