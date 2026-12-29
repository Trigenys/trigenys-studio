import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteOldRuns, recordRun, RUN_RETENTION_DAYS, runError } from "../src/automations/runs.ts";
import { automationRun, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let editor: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  editor = await h.signIn("ed@example.com", "Edna");
  await h.db.insert(product).values({ id: "alpha", name: "Alpha" });
  await h.grant(await h.userIdOf(editor), "operator", "alpha");
});

afterEach(async () => {
  await h.db.delete(automationRun);
});
afterAll(() => h.close());

describe("recordRun", () => {
  it("records a success and returns the result", async () => {
    expect(await recordRun(() => h.db, "metrics.refresh", async () => 3)).toBe(3);
    expect(await h.db.select().from(automationRun)).toMatchObject([{ key: "metrics.refresh", outcome: "success", error: null }]);
  });

  it("records a failure and rethrows it unchanged", async () => {
    const failure = new Error("boom");
    await expect(recordRun(() => h.db, "directory.sync", () => Promise.reject(failure))).rejects.toBe(failure);
    expect(await h.db.select().from(automationRun)).toMatchObject([{ outcome: "failure", error: "boom" }]);
  });

  it("writes nothing for a skipped run", async () => {
    expect(await recordRun(() => h.db, "directory.sync", async () => null)).toBeNull();
    expect(await h.db.select().from(automationRun)).toEqual([]);
  });

  it("never fails the job when recording fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = () => {
      throw new Error("no database");
    };
    expect(await recordRun(broken, "metrics.refresh", async () => "done")).toBe("done");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("keeps neither parameters nor credentials in the error", () => {
    expect(runError(new Error("connect postgres://user:secret@db/x failed\nparams: private"))).toBe("connect postgres://***@db/x failed");
  });
});

describe("GET /automations/runs", () => {
  const seed = () => {
    const at = (days: number) => new Date(Date.now() - days * DAY);
    const run = (key: string, days: number, outcome: "success" | "failure") => ({ key, startedAt: at(days), finishedAt: new Date(at(days).getTime() + 1500), outcome, error: outcome === "failure" ? "boom" : null });
    return h.db.insert(automationRun).values([run("metrics.refresh", 2, "success"), run("directory.sync", 1, "failure"), run("metrics.refresh", RUN_RETENTION_DAYS + 1, "success")]);
  };

  it("is reserved to global admins", async () => {
    expect((await h.request("/automations/runs")).status).toBe(401);
    expect((await h.request("/automations/runs", {}, editor)).status).toBe(403);
  });

  it("lists newest first, filters and pages", async () => {
    await seed();
    const list = async (query = "") => json(await h.request(`/automations/runs${query}`, {}, admin));
    const runs = await list();
    expect(runs.map((r: { key: string }) => r.key)).toEqual(["directory.sync", "metrics.refresh", "metrics.refresh"]);
    expect(runs[0]).toMatchObject({ outcome: "failure", error: "boom", durationMs: 1500 });
    expect(await list("?key=metrics.refresh")).toHaveLength(2);
    expect(await list("?outcome=failure")).toHaveLength(1);
    expect(await list(`?before=${encodeURIComponent(runs[1].startedAt)}`)).toHaveLength(1);
  });

  it("does not skip runs sharing a timestamp at a page boundary", async () => {
    const at = (micro: string) => sql`${`2026-12-01T10:00:00.123${micro}Z`}::timestamptz`;
    const row = (micro: string) => ({ key: "metrics.refresh", startedAt: at(micro), finishedAt: at(micro), outcome: "success" as const });
    await h.db.insert(automationRun).values([row("100"), row("200"), row("900")]);
    const seen: string[] = [];
    let cursor = "";
    for (let page = 0; page < 4; page++) {
      const [run] = await json(await h.request(`/automations/runs?limit=1${cursor}`, {}, admin));
      if (!run) break;
      seen.push(run.id);
      cursor = `&before=${encodeURIComponent(run.startedAt)}&beforeId=${run.id}`;
    }
    expect(new Set(seen).size).toBe(3);
  });

  it("prunes past the retention window only", async () => {
    await seed();
    await deleteOldRuns(h.db);
    expect(await h.db.select().from(automationRun)).toHaveLength(2);
  });
});
