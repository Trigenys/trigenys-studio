import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import {
  ADR_STATUSES,
  AI_AGENT_STATUSES,
  aiAgent,
  aiGuardrail,
  aiPlaybook,
  COMPETITOR_TONES,
  CRM_STAGES,
  crmOpportunity,
  crmTender,
  DEPENDENCY_STATES,
  engineeringAdr,
  financeEntry,
  financeSubscription,
  portfolioDependency,
  product,
  QUOTE_STATUSES,
  SIGNAL_STATUSES,
  TENDER_STATUSES,
  watchCompetitor,
  watchSignal,
} from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { mountRegister } from "../registers/register.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

const text = (max: number) => z.string().trim().min(1).max(max);
const maybe = (max: number) => text(max).nullable();
const xaf = z.number().int().min(0).max(1_000_000_000_000);
const maybeXaf = xaf.nullable().openapi({ description: "FCFA; null when not stated" });
const day = z.iso.date().nullable();
const link = z.url({ protocol: /^https$/ }).max(500).nullable();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).openapi({ description: "YYYY-MM" });
const namedRole = z.object({ name: text(200), role: text(200) });
const person = z.string().min(1).nullable().openapi({ description: "Global administrator; null when not assigned" });
const productId = z.string().min(1);

export const businessRoutes = new OpenAPIHono<AppEnv>();

mountRegister(businessRoutes, {
  path: "/crm/opportunities",
  tag: "crm",
  name: "CrmOpportunity",
  noun: "opportunity",
  resource: "crm_opportunity",
  read: "crm.read",
  write: "crm.write",
  table: crmOpportunity,
  product: true,
  person: { id: "ownerId", name: "ownerName" },
  required: { account: text(300), summary: text(4000), stage: z.enum(CRM_STAGES) },
  optional: {
    productId: productId.nullable(),
    amountXaf: maybeXaf,
    probabilityPct: z.number().int().min(0).max(100).nullable(),
    ownerId: person,
    reference: maybe(200),
    deadline: day,
    contact: namedRole.nullable(),
    components: z.array(namedRole).max(50),
    team: z.array(namedRole).max(50),
    quotes: z.array(z.object({ label: text(300), amountXaf: xaf, status: z.enum(QUOTE_STATUSES) })).max(50),
    documents: z.array(z.object({ name: text(300), received: z.boolean() })).max(100),
    risks: z.array(text(500)).max(50),
  },
});

mountRegister(businessRoutes, {
  path: "/crm/tenders",
  tag: "crm",
  name: "CrmTender",
  noun: "tender",
  resource: "crm_tender",
  read: "crm.read",
  write: "crm.write",
  table: crmTender,
  required: { title: text(300), buyer: text(300), status: z.enum(TENDER_STATUSES) },
  optional: { reference: maybe(200), deadline: day, amountXaf: maybeXaf, url: link },
});

mountRegister(businessRoutes, {
  path: "/watch/signals",
  tag: "watch",
  name: "WatchSignal",
  noun: "signal",
  resource: "watch_signal",
  read: "watch.read",
  write: "watch.write",
  table: watchSignal,
  required: { title: text(300), sector: text(200), source: text(200), status: z.enum(SIGNAL_STATUSES) },
  optional: { city: maybe(200), amountXaf: maybeXaf, url: link },
});

mountRegister(businessRoutes, {
  path: "/watch/competitors",
  tag: "watch",
  name: "WatchCompetitor",
  noun: "competitor",
  resource: "watch_competitor",
  read: "watch.read",
  write: "watch.write",
  table: watchCompetitor,
  required: { title: text(300), sector: text(200), position: text(300), tone: z.enum(COMPETITOR_TONES) },
  optional: { facts: z.array(z.object({ label: text(200), value: maybe(1000) })).max(50) },
});

mountRegister(businessRoutes, {
  path: "/finance/entries",
  tag: "finance",
  name: "FinanceEntry",
  noun: "entry",
  resource: "finance_entry",
  read: "finance.read",
  write: "finance.write",
  table: financeEntry,
  product: true,
  duplicate: "This product already has an entry for this month",
  required: { month, productId },
  optional: { revenueXaf: maybeXaf, infraCostXaf: maybeXaf, note: maybe(1000) },
});

mountRegister(businessRoutes, {
  path: "/finance/subscriptions",
  tag: "finance",
  name: "FinanceSubscription",
  noun: "subscription",
  resource: "finance_subscription",
  read: "finance.read",
  write: "finance.write",
  table: financeSubscription,
  required: { label: text(300) },
  optional: { detail: maybe(500), monthlyXaf: maybeXaf },
});

mountRegister(businessRoutes, {
  path: "/ai/agents",
  tag: "ai",
  name: "AiAgent",
  noun: "agent",
  resource: "ai_agent",
  read: "ai.read",
  write: "ai.write",
  table: aiAgent,
  person: { id: "supervisorId", name: "supervisorName" },
  required: { name: text(200), mission: text(1000), rule: text(1000), status: z.enum(AI_AGENT_STATUSES) },
  optional: { supervisorId: person },
});

mountRegister(businessRoutes, {
  path: "/ai/playbooks",
  tag: "ai",
  name: "AiPlaybook",
  noun: "playbook",
  resource: "ai_playbook",
  read: "ai.read",
  write: "ai.write",
  table: aiPlaybook,
  required: { title: text(300), agentName: text(200), revision: text(50) },
  optional: { url: link },
});

mountRegister(businessRoutes, {
  path: "/ai/guardrails",
  tag: "ai",
  name: "AiGuardrail",
  noun: "guardrail",
  resource: "ai_guardrail",
  read: "ai.read",
  write: "ai.write",
  table: aiGuardrail,
  required: { label: text(300), enforced: z.boolean().openapi({ description: "Stated by a person; the API does not enforce it" }) },
  optional: { monthlyCapXaf: maybeXaf },
});

mountRegister(businessRoutes, {
  path: "/engineering/adrs",
  tag: "engineering",
  name: "EngineeringAdr",
  noun: "decision",
  resource: "engineering_adr",
  read: "engineering.read",
  write: "engineering.write",
  table: engineeringAdr,
  product: true,
  required: { reference: text(100), title: text(300), status: z.enum(ADR_STATUSES) },
  optional: { productId: productId.nullable(), decidedAt: day, url: link },
});

// ---- Finance overview: computed from the registers, nothing stored. ----

const sum = z.number().int().nullable().openapi({ description: "FCFA; null when no figure is stated" });
const OverviewSchema = z
  .object({
    month: month.nullable().openapi({ description: "Month shown; null when nothing is recorded" }),
    pipelineXaf: sum,
    revenueXaf: sum,
    infraCostXaf: sum,
    subscriptionsXaf: sum,
    products: z.array(
      z.object({
        entryId: z.uuid(),
        productId: z.string(),
        productName: z.string(),
        revenueXaf: sum,
        infraCostXaf: sum,
        marginXaf: z.number().int().nullable().openapi({ description: "Revenue minus infrastructure cost; null unless both are stated" }),
        note: z.string().nullable(),
      }),
    ),
  })
  .openapi("FinanceOverview");

const overviewRoute = createRoute({
  method: "get",
  path: "/finance/overview",
  tags: ["finance"],
  summary: "Month figures by product, open pipeline and subscriptions",
  description: "Without `month`, the latest recorded month up to the current one. Pipeline = stated amounts of opportunities neither active nor lost.",
  security,
  middleware: [authorize("finance.read", () => ({ type: "finance_entry" }))] as const,
  request: { query: z.object({ month: month.optional() }) },
  responses: {
    200: { description: "Overview", content: { "application/json": { schema: OverviewSchema } } },
    401: problemResponse("Not signed in"),
    403: problemResponse("Global administrator required"),
  },
});

const total = (values: (number | null)[]) => {
  const stated = values.filter((v) => v !== null);
  return stated.length ? stated.reduce((a, b) => a + b, 0) : null;
};

businessRoutes.openapi(overviewRoute, async (c) => {
  const db = c.var.db;
  let shown = c.req.valid("query").month ?? null;
  if (!shown) {
    const [latest] = await db
      .select({ month: financeEntry.month })
      .from(financeEntry)
      .where(lte(financeEntry.month, new Date().toISOString().slice(0, 7)))
      .orderBy(desc(financeEntry.month))
      .limit(1);
    shown = latest?.month ?? null;
  }
  const rows = shown
    ? await db
        .select({ entry: financeEntry, productName: product.name })
        .from(financeEntry)
        .innerJoin(product, eq(product.id, financeEntry.productId))
        .where(eq(financeEntry.month, shown))
        .orderBy(asc(product.name))
    : [];
  const open = CRM_STAGES.filter((s) => s !== "active" && s !== "lost");
  // sum() of an empty or all-null set is null, which is the "not stated" wanted here.
  const [pipeline] = await db
    .select({ xaf: sql<string | null>`sum(${crmOpportunity.amountXaf})` })
    .from(crmOpportunity)
    .where(inArray(crmOpportunity.stage, open));
  const [subscriptions] = await db.select({ xaf: sql<string | null>`sum(${financeSubscription.monthlyXaf})` }).from(financeSubscription);
  const number = (v: string | null | undefined) => (v == null ? null : Number(v));
  return c.json(
    {
      month: shown,
      pipelineXaf: number(pipeline?.xaf),
      revenueXaf: total(rows.map((r) => r.entry.revenueXaf)),
      infraCostXaf: total(rows.map((r) => r.entry.infraCostXaf)),
      subscriptionsXaf: number(subscriptions?.xaf),
      products: rows.map(({ entry: e, productName }) => ({
        entryId: e.id,
        productId: e.productId,
        productName,
        revenueXaf: e.revenueXaf,
        infraCostXaf: e.infraCostXaf,
        marginXaf: e.revenueXaf === null || e.infraCostXaf === null ? null : e.revenueXaf - e.infraCostXaf,
        note: e.note,
      })),
    },
    200,
  );
});

// ---- Product x shared service matrix. ----

const DependencySchema = z
  .object({ productId: z.string(), productName: z.string(), service: z.string(), state: z.enum(DEPENDENCY_STATES) })
  .openapi("PortfolioDependency");
const cellParams = z.object({ productId: z.string().min(1), service: text(100) });
const denied = { 401: problemResponse("Not signed in"), 403: problemResponse("Global administrator required") };

const listDependencies = createRoute({
  method: "get",
  path: "/portfolio/dependencies",
  tags: ["portfolio"],
  summary: "Shared services each product depends on (stated cells only)",
  security,
  middleware: [authorize("portfolio.dependency.read", () => ({ type: "portfolio_dependency" }))] as const,
  responses: { 200: { description: "Cells", content: { "application/json": { schema: z.array(DependencySchema) } } }, ...denied },
});

const putDependency = createRoute({
  method: "put",
  path: "/portfolio/dependencies/{productId}/{service}",
  tags: ["portfolio"],
  summary: "State one cell (audited); `state: null` clears it",
  description: "Sending the state already recorded writes nothing.",
  security,
  middleware: [authorize("portfolio.dependency.write", () => ({ type: "portfolio_dependency" }))] as const,
  request: { params: cellParams, body: jsonBody(z.object({ state: z.enum(DEPENDENCY_STATES).nullable() }).strict().openapi("SetPortfolioDependency")) },
  responses: { 204: { description: "Recorded" }, ...denied, 404: problemResponse("Unknown product") },
});

businessRoutes.openapi(listDependencies, async (c) => {
  const rows = await c.var.db
    .select({ productId: product.id, productName: product.name, service: portfolioDependency.service, state: portfolioDependency.state })
    .from(portfolioDependency)
    .innerJoin(product, eq(product.id, portfolioDependency.productId))
    .orderBy(asc(product.name), asc(portfolioDependency.service));
  return c.json(rows, 200);
});

businessRoutes.openapi(putDependency, async (c) => {
  const { productId: id, service } = c.req.valid("param");
  const { state } = c.req.valid("json");
  const db = c.var.db;
  const me = c.var.principal!;
  const [known] = await db.select({ id: product.id }).from(product).where(eq(product.id, id));
  if (!known) throw new ProblemError(404, "Unknown product");
  const cell = and(eq(portfolioDependency.productId, id), eq(portfolioDependency.service, service));
  const [current] = await db.select({ state: portfolioDependency.state }).from(portfolioDependency).where(cell);
  if ((current?.state ?? null) === state) return c.body(null, 204);
  await audited(
    db,
    {
      actor: me,
      action: "portfolio_dependency.set",
      resource: { type: "portfolio_dependency", id: `${id}/${service}`, productId: id },
      requestId: c.var.requestId,
      details: { from: current?.state ?? null, to: state },
    },
    async (tx) => {
      if (state === null) return void (await tx.delete(portfolioDependency).where(cell));
      const changed = { state, updatedBy: me.userId, updatedAt: new Date() };
      await tx
        .insert(portfolioDependency)
        .values({ productId: id, service, ...changed })
        .onConflictDoUpdate({ target: [portfolioDependency.productId, portfolioDependency.service], set: changed });
    },
  );
  return c.body(null, 204);
});
