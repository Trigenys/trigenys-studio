import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let productAdmin: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const json = (res: Response): Promise<Json> => res.json();
const send = (method: string, path: string, body: unknown, token = admin, headers: Record<string, string> = {}) =>
  h.request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }, token);
const dossier = { title: "Offline signature", summary: "Sign without a connection.", scope: ["alpha"] };

beforeAll(async () => {
  h = await createHarness();
  await h.db.insert(product).values([{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }]);
  admin = await h.signIn("admin@example.com", "Ada");
  await h.grant(await h.userIdOf(admin), "admin");
  productAdmin = await h.signIn("alpha@example.com", "Pat");
  await h.grant(await h.userIdOf(productAdmin), "admin", "alpha");
});
afterAll(() => h.close());

describe("R&D dossiers", () => {
  it("are reserved to global administrators", async () => {
    expect((await h.request("/rnd/dossiers")).status).toBe(401);
    expect((await h.request(`/rnd/dossiers/${crypto.randomUUID()}`, {}, productAdmin)).status).toBe(403);
    expect((await h.request("/rnd/dossiers", {}, productAdmin)).status).toBe(403);
    expect((await send("POST", "/rnd/dossiers", dossier, productAdmin)).status).toBe(403);
    expect((await send("PATCH", `/rnd/dossiers/${crypto.randomUUID()}`, { version: 1, title: "x" }, productAdmin)).status).toBe(403);
  });

  it("are created once per Idempotency-Key, with an unknown budget left null", async () => {
    const headers = { "idempotency-key": "rnd-create-1" };
    const first = await send("POST", "/rnd/dossiers", dossier, admin, headers);
    expect(first.status).toBe(201);
    const made = await json(first);
    expect(made).toMatchObject({ ...dossier, stage: "exploration", budgetXaf: null, benchmarks: [], version: 1 });
    expect(made).toMatchObject({ ownerId: null, ownerName: null, successCriterion: null, architectureDecision: null });
    expect(await json(await send("POST", "/rnd/dossiers", dossier, admin, headers))).toEqual(made);
    expect(await json(await h.request("/rnd/dossiers", {}, admin))).toEqual([made]);
    expect((await send("POST", "/rnd/dossiers", { ...dossier, scope: ["alpha", "ghost"] })).status).toBe(404);
  });

  it("change under an optimistic version and leave an audit trail", async () => {
    const made = await json(await send("POST", "/rnd/dossiers", dossier));
    const path = `/rnd/dossiers/${made.id}`;
    const change = { version: 1, stage: "prototype", budgetXaf: 3_000_000_000, benchmarks: [{ label: "Sync rate", result: null }] };
    const updated = await send("PATCH", path, change);
    expect(updated.status).toBe(200);
    expect(await json(updated)).toMatchObject({ stage: "prototype", budgetXaf: 3_000_000_000, title: dossier.title, version: 2 });
    expect((await send("PATCH", path, { version: 1, title: "Stale" })).status).toBe(409);
    expect((await send("PATCH", path, { version: 2 })).status).toBe(400);
    expect((await send("PATCH", path, { version: 2, scope: ["ghost"] })).status).toBe(404);
    expect((await send("PATCH", `/rnd/dossiers/${crypto.randomUUID()}`, { version: 1, title: "x" })).status).toBe(404);
    const actions = (await h.db.select().from(auditEvent)).filter((e) => e.resourceId === made.id).map((e) => e.action);
    expect(actions).toEqual(["rnd.create", "rnd.update"]);
  });

  it("name an owner, a success criterion and an architecture decision, and are read one by one", async () => {
    const ownerId = await h.userIdOf(admin);
    const stated = {
      ownerId,
      successCriterion: "A signature made offline is verified on reconnection.",
      architectureDecision: { reference: "ADR 0016", url: "https://example.com/adr/0016" },
    };
    const made = await json(await send("POST", "/rnd/dossiers", { ...dossier, ...stated }));
    expect(made).toMatchObject({ ...stated, ownerName: "Ada" });
    const path = `/rnd/dossiers/${made.id}`;
    expect(await json(await h.request(path, {}, admin))).toEqual(made);
    expect((await json(await h.request("/rnd/dossiers", {}, admin))).find((d: Json) => d.id === made.id)).toEqual(made);
    expect((await h.request(`/rnd/dossiers/${crypto.randomUUID()}`, {}, admin)).status).toBe(404);

    const outsider = await h.userIdOf(productAdmin);
    expect((await send("POST", "/rnd/dossiers", { ...dossier, ownerId: outsider })).status).toBe(422);
    expect((await send("PATCH", path, { version: 1, ownerId: outsider })).status).toBe(422);
    expect((await send("PATCH", path, { version: 1, architectureDecision: { reference: "x", url: "javascript:alert(1)" } })).status).toBe(400);

    const cleared = await send("PATCH", path, { version: 1, ownerId: null, successCriterion: null, architectureDecision: null });
    expect(await json(cleared)).toMatchObject({ ownerId: null, ownerName: null, successCriterion: null, architectureDecision: null, version: 2 });
  });
});
