import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, inArray } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Db } from "../db/client.ts";
import { product, RND_STAGES, rndDossier } from "../db/schema.ts";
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

const DossierSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    summary: z.string(),
    stage: z.enum(RND_STAGES),
    scope: z.array(z.string()).openapi({ description: "Product ids" }),
    budgetXaf: z.number().int().nullable().openapi({ description: "FCFA; null when not stated" }),
    benchmarks: z.array(z.object({ label: z.string(), result: z.string().nullable() })),
    version: z.number().int().openapi({ description: "Sent back on every change" }),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("RndDossier");

const CreateSchema = z
  .object({ ...fields, stage: fields.stage.default("exploration"), budgetXaf: fields.budgetXaf.default(null), benchmarks: fields.benchmarks.default([]) })
  .strict()
  .openapi("CreateRndDossier");
const UpdateSchema = z
  .object({ version: z.number().int().min(1), ...z.object(fields).partial().shape })
  .strict()
  .refine((v) => Object.keys(v).length > 1, "Nothing to change")
  .openapi("UpdateRndDossier");

const toDossier = ({ createdBy: _c, updatedBy: _u, createdAt, updatedAt, ...row }: Row) => ({
  ...row,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

async function checkScope(db: Db, ids: string[]) {
  const known = await db.select({ id: product.id }).from(product).where(inArray(product.id, ids));
  if (known.length !== ids.length) throw new ProblemError(404, "Unknown product");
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

const createRouteDef = createRoute({
  method: "post",
  path: "/rnd/dossiers",
  tags: ["rnd"],
  summary: "Open a dossier (audited, Idempotency-Key)",
  security,
  middleware: [authorize("rnd.write", () => ({ type: "rnd_dossier" }))] as const,
  request: { headers: idempotencyHeader, body: jsonBody(CreateSchema) },
  responses: { 201: one("Created"), ...errors, 404: problemResponse("Unknown product") },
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
  },
});

export const rndRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { before, beforeId, limit } = c.req.valid("query");
    const rows = await c.var.db
      .select()
      .from(rndDossier)
      .where(olderThan(rndDossier.createdAt, rndDossier.id, before, beforeId))
      .orderBy(...newestFirst(rndDossier.createdAt, rndDossier.id))
      .limit(limit);
    return c.json(rows.map(toDossier), 200);
  })
  .openapi(createRouteDef, async (c) => {
    const body = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const result = await idempotent(c, body, async () => {
      await checkScope(db, body.scope);
      const id = crypto.randomUUID();
      const row = await audited(
        db,
        { actor: me, action: "rnd.create", resource: { type: "rnd_dossier", id }, requestId: c.var.requestId, details: { title: body.title } },
        async (tx) => (await tx.insert(rndDossier).values({ ...body, id, createdBy: me.userId, updatedBy: me.userId }).returning())[0]!,
      );
      return { status: 201 as const, body: toDossier(row) };
    });
    return c.json(result.body, result.status);
  })
  .openapi(updateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { version, ...changes } = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const [current] = await db.select({ version: rndDossier.version }).from(rndDossier).where(eq(rndDossier.id, id));
    if (!current) throw new ProblemError(404, "Unknown dossier");
    const conflict = () => new ProblemError(409, "Version conflict", { detail: "The dossier changed, reload it" });
    if (current.version !== version) throw conflict();
    if (changes.scope) await checkScope(db, changes.scope);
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
    return c.json(toDossier(row), 200);
  });
