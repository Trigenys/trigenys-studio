import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { desc, gte, sql } from "drizzle-orm";
import { authorize } from "../auth/middleware.ts";
import { AUTOMATION_OUTCOMES, automationRun } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { integrationModes } from "../integrations/registry.ts";
import { VERSION } from "../version.ts";
import { problemResponse, security } from "./tasks.ts";

// Only what this API can measure or read itself, at the time of the request.
// Hosts and third-party services it cannot observe are absent, never assumed up.
const OverviewSchema = z
  .object({
    measuredAt: z.iso.datetime(),
    api: z.object({
      version: z.string(),
      deployedAt: z.string().nullable().openapi({ description: "null when the runtime exposes no version metadata" }),
      commit: z.string().nullable().openapi({ description: "Version tag, null when unset" }),
    }),
    database: z.object({
      latencyMs: z.number().int().openapi({ description: "One round trip from the API" }),
      sizeBytes: z.number().int(),
    }),
    automations: z
      .array(
        z.object({
          key: z.string(),
          runs: z.number().int(),
          failures: z.number().int(),
          lastOutcome: z.enum(AUTOMATION_OUTCOMES),
          lastFinishedAt: z.string(),
        }),
      )
      .openapi({ description: "Runs of the last 24 hours by automation" }),
    integrations: z.array(z.object({ key: z.string(), mode: z.enum(["mock", "live"]) })),
  })
  .openapi("InfrastructureOverview");

const route = createRoute({
  method: "get",
  path: "/infrastructure/overview",
  tags: ["infrastructure"],
  summary: "State of the API, its database and its automations, measured now",
  security,
  middleware: [authorize("infrastructure.read", () => ({ type: "infrastructure" }))] as const,
  responses: {
    200: { description: "Overview", content: { "application/json": { schema: OverviewSchema } } },
    401: problemResponse("Not signed in"),
    403: problemResponse("Global administrator required"),
  },
});

export const infrastructureRoutes = new OpenAPIHono<AppEnv>();

infrastructureRoutes.openapi(route, async (c) => {
  const db = c.var.db;
  const started = Date.now();
  await db.execute(sql`select 1`);
  const latencyMs = Date.now() - started;
  const [size] = await db.select({ bytes: sql<string>`pg_database_size(current_database())` }).from(sql`(select 1) as one`);
  const runs = await db
    .select({ key: automationRun.key, outcome: automationRun.outcome, finishedAt: automationRun.finishedAt })
    .from(automationRun)
    .where(gte(automationRun.startedAt, new Date(Date.now() - 86_400_000)))
    .orderBy(desc(automationRun.startedAt));
  const byKey = new Map<string, typeof runs>();
  for (const run of runs) byKey.set(run.key, [...(byKey.get(run.key) ?? []), run]);
  const build = c.env.CF_VERSION_METADATA;
  return c.json(
    {
      measuredAt: new Date().toISOString(),
      api: { version: VERSION, deployedAt: build?.timestamp || null, commit: build?.tag || null },
      database: { latencyMs, sizeBytes: Number(size!.bytes) },
      automations: [...byKey].map(([key, list]) => ({
        key,
        runs: list.length,
        failures: list.filter((r) => r.outcome === "failure").length,
        lastOutcome: list[0]!.outcome,
        lastFinishedAt: list[0]!.finishedAt.toISOString(),
      })),
      integrations: Object.entries(integrationModes(c.env)).map(([key, mode]) => ({ key, mode })),
    },
    200,
  );
});
