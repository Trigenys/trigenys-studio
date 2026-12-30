import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { eq, isNull, or } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import type { Db } from "../db/client.ts";
import { product, PRODUCT_TYPES, ROLES, roleAssignment, user } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError, ProblemSchema } from "../problem.ts";

export const ProductSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    type: z.enum(PRODUCT_TYPES).nullable().openapi({ description: "Typology, independent of maturity and business model; null = not classified" }),
    seoMonitorUrl: z.string().nullable().openapi({ description: "External SEO Monitor page for this product (ADR 0010)" }),
    createdAt: z.iso.datetime(),
  })
  .openapi("Product");

const UpdateProductSchema = z
  .object({
    seoMonitorUrl: z.url({ protocol: /^https$/ }).max(500).nullable().optional(),
    type: z.enum(PRODUCT_TYPES).nullable().optional().openapi({ description: "null clears the classification" }),
  })
  .strict()
  .refine((b) => b.seoMonitorUrl !== undefined || b.type !== undefined, "Nothing to update")
  .openapi("UpdateProduct");

const CreateProductSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, "lowercase slug")
      .openapi({ example: "insight" }),
    name: z.string().min(1).max(120),
    type: z.enum(PRODUCT_TYPES).optional(),
  })
  .openapi("CreateProduct");

const problemResponse = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});

const security: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];

const listRoute = createRoute({
  method: "get",
  path: "/products",
  tags: ["pipeline"],
  summary: "List products",
  security,
  middleware: [authorize("product.read", () => ({ type: "product" }))] as const,
  responses: {
    200: { description: "Products", content: { "application/json": { schema: z.array(ProductSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("No role"),
  },
});

const createRoute_ = createRoute({
  method: "post",
  path: "/products",
  tags: ["pipeline"],
  summary: "Create a product (admin, audited, idempotent on id)",
  security,
  middleware: [authorize("product.manage", () => ({ type: "product" }))] as const,
  request: { body: { content: { "application/json": { schema: CreateProductSchema } }, required: true } },
  responses: {
    201: { description: "Created", content: { "application/json": { schema: ProductSchema } } },
    200: { description: "Already exists with the same name", content: { "application/json": { schema: ProductSchema } } },
    400: problemResponse("Invalid body"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not an admin"),
    409: problemResponse("Id already used with another name"),
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/products/{id}",
  tags: ["pipeline"],
  summary: "Update a product's settings (admin, audited)",
  security,
  middleware: [authorize("product.manage", (c) => ({ type: "product", id: c.req.param("id"), productId: c.req.param("id") }))] as const,
  request: { params: z.object({ id: z.string().min(1) }), body: { content: { "application/json": { schema: UpdateProductSchema } }, required: true } },
  responses: {
    200: { description: "Updated", content: { "application/json": { schema: ProductSchema } } },
    400: problemResponse("Invalid body (https URL expected)"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not an admin"),
    404: problemResponse("Unknown product"),
  },
});

export const AssigneeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    roles: z.array(z.enum(ROLES)),
  })
  .openapi("Assignee");

const assigneesRoute = createRoute({
  method: "get",
  path: "/products/{id}/assignees",
  tags: ["pipeline"],
  summary: "People a task of this product can be assigned to (role on the product or global)",
  security,
  middleware: [authorize("content.write", (c) => ({ type: "product", id: c.req.param("id"), productId: c.req.param("id") }))] as const,
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: { description: "Assignable users, by name", content: { "application/json": { schema: z.array(AssigneeSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed to edit this product's content"),
    404: problemResponse("Unknown product"),
  },
});

const PersonSchema = z
  .object({ id: z.string(), name: z.string(), roles: z.array(z.enum(ROLES)) })
  .openapi("ProductPerson");

const peopleRoute = createRoute({
  method: "get",
  path: "/products/{id}/people",
  tags: ["pipeline"],
  summary: "Names and roles of the people working on this product, without contact details (any role on it)",
  security,
  middleware: [authorize("content.read", (c) => ({ type: "product", id: c.req.param("id"), productId: c.req.param("id") }))] as const,
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: { description: "People, by name", content: { "application/json": { schema: z.array(PersonSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed to read this product's content"),
    404: problemResponse("Unknown product"),
  },
});

async function peopleOf(db: Db, productId: string) {
  const [existing] = await db.select({ id: product.id }).from(product).where(eq(product.id, productId));
  if (!existing) throw new ProblemError(404, "Unknown product");
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email, role: roleAssignment.role })
    .from(roleAssignment)
    .innerJoin(user, eq(user.id, roleAssignment.userId))
    .where(or(eq(roleAssignment.productId, productId), isNull(roleAssignment.productId)))
    .orderBy(user.name, roleAssignment.role);
  const byUser = new Map<string, { id: string; name: string; email: string; roles: (typeof ROLES)[number][] }>();
  for (const row of rows) {
    const entry = byUser.get(row.id) ?? { id: row.id, name: row.name, email: row.email, roles: [] };
    if (!entry.roles.includes(row.role)) entry.roles.push(row.role);
    byUser.set(row.id, entry);
  }
  return [...byUser.values()];
}

const serialise = (row: typeof product.$inferSelect) => ({ ...row, createdAt: row.createdAt.toISOString() });

export const productRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const rows = await c.var.db.select().from(product).orderBy(product.name);
    return c.json(rows.map(serialise), 200);
  })
  .openapi(createRoute_, async (c) => {
    const body = c.req.valid("json");
    const [existing] = await c.var.db.select().from(product).where(eq(product.id, body.id));
    if (existing) {
      if (existing.name === body.name && (body.type === undefined || body.type === existing.type)) return c.json(serialise(existing), 200);
      throw new ProblemError(409, "Product id already used", { detail: `"${body.id}" is named "${existing.name}" (type ${existing.type ?? "unclassified"})` });
    }
    const created = await audited(
      c.var.db,
      {
        actor: c.var.principal,
        action: "product.manage",
        resource: { type: "product", id: body.id, productId: body.id },
        requestId: c.var.requestId,
        details: { name: body.name, type: body.type ?? null },
      },
      async (tx) => (await tx.insert(product).values(body).returning())[0]!,
    );
    return c.json(serialise(created), 201);
  })
  .openapi(assigneesRoute, async (c) => c.json(await peopleOf(c.var.db, c.req.valid("param").id), 200))
  .openapi(peopleRoute, async (c) => {
    const people = await peopleOf(c.var.db, c.req.valid("param").id);
    return c.json(people.map(({ id, name, roles }) => ({ id, name, roles })), 200);
  })
  .openapi(updateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const [existing] = await c.var.db.select().from(product).where(eq(product.id, id));
    if (!existing) throw new ProblemError(404, "Unknown product");
    const set: Partial<Pick<typeof existing, "seoMonitorUrl" | "type">> = {};
    if (body.seoMonitorUrl !== undefined && body.seoMonitorUrl !== existing.seoMonitorUrl) set.seoMonitorUrl = body.seoMonitorUrl;
    if (body.type !== undefined && body.type !== existing.type) set.type = body.type;
    if (Object.keys(set).length === 0) return c.json(serialise(existing), 200);
    const updated = await audited(
      c.var.db,
      {
        actor: c.var.principal,
        action: "product.manage",
        resource: { type: "product", id, productId: id },
        requestId: c.var.requestId,
        details: set,
      },
      async (tx) => (await tx.update(product).set(set).where(eq(product.id, id)).returning())[0]!,
    );
    return c.json(serialise(updated), 200);
  });
