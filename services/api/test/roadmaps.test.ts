import { afterAll, beforeAll, expect, it } from "vitest";
import { product } from "../src/db/schema.ts";
import { RoadmapSnapshotSchema } from "../src/roadmaps/contract.ts";
import { roadmaps } from "../src/roadmaps/snapshots.ts";
import { createHarness, type Harness } from "./support/harness.ts";
let h: Harness;
let admin: string;
let scoped: string;
let operator: string;
beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("roadmap-admin@example.com");
  scoped = await h.signIn("roadmap-scoped@example.com");
  operator = await h.signIn("roadmap-operator@example.com");
  await h.db.insert(product).values({ id: "insight", name: "Insight" });
  await h.grant(await h.userIdOf(admin), "admin");
  await h.grant(await h.userIdOf(scoped), "admin", "insight");
  await h.grant(await h.userIdOf(operator), "operator");
});
afterAll(() => h.close());
it("validates the complete dated SchoolOS snapshot and unique identifiers", () => {
  for (const r of roadmaps) {
    expect(RoadmapSnapshotSchema.safeParse(r).success).toBe(true);
    expect(new Set(r.phases.map(p => p.id)).size).toBe(r.phases.length);
    const tasks = r.phases.flatMap(p => p.tasks);
    expect(new Set(tasks.map(t => t.id)).size).toBe(tasks.length);
  }
  expect(roadmaps.find(r => r.id === "schoolos")?.phases).toHaveLength(12);
});
it("exposes snapshots only to global administrators, with private no-store", async () => {
  expect((await h.request("/roadmaps")).status).toBe(401);
  expect((await h.request("/roadmaps", {}, scoped)).status).toBe(403);
  expect((await h.request("/roadmaps", {}, operator)).status).toBe(403);
  const res = await h.request("/roadmaps", {}, admin);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(await res.json()).toEqual(roadmaps);
});
