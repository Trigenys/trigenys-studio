import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, deliverable, deliverableValidation, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let author: string;
let authorId: string;
let reviewer: string;
let outsider: string;
let stranger: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const json = (res: Response): Promise<Json> => res.json();

const send = (method: string, path: string, body: unknown, token: string, headers: Record<string, string> = {}) =>
  h.request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }, token);
const create = async (over: Record<string, unknown> = {}): Promise<Json> => {
  const res = await send("POST", "/deliverables", { productId: "alpha", title: "Export", criteria: [{ label: "Exports a file", proof: "Run 12" }], ...over }, author);
  expect(res.status).toBe(201);
  return json(res);
};
const validate = (id: string, body: unknown, token = reviewer, headers = {}) => send("POST", `/deliverables/${id}/validate`, body, token, headers);

beforeAll(async () => {
  h = await createHarness();
  await h.db.insert(product).values([{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }]);
  author = await h.signIn("author@example.com", "Ada");
  authorId = await h.userIdOf(author);
  // Holds both roles: only the four-eyes rule can stop this person.
  await h.grant(authorId, "admin", "alpha");
  reviewer = await h.signIn("rev@example.com", "Rex");
  await h.grant(await h.userIdOf(reviewer), "reviewer", "alpha");
  outsider = await h.signIn("beta@example.com", "Bea");
  await h.grant(await h.userIdOf(outsider), "admin", "beta");
  stranger = await h.signIn("none@example.com", "Nil");
});
afterAll(() => h.close());

describe("reading", () => {
  it("scopes the list and the detail to the caller's products", async () => {
    const d = await create({ title: "Scoped" });
    expect((await h.request("/deliverables")).status).toBe(401);
    expect((await h.request("/deliverables", {}, stranger)).status).toBe(403);
    expect(await json(await h.request("/deliverables", {}, outsider))).toEqual([]);
    expect(await json(await h.request("/deliverables?productId=alpha", {}, outsider))).toEqual([]);
    expect((await h.request(`/deliverables/${d.id}`, {}, outsider)).status).toBe(403);
    expect((await h.request(`/deliverables/${crypto.randomUUID()}`, {}, reviewer)).status).toBe(404);
    expect((await h.request("/deliverables/not-a-uuid", {}, reviewer)).status).toBe(404);
    expect(await json(await h.request(`/deliverables/${d.id}`, {}, reviewer))).toEqual(d);
  });

  it("pages without losing deliverables that share a timestamp", async () => {
    const createdAt = new Date("2020-01-01T00:00:00.000Z");
    const metadata = { version: null, commit: null, e2eScenarios: null, p95LatencyMs: null };
    await h.db.insert(deliverable).values(
      ["a", "b", "c"].map((title) => ({ productId: "beta", title, criteria: [{ label: "x", proof: null }], steps: ["Validation"], metadata, createdAt })),
    );
    const seen: string[] = [];
    let cursor = "";
    for (let i = 0; i < 4; i++) {
      const page = await json(await h.request(`/deliverables?limit=1${cursor}`, {}, outsider));
      if (!page.length) break;
      seen.push(page[0].title);
      cursor = `&before=${encodeURIComponent(page[0].createdAt)}&beforeId=${page[0].id}`;
    }
    expect(seen.sort()).toEqual(["a", "b", "c"]);
  });
});

describe("evidence", () => {
  it("derives met and ready from proofs, and never takes a CI state from the client", async () => {
    const d = await create({
      criteria: [{ label: "Proven", proof: "Run 12" }, { label: "Open" }],
      pullRequests: [{ repository: "acme/app", number: 3, title: "feat", ci: "success" }],
    });
    expect(d.criteria.map((x: Json) => x.met)).toEqual([true, false]);
    expect(d.pullRequests[0].ci).toBe("pending");
    expect(d).toMatchObject({ ready: false, status: "in_review", version: 1, metadata: { version: null, commit: null } });
    expect((await validate(d.id, { version: 1, decision: "approved" })).status).toBe(409);
  });

  it("is limited to writers of the product", async () => {
    const body = { productId: "alpha", title: "t", criteria: [{ label: "x" }] };
    expect((await send("POST", "/deliverables", body, reviewer)).status).toBe(403);
    expect((await send("POST", "/deliverables", body, outsider)).status).toBe(403);
    expect((await send("POST", "/deliverables", { ...body, criteria: [] }, author)).status).toBe(400);
    const d = await create();
    expect((await send("PATCH", `/deliverables/${d.id}`, { version: 1, title: "x" }, outsider)).status).toBe(403);
  });

  it("replays a creation sent twice with the same key", async () => {
    const body = { productId: "alpha", title: "Once", criteria: [{ label: "x" }] };
    const headers = { "idempotency-key": "create-once" };
    const [a, b] = [await send("POST", "/deliverables", body, author, headers), await send("POST", "/deliverables", body, author, headers)];
    expect((await json(a)).id).toBe((await json(b)).id);
    expect(await h.db.select().from(deliverable).where(eq(deliverable.title, "Once"))).toHaveLength(1);
  });
});

describe("sign-off", () => {
  it("accepts once every step is approved, then freezes the deliverable", async () => {
    const d = await create({ steps: ["Security", "Direction"] });
    const first = await json(await validate(d.id, { version: 1, decision: "approved" }));
    expect(first).toMatchObject({ status: "in_review", version: 1 });
    expect(first.validations).toMatchObject([
      { step: "Security", outcome: "approved", by: { name: "Rex" } },
      { step: "Direction", outcome: "pending", by: null, at: null },
    ]);
    expect((await validate(d.id, { version: 1, decision: "approved", step: "Security" })).status).toBe(409);
    expect((await validate(d.id, { version: 1, decision: "approved", step: "Nope" })).status).toBe(422);
    expect((await json(await validate(d.id, { version: 1, decision: "approved", step: "Direction" }))).status).toBe("accepted");
    expect((await send("PATCH", `/deliverables/${d.id}`, { version: 1, title: "late" }, author)).status).toBe(409);
    expect((await validate(d.id, { version: 1, decision: "rejected", comment: "late" })).status).toBe(409);
  });

  it("forbids deciding on evidence one has changed, and audits the attempt", async () => {
    const d = await create();
    expect((await validate(d.id, { version: 1, decision: "approved" }, author)).status).toBe(403);
    expect((await validate(d.id, { version: 1, decision: "approved" }, outsider)).status).toBe(403);
    const rows = await h.db.select().from(auditEvent).where(eq(auditEvent.resourceId, d.id));
    expect(rows).toContainEqual(expect.objectContaining({ actorId: authorId, outcome: "denied", details: { reason: "self-approval" } }));
    expect(await h.db.select().from(deliverableValidation).where(eq(deliverableValidation.deliverableId, d.id))).toHaveLength(0);
  });

  it("drops earlier sign-offs when the evidence changes", async () => {
    const d = await create({ steps: ["Security", "Direction"] });
    await validate(d.id, { version: 1, decision: "approved" });
    const changed = await json(await send("PATCH", `/deliverables/${d.id}`, { version: 1, metadata: { commit: "a8f31c9" } }, author));
    expect(changed).toMatchObject({ version: 2, status: "in_review", metadata: { commit: "a8f31c9", version: null } });
    expect(changed.validations.map((v: Json) => v.outcome)).toEqual(["pending", "pending"]);
    expect((await validate(d.id, { version: 1, decision: "approved" })).status).toBe(409);
    expect((await send("PATCH", `/deliverables/${d.id}`, { version: 1, title: "stale" }, author)).status).toBe(409);
  });

  it("needs a comment to reject, and returns to review once corrected", async () => {
    const d = await create();
    expect((await validate(d.id, { version: 1, decision: "rejected" })).status).toBe(400);
    const rejected = await json(await validate(d.id, { version: 1, decision: "rejected", comment: "Wrong file" }));
    expect(rejected).toMatchObject({ status: "rejected", validations: [{ outcome: "rejected", comment: "Wrong file" }] });
    const fixed = await json(await send("PATCH", `/deliverables/${d.id}`, { version: 1, criteria: [{ label: "Exports a file", proof: "Run 13" }] }, author));
    expect(fixed).toMatchObject({ status: "in_review", version: 2 });
  });

  it("records a single decision when the same step is decided twice at once", async () => {
    const d = await create();
    const statuses = (await Promise.all([1, 2].map(() => validate(d.id, { version: 1, decision: "approved" })))).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 409]);
    expect(await h.db.select().from(deliverableValidation).where(eq(deliverableValidation.deliverableId, d.id))).toHaveLength(1);
  });
});
