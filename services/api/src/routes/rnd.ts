import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Db } from "../db/client.ts";
import { product, RND_STAGES, rndDossier, roleAssignment, user } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { newestFirst, olderThan } from "../pagination.ts";
import { ProblemError } from "../problem.ts";
import { idempotencyHeader, idParam, jsonBody, problemResponse, security } from "./tasks.ts";

type Row = typeof rndDossier.$inferSelect;

const scope = z.array(z.string().min(1)).min(1).max(30).refine((v) => new Set(v).size === v.length, "Duplicate product");
const fields = {
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().min(1).max(4000),
  stage: z.enum(RND_STAGES),
  scope,
  budgetXaf: z.number().int().min(0).max(1_000_000_000_000).nullable(),
  benchmarks: z.array(z.object({ label: z.string().trim().min(1).max(300), result: z.string().trim().min(1).max(300).nullable() })).max(50),
};
// Optional on both requests, without a default: a default makes them required in the generated client.
const stated = {
  ownerId: z.string().min(1).nullable().optional(),
  successCriterion: z.string().trim().min(1).max(1000).nullable().optional(),
  architectureDecision: z
    .object({ reference: z.string().trim().min(1).max(300), url: z.url({ protocol: /^https$/ }).max(500).nullable() })
    .nullable()
    .optional(),
};

const DossierSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    summary: z.string(),
    stage: z.enum(RND_STAGES),
    scope: z.array(z.string()).openapi({ description: "Product ids" }),
    budgetXaf: z.number().int().nullable().openapi({ description: "FCFA; null when not stated" }),
    benchmarks: z.array(z.object({ label: z.string(), result: z.string().nullable() })),
    ownerId: z.string().nullable().openapi({ description: "Global administrator in charge; null when not assigned" }),
    ownerName: z.string().nullable(),
    successCriterion: z.string().nullable(),
    architectureDecision: z.object({ reference: z.string(), url: z.string().nullable() }).nullable(),
    version: z.number().int().openapi({ description: "Sent back on every change" }),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("RndDossier");

const CreateSchema = z
  .object({ ...fields, ...stated, stage: fields.stage.default("exploration"), budgetXaf: fields.budgetXaf.default(null), benchmarks: fields.benchmarks.default([]) })
  .strict()
  .openapi("CreateRndDossier");
const UpdateSchema = z
  .object({ version: z.number().int().min(1), ...z.object(fields).partial().shape, ...stated })
  .strict()
  .refine((v) => Object.keys(v).length > 1, "Nothing to change")
  .openapi("UpdateRndDossier");

const toDossier = ({ createdBy: _c, updatedBy: _u, createdAt, updatedAt, ...row }: Row, ownerName: string | null) => ({
  ...row,
  ownerName,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

async function checkScope(db: Db, ids: string[]) {
  const known = await db.select({ id: product.id }).from(product).where(inArray(product.id, ids));
  if (known.length !== ids.length) throw new ProblemError(404, "Unknown product");
}

const selectDossiers = (db: Db) =>
  db.select({ row: rndDossier, ownerName: user.name }).from(rndDossier).leftJoin(user, eq(user.id, rndDossier.ownerId));

async function withOwnerName(db: Db, row: Row) {
  if (!row.ownerId) return toDossier(row, null);
  const [owner] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId));
  return toDossier(row, owner?.name ?? null);
}

// R&D is readable by global administrators only, so nobody else can be in charge of a dossier.
async function checkOwner(db: Db, userId: string) {
  const [grant] = await db
    .select({ id: roleAssignment.id })
    .from(roleAssignment)
    .where(and(eq(roleAssignment.userId, userId), eq(roleAssignment.role, "admin"), isNull(roleAssignment.productId)))
    .limit(1);
  if (!grant) throw new ProblemError(422, "Owner is not a global administrator");
}

const one = (description: string) => ({ description, content: { "application/json": { schema: DossierSchema } } });
const errors = { 401: problemResponse("Not signed in"), 403: problemResponse("Global administrator required") };

const listRoute = createRoute({
  method: "get",
  path: "/rnd/dossiers",
  tags: ["rnd"],
  summary: "R&D dossiers, newest first",
  description: "Page with `before` and `beforeId` = the `createdAt` and `id` of the last item received.",
  security,
  middleware: [authorize("rnd.read", () => ({ type: "rnd_dossier" }))] as const,
  request: {
    query: z.object({
      before: z.iso.datetime({ offset: true }).optional(),
      beforeId: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  },
  responses: { 200: { description: "Dossiers", content: { "application/json": { schema: z.array(DossierSchema) } } }, ...errors },
});

const getRoute = createRoute({
  method: "get",
  path: "/rnd/dossiers/{id}",
  tags: ["rnd"],
  summary: "One R&D dossier",
  security,
  middleware: [authorize("rnd.read", () => ({ type: "rnd_dossier" }))] as const,
  request: { params: idParam },
  responses: { 200: one("Dossier"), ...errors, 404: problemResponse("Unknown dossier") },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/rnd/dossiers",
  tags: ["rnd"],
  summary: "Open a dossier (audited, Idempotency-Key)",
  security,
  middleware: [authorize("rnd.write", () => ({ type: "rnd_dossier" }))] as const,
  request: { headers: idempotencyHeader, body: jsonBody(CreateSchema) },
  responses: {
    201: one("Created"),
    ...errors,
    404: problemResponse("Unknown product"),
    422: problemResponse("Owner is not a global administrator"),
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/rnd/dossiers/{id}",
  tags: ["rnd"],
  summary: "Change a dossier (audited, optimistic version)",
  description: "`scope` and `benchmarks` are replaced as a whole.",
  security,
  middleware: [authorize("rnd.write", () => ({ type: "rnd_dossier" }))] as const,
  request: { params: idParam, body: jsonBody(UpdateSchema) },
  responses: {
    200: one("Updated"),
    ...errors,
    404: problemResponse("Unknown dossier or product"),
    409: problemResponse("Version conflict"),
    422: problemResponse("Owner is not a global administrator"),
  },
});

export const rndRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { before, beforeId, limit } = c.req.valid("query");
    const rows = await selectDossiers(c.var.db)
      .where(olderThan(rndDossier.createdAt, rndDossier.id, before, beforeId))
      .orderBy(...newestFirst(rndDossier.createdAt, rndDossier.id))
      .limit(limit);
    return c.json(rows.map((r) => toDossier(r.row, r.ownerName)), 200);
  })
  .openapi(getRoute, async (c) => {
    const [found] = await selectDossiers(c.var.db).where(eq(rndDossier.id, c.req.valid("param").id));
    if (!found) throw new ProblemError(404, "Unknown dossier");
    return c.json(toDossier(found.row, found.ownerName), 200);
  })
  .openapi(createRouteDef, async (c) => {
    const body = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const result = await idempotent(c, body, async () => {
      await checkScope(db, body.scope);
      if (body.ownerId) await checkOwner(db, body.ownerId);
      const id = crypto.randomUUID();
      const row = await audited(
        db,
        { actor: me, action: "rnd.create", resource: { type: "rnd_dossier", id }, requestId: c.var.requestId, details: { title: body.title } },
        async (tx) => (await tx.insert(rndDossier).values({ ...body, id, createdBy: me.userId, updatedBy: me.userId }).returning())[0]!,
      );
      return { status: 201 as const, body: await withOwnerName(db, row) };
    });
    return c.json(result.body, result.status);
  })
  .openapi(updateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { version, ...changes } = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const [current] = await db.select({ version: rndDossier.version, ownerId: rndDossier.ownerId }).from(rndDossier).where(eq(rndDossier.id, id));
    if (!current) throw new ProblemError(404, "Unknown dossier");
    const conflict = () => new ProblemError(409, "Version conflict", { detail: "The dossier changed, reload it" });
    if (current.version !== version) throw conflict();
    if (changes.scope) await checkScope(db, changes.scope);
    // Only a new owner is checked: resending the current one must not block other changes.
    if (changes.ownerId && changes.ownerId !== current.ownerId) await checkOwner(db, changes.ownerId);
    const row = await audited(
      db,
      {
        actor: me,
        action: "rnd.update",
        resource: { type: "rnd_dossier", id },
        requestId: c.var.requestId,
        details: { version: version + 1, changed: Object.keys(changes) },
      },
      async (tx) => {
        const [updated] = await tx
          .update(rndDossier)
          .set({ ...changes, version: version + 1, updatedBy: me.userId, updatedAt: new Date() })
          .where(and(eq(rndDossier.id, id), eq(rndDossier.version, version)))
          .returning();
        // Thrown inside the transaction so the audit entry rolls back with it.
        if (!updated) throw conflict();
        return updated;
      },
    );
    return c.json(await withOwnerName(db, row), 200);
  });
