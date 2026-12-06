import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { editorialSeries, editorialSeason, editorialEpisode, product, task } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
const scope = { productId: "insight-series-test", seriesKey: "industrial-strategies", season: 1 };
const episode = {
  ...scope, episodeKey: "intro", position: 1, title: "Introduction", brief: "Sources FR/EN",
  prepareAt: new Date("2026-12-06T11:00:00Z"), reviewBy: new Date("2026-12-08T11:00:00Z"),
  publishAt: new Date("2026-12-09T11:00:00Z"),
};
beforeAll(async () => {
  h = await createHarness();
  await h.db.insert(product).values([{ id: scope.productId, name: "Insight" }, { id: "other-series-test", name: "Other" }]);
  await h.db.insert(editorialSeries).values({ productId: scope.productId, seriesKey: scope.seriesKey, title: "Industrial strategies" });
  await h.db.insert(editorialSeason).values({ ...scope, timeZone: "Africa/Douala" });
  await h.db.insert(editorialEpisode).values([episode, { ...episode, episodeKey: "second", position: 2, publishAt: new Date("2026-12-16T11:00:00Z") }]);
});
afterAll(async () => { if (h) await h.close(); });
describe("editorial series persistence", () => {
  it("enforces season ownership, stable keys, positions and publication slots", async () => {
    await expect(h.db.insert(editorialSeason).values({ ...scope, season: 2, seriesKey: "unknown", timeZone: "Africa/Douala" })).rejects.toThrow();
    await expect(h.db.insert(editorialEpisode).values(episode)).rejects.toThrow();
    await expect(h.db.insert(editorialEpisode).values({ ...episode, episodeKey: "other" })).rejects.toThrow();
    await expect(h.db.insert(editorialEpisode).values({ ...episode, episodeKey: "other", position: 2 })).rejects.toThrow();
  });
  it("checks temporal windows and refuses invalid or unbounded values", async () => {
    const next = { ...episode, episodeKey: "third", position: 3, publishAt: new Date("2026-12-23T11:00:00Z") };
    await expect(h.db.insert(editorialEpisode).values({ ...next, reviewBy: next.publishAt })).rejects.toThrow();
    await expect(h.db.insert(editorialEpisode).values({ ...next, position: 101 })).rejects.toThrow();
    await expect(h.db.insert(editorialEpisode).values({ ...next, brief: " " })).rejects.toThrow();
    await h.db.insert(editorialEpisode).values(next);
  });
  it("refuses cross-product links and duplicate task or CMS ownership", async () => {
    const [own] = await h.db.insert(task).values({ productId: scope.productId, type: "article", title: "Own" }).returning();
    const [other] = await h.db.insert(task).values({ productId: "other-series-test", type: "article", title: "Other" }).returning();
    await expect(h.db.update(editorialEpisode).set({ taskId: other!.id }).where(eq(editorialEpisode.episodeKey, "intro"))).rejects.toThrow();
    await h.db.update(editorialEpisode).set({ taskId: own!.id, cmsRef: "insight:123" }).where(eq(editorialEpisode.episodeKey, "intro"));
    await expect(h.db.update(editorialEpisode).set({ taskId: own!.id }).where(eq(editorialEpisode.episodeKey, "second"))).rejects.toThrow();
    await expect(h.db.update(editorialEpisode).set({ cmsRef: "insight:123" }).where(eq(editorialEpisode.episodeKey, "second"))).rejects.toThrow();
    await expect(h.db.delete(task).where(eq(task.id, own!.id))).rejects.toThrow();
  });
});
