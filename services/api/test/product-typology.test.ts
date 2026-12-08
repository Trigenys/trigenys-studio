import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let operator: string;

const json = { "content-type": "application/json" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const send = (method: string, path: string, body: unknown, token: string) =>
  h.request(path, { method, headers: json, body: JSON.stringify(body) }, token);
const audits = () => h.db.select().from(auditEvent).where(eq(auditEvent.action, "product.manage"));

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("admin@example.com");
  operator = await h.signIn("operator@example.com");
  await h.grant(await h.userIdOf(admin), "admin");
  await h.grant(await h.userIdOf(operator), "operator", "legacy");
  // A product created before the typology existed stays unclassified.
  await h.db.insert(product).values({ id: "legacy", name: "Legacy" });
});

afterAll(() => h.close());

describe("product typology", () => {
  it("leaves existing products unclassified rather than guessing", async () => {
    const list = await parse(await h.request("/products", {}, admin));
    expect(list.find((p: { id: string }) => p.id === "legacy")).toMatchObject({ type: null });
  });

  it("accepts a type at creation and keeps creation idempotent", async () => {
    const res = await send("POST", "/products", { id: "notify", name: "Trigenys Notify", type: "SHARED_SERVICE" }, admin);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await parse(res)).toMatchObject({ id: "notify", type: "SHARED_SERVICE" });
    expect((await send("POST", "/products", { id: "notify", name: "Trigenys Notify" }, admin)).status).toBe(200);
    expect((await send("POST", "/products", { id: "notify", name: "Trigenys Notify", type: "SHARED_SERVICE" }, admin)).status).toBe(200);
    expect((await send("POST", "/products", { id: "notify", name: "Trigenys Notify", type: "MEDIA" }, admin)).status).toBe(409);
    expect((await send("POST", "/products", { id: "other", name: "Other", type: "SAAS" }, admin)).status).toBe(400);
  });

  it("classifies, audits once per real change and clears with null", async () => {
    expect((await send("PATCH", "/products/legacy", { type: "R_AND_D" }, operator)).status).toBe(403);
    expect((await send("PATCH", "/products/legacy", { type: "STARTUP" }, admin)).status).toBe(400);
    expect((await send("PATCH", "/products/legacy", {}, admin)).status).toBe(400);
    const before = (await audits()).length;
    expect(await parse(await send("PATCH", "/products/legacy", { type: "INTERNAL_PLATFORM" }, admin))).toMatchObject({ type: "INTERNAL_PLATFORM", seoMonitorUrl: null });
    expect(await parse(await send("PATCH", "/products/legacy", { type: "INTERNAL_PLATFORM" }, admin))).toMatchObject({ type: "INTERNAL_PLATFORM" });
    expect((await audits()).length).toBe(before + 1);
    // Changing one field leaves the other untouched.
    expect(await parse(await send("PATCH", "/products/legacy", { seoMonitorUrl: "https://seo.example/legacy" }, admin))).toMatchObject({
      type: "INTERNAL_PLATFORM",
      seoMonitorUrl: "https://seo.example/legacy",
    });
    expect(await parse(await send("PATCH", "/products/legacy", { type: null }, admin))).toMatchObject({ type: null, seoMonitorUrl: "https://seo.example/legacy" });
  });

  it("exposes the type on the portfolio", async () => {
    await send("PATCH", "/products/legacy", { type: "MEDIA" }, admin);
    const portfolio = await parse(await h.request("/portfolio", {}, admin));
    const entries = Array.isArray(portfolio) ? portfolio : portfolio.items ?? portfolio.products;
    expect(entries.find((p: { id: string }) => p.id === "legacy")).toMatchObject({ type: "MEDIA" });
  });
});
