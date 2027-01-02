import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Action } from "../auth/rbac.ts";
import type { Db } from "../db/client.ts";
import { product, roleAssignment, user } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { newestFirst, olderThan } from "../pagination.ts";
import { ProblemError } from "../problem.ts";
import { idempotencyHeader, idParam, jsonBody, problemResponse, security } from "../routes/tasks.ts";

// A register is a list of rows a person types in: list, read, create
// (Idempotency-Key), change and delete (optimistic version), all audited.
// The OpenAPI schemas stay concrete; only the table access below is untyped,
// because one function serves tables with different columns.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export type Register = {
  path: string;
  tag: string;
  /** OpenAPI component name, e.g. "CrmOpportunity". */
  name: string;
  /** Singular noun used in summaries and problem titles. */
  noun: string;
  resource: string;
  read: Action;
  write: Action;
  table: PgTable;
  /** Fields every row states. */
  required: z.ZodRawShape;
  /** Fields that may be left out on creation: null, or the column default for lists. */
  optional: z.ZodRawShape;
  /** Column holding a global administrator, and the response field for the name. */
  person?: { id: string; name: string };
  /** True when the table has a `productId`. */
  product?: boolean;
  /** Shown when a unique index refuses the row. */
  duplicate?: string;
};

const isUniqueViolation = (e: unknown) =>
  ((e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code) === "23505";

async function checkRefs(db: Db, r: Register, next: Any, current?: Any) {
  // Only a new reference is checked: resending the current one must not block other changes.
  if (r.product && next.productId && next.productId !== current?.productId) {
    const [found] = await db.select({ id: product.id }).from(product).where(eq(product.id, next.productId));
    if (!found) throw new ProblemError(404, "Unknown product");
  }
  const person = r.person && next[r.person.id];
  if (person && person !== current?.[r.person!.id]) {
    const [grant] = await db
      .select({ id: roleAssignment.id })
      .from(roleAssignment)
      .where(and(eq(roleAssignment.userId, person), eq(roleAssignment.role, "admin"), isNull(roleAssignment.productId)))
      .limit(1);
    if (!grant) throw new ProblemError(422, "Person is not a global administrator");
  }
}

async function present(db: Db, r: Register, rows: Any[]): Promise<Any[]> {
  const ids = (key: string): string[] => [...new Set(rows.map((row) => row[key]).filter(Boolean))];
  const productIds = r.product ? ids("productId") : [];
  const personIds = r.person ? ids(r.person.id) : [];
  const names = async (wanted: string[], table: Any) =>
    new Map<string, string>(
      wanted.length ? (await db.select({ id: table.id, name: table.name }).from(table).where(inArray(table.id, wanted))).map((x: Any) => [x.id, x.name]) : [],
    );
  const products = await names(productIds, product);
  const people = await names(personIds, user);
  return rows.map(({ createdBy: _c, updatedBy: _u, createdAt, updatedAt, ...row }) => ({
    ...row,
    ...(r.product && { productName: products.get(row.productId) ?? null }),
    ...(r.person && { [r.person.name]: people.get(row[r.person.id]) ?? null }),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  }));
}

export function mountRegister(app: OpenAPIHono<AppEnv>, r: Register): void {
  const t = r.table as Any;
  const optional = z.object(r.optional).partial().shape;
  const Schema = z
    .object({
      id: z.uuid(),
      ...r.required,
      ...r.optional,
      ...(r.product && { productName: z.string().nullable() }),
      ...(r.person && { [r.person.name]: z.string().nullable() }),
      version: z.number().int().openapi({ description: "Sent back on every change" }),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
    .openapi(r.name);
  const Create = z.object({ ...r.required, ...optional }).strict().openapi(`Create${r.name}`);
  const Update = z
    .object({ version: z.number().int().min(1), ...z.object(r.required).partial().shape, ...optional })
    .strict()
    .refine((v) => Object.keys(v).length > 1, "Nothing to change")
    .openapi(`Update${r.name}`);

  const body = (description: string, schema: z.ZodType = Schema) => ({ description, content: { "application/json": { schema } } });
  const errors = { 401: problemResponse("Not signed in"), 403: problemResponse("Administrator required") };
  const unknown = problemResponse(`Unknown ${r.noun}${r.product ? " or product" : ""}`);
  const conflictDoc = problemResponse(`Version conflict${r.duplicate ? ` or ${r.duplicate}` : ""}`);
  const refused = { 422: problemResponse("Person is not a global administrator, or Idempotency-Key reused") };
  const common = { tags: [r.tag], security };
  const reader = [authorize(r.read, () => ({ type: r.resource }))];
  const writer = [authorize(r.write, () => ({ type: r.resource }))];
  const item = `${r.path}/{id}`;
  const conflict = () => new ProblemError(409, "Version conflict", { detail: `The ${r.noun} changed, reload it` });
  const guard = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (e) {
      if (r.duplicate && isUniqueViolation(e)) throw new ProblemError(409, r.duplicate);
      throw e;
    }
  };
  const load = async (db: Db, id: string) => {
    const [row] = await db.select().from(t).where(eq(t.id, id));
    if (!row) throw new ProblemError(404, `Unknown ${r.noun}`);
    return row as Any;
  };

  app.openapi(
    createRoute({
      ...common,
      method: "get",
      path: r.path,
      summary: `List: ${r.noun}, newest first`,
      description: "Page with `before` and `beforeId` = the `createdAt` and `id` of the last item received.",
      middleware: reader,
      request: {
        query: z.object({
          before: z.iso.datetime({ offset: true }).optional(),
          beforeId: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
      },
      responses: { 200: body("Rows", z.array(Schema)), ...errors },
    }),
    (async (c: Any) => {
      const { before, beforeId, limit } = c.req.valid("query");
      const rows = await c.var.db
        .select()
        .from(t)
        .where(olderThan(t.createdAt, t.id, before, beforeId))
        .orderBy(...newestFirst(t.createdAt, t.id))
        .limit(limit);
      return c.json(await present(c.var.db, r, rows), 200);
    }) as Any,
  );

  app.openapi(
    createRoute({
      ...common,
      method: "get",
      path: item,
      summary: `Read one ${r.noun}`,
      middleware: reader,
      request: { params: idParam },
      responses: { 200: body("Row"), ...errors, 404: unknown },
    }),
    (async (c: Any) => c.json((await present(c.var.db, r, [await load(c.var.db, c.req.valid("param").id)]))[0], 200)) as Any,
  );

  app.openapi(
    createRoute({
      ...common,
      method: "post",
      path: r.path,
      summary: `Create: ${r.noun} (audited, Idempotency-Key)`,
      middleware: writer,
      request: { headers: idempotencyHeader, body: jsonBody(Create) },
      responses: { 201: body("Created"), ...errors, 404: unknown, 409: conflictDoc, ...refused },
    }),
    (async (c: Any) => {
      const values = c.req.valid("json");
      const db: Db = c.var.db;
      const me = c.var.principal!;
      const result = await idempotent(c, values, async () => {
        await checkRefs(db, r, values);
        const id = crypto.randomUUID();
        const row = await guard(() =>
          audited(
            db,
            { actor: me, action: `${r.resource}.create`, resource: { type: r.resource, id }, requestId: c.var.requestId, details: { fields: Object.keys(values) } },
            async (tx) => ((await tx.insert(t).values({ ...values, id, createdBy: me.userId, updatedBy: me.userId }).returning()) as Any[])[0],
          ),
        );
        return { status: 201 as const, body: (await present(db, r, [row]))[0] };
      });
      return c.json(result.body, result.status);
    }) as Any,
  );

  app.openapi(
    createRoute({
      ...common,
      method: "patch",
      path: item,
      summary: `Change one ${r.noun} (audited, optimistic version)`,
      description: "Lists are replaced as a whole.",
      middleware: writer,
      request: { params: idParam, body: jsonBody(Update) },
      responses: { 200: body("Updated"), ...errors, 404: unknown, 409: conflictDoc, ...refused },
    }),
    (async (c: Any) => {
      const { id } = c.req.valid("param");
      const { version, ...changes } = c.req.valid("json");
      const db: Db = c.var.db;
      const me = c.var.principal!;
      const current = await load(db, id);
      if (current.version !== version) throw conflict();
      await checkRefs(db, r, changes, current);
      const row = await guard(() =>
        audited(
          db,
          { actor: me, action: `${r.resource}.update`, resource: { type: r.resource, id }, requestId: c.var.requestId, details: { version: version + 1, changed: Object.keys(changes) } },
          async (tx) => {
            const [updated] = (await tx
              .update(t)
              .set({ ...changes, version: version + 1, updatedBy: me.userId, updatedAt: new Date() })
              .where(and(eq(t.id, id), eq(t.version, version)))
              .returning()) as Any[];
            // Thrown inside the transaction so the audit entry rolls back with it.
            if (!updated) throw conflict();
            return updated;
          },
        ),
      );
      return c.json((await present(db, r, [row]))[0], 200);
    }) as Any,
  );

  app.openapi(
    createRoute({
      ...common,
      method: "delete",
      path: item,
      summary: `Delete one ${r.noun} (audited, optimistic version)`,
      middleware: writer,
      request: { params: idParam, query: z.object({ version: z.coerce.number().int().min(1) }) },
      responses: { 204: { description: "Deleted" }, ...errors, 404: unknown, 409: problemResponse("Version conflict") },
    }),
    (async (c: Any) => {
      const { id } = c.req.valid("param");
      const { version } = c.req.valid("query");
      const db: Db = c.var.db;
      const current = await load(db, id);
      if (current.version !== version) throw conflict();
      // The audit entry keeps the deleted values: a mistaken deletion can be typed in again.
      const { createdBy: _c, updatedBy: _u, ...deleted } = current;
      await audited(
        db,
        { actor: c.var.principal!, action: `${r.resource}.delete`, resource: { type: r.resource, id }, requestId: c.var.requestId, details: { deleted } },
        async (tx) => {
          const gone = (await tx.delete(t).where(and(eq(t.id, id), eq(t.version, version))).returning()) as Any[];
          if (!gone.length) throw conflict();
        },
      );
      return c.body(null, 204);
    }) as Any,
  );
}
