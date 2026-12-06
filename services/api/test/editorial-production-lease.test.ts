import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/rbac.ts";
import { editorialProductionLease, product, task } from "../src/db/schema.ts";
import { claimEditorialProduction, createEditorialSeason, materializeEditorialTasks, renewEditorialProduction, releaseEditorialProduction } from "../src/editorial/repository.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let actor: { principal: Principal };
let other: { principal: Principal };
const productId = "insight";
const scope = { productId, seriesKey: "lease-test", season: 1 };
const at = (value: string) => () => new Date(value);
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const c = "33333333-3333-4333-8333-333333333333";
const start = "2026-12-07T10:00:00Z";
const plan = { ...scope, seriesTitle: "Lease test", timeZone: "Africa/Douala", episodes: [
  { key: "intro", title: "Intro", brief: "Bilingual research", prepareAt: "2026-12-06T10:00:00Z", reviewBy: "2026-12-08T10:00:00Z", publishAt: "2026-12-09T10:00:00Z" },
] };
beforeAll(async () => {
  h = await createHarness();
  const principal = async (email: string): Promise<Principal> => {
    const id = await h.userIdOf(await h.signIn(email));
    await h.grant(id, "operator", productId);
    return { userId: id, email, name: email, grants: [{ role: "operator", productId }] };
  };
  actor = { principal: await principal("lease-a@example.com") };
  other = { principal: await principal("lease-b@example.com") };
  await h.db.insert(product).values({ id: productId, name: "Insight" });
});
afterAll(async () => { if (h) await h.close(); });
describe("editorial production lease", () => {
  it("requires a materialized eligible task and product authorization", async () => {
    await createEditorialSeason(h.db, actor, plan);
    await expect(claimEditorialProduction(h.db, actor, scope, "intro", { runId: a, minutes: 10 }, at(start))).rejects.toMatchObject({ status: 409 });
    const foreign = { principal: { ...actor.principal, grants: [{ role: "operator" as const, productId: "other" }] } };
    await expect(claimEditorialProduction(h.db, foreign, scope, "intro", { runId: a, minutes: 10 }, at(start))).rejects.toMatchObject({ status: 403 });
    await materializeEditorialTasks(h.db, actor, scope, at(start));
  });
  it("replays the active claim without extending it and refuses competitors", async () => {
    const first = await claimEditorialProduction(h.db, actor, scope, "intro", { runId: a, minutes: 10 }, at(start));
    expect(first).toMatchObject({ fence: 1, runId: a, productionKey: "series:insight:lease-test:1:intro", expiresAt: "2026-12-07T10:10:00.000Z" });
    expect(await claimEditorialProduction(h.db, actor, scope, "intro", { runId: a, minutes: 30 }, at("2026-12-07T10:02:00Z"))).toEqual(first);
    await expect(claimEditorialProduction(h.db, other, scope, "intro", { runId: b, minutes: 10 }, at(start))).rejects.toMatchObject({ status: 409 });
    await expect(renewEditorialProduction(h.db, other, scope, "intro", { runId: a, fence: 1, minutes: 10 }, at(start))).rejects.toMatchObject({ status: 409 });
  });
  it("renews, recovers at expiry, fences stale holders and rejects old run IDs", async () => {
    expect(await renewEditorialProduction(h.db, actor, scope, "intro", { runId: a, fence: 1, minutes: 10 }, at("2026-12-07T10:05:00Z"))).toMatchObject({ expiresAt: "2026-12-07T10:15:00.000Z" });
    const next = await claimEditorialProduction(h.db, other, scope, "intro", { runId: b, minutes: 10 }, at("2026-12-07T10:15:00Z"));
    expect(next.fence).toBe(2);
    await expect(releaseEditorialProduction(h.db, actor, scope, "intro", { runId: a, fence: 1 }, at("2026-12-07T10:16:00Z"))).rejects.toMatchObject({ status: 409 });
    await expect(claimEditorialProduction(h.db, actor, scope, "intro", { runId: a, minutes: 10 }, at("2026-12-07T10:26:00Z"))).rejects.toMatchObject({ status: 409 });
    expect(await releaseEditorialProduction(h.db, other, scope, "intro", { runId: b, fence: 2 }, at("2026-12-07T10:17:00Z"))).toEqual({ released: true });
    expect(await releaseEditorialProduction(h.db, other, scope, "intro", { runId: b, fence: 2 }, at("2026-12-07T10:18:00Z"))).toEqual({ released: false });
    expect(await h.db.select().from(editorialProductionLease)).toHaveLength(2);
    expect(await h.db.select().from(task).where(eq(task.productId, productId))).toHaveLength(1);
  });
  it("caps expiry at the publication target and prevents claims past it", async () => {
    const claim = await claimEditorialProduction(h.db, actor, scope, "intro", { runId: c, minutes: 30 }, at("2026-12-09T09:55:00Z"));
    expect(claim).toMatchObject({ fence: 3, expiresAt: "2026-12-09T10:00:00.000Z" });
    await expect(renewEditorialProduction(h.db, actor, scope, "intro", { runId: c, fence: 3, minutes: 30 }, at("2026-12-09T10:00:00Z"))).rejects.toMatchObject({ status: 409 });
  });
});
