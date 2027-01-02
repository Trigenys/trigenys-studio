import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, automationRun, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let productAdmin: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const json = (res: Response): Promise<Json> => res.json();
const get = (path: string, token = admin) => h.request(path, {}, token);
const send = (method: string, path: string, body?: unknown, token = admin, headers: Record<string, string> = {}) =>
  h.request(
    path,
    { method, ...(body !== undefined && { body: JSON.stringify(body) }), headers: { "content-type": "application/json", ...headers } },
    token,
  );

beforeAll(async () => {
  h = await createHarness();
  await h.db.insert(product).values([{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }]);
  admin = await h.signIn("admin@example.com", "Ada");
  await h.grant(await h.userIdOf(admin), "admin");
  productAdmin = await h.signIn("alpha@example.com", "Pat");
  await h.grant(await h.userIdOf(productAdmin), "admin", "alpha");
});
afterAll(() => h.close());

// path, minimal creation, what the API must fill in, one change
const registers: [string, Json, Json, Json][] = [
  ["/crm/opportunities", { account: "ACME", summary: "Payroll", stage: "prospect" }, { amountXaf: null, ownerName: null, productName: null, quotes: [], risks: [] }, { stage: "active" }],
  ["/crm/tenders", { title: "Archive", buyer: "City", status: "watching" }, { deadline: null, amountXaf: null }, { deadline: "2027-03-01" }],
  ["/watch/signals", { title: "New port", sector: "Logistics", source: "Press", status: "to_qualify" }, { city: null, url: null }, { status: "qualified" }],
  ["/watch/competitors", { title: "Other", sector: "HR", position: "Leader", tone: "warn" }, { facts: [] }, { facts: [{ label: "Price", value: null }] }],
  ["/finance/entries", { month: "2026-12", productId: "alpha" }, { revenueXaf: null, productName: "Alpha" }, { revenueXaf: 500 }],
  ["/finance/subscriptions", { label: "Hosting" }, { monthlyXaf: null }, { monthlyXaf: 6000 }],
  ["/ai/agents", { name: "Writer", mission: "Drafts", rule: "Human approval", status: "planned" }, { supervisorId: null, supervisorName: null }, { status: "active" }],
  ["/ai/playbooks", { title: "Posts", agentName: "Writer", revision: "1.0" }, { url: null }, { revision: "1.1" }],
  ["/ai/guardrails", { label: "No send without approval", enforced: true }, { monthlyCapXaf: null }, { enforced: false }],
  ["/engineering/adrs", { reference: "ADR 1", title: "One database", status: "proposed" }, { productId: null, decidedAt: null }, { status: "accepted" }],
];

describe.each(registers)("register %s", (path, creation, filled, change) => {
  it("is reserved to administrators", async () => {
    expect((await h.request(path)).status).toBe(401);
    if (path.startsWith("/watch/")) return; // follows the existing watch.* policy, covered by its own tests
    const id = crypto.randomUUID();
    expect((await get(path, productAdmin)).status).toBe(403);
    expect((await get(`${path}/${id}`, productAdmin)).status).toBe(403);
    expect((await send("POST", path, creation, productAdmin)).status).toBe(403);
    expect((await send("PATCH", `${path}/${id}`, { version: 1, ...change }, productAdmin)).status).toBe(403);
    expect((await send("DELETE", `${path}/${id}?version=1`, undefined, productAdmin)).status).toBe(403);
  });

  it("creates once per key, changes and deletes under version, and audits each write", async () => {
    const headers = { "idempotency-key": `create-${path}` };
    const res = await send("POST", path, creation, admin, headers);
    expect(res.status).toBe(201);
    const made = await json(res);
    expect(made).toMatchObject({ ...creation, ...filled, version: 1 });
    expect(made).not.toHaveProperty("createdBy");
    expect(await json(await send("POST", path, creation, admin, headers))).toEqual(made);
    expect(await json(await get(path))).toEqual([made]);

    const item = `${path}/${made.id}`;
    expect((await send("PATCH", item, { version: 1 })).status).toBe(400);
    expect((await send("PATCH", item, { version: 1, nope: 1 })).status).toBe(400);
    const changed = await json(await send("PATCH", item, { version: 1, ...change }));
    expect(changed).toMatchObject({ ...creation, ...change, version: 2 });
    expect(await json(await get(item))).toEqual(changed);
    expect((await send("PATCH", item, { version: 1, ...change })).status).toBe(409);

    expect((await send("DELETE", `${item}?version=1`)).status).toBe(409);
    expect((await send("DELETE", `${item}?version=2`)).status).toBe(204);
    expect((await get(item)).status).toBe(404);
    expect((await send("PATCH", item, { version: 2, ...change })).status).toBe(404);
    const trail = await h.db.select().from(auditEvent).where(eq(auditEvent.resourceId, made.id));
    expect(trail.map((e) => e.action.split(".")[1]).sort()).toEqual(["create", "delete", "update"]);
    expect(trail.find((e) => e.action.endsWith(".delete"))?.details).toMatchObject({ deleted: change });
  });
});

describe("references", () => {
  it("refuse an unknown product and a person who is not a global administrator", async () => {
    const base = { account: "ACME", summary: "x", stage: "prospect" };
    expect((await send("POST", "/crm/opportunities", { ...base, productId: "ghost" })).status).toBe(404);
    expect((await send("POST", "/crm/opportunities", { ...base, ownerId: await h.userIdOf(productAdmin) })).status).toBe(422);
    const made = await json(await send("POST", "/crm/opportunities", { ...base, ownerId: await h.userIdOf(admin), productId: "beta" }));
    expect(made).toMatchObject({ ownerName: "Ada", productName: "Beta" });
    await send("DELETE", `/crm/opportunities/${made.id}?version=1`);
  });

  it("refuse links that are not https", async () => {
    const res = await send("POST", "/ai/playbooks", { title: "x", agentName: "y", revision: "1", url: "javascript:alert(1)" });
    expect(res.status).toBe(400);
  });
});

describe("finance overview", () => {
  it("says nothing is known rather than zero", async () => {
    expect(await json(await get("/finance/overview"))).toEqual({
      month: null, pipelineXaf: null, revenueXaf: null, infraCostXaf: null, subscriptionsXaf: null, products: [],
    });
    expect((await get("/finance/overview", productAdmin)).status).toBe(403);
  });

  it("computes the latest month, margins, open pipeline and subscriptions", async () => {
    await send("POST", "/finance/entries", { month: "2026-11", productId: "alpha", revenueXaf: 9 });
    await send("POST", "/finance/entries", { month: "2026-12", productId: "alpha", revenueXaf: 1000, infraCostXaf: 300 });
    await send("POST", "/finance/entries", { month: "2026-12", productId: "beta", infraCostXaf: 50 });
    const duplicate = await send("POST", "/finance/entries", { month: "2026-12", productId: "beta" });
    expect(duplicate.status).toBe(409);
    expect((await json(duplicate)).title).toContain("already has an entry");
    await send("POST", "/finance/subscriptions", { label: "a", monthlyXaf: 70 });
    for (const [stage, amountXaf] of [["prospect", 5], ["quote_sent", 7], ["active", 100], ["lost", 1000]] as const)
      await send("POST", "/crm/opportunities", { account: stage, summary: "x", stage, amountXaf });
    const view = await json(await get("/finance/overview"));
    expect(view).toMatchObject({ month: "2026-12", pipelineXaf: 12, revenueXaf: 1000, infraCostXaf: 350, subscriptionsXaf: 70 });
    expect(view.products.map((p: Json) => [p.productName, p.marginXaf])).toEqual([["Alpha", 700], ["Beta", null]]);
    expect(await json(await get("/finance/overview?month=2026-11"))).toMatchObject({ month: "2026-11", revenueXaf: 9, infraCostXaf: null });
  });
});

describe("dependency matrix", () => {
  const cell = "/portfolio/dependencies/alpha/Trigenys%20Auth";
  it("sets, changes and clears a cell, and writes nothing when already there", async () => {
    expect((await send("PUT", cell, { state: "active" }, productAdmin)).status).toBe(403);
    expect((await send("PUT", "/portfolio/dependencies/ghost/Auth", { state: "active" })).status).toBe(404);
    for (const state of ["planned", "active", "active"]) expect((await send("PUT", cell, { state })).status).toBe(204);
    expect(await json(await get("/portfolio/dependencies"))).toEqual([
      { productId: "alpha", productName: "Alpha", service: "Trigenys Auth", state: "active" },
    ]);
    for (const state of [null, null]) expect((await send("PUT", cell, { state })).status).toBe(204);
    expect(await json(await get("/portfolio/dependencies"))).toEqual([]);
    const trail = await h.db.select().from(auditEvent).where(eq(auditEvent.action, "portfolio_dependency.set"));
    expect(trail.filter((e) => e.outcome === "allowed")).toHaveLength(3);
  });
});

describe("infrastructure overview", () => {
  it("reports measured values and the last 24 hours of automations", async () => {
    const at = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    await h.db.insert(automationRun).values([
      { key: "sync", startedAt: at(30), finishedAt: at(30), outcome: "failure", error: "old" },
      { key: "sync", startedAt: at(2), finishedAt: at(2), outcome: "failure", error: "x" },
      { key: "sync", startedAt: at(1), finishedAt: at(1), outcome: "success" },
    ]);
    expect((await get("/infrastructure/overview", productAdmin)).status).toBe(403);
    const view = await json(await get("/infrastructure/overview"));
    expect(view.automations).toMatchObject([{ key: "sync", runs: 2, failures: 1, lastOutcome: "success" }]);
    expect(view.database.sizeBytes).toBeGreaterThan(0);
    expect(view.api.deployedAt).toBeNull();
    expect(view.integrations.length).toBeGreaterThan(0);
  });
});
