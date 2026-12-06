import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/rbac.ts";
import { auditEvent, editorialEpisode, editorialSeason, product, task } from "../src/db/schema.ts";
import { createEditorialSeason, materializeEditorialTasks } from "../src/editorial/repository.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let actor: { principal: Principal };
const productId = "editorial-repository-test";
const plan = {
  productId, seriesKey: "industry", season: 1, timeZone: "Africa/Douala", seriesTitle: "Industrial strategies",
  episodes: [
    { key: "intro", title: "Introduction", brief: "Sources FR/EN", prepareAt: "2026-12-06T11:00:00Z", reviewBy: "2026-12-08T11:00:00Z", publishAt: "2026-12-09T11:00:00Z" },
    { key: "second", title: "Second", brief: "Comparative analysis", prepareAt: "2026-12-10T11:00:00Z", reviewBy: "2026-12-15T11:00:00Z", publishAt: "2026-12-16T11:00:00Z" },
  ],
};
const scope = { productId, seriesKey: plan.seriesKey, season: 1 };
const at = (value: string) => () => new Date(value);
beforeAll(async () => {
  h = await createHarness();
  const token = await h.signIn("editorial-repository@example.com");
  const userId = await h.userIdOf(token);
  actor = { principal: { userId, email: "editorial-repository@example.com", name: "Operator", grants: [{ role: "operator", productId }] } };
  await h.grant(userId, "operator", productId);
  await h.db.insert(product).values({ id: productId, name: "Editorial test" });
});
afterAll(async () => { if (h) await h.close(); });
describe("editorial transactional repository", () => {
  it("creates the complete aggregate and replays normalized identical plans without writes", async () => {
    expect(await createEditorialSeason(h.db, actor, plan)).toEqual({ created: true, version: 1 });
    expect(await createEditorialSeason(h.db, actor, plan)).toEqual({ created: false, version: 1 });
    await expect(createEditorialSeason(h.db, actor, { ...plan, episodes: plan.episodes.map(e => ({ ...e, title: e.title + " changed" })) })).rejects.toMatchObject({ status: 409 });
    expect(await h.db.select().from(editorialEpisode).where(eq(editorialEpisode.productId, productId))).toHaveLength(2);
    expect(await h.db.select().from(auditEvent).where(eq(auditEvent.action, "editorial.season.create"))).toHaveLength(1);
  });
  it("materializes due episodes, links and audits once even on replay", async () => {
    expect((await materializeEditorialTasks(h.db, actor, scope, at("2026-12-06T10:59:59Z"))).createdTaskIds).toEqual([]);
    const first = await materializeEditorialTasks(h.db, actor, scope, at("2026-12-07T11:00:00Z"));
    expect(first.version).toBe(2);
    expect(first.createdTaskIds).toHaveLength(1);
    const [row] = await h.db.select().from(task).where(eq(task.id, first.createdTaskIds[0]!));
    expect(row).toMatchObject({ state: "qualifying", productId, title: "Introduction", assigneeId: null });
    expect(row!.dueAt!.toISOString()).toBe(new Date(plan.episodes[0]!.reviewBy).toISOString());
    const replay = await materializeEditorialTasks(h.db, actor, scope, at("2026-12-07T11:00:00Z"));
    expect(replay).toMatchObject({ version: 2, createdTaskIds: [], linkedTaskIds: first.createdTaskIds });
    expect(await createEditorialSeason(h.db, actor, plan)).toEqual({ created: false, version: 2 });
    expect(await h.db.select().from(auditEvent).where(eq(auditEvent.action, "task.create"))).toHaveLength(1);
  });
  it("rejects foreign scopes and expired unlinked episodes without generating work", async () => {
    const foreign = { principal: { ...actor.principal, grants: [{ role: "operator" as const, productId: "other" }] } };
    await expect(materializeEditorialTasks(h.db, foreign, scope)).rejects.toMatchObject({ status: 403 });
    const late = await materializeEditorialTasks(h.db, actor, scope, at("2026-12-16T11:00:00Z"));
    expect(late).toMatchObject({ version: 2, createdTaskIds: [], expiredEpisodeKeys: ["second"] });
  });
  it("rolls back task, link and version when the audit insert fails", async () => {
    const secondScope = { ...scope, season: 2 };
    await createEditorialSeason(h.db, actor, { ...plan, season: 2 });
    // Deliberate failure injection only in the isolated PGlite test database.
    await h.db.execute(sql.raw("CREATE FUNCTION editorial_test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'editorial.season.materialize' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END; $$"));
    await h.db.execute(sql.raw("CREATE TRIGGER editorial_test_fail_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION editorial_test_fail_audit()"));
    try {
      await expect(materializeEditorialTasks(h.db, actor, secondScope, at("2026-12-07T11:00:00Z"))).rejects.toThrow();
      const [row] = await h.db.select().from(editorialSeason).where(and(eq(editorialSeason.productId, productId), eq(editorialSeason.season, 2)));
      expect(row!.version).toBe(1);
      const episodes = await h.db.select().from(editorialEpisode).where(and(eq(editorialEpisode.productId, productId), eq(editorialEpisode.season, 2)));
      expect(episodes.every(e => e.taskId === null)).toBe(true);
      expect(await h.db.select().from(task).where(eq(task.productId, productId))).toHaveLength(1);
    } finally {
      await h.db.execute(sql.raw("DROP TRIGGER editorial_test_fail_audit ON audit_event"));
      await h.db.execute(sql.raw("DROP FUNCTION editorial_test_fail_audit()"));
    }
    expect((await materializeEditorialTasks(h.db, actor, secondScope, at("2026-12-07T11:00:00Z"))).createdTaskIds).toHaveLength(1);
  });
});
