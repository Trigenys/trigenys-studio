import { z } from "@hono/zod-openapi";
import type { Bindings } from "../env.ts";

const Metrics = z.object({ clicks: z.number().nonnegative(), impressions: z.number().nonnegative(), ctr: z.number().nonnegative(), position: z.number().nonnegative() });
const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const SeoSummarySchema = z.object({
  checkedAt: z.iso.datetime({ offset: true }),
  window: z.object({ currentStart: DateKey, currentEnd: DateKey, previousStart: DateKey, previousEnd: DateKey }),
  products: z.array(z.object({ productId: z.string(), focus: z.string(), status: z.enum(["available", "unavailable"]), current: Metrics.nullable(), previous: Metrics.nullable() })),
});
export type SeoSummary = z.infer<typeof SeoSummarySchema>;
export async function readSeoSummary(env: Bindings, productIds: string[], fetcher: typeof fetch = fetch): Promise<SeoSummary | null> {
  if (!env.SEO_STUDIO_BASE_URL || !env.SEO_STUDIO_READ_TOKEN || !productIds.length) return null;
  try {
    const url = new URL("/v1/studio/summary", env.SEO_STUDIO_BASE_URL);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const response = await fetcher(url.toString(), {
      headers: { authorization: "Bearer " + env.SEO_STUDIO_READ_TOKEN, accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const result = SeoSummarySchema.safeParse(await response.json());
    if (!result.success) return null;
    return { ...result.data, products: result.data.products.filter(p => productIds.includes(p.productId)) };
  } catch { return null; }
}
