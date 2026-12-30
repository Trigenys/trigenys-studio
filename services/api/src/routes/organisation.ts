import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Db } from "../db/client.ts";
import { organisation } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

const ID = "default";
const line = (max: number) => z.string().trim().min(1).max(max).nullable();

const fields = {
  legalName: line(200),
  tradeName: line(200),
  legalForm: line(60).openapi({ example: "SARL" }),
  registrationNumber: line(80).openapi({ description: "Trade register number" }),
  taxId: line(80).openapi({ description: "Tax identification number" }),
  address: line(500),
  city: line(120),
  country: z.string().regex(/^[A-Z]{2}$/).nullable().openapi({ description: "ISO 3166-1 alpha-2", example: "CM" }),
  contactEmail: z.email().max(254).nullable(),
  contactPhone: line(40),
};
type Field = keyof typeof fields;
const FIELDS = Object.keys(fields) as Field[];

const OrganisationSchema = z
  .object({
    ...fields,
    version: z.number().int().openapi({ description: "0 until the organisation is first filled in" }),
    updatedAt: z.iso.datetime().nullable(),
  })
  .openapi("Organisation");

const UpdateOrganisationSchema = z
  .object(fields)
  .partial()
  .extend({ version: z.number().int().min(0).openapi({ description: "Version read before editing" }) })
  .strict()
  .refine((b) => FIELDS.some((f) => b[f] !== undefined), { message: "Nothing to change" })
  .openapi("UpdateOrganisation");

const resource = () => ({ type: "organisation", id: ID });
const ok = (description: string) => ({ description, content: { "application/json": { schema: OrganisationSchema } } });

const getRoute = createRoute({
  method: "get",
  path: "/organisation",
  tags: ["governance"],
  summary: "Legal identity of the organisation; a field is null until filled in",
  security,
  middleware: [authorize("organisation.read", resource)] as const,
  responses: { 200: ok("Organisation"), 401: problemResponse("No valid session"), 403: problemResponse("No role") },
});

const patchRoute = createRoute({
  method: "patch",
  path: "/organisation",
  tags: ["governance"],
  summary: "Change the legal identity (global admin, audited, optimistic version)",
  description: "null clears a field. Unchanged values write nothing.",
  security,
  middleware: [authorize("organisation.write", resource)] as const,
  request: { body: jsonBody(UpdateOrganisationSchema) },
  responses: {
    200: ok("Updated"),
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not a global administrator"),
    409: problemResponse("Version conflict"),
  },
});

async function read(db: Db): Promise<z.infer<typeof OrganisationSchema>> {
  const [row] = await db.select().from(organisation).where(eq(organisation.id, ID));
  const values = Object.fromEntries(FIELDS.map((f) => [f, row?.[f] ?? null])) as Record<Field, string | null>;
  return { ...values, version: row?.version ?? 0, updatedAt: row?.updatedAt.toISOString() ?? null };
}

export const organisationRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json(await read(c.var.db), 200))
  .openapi(patchRoute, async (c) => {
    const { version, ...body } = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const conflict = () => new ProblemError(409, "Version conflict", { detail: "The organisation changed, reload it" });
    const current = await read(db);
    if (current.version !== version) throw conflict();
    const changed = FIELDS.filter((f) => body[f] !== undefined && body[f] !== current[f]);
    if (!changed.length) return c.json(current, 200);
    const values = {
      ...Object.fromEntries(changed.map((f) => [f, body[f]])),
      version: version + 1,
      updatedBy: me.userId,
      updatedAt: new Date(),
    };
    await audited(
      db,
      // Field names only: the values are contact and tax details.
      { actor: me, action: "organisation.update", resource: resource(), requestId: c.var.requestId, details: { version: version + 1, changed } },
      async (tx) => {
        const written =
          version === 0
            ? await tx.insert(organisation).values({ id: ID, ...values }).onConflictDoNothing().returning({ id: organisation.id })
            : await tx
                .update(organisation)
                .set(values)
                .where(and(eq(organisation.id, ID), eq(organisation.version, version)))
                .returning({ id: organisation.id });
        if (!written.length) throw conflict();
      },
    );
    return c.json(await read(db), 200);
  });
