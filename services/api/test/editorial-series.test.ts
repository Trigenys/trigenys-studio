import { describe, expect, it } from "vitest";
import { createSeriesPlan, planProduction, type SeriesInput } from "../src/editorial/series.ts";
const input: SeriesInput = {
  productId: "insight", seriesKey: "industrial-strategies", season: 1, timeZone: "Africa/Douala",
  episodes: [
    { key: "intro", title: "Introduction", brief: "FR et EN, sources vérifiées",
      prepareAt: "2026-12-06T12:00:00+01:00", reviewBy: "2026-12-08T12:00:00+01:00", publishAt: "2026-12-09T12:00:00+01:00" },
    { key: "indonesia", title: "Indonésie", brief: "Nickel, coûts et bénéfices",
      prepareAt: "2026-12-10T12:00:00+01:00", reviewBy: "2026-12-15T12:00:00+01:00", publishAt: "2026-12-16T12:00:00+01:00" },
  ],
};
describe("editorial series", () => {
  it("normalizes explicit instants and keeps production and publication distinct", () => {
    const p = createSeriesPlan(input);
    expect(p.episodes[0]).toMatchObject({ position: 1, publishAt: "2026-12-09T11:00:00.000Z" });
    expect(planProduction(p, "2026-12-06T10:59:59Z", [])).toEqual([]);
    const due = planProduction(p, "2026-12-06T11:00:00Z", []);
    expect(due).toEqual([{ idempotencyKey: "series:insight:industrial-strategies:1:intro", productId: "insight", type: "article",
      title: "Introduction", brief: "FR et EN, sources vérifiées", dueAt: "2026-12-08T11:00:00.000Z",
      targetPublishAt: "2026-12-09T11:00:00.000Z" }]);
    expect(planProduction(p, "2026-12-06T11:00:00Z", [])).toEqual(due);
  });
  it("skips linked and expired episodes, never silently schedules a late publication", () => {
    const p = createSeriesPlan(input);
    expect(planProduction(p, "2026-12-07T11:00:00Z", [{ productionKey: p.episodes[0]!.productionKey, productId: "insight", taskId: "task-1" }])).toEqual([]);
    expect(planProduction(p, "2026-12-09T11:00:00Z", [])).toEqual([]);
    expect(planProduction(p, "2026-12-10T11:00:00Z", []).map(x => x.title)).toEqual(["Indonésie"]);
  });
  it("preserves logical identity on rescheduling or renaming", () => {
    const p = createSeriesPlan(input);
    const changed = createSeriesPlan({ ...input, episodes: input.episodes.map(e => ({ ...e, title: e.title + " V2" })) });
    expect(changed.episodes.map(e => e.productionKey)).toEqual(p.episodes.map(e => e.productionKey));
  });
  it("rejects duplicate keys, reversed windows, invalid dates and missing offsets", () => {
    const first = input.episodes[0]!;
    for (const episodes of [
      [first, first], [...input.episodes].reverse(),
      [{ ...first, reviewBy: first.publishAt }],
      [{ ...first, prepareAt: "2026-02-30T12:00:00Z" }],
      [{ ...first, prepareAt: "2026-12-06T12:00:00" }],
    ]) expect(() => createSeriesPlan({ ...input, episodes })).toThrow(RangeError);
    expect(() => createSeriesPlan({ ...input, timeZone: "Not/AZone" })).toThrow(RangeError);
  });
  it("fails closed on ambiguous or cross-product task links", () => {
    const p = createSeriesPlan(input);
    const link = { productionKey: p.episodes[0]!.productionKey, productId: "insight", taskId: "task-1" };
    for (const links of [[link, link], [{ ...link, productId: "atelier" }], [{ ...link, productionKey: "unknown" }],
      [link, { ...link, productionKey: p.episodes[1]!.productionKey }]]) {
      expect(() => planProduction(p, "2026-12-06T11:00:00Z", links)).toThrow(RangeError);
    }
  });
});
