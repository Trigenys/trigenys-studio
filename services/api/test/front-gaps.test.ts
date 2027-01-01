import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unlessPaused } from "../src/automations/pause.ts";
import { auditEvent, automationPause, automationRun, product, task } from "../src/db/schema.ts";
import { accessMatrix } from "../src/routes/governance.ts";
import { createHarness, type Harness } from "./support/harness.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const json = (res: Response): Promise<Json> => res.json();
const HOUR = 3_600_000;
const inHours = (n: number) => new Date(Date.now() + n * HOUR).toISOString();

let h: Harness;
let admin: string;
let editor: string;
let reviewer: string;
let outsider: string;
let stranger: string;
let editorId: string;
let reviewerId: string;
let outsiderId: string;

const send = (method: string, path: string, body: unknown, token?: string, headers: Record<string, string> = {}) =>
  h.request(path, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, token);
const get = (path: string, token?: string) => h.request(path, {}, token);
const audits = (action: string) => h.db.select().from(auditEvent).where(and(eq(auditEvent.action, action), eq(auditEvent.outcome, "allowed")));

beforeAll(async () => {
  h = await createHarness();
  await h.db.insert(product).values([{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }]);
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  editor = await h.signIn("ed@example.com", "Edna");
  editorId = await h.userIdOf(editor);
  await h.grant(editorId, "operator", "alpha");
  reviewer = await h.signIn("rev@example.com", "Rex");
  reviewerId = await h.userIdOf(reviewer);
  await h.grant(reviewerId, "reviewer", "alpha");
  outsider = await h.signIn("out@example.com", "Otto");
  outsiderId = await h.userIdOf(outsider);
  await h.grant(outsiderId, "operator", "beta");
  stranger = await h.signIn("none@example.com", "Nil");
});
afterAll(() => h.close());

describe("organisation", () => {
  it("is empty until filled in, and only a global admin writes it", async () => {
    expect((await get("/organisation")).status).toBe(401);
    expect(await json(await get("/organisation", editor))).toMatchObject({ legalName: null, version: 0, updatedAt: null });
    expect((await send("PATCH", "/organisation", { version: 0, legalName: "X" }, editor)).status).toBe(403);
    expect((await send("PATCH", "/organisation", { version: 0 }, admin)).status).toBe(400);
    expect((await send("PATCH", "/organisation", { version: 0, country: "Cameroon" }, admin)).status).toBe(400);
  });

  it("versions each change, ignores unchanged values and keeps values out of the audit", async () => {
    const first = await send("PATCH", "/organisation", { version: 0, legalName: "Acme SARL", country: "CM", taxId: "TAX-SECRET" }, admin);
    expect(first.status).toBe(200);
    expect(await json(first)).toMatchObject({ legalName: "Acme SARL", country: "CM", version: 1 });
    expect((await send("PATCH", "/organisation", { version: 0, legalName: "Late" }, admin)).status).toBe(409);
    expect(await json(await send("PATCH", "/organisation", { version: 1, legalName: "Acme SARL" }, admin))).toMatchObject({ version: 1 });
    expect(await json(await send("PATCH", "/organisation", { version: 1, taxId: null }, admin))).toMatchObject({ taxId: null, legalName: "Acme SARL", version: 2 });
    const events = await audits("organisation.update");
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events)).not.toContain("TAX-SECRET");
  });
});

describe("favourites", () => {
  it("keeps the caller's order, per account, and writes nothing when unchanged", async () => {
    expect((await get("/me/favorites")).status).toBe(401);
    expect(await json(await get("/me/favorites", admin))).toEqual({ productIds: [] });
    const put = (productIds: string[], token: string) => send("PUT", "/me/favorites", { productIds }, token);
    expect((await put(["beta", "alpha"], admin)).status).toBe(200);
    expect((await put(["beta", "alpha"], admin)).status).toBe(200);
    expect(await audits("favorites.update")).toHaveLength(1);
    expect(await json(await get("/me/favorites", admin))).toEqual({ productIds: ["beta", "alpha"] });
    expect(await json(await get("/me/favorites", editor))).toEqual({ productIds: [] });
    expect((await put(["alpha", "alpha"], admin)).status).toBe(400);
    // Same answer for a product that does not exist and one the caller cannot read.
    expect((await put(["ghost"], editor)).status).toBe(422);
    expect((await put(["beta"], editor)).status).toBe(422);
    expect(await json(await put([], admin))).toEqual({ productIds: [] });
    expect(await json(await get("/me/favorites", admin))).toEqual({ productIds: [] });
  });
});

describe("members and rights", () => {
  it("lets a person state city and presence, and keeps the title to global admins", async () => {
    const path = `/directory/members/${editorId}`;
    expect(await json(await send("PATCH", path, { city: "Douala", presence: "busy" }, editor))).toMatchObject({ city: "Douala", presence: "busy", title: null });
    expect((await send("PATCH", path, { title: "CEO" }, editor)).status).toBe(403);
    expect((await send("PATCH", path, { city: "Paris" }, reviewer)).status).toBe(403);
    expect((await send("PATCH", path, { presence: "asleep" }, editor)).status).toBe(400);
    expect(await json(await send("PATCH", path, { title: "Editor" }, admin))).toMatchObject({ title: "Editor", city: "Douala" });
    expect((await send("PATCH", path, { title: "Editor" }, admin)).status).toBe(200);
    expect(await audits("member.update")).toHaveLength(2);
    expect((await send("PATCH", "/directory/members/nobody", { title: "x" }, admin)).status).toBe(404);
    const members = await json(await get("/directory/members", admin));
    expect(members.find((m: Json) => m.userId === editorId)).toMatchObject({ title: "Editor", city: "Douala", presence: "busy" });
  });

  it("publishes the matrix the policies enforce", async () => {
    expect((await get("/access/policies")).status).toBe(401);
    const matrix = await json(await get("/access/policies", stranger));
    expect(matrix).toEqual(accessMatrix());
    const of = (action: string) => matrix.find((p: Json) => p.action === action).allowed;
    const cell = (role: string, grantScope: string, targetScope: string) => ({ role, grantScope, targetScope });
    for (const action of ["automation.manage", "organisation.write"]) {
      expect(of(action)).toEqual([cell("admin", "organisation", "organisation"), cell("admin", "organisation", "product")]);
    }
    expect(of("content.write")).toContainEqual(cell("operator", "product", "product"));
    expect(of("content.write")).not.toContainEqual(cell("reviewer", "product", "product"));
  });

  it("names the people of a product without contact details", async () => {
    const res = await get("/products/alpha/people", editor);
    const people = await json(res);
    expect(people).toContainEqual({ id: editorId, name: "Edna", roles: ["operator"] });
    expect(people.map((p: Json) => p.id)).not.toContain(outsiderId);
    expect(JSON.stringify(people)).not.toContain("@");
    expect((await get("/products/alpha/people", outsider)).status).toBe(403);
    expect((await get("/products/ghost/people", admin)).status).toBe(404);
  });
});

describe("documents", () => {
  const file = (tag: string) => ({ filename: `${tag}.pdf`, mime: "application/pdf", base64: Buffer.from(`%PDF-1.4 ${tag}`).toString("base64") });
  const add = (over: Record<string, unknown>) => send("POST", "/documents", { productId: "alpha", title: "Doc", category: "specification", file: file("a"), ...over }, editor);

  it("stores status and a unique reference, filters and searches on them", async () => {
    const first = await add({ status: "draft", reference: "DOC-001" });
    expect(first.status).toBe(201);
    const a = await json(first);
    expect(a).toMatchObject({ status: "draft", reference: "DOC-001" });
    expect((await add({ reference: "DOC-001", file: file("b") })).status).toBe(409);
    const b = await json(await add({ file: file("c") }));
    expect(b).toMatchObject({ reference: null });
    expect((await send("PATCH", `/documents/${b.id}`, { reference: "DOC-001" }, editor)).status).toBe(409);
    expect((await send("PATCH", `/documents/${b.id}`, {}, editor)).status).toBe(400);
    expect((await send("PATCH", `/documents/${b.id}`, { status: "approved" }, outsider)).status).toBe(403);
    expect(await json(await send("PATCH", `/documents/${b.id}`, { status: "approved" }, editor))).toMatchObject({ status: "approved" });
    const ids = async (query: string) => (await json(await get(`/documents${query}`, editor))).map((d: Json) => d.id);
    expect(await ids("?status=approved")).toEqual([b.id]);
    expect(await ids("?q=doc-001")).toEqual([a.id]);
  });
});

describe("editorial tasks, series and calendar", () => {
  const season = "/editorial-series/alpha/industry/1";
  const episode = (key: string, publishIn: number) => ({ key, title: `Episode ${key}`, brief: "Sources", prepareAt: inHours(publishIn - 3), reviewBy: inHours(publishIn - 2), publishAt: inHours(publishIn) });
  const intro = episode("intro", 2);
  const createTask = (over: Record<string, unknown>) => send("POST", "/tasks", { productId: "alpha", type: "post", title: "T", ...over }, editor);

  beforeAll(async () => {
    expect((await send("POST", season, { seriesTitle: "Industry", timeZone: "Africa/Douala", episodes: [intro] }, editor)).status).toBe(201);
  });

  it("reads, writes and filters series, language and reviewer", async () => {
    const res = await createTask({ seriesKey: "industry", language: "fr", reviewerId, title: "Localised" });
    expect(res.status).toBe(201);
    const t = await json(res);
    expect(t).toMatchObject({ seriesKey: "industry", language: "fr", reviewerId });
    expect((await createTask({ seriesKey: "ghost" })).status).toBe(422);
    expect((await createTask({ reviewerId: outsiderId })).status).toBe(422);
    expect((await createTask({ language: "French" })).status).toBe(400);
    const plain = await json(await createTask({ title: "Plain" }));
    expect(plain).toMatchObject({ seriesKey: null, language: null, reviewerId: null });
    const ids = async (query: string, token = editor) => (await json(await get(`/tasks?${query}`, token))).map((x: Json) => x.id);
    expect(await ids("seriesKey=industry")).toEqual([t.id]);
    expect(await ids("language=fr")).toEqual([t.id]);
    expect(await ids("reviewerId=me", reviewer)).toEqual([t.id]);
    expect(await json(await send("PATCH", `/tasks/${t.id}`, { version: t.version, language: "en", reviewerId: null }, editor))).toMatchObject({ language: "en", reviewerId: null, seriesKey: "industry" });
  });

  it("appends an episode once, last, against the current version", async () => {
    const path = `${season}/episodes`;
    const next = episode("second", 48);
    expect((await send("POST", path, { version: 1, ...next }, reviewer)).status).toBe(403);
    expect((await send("POST", `${season.replace("/1", "/9")}/episodes`, { version: 1, ...next }, editor)).status).toBe(404);
    expect((await send("POST", path, { version: 7, ...next }, editor)).status).toBe(409);
    expect((await send("POST", path, { version: 1, ...episode("early", 1) }, editor)).status).toBe(400);
    expect(await json(await send("POST", path, { version: 1, ...next }, editor))).toEqual({ changed: true, version: 2 });
    expect(await json(await send("POST", path, { version: 1, ...next }, editor))).toEqual({ changed: false, version: 2 });
    expect((await send("POST", path, { version: 2, ...next, title: "Other" }, editor)).status).toBe(409);
    expect((await json(await get(season, editor))).episodes.map((e: Json) => e.key)).toEqual(["intro", "second"]);
  });

  it("gives materialised tasks their series, and the migration backfills older ones", async () => {
    const { createdTaskIds: [id] } = await json(await send("POST", `${season}/materialize`, {}, editor));
    const read = async () => (await h.db.select({ s: task.seriesKey, v: task.version }).from(task).where(eq(task.id, id)))[0]!;
    expect((await read()).s).toBe("industry");
    expect((await send("PATCH", `/tasks/${id}`, { version: (await read()).v, seriesKey: null }, editor)).status).toBe(409);
    await h.db.update(task).set({ seriesKey: null }).where(eq(task.id, id));
    const backfill = readFileSync("./drizzle/0024_front_gaps.sql", "utf8").split("--> statement-breakpoint").at(-1)!;
    expect(backfill).toContain('UPDATE "task"');
    await h.db.execute(sql.raw(backfill));
    expect((await read()).s).toBe("industry");
  });

  it("shows who answers for a due task, by name only", async () => {
    const dueAt = inHours(24);
    const owned = await json(await createTask({ title: "Owned", dueAt, assigneeId: editorId }));
    const free = await json(await createTask({ title: "Free", dueAt }));
    const { dueTasks } = await json(await get(`/calendar?from=${inHours(23)}&to=${inHours(25)}`, reviewer));
    expect(dueTasks.find((x: Json) => x.id === owned.id)).toMatchObject({ assigneeId: editorId, assigneeName: "Edna" });
    expect(dueTasks.find((x: Json) => x.id === free.id)).toMatchObject({ assigneeId: null, assigneeName: null });
  });
});

describe("rolling report", () => {
  it("counts the requested window only, within the caller's products", async () => {
    const at = (days: number) => new Date(Date.now() - days * 24 * HOUR);
    await h.db.insert(task).values([3, 20, 60].map((d) => ({ productId: "beta", type: "post", title: `due ${d}`, dueAt: at(d) })));
    const report = async (query: string) => json(await get(`/reports/editorial/rolling${query}`, outsider));
    const week = await report("?days=7");
    expect(week.window.days).toBe(7);
    expect(week.totals).toMatchObject({ due: 1, done: 0, late: 1, sent: 0, failed: 0, articlesPublished: 0 });
    expect(week.products.map((p: Json) => p.id)).toEqual(["beta"]);
    expect((await report("")).window.days).toBe(30);
    expect((await report("")).totals.due).toBe(2);
    expect((await report("?days=90&productId=beta")).totals.due).toBe(3);
    expect((await get("/reports/editorial/rolling?days=8", outsider)).status).toBe(400);
    expect((await get("/reports/editorial/rolling?productId=alpha", outsider)).status).toBe(403);
    expect((await get("/reports/editorial/rolling?productId=ghost", admin)).status).toBe(404);
  });
});

describe("deliverable corrections", () => {
  it("rejects the deliverable with a mandatory comment, from someone else than its author", async () => {
    // Holds both roles: only the four-eyes rule can stop this person.
    await h.grant(editorId, "reviewer", "alpha");
    const d = await json(await send("POST", "/deliverables", { productId: "alpha", title: "Export", criteria: [{ label: "Exports", proof: "Run 12" }] }, editor));
    const path = `/deliverables/${d.id}/request-changes`;
    const body = { version: d.version, comment: "Missing header" };
    expect((await send("POST", path, { version: d.version }, reviewer)).status).toBe(400);
    expect((await send("POST", path, body, outsider)).status).toBe(403);
    expect((await send("POST", path, body, editor)).status).toBe(403);
    const headers = { "idempotency-key": "changes-1" };
    const done = await send("POST", path, body, reviewer, headers);
    expect(done.status).toBe(200);
    const after = await json(done);
    expect(after.status).toBe("rejected");
    expect(JSON.stringify(after)).toContain("Missing header");
    expect((await send("POST", path, body, reviewer, headers)).status).toBe(200);
    expect((await send("POST", path, body, reviewer)).status).toBe(409);
  });
});

describe("automations", () => {
  const act = (key: string, verb: string, token = admin, body: unknown = {}, headers = {}) => send("POST", `/automations/${key}/${verb}`, body, token, headers);

  it("pauses and resumes once, for global admins", async () => {
    for (const verb of ["pause", "resume", "run"]) {
      expect((await act("alerts.reconcile", verb, editor)).status).toBe(403);
      expect((await act("ghost", verb)).status).toBe(404);
    }
    expect(await json(await act("alerts.reconcile", "pause", admin, { reason: "Maintenance" }))).toMatchObject({ paused: { reason: "Maintenance", by: { name: "Root" } }, runnable: false });
    expect(await json(await act("alerts.reconcile", "pause", admin, { reason: "Again" }))).toMatchObject({ paused: { reason: "Maintenance" } });
    expect(await audits("automation.pause")).toHaveLength(1);
    expect((await act("alerts.reconcile", "run")).status).toBe(409);
    expect(await json(await act("alerts.reconcile", "resume"))).toMatchObject({ paused: null, runnable: true });
    expect((await act("alerts.reconcile", "resume")).status).toBe(200);
    expect(await audits("automation.resume")).toHaveLength(1);
  });

  it("runs local jobs on demand, once per key, and refuses the others", async () => {
    const headers = { "idempotency-key": "run-1" };
    const first = await act("alerts.reconcile", "run", admin, {}, headers);
    expect(first.status).toBe(200);
    expect(await json(await act("alerts.reconcile", "run", admin, {}, headers))).toEqual(await json(first));
    const runs = () => h.db.select().from(automationRun);
    expect(await runs()).toMatchObject([{ key: "alerts.reconcile", outcome: "success" }]);
    expect((await act("publishing.dispatch", "run")).status).toBe(200);
    for (const key of ["metrics.refresh", "directory.sync", "roadmaps.refresh"]) expect((await act(key, "run")).status).toBe(422);
    expect(await runs()).toHaveLength(2);
    const jobs = await json(await get("/automations", admin));
    expect(jobs.filter((j: Json) => j.runnable).map((j: Json) => j.key).sort()).toEqual(["alerts.reconcile", "publishing.dispatch"]);
  });

  it("skips a paused scheduled job, and does not run when the pause cannot be read", async () => {
    const job = vi.fn(async () => "ran");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await h.db.insert(automationPause).values({ key: "metrics.refresh" });
    expect(await unlessPaused(() => h.db, "metrics.refresh", job)).toBeNull();
    log.mockRestore();
    expect(job).not.toHaveBeenCalled();
    const broken = () => {
      throw new Error("no database");
    };
    await expect(unlessPaused(broken, "directory.sync", job)).rejects.toThrow("no database");
    expect(job).not.toHaveBeenCalled();
    expect(await unlessPaused(() => h.db, "directory.sync", job)).toBe("ran");
  });
});
