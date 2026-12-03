import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { authorize } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { RoadmapSnapshotSchema } from "../roadmaps/contract.ts";
import { cachedRoadmaps } from "../roadmaps/sync.ts";
import { cachedReconciliation } from "../roadmaps/reconciliation.ts";
import { problemResponse, security } from "./tasks.ts";

const list = createRoute({
  method: "get",
  path: "/roadmaps",
  tags: ["roadmaps"],
  summary: "Read dated project roadmap snapshots (global administrators only)",
  security,
  middleware: [authorize("roadmap.read", () => ({ type: "roadmap" }))] as const,
  responses: {
    200: { description: "Roadmap snapshots", content: { "application/json": { schema: z.array(RoadmapSnapshotSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed"),
  },
});
const ReconciliationOverviewSchema = z.object({
  state: z.enum(["disabled","unavailable","available","stale","denied","invalid","missing","actions-permission-missing"]),
  repository: z.string(),
  report: z.object({
    runId: z.number().int(), finishedAt: z.string(), issues: z.number().int(), mergedPullRequests: z.number().int(),
    candidateCount: z.number().int(), incomplete: z.boolean(),
    candidates: z.array(z.object({ issue: z.number().int(), uncheckedTasks: z.number().int(), pullRequests: z.array(z.number().int()), reasons: z.array(z.string()) })),
  }).optional(),
}).openapi("ReconciliationOverview");
const reconciliation = createRoute({
  method: "get", path: "/roadmaps/reconciliation", tags: ["roadmaps"],
  summary: "Read cached backlog reconciliation (global administrators only)", security,
  middleware: [authorize("roadmap.read", () => ({ type: "roadmap" }))] as const,
  responses: {
    200: { description: "Reconciliation overview", content: { "application/json": { schema: ReconciliationOverviewSchema } } },
    401: problemResponse("No valid session"), 403: problemResponse("Not allowed"),
  },
});
export const roadmapRoutes = new OpenAPIHono<AppEnv>().openapi(list, async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await cachedRoadmaps(c.env), 200);
}).openapi(reconciliation, async (c) => {
  c.header("Cache-Control", "private, no-store");
  const cached = await cachedReconciliation(c.env);
  const repository = "Trigenys/trigenys-seo-monitor";
  if (!cached.report) return c.json({ state: cached.state, repository }, 200);
  const s = cached.report.snapshot;
  return c.json({ state: cached.state, repository, report: {
    runId: s.runId, finishedAt: s.finishedAt, issues: s.scan.issues, mergedPullRequests: s.scan.mergedPullRequests,
    candidateCount: s.scan.candidateCount, incomplete: s.scan.incomplete || s.enrichment.incomplete,
    candidates: s.candidates.map(item => ({
      issue: item.issue, uncheckedTasks: item.uncheckedTasks, pullRequests: item.prs.map(pr => pr.number),
      reasons: s.enrichment.rows.find(row => row.issue === item.issue)?.reasons ?? [],
    })),
  } }, 200);
});
