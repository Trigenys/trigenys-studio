import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let operator: string;
let reviewer: string;
let operatorId: string;

const json = { "content-type": "application/json" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const post = (path: string, body: unknown, token: string, headers: Record<string, string> = {}) =>
  h.request(path, { method: "POST", headers: { ...json, ...headers }, body: JSON.stringify(body) }, token);

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("admin@example.com");
  operator = await h.signIn("operator@example.com");
  reviewer = await h.signIn("reviewer@example.com");
  await h.grant(await h.userIdOf(admin), "admin");
  operatorId = await h.userIdOf(operator);
  await h.grant(operatorId, "operator", "insight");
  await h.grant(await h.userIdOf(reviewer), "reviewer");
  await h.db.insert(product).values([
    { id: "insight", name: "Trigenys Insight" },
    { id: "atelier", name: "Atelier Maître" },
  ]);
});
afterAll(() => h.close());

const createTask = async (productId = "insight", token = operator) => {
  const res = await post("/tasks", { productId, type: "post", title: "Lancement" }, token);
  expect(res.status).toBe(201);
  return parse(res);
};

const move = (id: string, to: string, token: string, headers?: Record<string, string>) =>
  post(`/tasks/${id}/transitions`, { to }, token, headers);

// Drives a task up to awaiting_approval with one content version by the operator.
const submit = async () => {
  const t = await createTask();
  expect((await move(t.id, "preparing", operator)).status).toBe(200);
  const v = await post(`/tasks/${t.id}/versions`, { channel: "linkedin", body: "Bonjour" }, operator);
  expect(v.status).toBe(201);
  for (const to of ["reviewing", "visuals", "awaiting_approval"]) expect((await move(t.id, to, operator)).status).toBe(200);
  return t.id as string;
};

describe("products", () => {
  it("admin creates idempotently; operators read, never create", async () => {
    const body = { id: "precis", name: "Précis Translator" };
    expect((await post("/products", body, admin)).status).toBe(201);
    expect((await post("/products", body, admin)).status).toBe(200);
    expect((await post("/products", { ...body, name: "Other" }, admin)).status).toBe(409);
    expect((await post("/products", body, operator)).status).toBe(403);
    expect((await h.request("/products", {}, operator)).status).toBe(200);
    expect((await h.request("/products")).status).toBe(401);
  });
});

describe("tasks", () => {
  it("starts in the initial state and offers the right next steps", async () => {
    const t = await createTask();
    expect(t).toMatchObject({ state: "qualifying", version: 1, approvalValid: false, allowedTransitions: ["preparing"] });
    const rows = await h.db.select().from(auditEvent).where(eq(auditEvent.action, "task.create"));
    expect(rows.length).toBeGreaterThan(0);
  });

  it("scopes writes and reads to the operator's product", async () => {
    expect((await post("/tasks", { productId: "atelier", type: "post", title: "x" }, operator)).status).toBe(403);
    expect((await post("/tasks", { productId: "nope", type: "post", title: "x" }, admin)).status).toBe(404);
    const other = await createTask("atelier", admin);
    expect((await h.request(`/tasks/${other.id}`, {}, operator)).status).toBe(403);
    const mine = await parse(await h.request("/tasks", {}, operator));
    expect(mine.every((t: { productId: string }) => t.productId === "insight")).toBe(true);
    expect((await h.request("/tasks/00000000-0000-0000-0000-000000000000", {}, admin)).status).toBe(404);
    expect((await h.request("/tasks/not-a-uuid", {}, admin)).status).toBe(404);
  });

  it("updates with optimistic concurrency", async () => {
    const t = await createTask();
    const ok = await h.request(`/tasks/${t.id}`, { method: "PATCH", headers: json, body: JSON.stringify({ version: 1, title: "V2" }) }, operator);
    expect(ok.status).toBe(200);
    expect((await parse(ok)).version).toBe(2);
    const stale = await h.request(`/tasks/${t.id}`, { method: "PATCH", headers: json, body: JSON.stringify({ version: 1, title: "V3" }) }, operator);
    expect(stale.status).toBe(409);
  });

  it("filters my day: assignee=me and dueBefore", async () => {
    const t = await createTask();
    await h.request(
      `/tasks/${t.id}`,
      { method: "PATCH", headers: json, body: JSON.stringify({ version: 1, assigneeId: operatorId, dueAt: "2026-01-01T09:00:00.000Z" }) },
      operator,
    );
    const mine = await parse(await h.request("/tasks?assigneeId=me&dueBefore=2026-01-02T00:00:00Z", {}, operator));
    expect(mine.map((x: { id: string }) => x.id)).toEqual([t.id]);
  });
});

describe("pipeline transitions", () => {
  it("refuses undefined transitions and unmet guards with 409", async () => {
    const t = await createTask();
    expect((await move(t.id, "published", operator)).status).toBe(409);
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    const noContent = await move(t.id, "reviewing", operator);
    expect(noContent.status).toBe(409);
    expect((await parse(noContent)).detail).toMatch(/no content/i);
  });

  it("decides the role per transition and audits denials", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", reviewer)).status).toBe(403);
    const rows = await h.db.select().from(auditEvent).where(eq(auditEvent.outcome, "denied"));
    expect(rows.some((r) => r.action === "content.write" && r.resourceId === t.id)).toBe(true);
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    const history = await parse(await h.request(`/tasks/${t.id}/transitions`, {}, operator));
    expect(history).toMatchObject([{ fromState: "qualifying", toState: "preparing", actorId: operatorId }]);
  });

  it("never reaches approved through a transition", async () => {
    const id = await submit();
    expect((await move(id, "approved", operator)).status).toBe(409);
    expect((await move(id, "approved", admin)).status).toBe(409);
  });
});

describe("approvals", () => {
  it("binds the approval to the content hash and unlocks scheduling", async () => {
    const id = await submit();
    expect((await post(`/tasks/${id}/approvals`, { decision: "approved" }, operator)).status).toBe(403);
    const decided = await post(`/tasks/${id}/approvals`, { decision: "approved", comment: "ok" }, reviewer);
    expect(decided.status).toBe(201);
    const d = await parse(decided);
    expect(d).toMatchObject({ state: "approved", approvalValid: true });
    expect(d.latestApproval.contentHash).toBe(d.latestVersion.contentHash);
    expect((await move(id, "scheduled", operator)).status).toBe(200);
    expect((await post(`/tasks/${id}/versions`, { channel: "linkedin", body: "trop tard" }, operator)).status).toBe(409);
  });

  it("invalidates the approval when the content changes afterwards", async () => {
    const id = await submit();
    expect((await post(`/tasks/${id}/approvals`, { decision: "approved" }, reviewer)).status).toBe(201);
    const v2 = await post(`/tasks/${id}/versions`, { channel: "linkedin", body: "Bonjour v2" }, operator);
    expect(v2.status).toBe(201);
    const t = await parse(await h.request(`/tasks/${id}`, {}, operator));
    expect(t).toMatchObject({ state: "preparing", approvalValid: false });
    for (const to of ["reviewing", "visuals", "awaiting_approval"]) expect((await move(id, to, operator)).status).toBe(200);
    // The old approval does not match the new hash: still not publishable.
    const again = await post(`/tasks/${id}/approvals`, { decision: "rejected", comment: "non" }, reviewer);
    expect((await parse(again)).state).toBe("rejected");
    expect((await move(id, "scheduled", operator)).status).toBe(409);
  });

  it("forbids self-approval (four-eyes) and audits it", async () => {
    const id = await submit();
    // The admin may review, but as author of the latest version may not decide.
    await move(id, "preparing", admin);
    expect((await post(`/tasks/${id}/versions`, { channel: "linkedin", body: "par admin" }, admin)).status).toBe(201);
    for (const to of ["reviewing", "visuals", "awaiting_approval"]) await move(id, to, admin);
    const res = await post(`/tasks/${id}/approvals`, { decision: "approved" }, admin);
    expect(res.status).toBe(403);
    expect((await parse(res)).title).toMatch(/self-approval/i);
    const rows = await h.db.select().from(auditEvent).where(eq(auditEvent.resourceId, id));
    expect(rows.some((r) => r.outcome === "denied" && r.details?.reason === "self-approval")).toBe(true);
    expect((await post(`/tasks/${id}/approvals`, { decision: "approved" }, reviewer)).status).toBe(201);
  });

  it("only decides on awaiting_approval", async () => {
    const t = await createTask();
    expect((await post(`/tasks/${t.id}/approvals`, { decision: "approved" }, reviewer)).status).toBe(409);
  });
});

describe("idempotency", () => {
  it("replays an identical POST and rejects a reused key with another payload", async () => {
    const t = await createTask();
    const key = { "idempotency-key": "k-1" };
    const first = await move(t.id, "preparing", operator, key);
    const second = await move(t.id, "preparing", operator, key);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(await parse(second)).toEqual(await parse(first));
    const history = await parse(await h.request(`/tasks/${t.id}/transitions`, {}, operator));
    expect(history).toHaveLength(1);
    expect((await move(t.id, "reviewing", operator, key)).status).toBe(422);
    // Without the header the second call is a real request and fails on state.
    expect((await move(t.id, "preparing", operator)).status).toBe(409);
  });

  it("does not duplicate comments or versions on retry", async () => {
    const t = await createTask();
    const key = { "idempotency-key": "k-2" };
    const body = { body: "Un commentaire" };
    expect((await post(`/tasks/${t.id}/comments`, body, operator, key)).status).toBe(201);
    expect((await post(`/tasks/${t.id}/comments`, body, operator, key)).status).toBe(201);
    expect(await parse(await h.request(`/tasks/${t.id}/comments`, {}, operator))).toHaveLength(1);
    // Keys are per actor: the same key from another user is a new request.
    expect((await post(`/tasks/${t.id}/comments`, body, admin, key)).status).toBe(201);
    expect(await parse(await h.request(`/tasks/${t.id}/comments`, {}, operator))).toHaveLength(2);
  });
});


describe("unused task archival", () => {
  it("requires administrator, a reason and current version; preserves read history and blocks writes", async () => {
    const t = await createTask();
    const patch = (body: unknown, token = admin) => h.request(`/tasks/${t.id}`, { method: "PATCH", headers: json, body: JSON.stringify(body) }, token);
    expect((await patch({version: 1, archiveReason: "test"}, operator)).status).toBe(403);
    expect((await patch({version: 1, archiveReason: "   "})).status).toBe(400);
    expect((await patch({version: 2, archiveReason: "test"})).status).toBe(409);
    expect((await post(`/tasks/${t.id}/comments`, {body:"Preserve this"}, operator)).status).toBe(201);
    const archived = await patch({version: 1, archiveReason: "Unused test task"});
    expect(archived.status).toBe(200);
    expect(await parse(archived)).toMatchObject({version: 2, archivedAt: expect.any(String), allowedTransitions: []});
    const list = await parse(await h.request("/tasks", {}, admin));
    expect(list.some((row: {id:string}) => row.id === t.id)).toBe(false);
    expect((await h.request(`/tasks/${t.id}`, {}, operator)).status).toBe(200);
    expect(await parse(await h.request(`/tasks/${t.id}/comments`, {}, operator))).toMatchObject([{body:"Preserve this"}]);
    expect((await patch({version: 2,title:"No"})).status).toBe(403);
    expect((await move(t.id,"preparing",admin)).status).toBe(403);
    expect((await post(`/tasks/${t.id}/versions`, {channel:"blog",body:"No"}, admin)).status).toBe(403);
    expect((await post(`/tasks/${t.id}/comments`, {body:"No"}, reviewer)).status).toBe(409);
    const audits = await h.db.select().from(auditEvent).where(eq(auditEvent.action,"task.archive"));
    expect(audits.some(r => r.resourceId === t.id && r.outcome === "allowed")).toBe(true);
  });
  it("does not archive a task that entered production or has an assignee", async () => {
    const started = await createTask();
    expect((await move(started.id,"preparing",operator)).status).toBe(200);
    const archive = (id: string, version: number) => h.request(`/tasks/${id}`, {method:"PATCH",headers:json,body:JSON.stringify({version,archiveReason:"test"})},admin);
    expect((await archive(started.id,2)).status).toBe(409);
    const assigned = await createTask();
    expect((await h.request(`/tasks/${assigned.id}`,{method:"PATCH",headers:json,body:JSON.stringify({version:1,assigneeId:operatorId})},admin)).status).toBe(200);
    expect((await archive(assigned.id,2)).status).toBe(409);
  });
});

describe("content version conflict guard", () => {
  const save = (id: string, body: Record<string, unknown>, headers?: Record<string, string>) =>
    post(`/tasks/${id}/versions`, { channel: "linkedin", ...body }, operator, headers);

  it("accepts a write based on the latest version and on an empty task", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    const v1 = await save(t.id, { body: "v1", baseVersionId: null });
    expect(v1.status).toBe(201);
    const first = await parse(v1);
    const v2 = await save(t.id, { body: "v2", baseVersionId: first.id });
    expect(v2.status).toBe(201);
    expect((await parse(v2)).n).toBe(2);
  });

  it("refuses a write based on a superseded version, without creating one", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    const first = await parse(await save(t.id, { body: "v1" }));
    const second = await parse(await save(t.id, { body: "v2 by someone else" }));

    const stale = await save(t.id, { body: "v2 from a stale editor", baseVersionId: first.id });
    expect(stale.status).toBe(409);
    expect(stale.headers.get("content-type")).toContain("application/problem+json");
    const problem = await parse(stale);
    expect(problem).toMatchObject({ status: 409, title: "Stale content version" });
    expect(problem.detail).toContain(second.id);

    const versions = await parse(await h.request(`/tasks/${t.id}/versions`, {}, operator));
    expect(versions.map((v: { body: string }) => v.body)).toEqual(["v2 by someone else", "v1"]);
  });

  it("refuses null once the task has content, and keeps the legacy append when absent", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    expect((await save(t.id, { body: "v1" })).status).toBe(201);
    expect((await save(t.id, { body: "blind", baseVersionId: null })).status).toBe(409);
    expect((await save(t.id, { body: "legacy append" })).status).toBe(201);
    const writes = await h.db.select().from(auditEvent).where(eq(auditEvent.resourceId, t.id));
    const checked = writes.filter((w) => w.action === "content.version").map((w) => w.details?.baseChecked);
    expect(checked).toEqual([false, false]);
  });

  it("records in the audit trail whether the guard was used", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    expect((await save(t.id, { body: "v1", baseVersionId: null })).status).toBe(201);
    const [write] = await h.db.select().from(auditEvent).where(eq(auditEvent.resourceId, t.id)).then((rows) => rows.filter((r) => r.action === "content.version"));
    expect(write?.details).toMatchObject({ baseChecked: true });
  });

  it("replays an idempotent success even after the base became stale", async () => {
    const t = await createTask();
    expect((await move(t.id, "preparing", operator)).status).toBe(200);
    const key = { "idempotency-key": `guard-${t.id}` };
    const once = await save(t.id, { body: "v1", baseVersionId: null }, key);
    expect(once.status).toBe(201);
    const again = await save(t.id, { body: "v1", baseVersionId: null }, key);
    expect(again.status).toBe(201);
    expect((await parse(again)).id).toBe((await parse(once)).id);
  });

  it("rejects a malformed base version id", async () => {
    const t = await createTask();
    expect((await save(t.id, { body: "x", baseVersionId: "not-a-uuid" })).status).toBe(400);
  });
});
