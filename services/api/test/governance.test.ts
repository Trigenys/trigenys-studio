import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent } from "../src/db/schema.ts";
import { integrationStatus } from "../src/integrations/registry.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let operator: string;
let operatorId: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  operator = await h.signIn("op@example.com", "Opal");
  operatorId = await h.userIdOf(operator);
  // Three audited grants, then one denied attempt by the operator.
  for (const role of ["operator", "reviewer"] as const) {
    const res = await h.request(
      "/roles",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: operatorId, role }) },
      admin,
    );
    expect(res.status).toBe(201);
  }
  await h.request("/roles", {}, operator);
});

afterAll(() => h.close());

describe("GET /audit-events", () => {
  it("is reserved to global administrators", async () => {
    expect((await h.request("/audit-events")).status).toBe(401);
    expect((await h.request("/audit-events", {}, operator)).status).toBe(403);
  });

  it("returns events newest first with the actor resolved", async () => {
    const page = await json(await h.request("/audit-events?action=role.grant", {}, admin));
    expect(page.items).toHaveLength(2);
    expect(page.items.map((e: { details: { role?: string } | null; resourceType: string }) => e.resourceType)).toEqual(["role", "role"]);
    expect(page.items[0].actor).toMatchObject({ name: "Root", email: "root@example.com" });
    expect(Date.parse(page.items[0].at)).toBeGreaterThanOrEqual(Date.parse(page.items[1].at));
    expect(page.nextCursor).toBeNull();
  });

  it("filters by action prefix, outcome and actor", async () => {
    const roles = await json(await h.request("/audit-events?action=role.", {}, admin));
    expect(roles.items.every((e: { action: string }) => e.action.startsWith("role."))).toBe(true);
    const denied = await json(await h.request(`/audit-events?outcome=denied&actorId=${operatorId}`, {}, admin));
    expect(denied.items.length).toBeGreaterThanOrEqual(1);
    expect(denied.items.every((e: { outcome: string; actor: { id: string } }) => e.outcome === "denied" && e.actor.id === operatorId)).toBe(true);
  });

  it("pages with a stable cursor and no duplicates", async () => {
    // Same timestamp for several rows: the id breaks the tie.
    const at = new Date("2026-01-01T00:00:00.000Z");
    await h.db.insert(auditEvent).values(
      ["a", "b", "c"].map((n) => ({ at, action: "test.same", resourceType: "test", resourceId: n, outcome: "allowed" as const })),
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `/audit-events?action=test.same&limit=1${cursor ? `&cursor=${cursor}` : ""}`;
      const page = await json(await h.request(query, {}, admin));
      seen.push(...page.items.map((e: { resourceId: string }) => e.resourceId));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.sort()).toEqual(["a", "b", "c"]);
  });

  it("rejects a forged cursor and bounds the page size", async () => {
    expect((await h.request("/audit-events?cursor=bm90LWEtY3Vyc29y", {}, admin)).status).toBe(400);
    expect((await h.request("/audit-events?limit=500", {}, admin)).status).toBe(400);
  });

  it("filters by time window", async () => {
    const page = await json(await h.request("/audit-events?action=test.same&to=2025-12-31T00:00:00Z", {}, admin));
    expect(page.items).toHaveLength(0);
  });
});

describe("GET /directory/members", () => {
  it("lists users with their grants for admins only", async () => {
    expect((await h.request("/directory/members", {}, operator)).status).toBe(403);
    const members = await json(await h.request("/directory/members", {}, admin));
    const opal = members.find((m: { email: string }) => m.email === "op@example.com");
    expect(opal).toMatchObject({ name: "Opal", userId: operatorId });
    expect(opal.grants.map((g: { role: string }) => g.role).sort()).toEqual(["operator", "reviewer"]);
    expect(opal.grants[0]).toMatchObject({ productId: null, source: "local" });
  });
});

describe("GET /integrations/status", () => {
  it("reports mode and readiness without exposing secrets", async () => {
    expect((await h.request("/integrations/status", {}, operator)).status).toBe(403);
    const status = await json(await h.request("/integrations/status", {}, admin));
    const byKind = Object.fromEntries(status.map((s: { kind: string }) => [s.kind, s]));
    expect(byKind.publisher).toEqual({ kind: "publisher", mode: "mock", ready: true, problem: null });
    expect(status).toHaveLength(8);
  });

  it("flags a live connector missing its configuration by name only", () => {
    const byKind = Object.fromEntries(
      integrationStatus({ INTEGRATION_LLM_MODE: "live", INTEGRATION_MEDIA_MODE: "live" } as never).map((s) => [s.kind, s]),
    );
    expect(byKind.llm).toMatchObject({ mode: "live", ready: false });
    expect(byKind.llm!.problem).toContain("ANTHROPIC_API_KEY");
    expect(byKind.media).toMatchObject({ mode: "live", ready: false });
    const ready = integrationStatus({ INTEGRATION_LLM_MODE: "live", ANTHROPIC_API_KEY: "sk-test-secret" } as never);
    expect(ready.find((s) => s.kind === "llm")).toEqual({ kind: "llm", mode: "live", ready: true, problem: null });
    expect(JSON.stringify(ready)).not.toContain("sk-test-secret");
  });
});
