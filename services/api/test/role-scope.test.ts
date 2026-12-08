import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { product, roleAssignment } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

// A product administrator administers its product, never the organisation:
// no global grant, no other product, no organisation-wide settings.
let h: Harness;
let root: string;
let scoped: string;
let member: string;

const json = { "content-type": "application/json" };
const send = (method: string, path: string, body: unknown, token: string) =>
  h.request(path, { method, headers: json, body: JSON.stringify(body) }, token);

beforeAll(async () => {
  h = await createHarness();
  root = await h.signIn("root@example.com");
  scoped = await h.signIn("scoped@example.com");
  member = await h.signIn("member@example.com");
  await h.db.insert(product).values([
    { id: "alpha", name: "Alpha" },
    { id: "beta", name: "Beta" },
  ]);
  await h.grant(await h.userIdOf(root), "admin");
  await h.grant(await h.userIdOf(scoped), "admin", "alpha");
});

afterAll(() => h.close());

describe("product administrators stay within their product", () => {
  it("cannot grant global or foreign-product roles, but can grant on their product", async () => {
    const memberId = await h.userIdOf(member);
    const scopedId = await h.userIdOf(scoped);
    expect((await send("POST", "/roles", { userId: scopedId, role: "admin", productId: null }, scoped)).status).toBe(403);
    expect((await send("POST", "/roles", { userId: scopedId, role: "admin" }, scoped)).status).toBe(403);
    expect((await send("POST", "/roles", { userId: memberId, role: "operator", productId: "beta" }, scoped)).status).toBe(403);
    expect((await send("POST", "/roles", { userId: memberId, role: "operator", productId: "alpha" }, scoped)).status).toBe(201);
  });

  it("cannot revoke a global grant or one on another product", async () => {
    const rows = await h.db.select().from(roleAssignment);
    const global = rows.find((r) => r.productId === null)!;
    const [beta] = await h.db
      .insert(roleAssignment)
      .values({ userId: await h.userIdOf(member), role: "reviewer", productId: "beta" })
      .returning();
    expect((await h.request(`/roles/${global.id}`, { method: "DELETE" }, scoped)).status).toBe(403);
    expect((await h.request(`/roles/${beta!.id}`, { method: "DELETE" }, scoped)).status).toBe(403);
  });

  it("cannot read every assignment, create products or sync the directory", async () => {
    expect((await h.request("/roles", {}, scoped)).status).toBe(403);
    expect((await h.request("/directory/members", {}, scoped)).status).toBe(403);
    expect((await send("POST", "/products", { id: "gamma", name: "Gamma" }, scoped)).status).toBe(403);
    expect((await h.request("/directory/sync", { method: "POST" }, scoped)).status).toBe(403);
  });

  it("still manages its own product, and a global administrator keeps every right", async () => {
    expect((await send("PATCH", "/products/alpha", { type: "PRODUCT" }, scoped)).status).toBe(200);
    expect((await send("PATCH", "/products/beta", { type: "PRODUCT" }, scoped)).status).toBe(403);
    expect((await h.request("/roles", {}, root)).status).toBe(200);
    expect((await send("POST", "/products", { id: "gamma", name: "Gamma" }, root)).status).toBe(201);
    expect((await send("POST", "/roles", { userId: await h.userIdOf(member), role: "admin", productId: null }, root)).status).toBe(201);
  });
});
