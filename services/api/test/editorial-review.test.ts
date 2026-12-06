import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { editorialEpisode, importItem, product } from "../src/db/schema.ts";
import type { CmsRevisionManifest } from "../src/integrations/types.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let op: string, reviewer: string;
const secret = "fixture-secret-fixture-secret-fixture-secret";
let digest = "a".repeat(64);
const manifest = (): CmsRevisionManifest => ({ postId: 42, algorithm: "insight-post-document-v1-sha256", documentHash: digest,
  localeHashes: { fr: "b".repeat(64), en: "c".repeat(64) }, status: "draft", reviewUrl: "https://insight.example/admin/collections/posts/42" });
const path = "/editorial-series/insight/industry/1";
const ep = path + "/episodes/intro";
const post = (url: string, body: unknown, token = op) => h.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, token);
beforeAll(async () => {
  h = await createHarness({ env: { INTEGRATION_CMS_MODE: "live", INSIGHT_SERIES_PERMIT_SECRET: secret },
    integrations: { cms: { name: "insight-cms", listArticles: async () => [], getRevisionManifest: async () => manifest() } } });
  op = await h.signIn("series-publisher@example.com");
  reviewer = await h.signIn("series-reviewer@example.com");
  await h.grant(await h.userIdOf(op), "operator", "insight");
  await h.grant(await h.userIdOf(reviewer), "reviewer", "insight");
  await h.db.insert(product).values({ id: "insight", name: "Insight" });
});
afterAll(async () => { if (h) await h.close(); });
describe("editorial review and publication handoff", () => {
  it("binds the fingerprint to the existing four-eyes approval and refuses an edited CMS draft", async () => {
    const now = Date.now();
    const iso = (offset: number) => new Date(now + offset).toISOString();
    expect((await post(path, { seriesTitle: "Industrial strategies", timeZone: "Africa/Douala", episodes: [
      { key: "intro", title: "Introduction", brief: "Bilingual review", prepareAt: iso(-3600000), reviewBy: iso(3600000), publishAt: iso(86400000) }
    ] })).status).toBe(201);
    const materialized = await post(path + "/materialize", {});
    const { createdTaskIds } = await materialized.json() as { createdTaskIds: string[] };
    const taskId = createdTaskIds[0]!;
    await h.db.insert(importItem).values(["fr","en"].map(locale => ({ origin: "cms" as const, externalRef: "42:" + locale, title: locale,
      observedAt: new Date(), payload: { locale, status: "draft", updatedAt: new Date().toISOString() } })));
    expect((await post(ep + "/cms-link", { version: 2, cmsArticleId: "42", reason: "Bilingual" })).status).toBe(200);
    // Move the fixture target to due after materialization, avoiding sleeps.
    await h.db.update(editorialEpisode).set({ reviewBy: new Date(now - 2000), publishAt: new Date(now - 1000) }).where(eq(editorialEpisode.taskId, taskId));
    expect((await post(ep + "/review", {}, reviewer)).status).toBe(403);
    const prepared = await post(ep + "/review", {});
    expect(prepared.status, await prepared.clone().text()).toBe(200);
    expect(await prepared.json()).toMatchObject({ changed: true, documentHash: digest });
    expect(await (await post(ep + "/review", {})).json()).toMatchObject({ changed: false });
    expect((await post(ep + "/publication-permit", {})).status).toBe(403);
    for (const to of ["preparing","reviewing","visuals","awaiting_approval"])
      expect((await post(`/tasks/${taskId}/transitions`, { to })).status).toBe(200);
    expect((await post(`/tasks/${taskId}/approvals`, { decision: "approved" }, reviewer)).status).toBe(201);
    const issued = await post(ep + "/publication-permit", {});
    expect(issued.status, await issued.clone().text()).toBe(200);
    const result = await issued.json() as { permit: string; documentHash: string; taskId: string };
    expect(result).toMatchObject({ documentHash: digest, taskId });
    const [encoded, signature] = result.permit.split(".");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("studio-series-v1." + encoded)));
    expect(signature).toBe(Array.from(expected, b => b.toString(16).padStart(2, "0")).join(""));
    digest = "d".repeat(64);
    expect((await post(ep + "/publication-permit", {})).status).toBe(409);
    expect(await (await post(ep + "/review", {})).json()).toMatchObject({ changed: true, documentHash: digest });
    expect((await post(ep + "/publication-permit", {})).status).toBe(403);
  });
});
