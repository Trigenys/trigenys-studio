import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { delivery, importItem, product, task, taskSource } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let operator: string;
let reviewer: string;
const path = "/editorial-series/insight/industry/1";
const plan = {
  seriesTitle: "Industrial strategies", timeZone: "Africa/Douala",
  episodes: [{ key: "intro", title: "Introduction", brief: "Bilingual sources",
    prepareAt: new Date(Date.now() - 3_600_000).toISOString(),
    reviewBy: new Date(Date.now() + 3_600_000).toISOString(),
    publishAt: new Date(Date.now() + 86_400_000).toISOString() }],
};
const post = (url: string, body: unknown, token?: string) => h.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, token);
let seq = 0;
async function call(name: string, args: unknown, token: string) {
  const res = await h.request("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: "tools/call", params: { name, arguments: args } }) }, token);
  expect(res.status).toBe(200);
  return (await res.json() as { result: { isError?: boolean; content: { text: string }[] } }).result;
}
beforeAll(async () => {
  h = await createHarness();
  operator = await h.signIn("editorial-api-operator@example.com");
  reviewer = await h.signIn("editorial-api-reviewer@example.com");
  await h.grant(await h.userIdOf(operator), "operator", "insight");
  await h.grant(await h.userIdOf(reviewer), "reviewer", "insight");
  await h.db.insert(product).values([{ id: "insight", name: "Insight" }, { id: "atelier", name: "Atelier" }]);
});
afterAll(async () => { if (h) await h.close(); });
describe("editorial series REST and MCP", () => {
  it("requires session, scopes product reads and writes, rejects invalid windows", async () => {
    expect((await post(path, plan)).status).toBe(401);
    expect((await post(path, plan, reviewer)).status).toBe(403);
    expect((await h.request("/editorial-series/atelier", {}, operator)).status).toBe(403);
    expect((await post(path.replace("insight", "atelier"), plan, operator)).status).toBe(403);
    expect((await post(path, { ...plan, episodes: [{ ...plan.episodes[0], publishAt: plan.episodes[0]!.prepareAt }] }, operator)).status).toBe(400);
    expect((await post(path, plan, operator)).status).toBe(201);
    expect((await post(path, plan, operator)).status).toBe(200);
    expect((await post(path, { ...plan, seriesTitle: "Conflict" }, operator)).status).toBe(409);
  });
  it("lists and reads bounded product-scoped season metadata", async () => {
    const res = await h.request("/editorial-series/insight?limit=1&offset=0", {}, reviewer);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject([{ seriesKey: "industry", season: 1, version: 1 }]);
    const detail = await h.request(path, {}, reviewer);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ version: 1, episodes: [{ key: "intro", taskId: null, taskArchived: false }] });
    expect((await h.request(path.replace("/1", "/2"), {}, operator)).status).toBe(404);
  });
  it("replays REST through MCP without granting publication or creating duplicates", async () => {
    const args = { productId: "insight", seriesKey: "industry", season: 1 };
    const denied = await call("materialize_editorial_tasks", args, reviewer);
    expect(denied.isError).toBe(true);
    expect(JSON.parse(denied.content[0]!.text).status).toBe(403);
    const created = await call("materialize_editorial_tasks", args, operator);
    expect(created.isError).toBeUndefined();
    const result = JSON.parse(created.content[0]!.text);
    expect(result.createdTaskIds).toHaveLength(1);
    expect((await post(path + "/materialize", {}, operator)).status).toBe(200);
    const detail = await call("get_editorial_season", args, operator);
    expect(JSON.parse(detail.content[0]!.text)).toMatchObject({ version: 2, episodes: [{ taskId: result.createdTaskIds[0] }] });
    expect(await h.db.select().from(task).where(eq(task.productId, "insight"))).toHaveLength(1);
    expect(await h.db.select().from(delivery)).toHaveLength(0);
  });
});

describe("editorial episode rescheduling", () => {
  it("uses a versioned command, preserves identity, and refuses edits after production linkage", async () => {
    const secondPath = "/editorial-series/insight/industry/2";
    const original = { ...plan, episodes: [{ ...plan.episodes[0]!, key: "future" }] };
    expect((await post(secondPath, original, operator)).status).toBe(201);
    const endpoint = secondPath + "/episodes/future";
    const patch = (body: unknown, token = operator) => h.request(endpoint, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, token);
    const updated = { version: 1, reason: "Editorial review", prepareAt: new Date(Date.now() - 3_600_000).toISOString(),
      reviewBy: new Date(Date.now() + 7_200_000).toISOString(), publishAt: new Date(Date.now() + 172_800_000).toISOString() };
    expect((await patch(updated, reviewer)).status).toBe(403);
    expect((await patch({ ...updated, reviewBy: updated.publishAt })).status).toBe(400);
    expect((await patch(updated)).status).toBe(200);
    expect((await patch(updated)).status).toBe(409);
    const noop = await patch({ ...updated, version: 2 });
    expect(await noop.json()).toEqual({ changed: false, version: 2 });
    const detail = await h.request(secondPath, {}, operator);
    expect(await detail.json()).toMatchObject({ version: 2, episodes: [{ key: "future", publishAt: updated.publishAt }] });
    const materialized = await post(secondPath + "/materialize", {}, operator);
    expect(await materialized.json()).toMatchObject({ version: 3 });
    const blocked = await call("reschedule_editorial_episode", { productId: "insight", seriesKey: "industry", season: 2, episodeKey: "future", ...updated, version: 3 }, operator);
    expect(blocked.isError).toBe(true);
    expect(JSON.parse(blocked.content[0]!.text).status).toBe(409);
  });
  it("rejects a date collision and an expired new target without changing the season", async () => {
    const thirdPath = "/editorial-series/insight/industry/3";
    const second = { ...plan.episodes[0]!, key: "next", publishAt: new Date(Date.now() + 259_200_000).toISOString() };
    expect((await post(thirdPath, { ...plan, episodes: [plan.episodes[0], second] }, operator)).status).toBe(201);
    const args = { productId: "insight", seriesKey: "industry", season: 3, episodeKey: "intro", version: 1, reason: "Replan", prepareAt: second.prepareAt, reviewBy: second.reviewBy, publishAt: second.publishAt };
    const collision = await call("reschedule_editorial_episode", args, operator);
    expect(JSON.parse(collision.content[0]!.text).status).toBe(400);
    const expired = await call("reschedule_editorial_episode", { ...args, prepareAt: "2020-01-01T10:00:00Z", reviewBy: "2020-01-01T11:00:00Z", publishAt: "2020-01-01T12:00:00Z" }, operator);
    expect(JSON.parse(expired.content[0]!.text).status).toBe(400);
    expect(await (await h.request(thirdPath, {}, operator)).json()).toMatchObject({ version: 1 });
  });
});

describe("editorial cancellation and CMS provenance", () => {
  it("cancels an unlinked episode, keeps its historical slot and never materializes it", async () => {
    const p = "/editorial-series/insight/industry/4";
    expect((await post(p, plan, operator)).status).toBe(201);
    const cmd = { version: 1, reason: "Editorial decision" };
    expect((await post(p + "/episodes/intro/cancel", cmd, reviewer)).status).toBe(403);
    expect(await (await post(p + "/episodes/intro/cancel", cmd, operator)).json()).toEqual({ changed: true, version: 2 });
    expect((await post(p + "/episodes/intro/cancel", cmd, operator)).status).toBe(409);
    expect(await (await post(p + "/materialize", {}, operator)).json()).toMatchObject({ version: 2, createdTaskIds: [] });
    expect(await (await h.request(p, {}, operator)).json()).toMatchObject({ episodes: [{ key: "intro", cancellationReason: cmd.reason, taskId: null }] });
  });
  it("requires both locales, atomically claims imports, and refuses duplicate ownership", async () => {
    const p = "/editorial-series/insight/industry/5";
    expect((await post(p, plan, operator)).status).toBe(201);
    const materialized = await (await post(p + "/materialize", {}, operator)).json() as { createdTaskIds: string[] };
    const taskId = materialized.createdTaskIds[0]!;
    const cmd = { version: 2, reason: "Verified editorial correspondence", cmsArticleId: "12345" };
    const endpoint = p + "/episodes/intro/cms-link";
    const observation = (locale: string) => ({ origin: "cms" as const, externalRef: "12345:" + locale, title: "Article " + locale, observedAt: new Date(), payload: { locale, status: "draft", updatedAt: new Date().toISOString() } });
    await h.db.insert(importItem).values(observation("fr"));
    expect((await post(endpoint, cmd, operator)).status).toBe(409);
    await h.db.insert(importItem).values(observation("en"));
    expect((await post(endpoint, cmd, reviewer)).status).toBe(403);
    const linked = await call("link_editorial_cms", { productId: "insight", seriesKey: "industry", season: 5, episodeKey: "intro", ...cmd }, operator);
    expect(linked.isError).toBeUndefined();
    expect(JSON.parse(linked.content[0]!.text)).toEqual({ changed: true, version: 3 });
    expect(await (await post(endpoint, { ...cmd, version: 3 }, operator)).json()).toEqual({ changed: false, version: 3 });
    expect(await h.db.select().from(taskSource).where(eq(taskSource.taskId, taskId))).toHaveLength(2);
    expect((await h.db.select().from(importItem)).filter(i => i.externalRef.startsWith("12345:")).every(i => i.taskId === taskId && i.status === "linked")).toBe(true);
    expect((await post(p + "/episodes/intro/cancel", { version: 3, reason: "Cancel" }, operator)).status).toBe(409);
    const other = "/editorial-series/insight/industry/6";
    expect((await post(other, plan, operator)).status).toBe(201);
    expect((await post(other + "/materialize", {}, operator)).status).toBe(200);
    expect((await post(other + "/episodes/intro/cms-link", cmd, operator)).status).toBe(409);
    expect(await h.db.select().from(delivery)).toHaveLength(0);
  });
});

describe("editorial reconciliation read model", () => {
  it("is product-scoped, uses stable keys, and performs no publication", async () => {
    const p = "/editorial-series/insight/industry/5/reconciliation";
    expect((await h.request(p)).status).toBe(401);
    expect((await h.request(p.replace("insight", "atelier"), {}, operator)).status).toBe(403);
    const res = await h.request(p, {}, reviewer);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ inventoryState: "unavailable", episodes: [{ productionKey: "series:insight:industry:5:intro", cmsState: "unknown", cmsRef: "insight:12345" }] });
    const mcp = await call("observe_editorial_season", { productId: "insight", seriesKey: "industry", season: 5 }, operator);
    expect(mcp.isError).toBeUndefined();
    expect(JSON.parse(mcp.content[0]!.text)).toMatchObject({ inventoryState: "unavailable" });
    expect(await h.db.select().from(delivery)).toHaveLength(0);
  });
});

describe("editorial production protocol", () => {
  it("uses the same reservation through REST and MCP and requires the current fence and bilingual observations for completion", async () => {
    const p = "/editorial-series/insight/industry/7";
    const ep = p + "/episodes/intro";
    const lease = ep + "/production";
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    const args = { productId: "insight", seriesKey: "industry", season: 7, episodeKey: "intro" };
    expect((await post(p, plan, operator)).status).toBe(201);
    expect((await post(p + "/materialize", {}, operator)).status).toBe(200);
    expect((await post(lease + "/claim", { runId: a, minutes: 10 }, reviewer)).status).toBe(403);
    const first = await call("claim_editorial_production", { ...args, runId: a, minutes: 10 }, operator);
    expect(first.isError).toBeUndefined();
    expect(JSON.parse(first.content[0]!.text)).toMatchObject({ fence: 1, productionKey: "series:insight:industry:7:intro" });
    expect((await post(lease + "/claim", { runId: b, minutes: 10 }, operator)).status).toBe(409);
    expect((await post(lease + "/renew", { runId: a, fence: 1, minutes: 20 }, operator)).status).toBe(200);
    expect((await post(lease + "/release", { runId: a, fence: 1 }, operator)).status).toBe(200);
    expect(await (await post(lease + "/claim", { runId: b, minutes: 10 }, operator)).json()).toMatchObject({ fence: 2 });
    const cmd = { version: 2, reason: "Bilingual draft correspondence", cmsArticleId: "12346" };
    expect((await post(ep + "/cms-link", cmd, operator)).status).toBe(409);
    expect((await post(lease + "/complete", { ...cmd, runId: a, fence: 1 }, operator)).status).toBe(409);
    expect((await post(lease + "/complete", { ...cmd, runId: b, fence: 2 }, operator)).status).toBe(409);
    await h.db.insert(importItem).values(["fr", "en"].map(locale => ({
      origin: "cms" as const, externalRef: "12346:" + locale, title: "Article " + locale, observedAt: new Date(),
      payload: { locale, status: "draft", updatedAt: new Date().toISOString() },
    })));
    const done = await call("complete_editorial_production", { ...args, ...cmd, runId: b, fence: 2 }, operator);
    expect(done.isError).toBeUndefined();
    expect(JSON.parse(done.content[0]!.text)).toEqual({ changed: true, version: 3 });
    expect(await (await h.request(p, {}, operator)).json()).toMatchObject({ version: 3, episodes: [{ cmsRef: "insight:12346" }] });
    expect((await post(lease + "/renew", { runId: b, fence: 2, minutes: 10 }, operator)).status).toBe(409);
    expect((await post(lease + "/complete", { ...cmd, version: 3, runId: b, fence: 2 }, operator)).status).toBe(409);
    expect(await h.db.select().from(delivery)).toHaveLength(0);
  });
});
