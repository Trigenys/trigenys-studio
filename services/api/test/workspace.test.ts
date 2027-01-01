import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { alert, approval, comment, contentVersion, delivery, inboxRead, product, socialAccount, task, taskTransition, watchAction, watchReport } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let editor: string;
let editorId: string;
let reviewer: string;
let outsider: string;
const ids: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  editor = await h.signIn("ed@example.com", "Edna");
  editorId = await h.userIdOf(editor);
  reviewer = await h.signIn("rev@example.com", "Rita");
  outsider = await h.signIn("out@example.com", "Otto");
  await h.db.insert(product).values([
    { id: "alpha", name: "Alpha Insight" },
    { id: "beta", name: "Beta Radar" },
  ]);
  await h.grant(editorId, "operator", "alpha");
  await h.grant(await h.userIdOf(reviewer), "reviewer", "alpha");

  const now = Date.now();
  const [late, soon, waiting, done, other] = await h.db
    .insert(task)
    .values([
      { productId: "alpha", type: "post", title: "Late launch post", brief: "Announce the kiwi release", state: "preparing", dueAt: new Date(now - DAY), assigneeId: editorId },
      { productId: "alpha", type: "post", title: "Soon newsletter", state: "reviewing", dueAt: new Date(now + DAY), assigneeId: editorId },
      { productId: "alpha", type: "article", title: "Waiting article", state: "awaiting_approval", dueAt: new Date(now + 5 * DAY) },
      { productId: "alpha", type: "post", title: "Published post", state: "published", dueAt: new Date(now - 3 * DAY), assigneeId: editorId },
      { productId: "beta", type: "post", title: "Beta kiwi teaser", state: "preparing", dueAt: new Date(now - DAY) },
    ])
    .returning();
  Object.assign(ids, { late: late!.id, soon: soon!.id, waiting: waiting!.id, done: done!.id, other: other!.id });
  await h.db.insert(taskTransition).values([
    { taskId: late!.id, fromState: "qualifying", toState: "preparing", actorId: editorId, createdAt: new Date(now - 2 * DAY) },
    { taskId: other!.id, fromState: "qualifying", toState: "preparing", createdAt: new Date(now - DAY) },
  ]);
  await h.db.insert(alert).values([
    { kind: "task_blocked", priority: "p1", dedupKey: "a1", productId: "alpha", taskId: late!.id, title: "Late launch post is overdue" },
    { kind: "task_blocked", priority: "p2", dedupKey: "b1", productId: "beta", taskId: other!.id, title: "Beta overdue" },
  ]);
  await h.db.insert(comment).values([
    { taskId: soon!.id, authorId: await h.userIdOf(reviewer), body: "Please shorten the kiwi intro" },
    { taskId: soon!.id, authorId: editorId, body: "My own note" },
  ]);
  const [account] = await h.db.insert(socialAccount).values({ productId: "alpha", channel: "linkedin", provider: "buffer", externalRef: "ext-1", handle: "alpha", displayName: "Alpha LI" } as never).returning();
  const deliveryFor = async (taskId: string) => {
    const [version] = await h.db.insert(contentVersion).values({ taskId, n: 1, channel: "linkedin", body: "x", contentHash: "h" }).returning();
    const [decision] = await h.db
      .insert(approval)
      .values({ taskId, contentVersionId: version!.id, contentHash: "h", assetSetHash: "a", decision: "approved", reviewerId: editorId } as never)
      .returning();
    return { taskId, socialAccountId: account!.id, contentVersionId: version!.id, approvalId: decision!.id, idempotencyKey: `k-${taskId}` };
  };
  await h.db.insert(delivery).values([
    { ...(await deliveryFor(soon!.id)), status: "scheduled", scheduledAt: new Date(now + 2 * DAY) },
    { ...(await deliveryFor(late!.id)), status: "failed" },
  ]);
  const [report] = await h.db.insert(watchReport).values({ source: "radar", reportDate: "2026-12-01", title: "Weekly", fingerprint: "f" }).returning();
  await h.db.insert(watchAction).values({ reportId: report!.id, key: "k1", position: 0, title: "Call the kiwi tender office" });
});

afterAll(() => h.close());

describe("GET /command-center", () => {
  it("requires a product role", async () => {
    expect((await h.request("/command-center")).status).toBe(401);
    expect((await h.request("/command-center", {}, outsider)).status).toBe(403);
  });

  it("aggregates only the caller's products", async () => {
    const cc = await json(await h.request("/command-center", {}, editor));
    expect(cc.products).toBe(1);
    expect(cc.tasks).toMatchObject({ open: 3, late: 1, assignedToMe: 2, awaitingApproval: 1 });
    expect(cc.tasks.byState).toMatchObject({ preparing: 1, published: 1 });
    expect(cc.alerts).toEqual({ active: 1, byPriority: { p1: 1, p2: 0, p3: 0 } });
    expect(cc.publishing).toEqual({ scheduledNext7Days: 1, failed: 1 });
    expect(cc.upcoming.map((t: { title: string }) => t.title)).toEqual(["Soon newsletter", "Waiting article"]);
    expect(cc.activity).toHaveLength(1);
    expect(cc.activity[0]).toMatchObject({ taskTitle: "Late launch post", actor: { name: "Edna" } });
  });

  it("sees every product as a global admin and honours since", async () => {
    const cc = await json(await h.request("/command-center", {}, admin));
    expect(cc.products).toBe(2);
    expect(cc.tasks.late).toBe(2);
    expect(cc.activity).toHaveLength(2);
    const recent = await json(await h.request(`/command-center?since=${encodeURIComponent(new Date(Date.now() - 1.5 * DAY).toISOString())}`, {}, admin));
    expect(recent.activity.map((a: { taskTitle: string }) => a.taskTitle)).toEqual(["Beta kiwi teaser"]);
  });
});

describe("GET /inbox", () => {
  it("collects alerts, assignments and others' comments for an operator", async () => {
    const inbox = await json(await h.request("/inbox", {}, editor));
    expect(inbox.counts).toEqual({ alert: 1, approval: 0, assignment: 2, comment: 1 });
    expect(inbox.items[0]).toMatchObject({ kind: "alert", priority: "p1" });
    const commentItem = inbox.items.find((i: { kind: string }) => i.kind === "comment");
    expect(commentItem.detail).toBe("Rita: Please shorten the kiwi intro");
    expect(inbox.items.some((i: { title: string }) => i.title === "Published post")).toBe(false);
  });

  it("shows pending approvals to reviewers and filters by kind", async () => {
    const inbox = await json(await h.request("/inbox?kind=approval", {}, reviewer));
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({ id: `approval:${ids.waiting}`, kind: "approval", taskId: ids.waiting });
  });

  it("marks one item read, for its reader only, without rewriting it", async () => {
    const path = `/inbox/assignment:${ids.late}/read`;
    const first = await json(await h.request(path, { method: "POST" }, editor));
    expect(first).toMatchObject({ id: `assignment:${ids.late}`, read: true });
    const again = await json(await h.request(path, { method: "POST" }, editor));
    expect(again.readAt).toBe(first.readAt);
    expect(await h.db.select().from(inboxRead)).toHaveLength(1);

    const inbox = await json(await h.request("/inbox", {}, editor));
    expect(inbox.unread).toBe(3);
    expect(inbox.items.filter((i: { read: boolean }) => i.read).map((i: { id: string }) => i.id)).toEqual([`assignment:${ids.late}`]);
    const others = await json(await h.request("/inbox", {}, reviewer));
    expect(others.items.every((i: { read: boolean }) => !i.read)).toBe(true);
  });

  it("refuses items outside the caller's inbox and malformed ids", async () => {
    const post = (id: string, token?: string) => h.request(`/inbox/${id}/read`, { method: "POST" }, token);
    expect((await post(`assignment:${ids.late}`)).status).toBe(401);
    expect((await post(`assignment:${ids.late}`, outsider)).status).toBe(403);
    expect((await post(`approval:${ids.waiting}`, editor)).status).toBe(404);
    expect((await post(`assignment:${ids.other}`, editor)).status).toBe(404);
    expect((await post("assignment:nope", editor)).status).toBe(400);
  });

  it("shows an approval as unread again once the task changed", async () => {
    await h.request(`/inbox/approval:${ids.waiting}/read`, { method: "POST" }, reviewer);
    const read = async () => (await json(await h.request("/inbox?kind=approval", {}, reviewer))).items[0].read;
    expect(await read()).toBe(true);
    await h.db.update(task).set({ updatedAt: new Date(Date.now() + 1000) }).where(eq(task.id, ids.waiting!));
    expect(await read()).toBe(false);
  });

  it("marks one kind, then everything, and converges to no write", async () => {
    const all = async (query = "") => json(await h.request(`/inbox/read-all${query}`, { method: "POST" }, editor));
    expect(await all("?kind=comment")).toEqual({ marked: 1 });
    expect(await all()).toEqual({ marked: 2 });
    expect(await all()).toEqual({ marked: 0 });
    expect((await json(await h.request("/inbox", {}, editor))).unread).toBe(0);
  });

  it("drops an alert once it is acknowledged", async () => {
    await h.db.update(alert).set({ state: "acknowledged" });
    const inbox = await json(await h.request("/inbox?kind=alert", {}, editor));
    expect(inbox.items).toHaveLength(0);
  });
});

describe("GET /search", () => {
  it("validates the query", async () => {
    expect((await h.request("/search?q=k", {}, editor)).status).toBe(400);
  });

  it("finds tasks and comments within scope, never watch actions for non-admins", async () => {
    const res = await json(await h.request("/search?q=kiwi", {}, editor));
    const types = res.hits.map((x: { type: string; title: string }) => `${x.type}:${x.title}`);
    expect(types).toEqual(["task:Late launch post", "comment:Soon newsletter"]);
    expect(res.hits[0].snippet).toContain("kiwi");
  });

  it("includes everything for a global admin and honours types", async () => {
    const res = await json(await h.request("/search?q=kiwi", {}, admin));
    expect(res.hits.map((x: { type: string }) => x.type).sort()).toEqual(["comment", "task", "task", "watch_action"]);
    const products = await json(await h.request("/search?q=radar&types=product", {}, admin));
    expect(products.hits).toEqual([{ type: "product", id: "beta", title: "Beta Radar", snippet: "beta", productId: "beta", taskId: null }]);
  });

  it("treats LIKE wildcards literally", async () => {
    const res = await json(await h.request("/search?q=%25%25", {}, admin));
    expect(res.hits).toEqual([]);
  });
});

describe("GET /approvals", () => {
  const list = async (query: string, token: string) => json(await h.request(`/approvals${query}`, {}, token));

  it("requires a product role", async () => {
    expect((await h.request("/approvals")).status).toBe(401);
    expect((await h.request("/approvals", {}, outsider)).status).toBe(403);
  });

  it("lists pending items only to those who can decide them", async () => {
    expect(await list("", reviewer)).toMatchObject([{ id: ids.waiting, state: "pending", taskTitle: "Waiting article", decision: null, decidedBy: null }]);
    expect(await list("", admin)).toHaveLength(1);
    expect(await list("", editor)).toEqual([]);
  });

  it("lists decisions on readable products, newest first, and pages with before", async () => {
    const decided = await list("?state=decided", editor);
    expect(decided).toHaveLength(2);
    expect(decided[0]).toMatchObject({ state: "decided", decision: "approved", productId: "alpha" });
    expect(decided[0].at >= decided[1].at).toBe(true);
    const older = await list(`?state=decided&before=${encodeURIComponent(decided[1].at)}`, editor);
    expect(older).toEqual([]);
  });
});
