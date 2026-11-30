import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, watchAction, watchReport } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";
import { radarReport } from "./support/watch-fixture.ts";

let h: Harness;
let admin: string;
let operator: string;

const json = { "content-type": "application/json" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const post = (path: string, body: unknown, token: string) =>
  h.request(path, { method: "POST", headers: json, body: JSON.stringify(body) }, token);
const get = async (path: string, token = admin) => parse(await h.request(path, {}, token));
const ingestAudits = async () => (await h.db.select().from(auditEvent).where(eq(auditEvent.action, "watch.ingest"))).length;

let seq = 0;
const callTool = async (name: string, args: unknown, token: string) => {
  const res = await h.request(
    "/mcp",
    {
      method: "POST",
      headers: { ...json, accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: "tools/call", params: { name, arguments: args } }),
    },
    token,
  );
  expect(res.status).toBe(200);
  return (await parse(res)).result as { isError?: boolean; content: { text: string }[] };
};

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("admin@example.com");
  operator = await h.signIn("operator@example.com");
  await h.grant(await h.userIdOf(admin), "admin");
  await h.grant(await h.userIdOf(operator), "operator");
});
afterAll(() => h.close());

describe("ingestion", () => {
  it("creates the report with its sections and priority actions", async () => {
    const res = await post("/watch/reports", radarReport(), admin);
    expect(res.status).toBe(201);
    const { outcome, report } = await parse(res);
    expect(outcome).toBe("created");
    expect(report.version).toBe(1);
    expect(report.periodStart).toBe("2026-11-27");
    expect(report.counters).toHaveLength(4);
    expect(report.sections.map((s: { title: string }) => s.title)).toContain("Missions et prospects Trigenys");
    const emuc = report.sections[1].items[0];
    expect(emuc).toMatchObject({ kind: "prospect", organization: "EMUC", dueOn: "2026-12-18", status: "contact envoyé", amount: { value: 4000000, currency: "XAF" } });
    expect(report.actions.map((a: { title: string; status: string }) => [a.title, a.status])).toEqual([
      ["Relancer EMUC avant le 18/12", "open"],
      ["Candidater au pre-seed Madica", "open"],
      ["S'inscrire au Science HackDay de Douala", "open"],
    ]);
  });

  it("is a no-op when the same report is sent again: one report, no write, no audit", async () => {
    const audits = await ingestAudits();
    const [before] = await h.db.select().from(watchReport);
    const res = await post("/watch/reports", radarReport(), admin);
    expect(res.status).toBe(200);
    const body = await parse(res);
    expect(body.outcome).toBe("unchanged");
    expect(body.report.version).toBe(1);
    expect(body.report.actions).toHaveLength(3);
    const rows = await h.db.select().from(watchReport);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.updatedAt.toISOString()).toBe(before!.updatedAt.toISOString());
    expect(await h.db.select().from(watchAction)).toHaveLength(3);
    expect(await ingestAudits()).toBe(audits);
  });

  it("treats key order and whitespace-only differences as the same report", async () => {
    const reordered = Object.fromEntries(Object.entries(radarReport()).reverse());
    const body = await parse(await post("/watch/reports", { ...reordered, title: "  Radar emploi & Trigenys " }, admin));
    expect(body.outcome).toBe("unchanged");
  });

  it("lists the report with its action counts", async () => {
    const list = await get("/watch/reports");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ source: "radar-emploi-trigenys", reportDate: "2026-11-28", actionsOpen: 3, actionsTotal: 3 });
    const open = await get("/watch/actions?status=open");
    expect(open.map((a: { dueOn: string | null }) => a.dueOn)).toEqual(["2026-12-01", "2026-12-18", null]);
    expect(open[0].report.reportDate).toBe("2026-11-28");
  });
});

describe("actions", () => {
  it("marks an action done, idempotently, and keeps it through a changed re-send", async () => {
    const [report] = await get("/watch/reports");
    const full = await get(`/watch/reports/${report.id}`);
    const madica = full.actions.find((a: { title: string }) => a.title.includes("Madica"));
    const done = await post(`/watch/actions/${madica.id}/status`, { status: "done" }, admin);
    expect(done.status).toBe(200);
    expect((await parse(done)).completedAt).toBeTruthy();
    const audits = async () => (await h.db.select().from(auditEvent).where(eq(auditEvent.action, "watch.action.status"))).length;
    const count = await audits();
    expect((await parse(await post(`/watch/actions/${madica.id}/status`, { status: "done" }, admin))).status).toBe("done");
    expect(await audits()).toBe(count);

    // The agent re-sends the day with one action dropped, one renamed by case
    // and accents only, one new: the done action stays, nothing duplicates.
    const changed = radarReport();
    changed.counters[1] = { label: "Contacts commerciaux", value: 2 };
    changed.actions = [
      { title: "relancer emuc avant le 18/12", dueOn: "2026-12-18" },
      { title: "Préparer le dossier Founder Institute", dueOn: "2026-12-10" },
    ];
    const res = await post("/watch/reports", changed, admin);
    expect(res.status).toBe(200);
    const { outcome, report: updated } = await parse(res);
    expect(outcome).toBe("updated");
    expect(updated.version).toBe(2);
    expect(updated.id).toBe(report.id);
    expect(updated.counters[1].value).toBe(2);
    const byTitle = Object.fromEntries(updated.actions.map((a: { title: string; status: string }) => [a.title, a.status]));
    expect(byTitle).toEqual({
      "relancer emuc avant le 18/12": "open",
      "Préparer le dossier Founder Institute": "open",
      "Candidater au pre-seed Madica": "done",
    });
    expect(await h.db.select().from(watchReport)).toHaveLength(1);
  });

  it("reopens an action", async () => {
    const [done] = await get("/watch/actions?status=done");
    const res = await parse(await post(`/watch/actions/${done.id}/status`, { status: "open" }, admin));
    expect(res).toMatchObject({ status: "open", completedAt: null, completedBy: null });
  });

  it("a new date makes a second report", async () => {
    const res = await post("/watch/reports", { ...radarReport(), reportDate: "2026-11-29" }, admin);
    expect(res.status).toBe(201);
    const list = await get("/watch/reports");
    expect(list.map((r: { reportDate: string }) => r.reportDate)).toEqual(["2026-11-29", "2026-11-28"]);
  });
});

describe("contract and access", () => {
  it("rejects non-web links, bad dates, bad slugs and duplicate actions", async () => {
    const bad = radarReport();
    (bad.sections[0]!.items[0] as { links: unknown[] }).links = [{ label: "x", url: "javascript:alert(1)" }];
    expect((await post("/watch/reports", bad, admin)).status).toBe(400);
    expect((await post("/watch/reports", { ...radarReport(), reportDate: "28/11/2026" }, admin)).status).toBe(400);
    expect((await post("/watch/reports", { ...radarReport(), source: "Radar Emploi" }, admin)).status).toBe(400);
    expect((await post("/watch/reports", { ...radarReport(), periodStart: "2026-11-29" }, admin)).status).toBe(400);
    const dup = { ...radarReport(), reportDate: "2026-11-30", actions: [{ title: "Relancer" }, { title: "relancer" }] };
    expect((await post("/watch/reports", dup, admin)).status).toBe(400);
    expect(await h.db.select().from(watchReport).where(eq(watchReport.reportDate, "2026-11-30"))).toHaveLength(0);
  });

  it("is admin only", async () => {
    expect((await post("/watch/reports", radarReport(), operator)).status).toBe(403);
    expect((await h.request("/watch/reports", {}, operator)).status).toBe(403);
    expect((await h.request("/watch/actions", {}, operator)).status).toBe(403);
    expect((await h.request("/watch/reports")).status).toBe(401);
    expect((await h.request("/watch/reports/00000000-0000-4000-8000-000000000000", {}, admin)).status).toBe(404);
  });
});

describe("mcp", () => {
  it("ingests through the tool with the same idempotence and RBAC as the route", async () => {
    const report = { ...radarReport(), reportDate: "2026-12-01" };
    const first = await callTool("ingest_watch_report", report, admin);
    expect(first.isError).toBeFalsy();
    expect(JSON.parse(first.content[0]!.text).outcome).toBe("created");
    const again = await callTool("ingest_watch_report", report, admin);
    expect(JSON.parse(again.content[0]!.text).outcome).toBe("unchanged");
    expect(await h.db.select().from(watchReport).where(eq(watchReport.reportDate, "2026-12-01"))).toHaveLength(1);

    const actions = JSON.parse((await callTool("list_watch_actions", { status: "open" }, admin)).content[0]!.text);
    expect(actions.length).toBeGreaterThan(0);
    expect((await callTool("ingest_watch_report", report, operator)).isError).toBe(true);
  });
});
