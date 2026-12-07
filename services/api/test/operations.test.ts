import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aiInteraction, alert, contractObjective, product, task, taskTransition } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let editor: string;
let editorId: string;
let outsider: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  editor = await h.signIn("ed@example.com", "Edna");
  editorId = await h.userIdOf(editor);
  outsider = await h.signIn("out@example.com", "Otto");
  await h.db.insert(product).values([
    { id: "alpha", name: "Alpha Insight" },
    { id: "beta", name: "Beta Radar" },
  ]);
  await h.grant(editorId, "operator", "alpha");

  const now = Date.now();
  const [late, published, other] = await h.db
    .insert(task)
    .values([
      { productId: "alpha", type: "post", title: "Late post", state: "preparing", dueAt: new Date(now - DAY) },
      { productId: "alpha", type: "post", title: "Done post", state: "published" },
      { productId: "beta", type: "post", title: "Beta post", state: "preparing" },
    ])
    .returning();
  await h.db.insert(taskTransition).values([
    { taskId: published!.id, fromState: "scheduled", toState: "published", createdAt: new Date(now - 2 * DAY) },
    { taskId: late!.id, fromState: "qualifying", toState: "preparing", createdAt: new Date(now - DAY) },
  ]);
  await h.db.insert(alert).values({ kind: "task_blocked", priority: "p1", dedupKey: "b1", productId: "beta", taskId: other!.id, title: "Beta blocked" });
  await h.db.insert(contractObjective).values({ productId: "alpha", metric: "tasks_completed", target: 4 });

  const ai = (taskId: string, status: "proposed" | "accepted" | "dismissed", model: string, tokens: number, ageDays = 0) => ({
    taskId,
    action: "propose" as const,
    channel: "linkedin",
    model,
    actorId: editorId,
    inputHash: `h-${Math.random()}`,
    output: "draft",
    tokensIn: tokens,
    tokensOut: tokens / 2,
    status,
    createdAt: new Date(now - ageDays * DAY),
  });
  await h.db.insert(aiInteraction).values([
    ai(late!.id, "accepted", "claude-sonnet", 100),
    ai(late!.id, "dismissed", "claude-sonnet", 200),
    ai(late!.id, "proposed", "claude-haiku", 40),
    ai(other!.id, "accepted", "claude-sonnet", 1000),
    ai(late!.id, "accepted", "claude-sonnet", 10, 60),
  ]);
});

afterAll(() => h.close());

describe("GET /portfolio", () => {
  it("requires a product role", async () => {
    expect((await h.request("/portfolio")).status).toBe(401);
    expect((await h.request("/portfolio", {}, outsider)).status).toBe(403);
  });

  it("returns one health line per readable product", async () => {
    const operatorView = await json(await h.request("/portfolio", {}, editor));
    expect(operatorView).toHaveLength(1);
    expect(operatorView[0]).toMatchObject({
      id: "alpha",
      tasks: { open: 1, late: 1, awaitingApproval: 0, publishedLast30Days: 1 },
      alerts: { active: 0, p1: 0 },
      activeObjectives: 1,
      health: "watch",
    });
    expect(operatorView[0].lastActivityAt).not.toBeNull();

    const all = await json(await h.request("/portfolio", {}, admin));
    expect(all.map((p: { id: string; health: string }) => `${p.id}:${p.health}`)).toEqual(["alpha:watch", "beta:at_risk"]);
  });
});

describe("GET /ai/operations", () => {
  it("scopes usage to readable products and the window", async () => {
    const ops = await json(await h.request("/ai/operations", {}, editor));
    expect(ops.window.days).toBe(30);
    expect(ops.totals).toEqual({
      interactions: 3,
      byStatus: { proposed: 1, accepted: 1, dismissed: 1 },
      acceptanceRate: 0.5,
      tokensIn: 340,
      tokensOut: 170,
    });
    expect(ops.byModel[0]).toEqual({ model: "claude-sonnet", interactions: 2, tokensIn: 300, tokensOut: 150 });
    expect(ops.byAction).toEqual([{ action: "propose", interactions: 3, accepted: 1 }]);
    expect(ops.byDay.reduce((n: number, d: { interactions: number }) => n + d.interactions, 0)).toBe(3);
    expect(ops.recent[0]).toMatchObject({ taskTitle: "Late post", productId: "alpha", actor: { name: "Edna" } });
  });

  it("widens with the days parameter and the admin scope", async () => {
    const ops = await json(await h.request("/ai/operations?days=90", {}, admin));
    expect(ops.totals.interactions).toBe(5);
    expect((await h.request("/ai/operations?days=0", {}, admin)).status).toBe(400);
    expect((await h.request("/ai/operations", {}, outsider)).status).toBe(403);
  });
});

describe("GET /automations", () => {
  it("is reserved to global administrators", async () => {
    expect((await h.request("/automations", {}, editor)).status).toBe(403);
  });

  it("lists the scheduled jobs with their state and latest effect", async () => {
    const jobs = await json(await h.request("/automations", {}, admin));
    const byKey = Object.fromEntries(jobs.map((j: { key: string }) => [j.key, j]));
    expect(Object.keys(byKey)).toEqual([
      "publishing.dispatch",
      "alerts.reconcile",
      "metrics.refresh",
      "directory.sync",
      "roadmaps.refresh",
      "roadmaps.reconcile",
      "workflows.probe",
    ]);
    expect(byKey["publishing.dispatch"]).toMatchObject({ state: "active", mode: "mock", lastActivityAt: null });
    expect(byKey["alerts.reconcile"].lastActivityAt).not.toBeNull();
    expect(byKey["directory.sync"].state).toBe("disabled");
    expect(byKey["roadmaps.reconcile"].state).toBe("disabled");
  });
});
