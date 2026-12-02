import { describe, expect, it } from "vitest";
import { summarizeWeeks, weeksOfMonth } from "../src/reporting/weekly.ts";

describe("weekly reporting", () => {
  it("uses complete Monday–Sunday weeks in Douala even across months", () => {
    const weeks = weeksOfMonth("2026-12");
    expect(weeks[0]!.from.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(weeks[0]!.to.toISOString()).toBe("2026-12-06T23:00:00.000Z");
    expect(weeks.at(-1)!.to.toISOString()).toBe("2027-01-03T23:00:00.000Z");
  });
  it("counts distinct provider identifiers in the correct week and network", () => {
    const row = { externalId: "remote-1", channel: "linkedin", sentAt: new Date("2026-11-29T23:00:00Z") };
    const weeks = summarizeWeeks("2026-12", [
      row, row,
      { externalId: null, channel: "linkedin", sentAt: row.sentAt },
      { externalId: "remote-2", channel: "facebook", sentAt: new Date("2026-12-06T22:59:59Z") },
      { externalId: "remote-3", channel: "threads", sentAt: new Date("2026-12-06T23:00:00Z") },
      { externalId: "remote-4", channel: "instagram", sentAt: row.sentAt },
    ]);
    expect(weeks[0]!.sent).toEqual([{channel:"linkedin",count:1},{channel:"facebook",count:1},{channel:"threads",count:0}]);
    expect(weeks[1]!.sent).toEqual([{channel:"linkedin",count:0},{channel:"facebook",count:0},{channel:"threads",count:1}]);
  });
});
