import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, userPreference } from "../src/db/schema.ts";
import { canonicalTimeZone, isCurrency } from "../src/routes/preferences.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let alice: string;
let bob: string;
let aliceId: string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const patch = (body: unknown, token: string) =>
  h.request("/me/preferences", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, token);
const audits = () => h.db.select().from(auditEvent).where(eq(auditEvent.action, "preferences.update"));
const defaults = { timeZone: "Africa/Douala", currency: "XAF" };

beforeAll(async () => {
  h = await createHarness();
  alice = await h.signIn("alice@example.com");
  bob = await h.signIn("bob@example.com");
  aliceId = await h.userIdOf(alice);
});

afterAll(() => h.close());

describe("validators", () => {
  it("canonicalises IANA zones and refuses offsets and unknown names", () => {
    expect(canonicalTimeZone("europe/paris")).toBe("Europe/Paris");
    expect(canonicalTimeZone("Africa/Douala")).toBe("Africa/Douala");
    expect(canonicalTimeZone("+01:00")).toBeNull();
    expect(canonicalTimeZone("Mars/Olympus")).toBeNull();
    expect(canonicalTimeZone("")).toBeNull();
  });

  it("accepts ISO 4217 codes only", () => {
    expect(isCurrency("XAF")).toBe(true);
    expect(isCurrency("EUR")).toBe(true);
    expect(isCurrency("eur")).toBe(false);
    expect(isCurrency("ZZZ")).toBe(false);
  });
});

describe("/me/preferences", () => {
  it("requires a session", async () => {
    expect((await h.request("/me/preferences")).status).toBe(401);
    expect((await h.request("/me/preferences", { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
  });

  it("returns the organisation defaults when nothing is stored, without writing", async () => {
    expect(await parse(await h.request("/me/preferences", {}, alice))).toEqual({ ...defaults, defaults });
    expect(await h.db.select().from(userPreference)).toHaveLength(0);
  });

  it("refuses unknown zones, currencies and fields", async () => {
    expect((await patch({ timeZone: "+01:00" }, alice)).status).toBe(400);
    expect((await patch({ timeZone: "Mars/Olympus" }, alice)).status).toBe(400);
    expect((await patch({ currency: "ZZZ" }, alice)).status).toBe(400);
    expect((await patch({ locale: "fr" }, alice)).status).toBe(400);
    expect(await audits()).toHaveLength(0);
  });

  it("stores the canonical choice, audits once and treats a replay as a no-op", async () => {
    const res = await patch({ timeZone: "europe/paris", currency: "EUR" }, alice);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await parse(res)).toEqual({ timeZone: "Europe/Paris", currency: "EUR", defaults });
    expect(await audits()).toHaveLength(1);
    const [row] = await audits();
    expect(row).toMatchObject({ actorId: aliceId, resourceType: "user_preference", resourceId: aliceId });

    expect(await parse(await patch({ timeZone: "Europe/Paris", currency: "EUR" }, alice))).toEqual({ timeZone: "Europe/Paris", currency: "EUR", defaults });
    expect(await audits()).toHaveLength(1);
  });

  it("keeps omitted fields, resets a field with null and isolates users", async () => {
    expect(await parse(await patch({ currency: null }, alice))).toEqual({ timeZone: "Europe/Paris", currency: "XAF", defaults });
    expect(await audits()).toHaveLength(2);
    expect(await parse(await h.request("/me/preferences", {}, alice))).toEqual({ timeZone: "Europe/Paris", currency: "XAF", defaults });
    expect(await parse(await h.request("/me/preferences", {}, bob))).toEqual({ ...defaults, defaults });
  });
});
