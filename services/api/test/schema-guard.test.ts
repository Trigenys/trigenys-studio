import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide, productionUrl } from "../scripts/schema-guard.ts";
import { journalEntries, latestWhen, migrationState, missingMigrations } from "../src/db/migration-state.ts";

const entries = journalEntries({
  entries: [
    { tag: "0000_init", when: 100 },
    { tag: "0001_next", when: 200 },
    { tag: "0002_last", when: 300 },
  ],
});

describe("migration state", () => {
  it("reads the real journal", () => {
    const real = journalEntries(JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")));
    expect(real.length).toBeGreaterThan(0);
    expect(latestWhen(real)).toBe(real.at(-1)!.when);
  });

  it("rejects a malformed journal", () => {
    expect(() => journalEntries({ entries: [] })).toThrow();
    expect(() => journalEntries({ entries: [{ tag: "x", when: "1" }] })).toThrow();
  });

  it("classifies the database against the journal", () => {
    expect(migrationState({ count: 3, latestAppliedAt: 300 }, 300)).toBe("current");
    expect(migrationState({ count: 2, latestAppliedAt: 200 }, 300)).toBe("behind");
    expect(migrationState({ count: 0, latestAppliedAt: null }, 300)).toBe("unknown");
    expect(migrationState(null, 300)).toBe("unknown");
    expect(missingMigrations(entries, 100).map((e) => e.tag)).toEqual(["0001_next", "0002_last"]);
  });
});

describe("deploy schema guard", () => {
  it("passes when production has applied every bundled migration", () => {
    expect(decide(entries, { migrations: { latestAppliedAt: 300 } }).ok).toBe(true);
  });

  it("refuses the build when production is behind, naming the missing migrations", () => {
    const decision = decide(entries, { status: "not_ready", migrations: { latestAppliedAt: 200 } });
    expect(decision.ok).toBe(false);
    expect(decision.message).toContain("0002_last");
    expect(decision.message).not.toContain("0001_next");
  });

  it("only warns without evidence (older version, unreadable or unknown state)", () => {
    for (const readiness of [null, { status: "ready", database: "ok" }, { migrations: { latestAppliedAt: null } }]) {
      const decision = decide(entries, readiness);
      expect(decision.ok).toBe(true);
      expect(decision.message).toMatch(/^WARN/);
    }
  });

  it("targets the production origin declared in the Wrangler configuration", () => {
    expect(productionUrl(readFileSync("wrangler.production.jsonc", "utf8"))).toMatch(/^https:\/\/[^/]+$/);
    expect(() => productionUrl("{}")).toThrow();
  });
});
