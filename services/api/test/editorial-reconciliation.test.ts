import { describe, expect, it } from "vitest";
import { assessEpisode } from "../src/editorial/reconciliation.ts";
import type { CmsArticle } from "../src/integrations/types.ts";

const scope = { productId: "insight", seriesKey: "industry", season: 1 };
const now = new Date("2026-12-06T12:00:00Z");
const episode = {
  episodeKey: "intro", title: "Introduction", prepareAt: new Date("2026-12-06T11:00:00Z"),
  reviewBy: new Date("2026-12-08T11:00:00Z"), publishAt: new Date("2026-12-09T11:00:00Z"),
  taskId: null, cmsRef: null, cancelledAt: null, taskState: null, archivedAt: null,
};
const article = (locale: "fr" | "en", status: CmsArticle["status"] = "published", isPublic?: boolean): CmsArticle => ({
  externalRef: "123:" + locale, locale, title: "Article", excerpt: "", status, isPublic,
  url: null, publishedAt: null, updatedAt: now.toISOString(),
});
const linked = { ...episode, cmsRef: "insight:123", taskId: "test-task", taskState: "preparing" };

describe("editorial observation projection", () => {
  it("uses a stable production key, detects due work and never treats expiry as publication", () => {
    const rows = { fr: null, en: null };
    expect(assessEpisode(scope, episode, now, rows)).toMatchObject({ productionKey: "series:insight:industry:1:intro", stage: "due", cmsState: "unlinked" });
    expect(assessEpisode(scope, episode, episode.publishAt, rows).stage).toBe("expired");
    expect(assessEpisode(scope, { ...episode, cancelledAt: now }, now, rows).stage).toBe("cancelled");
  });
  it("distinguishes a live older version from a latest published draft", () => {
    expect(assessEpisode(scope, linked, now, { fr: [article("fr", "draft", true)], en: [article("en", "published", true)] }).cmsState).toBe("public_with_revision_or_partial");
    expect(assessEpisode(scope, linked, now, { fr: [article("fr", "published", true)], en: [article("en", "published", true)] }).cmsState).toBe("public_latest");
    expect(assessEpisode(scope, linked, now, { fr: [article("fr", "draft", false)], en: [article("en", "draft", false)] }).cmsState).toBe("not_public");
  });
  it("never infers visibility from absent, duplicated or incomplete observations", () => {
    for (const fr of [null, [], [article("fr")], [article("fr", "published", true), article("fr", "draft", false)]]) {
      expect(assessEpisode(scope, linked, now, { fr, en: [article("en", "published", true)] }).cmsState).toBe("unknown");
    }
    expect(assessEpisode(scope, { ...linked, archivedAt: now }, now, { fr: [], en: [] }).stage).toBe("archived_task");
  });
});
