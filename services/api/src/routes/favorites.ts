import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { asc, eq, inArray } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { requireSession } from "../auth/middleware.ts";
import { type Principal, readableProducts } from "../auth/rbac.ts";
import type { Db } from "../db/client.ts";
import { product, user, userFavorite } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

const FavoritesSchema = z
  .object({ productIds: z.array(z.string()).openapi({ description: "Favourite products, in the caller's order" }) })
  .openapi("Favorites");

const ReplaceFavoritesSchema = z
  .object({
    productIds: z
      .array(z.string().min(1))
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, "A product appears twice"),
  })
  .strict()
  .openapi("ReplaceFavorites");

const getRoute = createRoute({
  method: "get",
  path: "/me/favorites",
  tags: ["identity"],
  summary: "Favourite products of the caller, limited to those they can still read",
  security,
  middleware: [requireSession] as const,
  responses: {
    200: { description: "Favourites", content: { "application/json": { schema: FavoritesSchema } } },
    401: problemResponse("No valid session"),
  },
});

const putRoute = createRoute({
  method: "put",
  path: "/me/favorites",
  tags: ["identity"],
  summary: "Replace the caller's favourites as a whole (audited; an unchanged list writes nothing)",
  security,
  middleware: [requireSession] as const,
  request: { body: jsonBody(ReplaceFavoritesSchema) },
  responses: {
    200: { description: "Favourites", content: { "application/json": { schema: FavoritesSchema } } },
    400: problemResponse("Invalid list"),
    401: problemResponse("No valid session"),
    422: problemResponse("Unknown product, or one the caller cannot read"),
  },
});

async function favorites(db: Db, principal: Principal): Promise<string[]> {
  const scope = readableProducts(principal);
  const rows = await db
    .select({ id: userFavorite.productId })
    .from(userFavorite)
    .where(eq(userFavorite.userId, principal.userId))
    .orderBy(asc(userFavorite.position));
  return rows.map((r) => r.id).filter((id) => scope === null || scope.includes(id));
}

export const favoriteRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json({ productIds: await favorites(c.var.db, c.var.principal!) }, 200))
  .openapi(putRoute, async (c) => {
    const { productIds } = c.req.valid("json");
    const db = c.var.db;
    const me = c.var.principal!;
    const scope = readableProducts(me);
    const known = productIds.length ? await db.select({ id: product.id }).from(product).where(inArray(product.id, productIds)) : [];
    // One answer for "unknown" and "not readable": the list must not reveal products.
    const refused = productIds.filter((id) => !known.some((k) => k.id === id) || (scope !== null && !scope.includes(id)));
    if (refused.length) throw new ProblemError(422, "Unknown product", { detail: refused.join(", ") });
    const current = await favorites(db, me);
    if (current.length === productIds.length && current.every((id, i) => id === productIds[i])) return c.json({ productIds }, 200);
    await audited(
      db,
      { actor: me, action: "favorites.update", resource: { type: "user_favorite", id: me.userId }, requestId: c.var.requestId, details: { count: productIds.length } },
      async (tx) => {
        // The user row serialises two replacements from the same account.
        await tx.select({ id: user.id }).from(user).where(eq(user.id, me.userId)).for("update");
        await tx.delete(userFavorite).where(eq(userFavorite.userId, me.userId));
        if (productIds.length) await tx.insert(userFavorite).values(productIds.map((productId, position) => ({ userId: me.userId, productId, position })));
      },
    );
    return c.json({ productIds }, 200);
  });
