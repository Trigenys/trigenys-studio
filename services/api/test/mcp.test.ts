import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reconcileAlerts } from "../src/alerts/reconcile.ts";
import { alert, delivery, product, socialAccount, task, taskTransition } from "../src/db/schema.ts";
import { TOOLS } from "../src/mcp/tools.ts";
import { createHarness, type Harness } from "./support/harness.ts";

// The MCP endpoint is a façade over the REST routes: every tool call must end
// with the same decision (status, policy, audit, idempotency) as the HTTP call
// it replays. These tests drive it with raw JSON-RPC, exactly like a client.

let h: Harness;
let admin: string;
let operator: string;
let reviewer: string;
let linkedin: string;

const json = { "content-type": "application/json" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (res: Response): Promise<any> => res.json();
const post = (path: string, body: unknown, token: string) =>
  h.request(path, { method: "POST", headers: json, body: JSON.stringify(body) }, token);

let seq = 0;
const rpc = (method: string, params: unknown, token?: string, headers: Record<string, string> = {}) =>
  h.request(
    "/mcp",
    {
      method: "POST",
      headers: { ...json, accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }),
    },
    token,
  );
const call = async (name: string, args: unknown, token: string) => {
  const res = await rpc("tools/call", { name, arguments: args }, token);
  expect(res.status, await res.clone().text()).toBe(200);
  const body = await parse(res);
  expect(body.error, JSON.stringify(body.error)).toBeUndefined();
  return body.result as { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: unknown };
};
const payload = (result: { content: { text: string }[] }) => JSON.parse(result.content[0]!.text);

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("admin@example.com");
  operator = await h.signIn("operator@example.com");
  reviewer = await h.signIn("reviewer@example.com");
  await h.grant(await h.userIdOf(admin), "admin");
  await h.grant(await h.userIdOf(operator), "operator", "insight");
  await h.grant(await h.userIdOf(reviewer), "reviewer");
  await h.db.insert(product).values([
    { id: "insight", name: "Trigenys Insight" },
    { id: "atelier", name: "Atelier Maître" },
  ]);
  const account = await post(
    "/social-accounts",
    { productId: "insight", channel: "linkedin", provider: "buffer", externalRef: "mock-linkedin-1", handle: "@trigenys", displayName: "Trigenys" },
    admin,
  );
  linkedin = (await parse(account)).id;
});
afterAll(() => h.close());

// A task of the insight product brought to awaiting_approval by the operator.
const awaitingTask = async (title = "Lancement") => {
  const t = await parse(await post("/tasks", { productId: "insight", type: "post", title }, operator));
  const move = (to: string) => post(`/tasks/${t.id}/transitions`, { to }, operator);
  expect((await move("preparing")).status).toBe(200);
  expect((await post(`/tasks/${t.id}/versions`, { channel: "linkedin", body: "Bonjour" }, operator)).status).toBe(201);
  for (const to of ["reviewing", "visuals", "awaiting_approval"]) expect((await move(to)).status).toBe(200);
  return t.id as string;
};
const taskState = async (id: string) => (await h.db.select({ state: task.state }).from(task).where(eq(task.id, id)))[0]!.state;

describe("transport", () => {
  it("requires a session and advertises bearer auth", async () => {
    const res = await rpc("tools/list", {});
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect(res.headers.get("content-type")).toBe("application/problem+json");
  });

  it("refuses browser origins outside the trusted list, accepts trusted ones", async () => {
    expect((await rpc("tools/list", {}, operator, { origin: "https://evil.example" })).status).toBe(403);
    expect((await rpc("tools/list", {}, operator, { origin: "http://localhost:5173" })).status).toBe(200);
  });

  it("accepts POST only", async () => {
    const res = await h.request("/mcp", { method: "GET", headers: { accept: "text/event-stream" } }, operator);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("passes the transport refusals through instead of a 500", async () => {
    const version = await rpc("tools/list", {}, operator, { "mcp-protocol-version": "1999-01-01" });
    expect(version.status).toBe(400);
    expect((await parse(version)).error.message).toContain("Unsupported protocol version");
    const accept = await rpc("tools/list", {}, operator, { accept: "text/html" });
    expect(accept.status).toBe(406);
    expect((await parse(accept)).jsonrpc).toBe("2.0");
  });

  it("initializes statelessly with JSON responses", async () => {
    const res = await rpc(
      "initialize",
      { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
      operator,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("mcp-session-id")).toBeNull();
    const body = await parse(res);
    expect(body.result.serverInfo.name).toBe("trigenys-studio");
    expect(body.result.capabilities.tools).toBeDefined();
  });

  it("lists every tool of the table with its annotations", async () => {
    const body = await parse(await rpc("tools/list", {}, reviewer));
    const names = body.result.tools.map((t: { name: string }) => t.name).sort();
    expect(names).toEqual([...TOOLS.map((t) => t.name)].sort());
    const schedule = body.result.tools.find((t: { name: string }) => t.name === "schedule_task");
    expect(schedule.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(schedule.inputSchema.required).toEqual(expect.arrayContaining(["taskId", "socialAccountId", "scheduledAt"]));
    const list = body.result.tools.find((t: { name: string }) => t.name === "list_tasks");
    expect(list.annotations.readOnlyHint).toBe(true);
  });

  it("reports invalid arguments as a tool error without touching a route", async () => {
    const res = await rpc("tools/call", { name: "schedule_task", arguments: { taskId: "x" } }, operator);
    const body = await parse(res);
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain("Invalid arguments for tool schedule_task");
    expect(await h.db.select().from(delivery)).toHaveLength(0);
  });
});

describe("tools replay the routes with the caller's rights", () => {
  it("reads tasks scoped like the REST route and returns structured content", async () => {
    const id = await awaitingTask("Visible");
    const rest = await parse(await h.request("/tasks?state=awaiting_approval", {}, operator));
    const mcp = await call("list_tasks", { state: "awaiting_approval" }, operator);
    expect(mcp.isError).toBeUndefined();
    expect(payload(mcp)).toEqual(rest);
    expect((mcp.structuredContent as { items: { id: string }[] }).items.map((t) => t.id)).toContain(id);
    const one = await call("get_task", { taskId: id }, operator);
    expect(payload(one)).toMatchObject({ id, state: "awaiting_approval" });
  });

  it("denies an operator the approval it cannot give over REST, with the same problem", async () => {
    const id = await awaitingTask("Pas pour moi");
    const rest = await post(`/tasks/${id}/approvals`, { decision: "approved" }, operator);
    expect(rest.status).toBe(403);
    const mcp = await call("decide_approval", { taskId: id, decision: "approved" }, operator);
    expect(mcp.isError).toBe(true);
    expect(payload(mcp)).toMatchObject({ status: 403, title: (await parse(rest)).title });
    expect(await taskState(id)).toBe("awaiting_approval");
  });

  it("manages social mappings through audited admin routes, without publishing", async () => {
    const args = { productId: "atelier", channel: "facebook", provider: "buffer", externalRef: "mcp-test-fb", handle: "test-page", displayName: "Test page", idempotencyKey: "mcp-map-account-1" };
    const denied = await call("create_social_account", args, operator);
    expect(denied.isError).toBe(true);
    expect(payload(denied).status).toBe(403);
    expect(payload(await call("create_social_account", args, reviewer)).status).toBe(403);
    const first = await call("create_social_account", args, admin);
    expect(first.isError).toBeUndefined();
    const account = payload(first);
    expect(account).toMatchObject({ productId: "atelier", channel: "facebook", provider: "buffer", externalRef: "mcp-test-fb" });
    expect(payload(await call("create_social_account", args, admin)).id).toBe(account.id);
    const rows = await h.db.select().from(socialAccount).where(eq(socialAccount.externalRef, args.externalRef));
    expect(rows).toHaveLength(1);
    expect(payload(await call("list_social_accounts", { productId: "atelier" }, operator))).toEqual([]);
    const changed = { socialAccountId: account.id, version: account.version, active: false };
    expect(payload(await call("update_social_account", changed, operator)).status).toBe(403);
    expect(payload(await call("update_social_account", changed, reviewer)).status).toBe(403);
    expect(payload(await call("update_social_account", changed, admin))).toMatchObject({ active: false, version: account.version + 1 });
    expect(payload(await call("update_social_account", { ...changed, active: true }, admin)).status).toBe(409);
    expect(await h.db.select().from(delivery).where(eq(delivery.socialAccountId, account.id))).toHaveLength(0);
  });

  it("walks approval, readiness and scheduling; the replay key makes scheduling idempotent", async () => {
    const id = await awaitingTask("À publier");
    const decided = await call("decide_approval", { taskId: id, decision: "approved", comment: "OK" }, reviewer);
    expect(decided.isError).toBeUndefined();
    expect(await taskState(id)).toBe("approved");

    const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
    const ready = await call("check_publish_readiness", { taskId: id, socialAccountId: linkedin, scheduledAt }, operator);
    expect(payload(ready).ready).toBe(true);

    const args = { taskId: id, socialAccountId: linkedin, scheduledAt, idempotencyKey: "mcp-plan-1" };
    const first = await call("schedule_task", args, operator);
    expect(first.isError).toBeUndefined();
    const second = await call("schedule_task", args, operator);
    expect(payload(second).id).toBe(payload(first).id);
    expect(await h.db.select().from(delivery).where(eq(delivery.taskId, id))).toHaveLength(1);
    expect(await taskState(id)).toBe("scheduled");

    const reviewerTry = await call("schedule_task", { ...args, idempotencyKey: "mcp-plan-2" }, reviewer);
    expect(reviewerTry.isError).toBe(true);
    expect(payload(reviewerTry).status).toBe(403);
  });

  it("drives a task from the brief to the review with tools only", async () => {
    const products = payload(await call("list_products", {}, operator));
    expect(products.map((p: { id: string }) => p.id)).toContain("insight");

    const created = payload(await call("create_task", { productId: "insight", type: "post", title: "Bout en bout" }, operator));
    const id = created.id as string;
    expect((await call("move_task", { taskId: id, to: "preparing" }, operator)).isError).toBeUndefined();

    const text = { taskId: id, channel: "linkedin", body: "Texte final", idempotencyKey: "mcp-text-1" };
    const saved = await call("save_content", text, operator);
    expect(saved.isError).toBeUndefined();
    expect(payload(await call("save_content", text, operator)).id).toBe(payload(saved).id);

    const detail = payload(await call("get_task", { taskId: id }, operator));
    expect(detail.latestVersion).toMatchObject({ body: "Texte final", channel: "linkedin" });
    const updated = await call("update_task", { taskId: id, version: detail.version, brief: "Angle : retours clients" }, operator);
    expect(payload(updated)).toMatchObject({ brief: "Angle : retours clients" });
    const stale = await call("update_task", { taskId: id, version: detail.version, title: "Trop tard" }, operator);
    expect(payload(stale).status).toBe(409);

    expect((await call("add_comment", { taskId: id, body: "Prêt pour relecture" }, operator)).isError).toBeUndefined();
    expect((await call("move_task", { taskId: id, to: "reviewing" }, operator)).isError).toBeUndefined();
    expect(await taskState(id)).toBe("reviewing");

    // Visuals replay the route too: without an approved brand kit it refuses.
    expect(Array.isArray(payload(await call("list_visual_formats", {}, operator)))).toBe(true);
    const visual = await call("render_visual", { taskId: id, formatId: "linkedin-square" }, operator);
    expect(visual.isError).toBe(true);
    expect([409, 422, 503]).toContain(payload(visual).status);
  });

  it("acknowledges alerts and reads the editorial report", async () => {
    const id = await awaitingTask("En attente depuis longtemps");
    await h.db
      .update(taskTransition)
      .set({ createdAt: new Date(Date.now() - 30 * 3_600_000) })
      .where(eq(taskTransition.taskId, id));
    await reconcileAlerts({ db: h.db, now: new Date() });
    const [row] = await h.db.select().from(alert).where(eq(alert.taskId, id));
    expect(row).toMatchObject({ kind: "approval_required", state: "open" });

    // Approval alerts are the reviewers' and admins' (parity with the route).
    expect(payload(await call("list_alerts", { state: "open" }, operator))).toEqual([]);
    const open = await call("list_alerts", { state: "open" }, reviewer);
    expect(payload(open).map((a: { id: string }) => a.id)).toContain(row!.id);
    const ack = await call("acknowledge_alert", { alertId: row!.id }, reviewer);
    expect(ack.isError).toBeUndefined();
    expect(payload(ack).state).toBe("acknowledged");

    const report = await call("get_editorial_report", { productId: "insight" }, reviewer);
    expect(report.isError).toBeUndefined();
    expect(payload(report).verified).toEqual([expect.objectContaining({ productId: "insight" })]);
  });
});

describe("official SDK client", () => {
  it("connects, lists tools and calls one through the stateless transport", async () => {
    // The client fetch is routed to the in-process app: same bytes a Worker would see.
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      fetch: async (url, init) => h.request(new URL(String(url)).pathname, init as RequestInit, operator),
    });
    const client = new Client({ name: "studio-test", version: "0" });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["list_tasks", "schedule_task"]));
      const result = await client.callTool({ name: "list_social_accounts", arguments: { productId: "insight" } });
      expect(result.isError).toBeFalsy();
      const items = (result.structuredContent as { items: { id: string }[] }).items;
      expect(items.map((a) => a.id)).toContain(linkedin);
    } finally {
      await client.close();
    }
  });
});

it("replays roadmap reads through REST authorization", async () => {
  expect((await call("list_roadmaps", {}, operator)).isError).toBe(true);
  const result = await call("list_roadmaps", {}, admin);
  expect(result.isError).not.toBe(true);
  // No upstream/cache binding in the MCP test harness; never fabricate a live result.
  expect(payload(result)).toEqual([]);
});

describe("save_content conflict guard", () => {
  it("refuses to overwrite a version saved in between, with the REST problem", async () => {
    const id = payload(await call("create_task", { productId: "insight", type: "post", title: "Conflit" }, operator)).id as string;
    expect((await call("move_task", { taskId: id, to: "preparing" }, operator)).isError).toBeUndefined();
    const first = payload(await call("save_content", { taskId: id, channel: "linkedin", body: "v1", baseVersionId: null }, operator));
    expect(first.n).toBe(1);
    expect((await call("save_content", { taskId: id, channel: "linkedin", body: "v2", baseVersionId: first.id }, operator)).isError).toBeUndefined();

    const stale = await call("save_content", { taskId: id, channel: "linkedin", body: "v2 bis", baseVersionId: first.id }, operator);
    expect(stale.isError).toBe(true);
    expect(stale.content[0]!.text).toContain("Stale content version");
  });
});

describe("V3 read tools", () => {
  it("replays the workspace reads (command center, inbox, search) under the caller's scope", async () => {
    await awaitingTask("Recherche MCP");
    const cockpit = payload(await call("get_command_center", {}, operator));
    expect(cockpit.tasks.open).toBeGreaterThan(0);
    const inbox = await call("list_inbox", { kind: "approval", limit: 10 }, reviewer);
    expect(inbox.isError).not.toBe(true);
    expect(payload(inbox).items.every((i: { kind: string }) => i.kind === "approval")).toBe(true);
    const found = payload(await call("search", { q: "Recherche MCP", types: ["task"] }, operator));
    expect(JSON.stringify(found)).toContain("Recherche MCP");
    expect((await call("search", { q: "x" }, operator)).isError).toBe(true);
  });

  it("keeps portfolio, AI operations, automations and audit behind the REST policies", async () => {
    const portfolio = payload(await call("get_portfolio", {}, operator));
    expect(portfolio.map((p: { id: string }) => p.id)).toEqual(["insight"]);
    expect(payload(await call("get_ai_operations", { days: 7 }, operator)).window.days).toBe(7);
    expect((await call("list_automations", {}, operator)).isError).toBe(true);
    expect(Array.isArray(payload(await call("list_automations", {}, admin)))).toBe(true);
    expect((await call("list_audit_events", {}, operator)).isError).toBe(true);
    const audit = payload(await call("list_audit_events", { action: "social_account.", limit: 5 }, admin));
    expect(audit.items.length).toBeGreaterThan(0);
    expect(audit.items.every((e: { action: string }) => e.action.startsWith("social_account."))).toBe(true);
  });

  it("lists and reads documents with the same scoping, without exposing file content", async () => {
    const pdf = { filename: "fiche.pdf", mime: "application/pdf", base64: Buffer.from("%PDF-1.4 fiche").toString("base64") };
    const created = await parse(await post("/documents", { productId: "insight", title: "Fiche produit", category: "product_sheet", file: pdf }, operator));
    await post("/documents", { productId: null, title: "Charte", file: { ...pdf, filename: "charte.pdf" } }, admin);
    await post("/documents", { productId: "atelier", title: "Atelier secret", file: { ...pdf, filename: "a.pdf" } }, admin);

    const mine = payload(await call("list_documents", {}, operator)).map((d: { title: string }) => d.title);
    expect(mine).toEqual(expect.arrayContaining(["Fiche produit", "Charte"]));
    expect(mine).not.toContain("Atelier secret");
    const org = payload(await call("list_documents", { organisation: true }, operator));
    expect(org.map((d: { title: string }) => d.title)).toEqual(["Charte"]);

    const detail = payload(await call("get_document", { documentId: created.id }, operator));
    expect(detail.versions).toHaveLength(1);
    expect(JSON.stringify(detail)).not.toContain("base64");
    const atelier = payload(await call("list_documents", {}, admin)).find((d: { title: string }) => d.title === "Atelier secret");
    expect((await call("get_document", { documentId: atelier.id }, operator)).isError).toBe(true);
  });
});
