import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, importItem, notificationDispatch, product, task, taskSource } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let operator: string;
let reviewer: string;

const json = { "content-type": "application/json" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const post = (path: string, body: unknown, token: string, headers: Record<string, string> = {}) =>
  h.request(path, { method: "POST", headers: { ...json, ...headers }, body: JSON.stringify(body) }, token);
const list = async (qs = "") => parse(await h.request(`/imports${qs}`, {}, operator));

beforeAll(async () => {
  h = await createHarness();
  operator = await h.signIn("operator@example.com");
  reviewer = await h.signIn("reviewer@example.com");
  await h.grant(await h.userIdOf(operator), "operator", "insight");
  await h.grant(await h.userIdOf(reviewer), "reviewer");
  await h.db.insert(product).values([{ id: "insight", name: "Trigenys Insight" }]);
});
afterAll(() => h.close());

describe("sync", () => {
  it("pulls the mock CMS and radar once and is a no-op on replay", async () => {
    const first = await post("/imports/sync", {}, operator);
    expect(first.status).toBe(200);
    const r1 = await parse(first);
    expect(r1.origins).toEqual([
      { origin: "cms", fetched: 3, created: 3, updated: 0 },
      { origin: "radar", fetched: 2, created: 2, updated: 0 },
    ]);
    const r2 = await parse(await post("/imports/sync", {}, operator));
    expect(r2.origins.map((o: { created: number; updated: number }) => [o.created, o.updated])).toEqual([
      [0, 3],
      [0, 2],
    ]);
    expect((await list()).length).toBe(5);
  });

  it("filters by origin and status, keeps provenance dates", async () => {
    const radar = await list("?origin=radar");
    expect(radar.length).toBe(2);
    expect(radar.every((i: { origin: string; status: string }) => i.origin === "radar" && i.status === "new")).toBe(true);
    expect(radar[0].observedAt).toBe("2026-02-02T00:00:00.000Z");
    expect(radar[0].sources.length).toBeGreaterThan(0);
    expect((await list("?status=linked")).length).toBe(0);
  });

  it("is refused to a reviewer and audited for the operator", async () => {
    expect((await post("/imports/sync", { origin: "cms" }, reviewer)).status).toBe(403);
    const events = await h.db.select().from(auditEvent).where(eq(auditEvent.action, "import.sync"));
    expect(events.length).toBeGreaterThanOrEqual(2);
  });
});

describe("operational import safety", () => {
  it("does not expose or synchronize mock data without explicit opt-in", async () => {
    const prod = await createHarness({ env: { ALLOW_DEMO_IMPORTS: "false" } });
    try {
      const token = await prod.signIn("production-operator@example.com");
      await prod.grant(await prod.userIdOf(token), "operator", "insight");
      await prod.db.insert(product).values({ id: "insight", name: "Trigenys Insight" });
      const [demo] = await prod.db.insert(importItem).values({
        origin: "radar", externalRef: "mock-topic-1", title: "Demo",
        observedAt: new Date("2026-02-01T00:00:00Z"),
      }).returning();
      expect(await parse(await prod.request("/imports", {}, token))).toEqual([]);
      expect((await prod.request(`/imports/${demo!.id}`, {}, token)).status).toBe(404);
      expect((await prod.request("/imports/sync", { method: "POST", headers: json, body: JSON.stringify({ origin: "radar" }) }, token)).status).toBe(503);
      expect((await prod.request(`/imports/${demo!.id}/task`, { method: "POST", headers: json, body: JSON.stringify({ productId: "insight" }) }, token)).status).toBe(404);
      expect((await prod.db.select().from(importItem))).toHaveLength(1);
    } finally {
      await prod.close();
    }
  });
});

describe("Radar reconciliation", () => {
  it("preserves newer proposal descriptions and human decisions after an older response or omission", async () => {
    const topic = {
      externalRef: "13624834-42e5-46e7-bda9-f1a5da72cd44",
      title: "Current proposal", angle: "Current angle", format: "analysis",
      vertical: "trigenys-insight", score: 80, sources: ["https://example.invalid/source"],
      observedAt: "2026-02-01T00:00:00Z", updatedAt: "2026-02-01T01:00:00.123456Z",
    };
    let inventory = [topic];
    const staging = await createHarness({
      env: { ALLOW_DEMO_IMPORTS: "false" },
      integrations: { radar: { name: "editorial-os-radar", listProposals: async () => inventory } },
    });
    try {
      const token = await staging.signIn("radar-reconciliation@example.com");
      await staging.grant(await staging.userIdOf(token), "operator", "insight");
      await staging.db.insert(product).values({ id: "insight", name: "Trigenys Insight" });
      const sync = () => staging.request("/imports/sync", {
        method: "POST", headers: json, body: JSON.stringify({ origin: "radar", limit: 200 }),
      }, token);
      expect((await sync()).status).toBe(200);
      const [first] = await staging.db.select().from(importItem);
      expect(first!.title).toBe(topic.title);
      expect((await staging.request(`/imports/${first!.id}/ignore`, {
        method: "POST", headers: json,
      }, token)).status).toBe(200);
      inventory = [{ ...topic, title: "Old proposal", updatedAt: "2026-02-01T01:00:00.123455Z" }];
      const old = await sync();
      expect(old.status).toBe(200);
      expect((await parse(old)).origins[0]).toMatchObject({ fetched: 1, created: 0, updated: 0 });
      const [unchanged] = await staging.db.select().from(importItem);
      expect(unchanged).toMatchObject({ id: first!.id, title: topic.title, status: "ignored" });
      expect(unchanged!.syncedAt).toEqual(first!.syncedAt);
      inventory = [];
      expect((await sync()).status).toBe(200);
      expect(await staging.db.select().from(importItem)).toHaveLength(1);
      inventory = [{ ...topic, title: "Newer proposal", updatedAt: "2026-02-01T01:00:00.123457Z" }];
      expect((await sync()).status).toBe(200);
      const [latest] = await staging.db.select().from(importItem);
      expect(latest).toMatchObject({ id: first!.id, title: "Newer proposal", status: "ignored" });
      expect(latest!.decidedAt).toEqual(unchanged!.decidedAt);
      expect(latest!.decidedBy).toEqual(unchanged!.decidedBy);
    } finally {
      await staging.close();
    }
  });
});

describe("decisions", () => {
  it("creates a task with provenance sources and marks the item linked; a second link is a conflict", async () => {
    const [topic] = await list("?origin=radar");
    const res = await post(`/imports/${topic.id}/task`, { productId: "insight" }, operator, { "idempotency-key": "link-1" });
    expect(res.status).toBe(201);
    const linked = await parse(res);
    expect(linked.status).toBe("linked");
    expect(linked.taskId).toBeTruthy();

    const task = await parse(await h.request(`/tasks/${linked.taskId}`, {}, operator));
    expect(task.state).toBe("qualifying");
    expect(task.title).toBe(topic.title);
    expect(task.brief).toContain("radar Editorial OS");
    const sources = await h.db.select().from(taskSource).where(eq(taskSource.taskId, linked.taskId));
    expect(sources.every((s) => s.origin === "radar")).toBe(true);
    expect(sources.length).toBe(1 + topic.sources.length);
    expect(sources.some((s) => s.url === topic.sources[0])).toBe(true);

    // Replay with the same key: same answer, no second task.
    const replay = await post(`/imports/${topic.id}/task`, { productId: "insight" }, operator, { "idempotency-key": "link-1" });
    expect(replay.status).toBe(201);
    expect((await parse(replay)).taskId).toBe(linked.taskId);
    // A fresh request is a conflict.
    expect((await post(`/imports/${topic.id}/task`, { productId: "insight" }, operator)).status).toBe(409);
  });

  it("a resync keeps the decision", async () => {
    await post("/imports/sync", { origin: "radar" }, operator);
    const linked = await list("?status=linked");
    expect(linked.length).toBe(1);
    expect(linked[0].taskId).toBeTruthy();
  });

  it("rejects a CMS link to another product even when the operator can write there", async () => {
    await h.db.insert(product).values({ id: "other", name: "Other product" });
    await h.grant(await h.userIdOf(operator), "operator", "other");
    const [article] = await list("?origin=cms&status=new");
    const res = await post(`/imports/${article.id}/task`, { productId: "other" }, operator);
    expect(res.status).toBe(409);
    const unchanged = await parse(await h.request(`/imports/${article.id}`, {}, operator));
    expect(unchanged.status).toBe("new");
    expect(unchanged.taskId).toBeNull();
  });

  it("links a CMS article with its public URL as source", async () => {
    const [article] = await list("?origin=cms");
    const res = await post(`/imports/${article.id}/task`, { productId: "insight", type: "newsletter", title: "Relayer l'article" }, operator);
    expect(res.status).toBe(201);
    const linked = await parse(res);
    const sources = await h.db.select().from(taskSource).where(eq(taskSource.taskId, linked.taskId));
    expect(sources).toHaveLength(1);
    expect(sources[0]!.origin).toBe("cms");
    expect(sources[0]!.url).toBe(article.url);
  });

  it("ignores an item, refuses to ignore a linked one, 404 on unknown product", async () => {
    const [item] = (await list("?status=new")) as { id: string }[];
    const ignored = await post(`/imports/${item!.id}/ignore`, {}, operator);
    expect(ignored.status).toBe(200);
    expect((await parse(ignored)).status).toBe("ignored");
    expect((await post(`/imports/${item!.id}/task`, { productId: "insight" }, operator)).status).toBe(409);

    const [linked] = (await list("?status=linked")) as { id: string }[];
    expect((await post(`/imports/${linked!.id}/ignore`, {}, operator)).status).toBe(409);

    const [fresh] = (await list("?status=new")) as { id: string }[];
    expect((await post(`/imports/${fresh!.id}/task`, { productId: "nope" }, operator)).status).toBe(403);
  });

  it("a reviewer can read but neither link nor ignore", async () => {
    const [fresh] = (await list("?status=new")) as { id: string }[];
    expect((await h.request(`/imports/${fresh!.id}`, {}, reviewer)).status).toBe(200);
    expect((await post(`/imports/${fresh!.id}/task`, { productId: "insight" }, reviewer)).status).toBe(403);
    expect((await post(`/imports/${fresh!.id}/ignore`, {}, reviewer)).status).toBe(403);
    expect((await h.request(`/imports/00000000-0000-4000-8000-000000000000`, {}, operator)).status).toBe(404);
  });

  it("status and task survive in the table after everything", async () => {
    const rows = await h.db.select().from(importItem);
    expect(rows.map((r) => r.status).sort()).toEqual(["ignored", "linked", "linked", "new", "new"]);
  });

  it("syncs English separately and filters languages without changing prior decisions", async () => {
    const res = await post("/imports/sync", { origin: "cms", locale: "en" }, operator);
    expect(res.status).toBe(200);
    expect((await parse(res)).origins[0].created).toBe(3);
    const fr = await list("?origin=cms&locale=fr");
    const en = await list("?origin=cms&locale=en");
    expect(fr).toHaveLength(3);
    expect(en).toHaveLength(3);
    expect(en.every((i: { payload: { locale: string } }) => i.payload.locale === "en")).toBe(true);
    const replay = await post("/imports/sync", { origin: "cms", locale: "en" }, operator);
    expect((await parse(replay)).origins[0].created).toBe(0);
  });
  it("refuses assignees without product access, then queues one assignment notice on replay", async () => {
    const outsider = await h.signIn("outside-import-assignment@example.com");
    const outsiderId = await h.userIdOf(outsider);
    await h.grant(outsiderId, "operator", "other");
    const assignee = await h.signIn("valid-import-assignment@example.com");
    const assigneeId = await h.userIdOf(assignee);
    await h.grant(assigneeId, "operator", "insight");
    const [item] = await h.db.insert(importItem).values({
      origin: "cms", externalRef: "assignment-regression:fr", title: "Assignment regression",
      observedAt: new Date("2026-01-01T00:00:00Z"),
    }).returning();
    const path = `/imports/${item!.id}/task`;
    const before = await h.db.select().from(task);
    const refused = await post(path, { productId: "insight", assigneeId: outsiderId }, operator);
    expect(refused.status).toBe(422);
    expect(await h.db.select().from(task)).toHaveLength(before.length);
    const unchanged = await parse(await h.request(`/imports/${item!.id}`, {}, operator));
    expect(unchanged).toMatchObject({ status: "new", taskId: null });
    const body = { productId: "insight", assigneeId };
    const headers = { "idempotency-key": "import-assignment-regression" };
    const first = await post(path, body, operator, headers);
    expect(first.status).toBe(201);
    const linked = await parse(first);
    const replay = await post(path, body, operator, headers);
    expect(replay.status).toBe(201);
    expect((await parse(replay)).taskId).toBe(linked.taskId);
    const saved = await parse(await h.request(`/tasks/${linked.taskId}`, {}, assignee));
    expect(saved.assigneeId).toBe(assigneeId);
    const notices = await h.db.select().from(notificationDispatch).where(eq(notificationDispatch.taskId, linked.taskId));
    expect(notices.filter((n) => n.channel === "email")).toHaveLength(1);
    expect(notices.every((n) => n.userId === assigneeId && n.kind === "task_assigned")).toBe(true);
  });

});


describe("CMS public visibility provenance", () => {
  it("preserves true, false and unknown independently of draft status without changing decisions or creating tasks", async () => {
    const shared = { locale: "fr", title: "Synthetic draft", excerpt: "",
      status: "draft" as const, url: null, publishedAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-02-02T00:00:00Z" };
    let inventory = [
      { ...shared, externalRef: "9001:fr", isPublic: true },
      { ...shared, externalRef: "9002:fr", isPublic: false },
      { ...shared, externalRef: "9003:fr" },
    ];
    const staging = await createHarness({
      env: { ALLOW_DEMO_IMPORTS: "false" },
      integrations: { cms: { name: "insight-cms", listArticles: async () => inventory } },
    });
    try {
      const token = await staging.signIn("cms-visibility@example.com");
      await staging.grant(await staging.userIdOf(token), "operator", "insight");
      await staging.db.insert(product).values({ id: "insight", name: "Trigenys Insight" });
      const sync = () => staging.request("/imports/sync", {
        method: "POST", headers: json, body: JSON.stringify({ origin: "cms", locale: "fr", limit: 200 }),
      }, token);
      expect((await sync()).status).toBe(200);
      const read = async () => new Map((await staging.db.select().from(importItem)).map(row => [row.externalRef, row]));
      const initial = await read();
      expect(initial.get("9001:fr")!.payload).toMatchObject({ status: "draft", isPublic: true });
      expect(initial.get("9002:fr")!.payload).toMatchObject({ status: "draft", isPublic: false });
      expect(initial.get("9003:fr")!.payload).not.toHaveProperty("isPublic");
      expect(initial.get("9001:fr")!.url).toBeNull();
      expect((await staging.request(`/imports/${initial.get("9001:fr")!.id}/ignore`, {
        method: "POST", headers: json,
      }, token)).status).toBe(200);
      inventory = inventory.map(row => row.externalRef === "9001:fr"
        ? { ...row, isPublic: false, updatedAt: "2026-02-03T00:00:00Z" } : row);
      const replay = await sync();
      expect(replay.status).toBe(200);
      expect((await parse(replay)).origins[0]).toMatchObject({ created: 0 });
      const after = await read();
      expect(after.size).toBe(3);
      expect(after.get("9001:fr")).toMatchObject({ id: initial.get("9001:fr")!.id, status: "ignored", payload: { status: "draft", isPublic: false } });
      expect(after.get("9003:fr")!.payload).not.toHaveProperty("isPublic");
      expect(await staging.db.select().from(task)).toHaveLength(0);
    } finally {
      await staging.close();
    }
  });
});

describe("product scope of CMS items", () => {
  it("an operator of another product sees only radar items and cannot read, ignore or sync Insight CMS items", async () => {
    await h.db.insert(product).values([{ id: "atelier", name: "Atelier" }]).onConflictDoNothing();
    const other = await h.signIn("atelier-operator@example.com");
    await h.grant(await h.userIdOf(other), "operator", "atelier");

    const seen = (await parse(await h.request("/imports?limit=200", {}, other))) as { origin: string }[];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((i) => i.origin === "radar")).toBe(true);
    expect(await parse(await h.request("/imports?origin=cms", {}, other))).toEqual([]);

    const [cms] = (await list("?origin=cms")) as { id: string }[];
    expect((await h.request(`/imports/${cms!.id}`, {}, other)).status).toBe(403);
    expect((await post(`/imports/${cms!.id}/ignore`, {}, other)).status).toBe(403);
    expect((await post("/imports/sync", { origin: "cms" }, other)).status).toBe(403);
    expect((await post("/imports/sync", {}, other)).status).toBe(403);
    expect((await post("/imports/sync", { origin: "radar" }, other)).status).toBe(200);
  });
});


describe("CMS visibility inventory filter", () => {
  it("filters stored JSON booleans before limit, combines locale and decisions, and preserves scope", async () => {
    const staging = await createHarness({ env: { ALLOW_DEMO_IMPORTS: "false" } });
    try {
      await staging.db.insert(product).values([{ id: "insight", name: "Insight" }, { id: "other", name: "Other" }]);
      const member = await staging.signIn("visibility-reader@example.com");
      await staging.grant(await staging.userIdOf(member), "reviewer", "insight");
      const outsider = await staging.signIn("visibility-other@example.com");
      await staging.grant(await staging.userIdOf(outsider), "operator", "other");
      const row = (externalRef: string, day: number, payload: Record<string, unknown>, status: "new" | "ignored" = "new", origin: "cms" | "radar" = "cms") => ({
        origin, externalRef, title: externalRef, payload, status, observedAt: new Date(Date.UTC(2026, 1, day)),
      });
      await staging.db.insert(importItem).values([
        row("visible:fr", 1, { locale: "fr", status: "draft", isPublic: true }),
        row("hidden:fr", 9, { locale: "fr", status: "draft", isPublic: false }),
        row("unknown:fr", 8, { locale: "fr", status: "published" }),
        row("legacy:fr", 7, { locale: "fr", isPublic: "true" }),
        row("null:fr", 6, { locale: "fr", isPublic: null }),
        row("visible:en", 5, { locale: "en", isPublic: true }),
        row("ignored:fr", 4, { locale: "fr", isPublic: true }, "ignored"),
        row("radar-proposal", 10, { isPublic: true }, "new", "radar"),
      ]);
      const refs = async (query: string, token = member): Promise<string[]> => {
        const response = await staging.request("/imports?" + query, {}, token);
        expect(response.status).toBe(200);
        return (await parse(response)).map((item: { externalRef: string }) => item.externalRef);
      };
      expect(await refs("cmsVisibility=public&locale=fr&status=new&limit=1")).toEqual(["visible:fr"]);
      expect(await refs("cmsVisibility=private&locale=fr")).toEqual(["hidden:fr"]);
      expect(await refs("cmsVisibility=unknown&locale=fr")).toEqual(["unknown:fr", "legacy:fr", "null:fr"]);
      expect(await refs("cmsVisibility=public&locale=en")).toEqual(["visible:en"]);
      expect(await refs("cmsVisibility=public&status=ignored")).toEqual(["ignored:fr"]);
      expect(await refs("origin=radar&cmsVisibility=public")).toEqual([]);
      expect(await refs("cmsVisibility=public", outsider)).toEqual([]);
      expect(await refs("origin=radar", outsider)).toEqual(["radar-proposal"]);
      const saved = await staging.db.select().from(importItem);
      expect(saved).toHaveLength(8);
      expect(saved.find((item) => item.externalRef === "visible:fr")!.payload).toMatchObject({ status: "draft", isPublic: true });
      expect(saved.find((item) => item.externalRef === "ignored:fr")!.status).toBe("ignored");
      expect(await staging.db.select().from(task)).toHaveLength(0);
    } finally {
      await staging.close();
    }
  });
});
