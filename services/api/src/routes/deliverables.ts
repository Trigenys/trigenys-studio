import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audited, recordAudit } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import { readableProducts, type Resource } from "../auth/rbac.ts";
import type { Db, Tx } from "../db/client.ts";
import {
  APPROVAL_DECISIONS,
  CI_STATES,
  deliverable,
  DELIVERABLE_STATUSES,
  deliverableValidation,
  product,
  user,
} from "../db/schema.ts";
import { refreshCi } from "../deliverables/ci.ts";
import type { AppEnv } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { newestFirst, olderThan } from "../pagination.ts";
import { ProblemError } from "../problem.ts";
import { idempotencyHeader, idParam, jsonBody, problemResponse, security } from "./tasks.ts";

type Row = typeof deliverable.$inferSelect;

const label = z.string().trim().min(1).max(300);
const PersonSchema = z.object({ id: z.string(), name: z.string() });

const MetadataSchema = z.object({
  version: z.string().trim().min(1).max(60).nullable(),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/).nullable(),
  e2eScenarios: z.number().int().min(0).max(1_000_000).nullable(),
  p95LatencyMs: z.number().min(0).max(3_600_000).nullable(),
});
const EMPTY_METADATA = { version: null, commit: null, e2eScenarios: null, p95LatencyMs: null };

const DeliverableSchema = z
  .object({
    id: z.uuid(),
    productId: z.string(),
    title: z.string(),
    status: z.enum(DELIVERABLE_STATUSES),
    criteria: z.array(z.object({ label: z.string(), met: z.boolean(), proof: z.string().nullable() })),
    pullRequests: z.array(
      z.object({
        repository: z.string(),
        number: z.number().int(),
        title: z.string(),
        ci: z.enum(CI_STATES).openapi({ description: "Read by the server on the current head commit; `pending` when it cannot be verified; never taken from a client" }),
      }),
    ),
    metadata: MetadataSchema.openapi({ description: "null = not provided" }),
    validations: z
      .array(
        z.object({
          step: z.string(),
          outcome: z.enum([...APPROVAL_DECISIONS, "pending"]),
          by: PersonSchema.nullable(),
          at: z.iso.datetime().nullable(),
          comment: z.string().nullable(),
        }),
      )
      .openapi({ description: "Required sign-offs, for the current `version` of the evidence" }),
    ready: z.boolean().openapi({ description: "Every criterion is proven and every pull request has a green CI" }),
    version: z.number().int().openapi({ description: "Evidence revision, sent back on every change" }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("Deliverable");

const CriteriaInput = z
  .array(z.object({ label, proof: z.string().trim().min(1).max(2_000).nullable().default(null) }))
  .min(1)
  .max(50);
const PullRequestsInput = z
  .array(
    z.object({
      repository: z.string().max(140).regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/),
      number: z.number().int().positive().max(2_147_483_647),
      title: label,
    }),
  )
  .max(50);

const CreateDeliverableSchema = z
  .object({
    productId: z.string().min(1).max(100),
    title: label,
    criteria: CriteriaInput,
    pullRequests: PullRequestsInput.default([]),
    metadata: MetadataSchema.partial().default({}),
    steps: z
      .array(z.string().trim().min(1).max(120))
      .min(1)
      .max(10)
      .refine((s) => new Set(s).size === s.length, "Steps must be distinct")
      .default(["Validation"]),
  })
  .openapi("CreateDeliverable");

const UpdateDeliverableSchema = z
  .object({
    version: z.number().int(),
    title: label.optional(),
    criteria: CriteriaInput.optional(),
    pullRequests: PullRequestsInput.optional(),
    metadata: MetadataSchema.partial().optional(),
  })
  .refine((b) => Object.keys(b).length > 1, "Nothing to change")
  .openapi("UpdateDeliverable");

const ValidateDeliverableSchema = z
  .object({
    version: z.number().int().openapi({ description: "The evidence revision that was reviewed" }),
    decision: z.enum(APPROVAL_DECISIONS),
    step: z.string().trim().min(1).max(120).optional().openapi({ description: "Default: the first pending step" }),
    comment: z.string().trim().min(1).max(2_000).optional().openapi({ description: "Required to reject" }),
  })
  .refine((b) => b.decision === "approved" || b.comment, { path: ["comment"], message: "A rejection needs a comment" })
  .openapi("ValidateDeliverable");

const RequestChangesSchema = z
  .object({
    version: z.number().int().openapi({ description: "The evidence revision that was reviewed" }),
    step: z.string().trim().min(1).max(120).optional().openapi({ description: "Default: the first pending step" }),
    comment: z.string().trim().min(1).max(2_000).openapi({ description: "What must be corrected" }),
  })
  .strict()
  .openapi("RequestDeliverableChanges");

const load = async (db: Db | Tx, id: string): Promise<Row | undefined> =>
  (await db.select().from(deliverable).where(eq(deliverable.id, id)))[0];

const deliverableResource = async (c: Context<AppEnv>): Promise<Resource | null> => {
  const id = idParam.safeParse({ id: c.req.param("id") });
  const row = id.success ? await load(c.var.db, id.data.id) : undefined;
  return row ? { type: "deliverable", id: row.id, productId: row.productId } : null;
};

const isReady = (row: Pick<Row, "criteria" | "pullRequests">) =>
  row.criteria.every((x) => x.proof !== null) && row.pullRequests.every((p) => p.ci === "success");

// One query for all sign-offs, whatever the number of deliverables.
async function serialise(db: Db | Tx, rows: Row[]) {
  const signed = rows.length
    ? await db
        .select({ v: deliverableValidation, name: user.name })
        .from(deliverableValidation)
        .innerJoin(
          deliverable,
          and(eq(deliverable.id, deliverableValidation.deliverableId), eq(deliverable.version, deliverableValidation.version)),
        )
        .leftJoin(user, eq(user.id, deliverableValidation.actorId))
        .where(inArray(deliverableValidation.deliverableId, rows.map((r) => r.id)))
    : [];
  const byStep = new Map(signed.map((s) => [`${s.v.deliverableId}\n${s.v.step}`, s]));
  return rows.map((r) => ({
    id: r.id,
    productId: r.productId,
    title: r.title,
    status: r.status,
    criteria: r.criteria.map((x) => ({ label: x.label, met: x.proof !== null, proof: x.proof })),
    pullRequests: r.pullRequests,
    metadata: r.metadata,
    validations: r.steps.map((step) => {
      const s = byStep.get(`${r.id}\n${step}`);
      return {
        step,
        outcome: s?.v.decision ?? ("pending" as const),
        by: s?.v.actorId ? { id: s.v.actorId, name: s.name ?? "" } : null,
        at: s?.v.createdAt.toISOString() ?? null,
        comment: s?.v.comment ?? null,
      };
    }),
    ready: isReady(r),
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}
const detail = async (db: Db, id: string) => {
  const row = await load(db, id);
  if (!row) throw new ProblemError(404, "Unknown deliverable");
  return (await serialise(db, [row]))[0]!;
};

const unverified = (prs: z.infer<typeof PullRequestsInput>) => prs.map((p) => ({ ...p, ci: "pending" as const }));

const errors = {
  400: problemResponse("Invalid request"),
  401: problemResponse("No valid session"),
  403: problemResponse("Not allowed on this product"),
};
const one = (description: string) => ({ description, content: { "application/json": { schema: DeliverableSchema } } });

const listRoute = createRoute({
  method: "get",
  path: "/deliverables",
  tags: ["deliverables"],
  summary: "Deliverables of the products the caller can read, newest first",
  description: "Page with `before` and `beforeId` = the `createdAt` and `id` of the last item received.",
  security,
  middleware: [authorize("content.read", () => ({ type: "deliverable" }))] as const,
  request: {
    query: z.object({
      productId: z.string().min(1).optional(),
      status: z.enum(DELIVERABLE_STATUSES).optional(),
      before: z.iso.datetime({ offset: true }).optional(),
      beforeId: z.uuid().optional().openapi({ description: "With before: keeps deliverables sharing that timestamp" }),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  },
  responses: {
    200: { description: "Deliverables", content: { "application/json": { schema: z.array(DeliverableSchema) } } },
    ...errors,
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/deliverables/{id}",
  tags: ["deliverables"],
  summary: "A deliverable with its criteria, proofs and sign-offs",
  security,
  middleware: [authorize("content.read", deliverableResource)] as const,
  request: { params: idParam },
  responses: { 200: one("Deliverable"), ...errors, 404: problemResponse("Unknown deliverable") },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/deliverables",
  tags: ["deliverables"],
  summary: "Declare a deliverable and its acceptance criteria (audited, Idempotency-Key)",
  security,
  middleware: [
    authorize("content.write", async (c) => {
      const body = (await c.req.raw.clone().json().catch(() => null)) as { productId?: unknown } | null;
      return { type: "deliverable", productId: typeof body?.productId === "string" ? body.productId : undefined };
    }),
  ] as const,
  request: { body: jsonBody(CreateDeliverableSchema), headers: idempotencyHeader },
  responses: { 201: one("Created"), ...errors, 404: problemResponse("Unknown product"), 422: problemResponse("Idempotency-Key reused") },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/deliverables/{id}",
  tags: ["deliverables"],
  summary: "Change the evidence (audited, optimistic version)",
  description:
    "Lists are replaced as a whole. Every change starts a new revision: sign-offs already given no longer count and a rejected deliverable returns to review. An accepted deliverable is read-only.",
  security,
  middleware: [authorize("content.write", deliverableResource)] as const,
  request: { params: idParam, body: jsonBody(UpdateDeliverableSchema) },
  responses: {
    200: one("Updated"),
    ...errors,
    404: problemResponse("Unknown deliverable"),
    409: problemResponse("Version conflict, or already accepted"),
  },
});

const refreshCiRoute = createRoute({
  method: "post",
  path: "/deliverables/{id}/ci",
  tags: ["deliverables"],
  summary: "Read the CI of the pull requests again",
  description:
    "The body is ignored: states only come from the verified source, and one that cannot be read becomes `pending`. The evidence revision and the sign-offs do not change. No effect on an accepted deliverable.",
  security,
  middleware: [authorize("content.read", deliverableResource)] as const,
  request: { params: idParam },
  responses: { 200: one("Current state"), ...errors, 404: problemResponse("Unknown deliverable") },
});

const validateRoute = createRoute({
  method: "post",
  path: "/deliverables/{id}/validate",
  tags: ["deliverables"],
  summary: "Sign off or reject a step (audited, Idempotency-Key)",
  description:
    "Approving requires `ready`, with the CI read again at that moment. Whoever last changed the evidence cannot decide on it. The deliverable is accepted when every step is approved, and rejected at the first rejection.",
  security,
  middleware: [authorize("content.review", deliverableResource)] as const,
  request: { params: idParam, body: jsonBody(ValidateDeliverableSchema), headers: idempotencyHeader },
  responses: {
    200: one("Decision recorded"),
    ...errors,
    404: problemResponse("Unknown deliverable"),
    409: problemResponse("Version conflict, step already decided, or evidence incomplete"),
    422: problemResponse("Unknown step, or Idempotency-Key reused"),
  },
});

const requestChangesRoute = createRoute({
  method: "post",
  path: "/deliverables/{id}/request-changes",
  tags: ["deliverables"],
  summary: "Ask for corrections on a step (audited, Idempotency-Key)",
  description:
    "Same decision as a rejection through `validate`: the deliverable becomes `rejected` with the comment, and returns to review when its evidence changes.",
  security,
  middleware: [authorize("content.review", deliverableResource)] as const,
  request: { params: idParam, body: jsonBody(RequestChangesSchema), headers: idempotencyHeader },
  responses: {
    200: one("Corrections requested"),
    ...errors,
    404: problemResponse("Unknown deliverable"),
    409: problemResponse("Version conflict, step already decided, or not in review"),
    422: problemResponse("Unknown step, or Idempotency-Key reused"),
  },
});

// Records one decision on a step. `payload` is what the Idempotency-Key covers.
async function decide(c: Context<AppEnv>, id: string, body: z.infer<typeof ValidateDeliverableSchema>, payload: unknown) {
  const db = c.var.db;
  const me = c.var.principal!;
  return idempotent(c, payload, async () => {
    const before = await load(db, id);
    if (!before) throw new ProblemError(404, "Unknown deliverable");
    const resource: Resource = { type: "deliverable", id, productId: before.productId };
    // Four-eyes rule, as for content. The denial is audited outside the
    // transaction it would abort.
    if (before.updatedBy === me.userId) {
      await recordAudit(db, {
        actor: me,
        action: "content.review",
        resource,
        outcome: "denied",
        requestId: c.var.requestId,
        details: { reason: "self-approval" },
      });
      throw new ProblemError(403, "Self-approval is not allowed", {
        detail: "Whoever last changed the evidence cannot decide on it",
      });
    }
    // A green read earlier may be outdated: approve on the current state. Read
    // before the transaction, so no lock is held during the network calls.
    if (body.decision === "approved" && before.status === "in_review" && before.version === body.version) await refreshCi(c.env, db, id);
    await audited(
      db,
      {
        actor: me,
        action: body.decision === "approved" ? "deliverable.approve" : "deliverable.reject",
        resource,
        requestId: c.var.requestId,
        details: { version: body.version, step: body.step ?? null, comment: body.comment ?? null },
      },
      async (tx) => {
        // The lock serialises decisions, so the last step always sees the others.
        const [row] = await tx.select().from(deliverable).where(eq(deliverable.id, id)).for("update");
        if (!row || row.version !== body.version || row.updatedBy === me.userId) {
          throw new ProblemError(409, "Version conflict", { detail: "The evidence changed, review it again" });
        }
        if (row.status !== "in_review") throw new ProblemError(409, "Not in review", { detail: `The deliverable is ${row.status}` });
        const signed = await tx
          .select({ step: deliverableValidation.step })
          .from(deliverableValidation)
          .where(and(eq(deliverableValidation.deliverableId, id), eq(deliverableValidation.version, row.version)));
        const pending = row.steps.filter((s) => !signed.some((x) => x.step === s));
        const step = body.step ?? pending[0]!;
        if (!row.steps.includes(step)) throw new ProblemError(422, "Unknown step");
        if (!pending.includes(step)) throw new ProblemError(409, "Step already decided");
        if (body.decision === "approved" && !isReady(row)) {
          throw new ProblemError(409, "Evidence incomplete", {
            detail: "Every criterion needs a proof and every pull request a green CI",
          });
        }
        await tx.insert(deliverableValidation).values({
          deliverableId: id,
          version: row.version,
          step,
          decision: body.decision,
          comment: body.comment,
          actorId: me.userId,
        });
        const status = body.decision === "rejected" ? "rejected" : pending.length === 1 ? "accepted" : null;
        if (status) await tx.update(deliverable).set({ status, updatedAt: new Date() }).where(eq(deliverable.id, id));
      },
    );
    return { status: 200 as const, body: await detail(db, id) };
  });
}

export const deliverableRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { productId, status, before, beforeId, limit } = c.req.valid("query");
    const scope = readableProducts(c.var.principal!);
    const inScope: SQL | undefined =
      scope === null ? undefined : scope.length ? inArray(deliverable.productId, scope) : sql`false`;
    const rows = await c.var.db
      .select()
      .from(deliverable)
      .where(
        and(
          inScope,
          productId ? eq(deliverable.productId, productId) : undefined,
          status ? eq(deliverable.status, status) : undefined,
          olderThan(deliverable.createdAt, deliverable.id, before, beforeId),
        ),
      )
      .orderBy(...newestFirst(deliverable.createdAt, deliverable.id))
      .limit(limit);
    return c.json(await serialise(c.var.db, rows), 200);
  })
  .openapi(getRoute, async (c) => c.json(await detail(c.var.db, c.req.valid("param").id), 200))
  .openapi(createRouteDef, async (c) => {
    const body = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const result = await idempotent(c, body, async () => {
      const [known] = await db.select({ id: product.id }).from(product).where(eq(product.id, body.productId));
      if (!known) throw new ProblemError(404, "Unknown product");
      const id = crypto.randomUUID();
      await audited(
        db,
        {
          actor: me,
          action: "deliverable.create",
          resource: { type: "deliverable", id, productId: body.productId },
          requestId: c.var.requestId,
          details: { title: body.title, criteria: body.criteria.length },
        },
        (tx) =>
          tx.insert(deliverable).values({
            ...body,
            id,
            pullRequests: unverified(body.pullRequests),
            metadata: { ...EMPTY_METADATA, ...body.metadata },
            createdBy: me.userId,
            updatedBy: me.userId,
          }),
      );
      await refreshCi(c.env, db, id);
      return { status: 201 as const, body: await detail(db, id) };
    });
    return c.json(result.body, result.status);
  })
  .openapi(updateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { version, title, criteria, pullRequests, metadata } = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const current = await load(db, id);
    if (!current) throw new ProblemError(404, "Unknown deliverable");
    if (current.status === "accepted") throw new ProblemError(409, "Already accepted", { detail: "An accepted deliverable is read-only" });
    if (current.version !== version) throw new ProblemError(409, "Version conflict", { detail: "The deliverable changed, reload it" });
    await audited(
      db,
      {
        actor: me,
        action: "deliverable.update",
        resource: { type: "deliverable", id, productId: current.productId },
        requestId: c.var.requestId,
        details: { version: version + 1, changed: Object.keys(c.req.valid("json")).filter((k) => k !== "version") },
      },
      async (tx) => {
        // Status and revision are part of the write itself: no gap between check and update.
        const [updated] = await tx
          .update(deliverable)
          .set({
            title,
            criteria,
            pullRequests: pullRequests && unverified(pullRequests),
            metadata: metadata && { ...current.metadata, ...metadata },
            status: "in_review",
            version: version + 1,
            updatedBy: me.userId,
            updatedAt: new Date(),
          })
          .where(and(eq(deliverable.id, id), eq(deliverable.version, version), inArray(deliverable.status, ["in_review", "rejected"])))
          .returning({ id: deliverable.id });
        if (!updated) throw new ProblemError(409, "Version conflict", { detail: "The deliverable changed, reload it" });
      },
    );
    if (pullRequests) await refreshCi(c.env, db, id);
    return c.json(await detail(db, id), 200);
  })
  .openapi(refreshCiRoute, async (c) => {
    const { id } = c.req.valid("param");
    await refreshCi(c.env, c.var.db, id);
    return c.json(await detail(c.var.db, id), 200);
  })
  .openapi(validateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await decide(c, id, body, { id, ...body });
    return c.json(result.body, result.status);
  })
  .openapi(requestChangesRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await decide(c, id, { ...body, decision: "rejected" }, { id, requestChanges: true, ...body });
    return c.json(result.body, result.status);
  });
