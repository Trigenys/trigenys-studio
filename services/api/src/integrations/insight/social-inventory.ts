import { z } from "zod";
import type { CmsSocialInventory, CmsSocialExport } from "../types.ts";
import { UpstreamError } from "../upstream.ts";

const NAME = "insight-cms";
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const MAX_BYTES = 8 * 1024 * 1024;
const nonempty = z.string().min(1).max(2048);
const date = z.string().refine(v => Number.isFinite(Date.parse(v)));
const row = z.object({
  id: z.uuid(), postId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  locale: z.enum(["fr","en"]),
  channel: z.object({ id: nonempty, service: nonempty, name: nonempty }).nullable(),
  channelId: nonempty.nullable().optional(),
  state: nonempty,
  bufferPostId: nonempty.nullable(),
  bufferStatus: nonempty.nullable(),
  sourceURL: z.string().max(4096).nullable(),
  createdAt: date, updatedAt: date,
});
const pageSchema = z.object({
  ok: z.literal(true), docs: z.array(row).max(PAGE_SIZE),
  totalDocs: z.number().int().nonnegative().max(MAX_PAGES * PAGE_SIZE),
  page: z.number().int().positive(), limit: z.literal(PAGE_SIZE),
  hasNextPage: z.boolean(),
});
const fail = (detail: string) => new UpstreamError(NAME, detail);

/** Uses the existing restricted inventory token, never the Buffer key.
 * Fixed operation and refresh:false; no scheduler wake or upstream writes.
 * Offset pages are not an atomic snapshot. Detect observable inconsistencies
 * and fail the whole scan rather than return a misleading complete inventory.
 */
export async function readInsightSocialInventory(base: string, token: string, fetchImpl: typeof fetch): Promise<CmsSocialInventory> {
  const origin = new URL(base);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash ||
      origin.pathname !== "/" || !token.trim()) throw fail("Invalid inventory configuration");
  const signal = AbortSignal.timeout(20000);
  const rows: CmsSocialExport[] = [];
  const seen = new Set<string>();
  let total: number | undefined, bytes = 0;
  let previousCreated = Infinity;
  for (let page = 1; page <= MAX_PAGES; page++) {
    let payload: unknown;
    try {
      const response = await fetchImpl(origin.origin + "/api/editorial-os", {
        method: "POST", redirect: "manual", signal,
        headers: { "content-type": "application/json", accept: "application/json", authorization: "Bearer " + token },
        body: JSON.stringify({ operation: "buffer-list-posts", page, limit: PAGE_SIZE, refresh: false }),
      });
      if (!response.ok) throw new UpstreamError(NAME, `HTTP ${response.status}`, response.status);
      if (!response.body || !response.headers.get("content-type")?.toLowerCase().includes("application/json"))
        throw fail("Expected stored social inventory JSON");
      const stream = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
      let raw = "";
      try {
        for (;;) {
          const part = await stream.read();
          if (part.done) break;
          bytes += part.value.length;
          if (bytes > MAX_BYTES) throw fail("Social inventory exceeds byte limit");
          raw += decoder.decode(part.value, { stream: true });
        }
        payload = JSON.parse(raw + decoder.decode());
      } finally {
        await stream.cancel().catch(() => undefined);
        stream.releaseLock();
      }
    } catch (e) {
      if (e instanceof UpstreamError) throw e;
      throw fail("Stored social inventory read failed");
    }
    const result = pageSchema.safeParse(payload);
    if (!result.success) throw fail("Invalid stored social inventory page");
    const p = result.data;
    total ??= p.totalDocs;
    const remaining = total - rows.length;
    if (p.page !== page || p.totalDocs !== total || remaining < 0 ||
        p.docs.length !== Math.min(PAGE_SIZE, remaining) ||
        p.hasNextPage !== (page * PAGE_SIZE < total))
      throw fail("Stored social inventory changed during scan");
    for (const entry of p.docs) {
      const created = Date.parse(entry.createdAt);
      if (seen.has(entry.id) || created > previousCreated || Date.parse(entry.updatedAt) < created)
        throw fail("Stored social inventory identity or ordering changed");
      previousCreated = created;
      seen.add(entry.id);
      // Zod strips the unrelated text, media, diagnostics and extra fields.
      rows.push(entry);
    }
    if (!p.hasNextPage) {
      if (rows.length !== total) throw fail("Incomplete stored social inventory");
      return { rows, total, observedAt: new Date().toISOString(), consistency: "bounded_non_atomic",
        liveDeliveryVerified: false, publicationAuthorized: false };
    }
  }
  throw fail("Stored social inventory exceeds page limit");
}
