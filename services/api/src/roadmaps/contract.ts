import { z } from "@hono/zod-openapi";

export const RoadmapIssueSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  priority: z.string().nullable(),
  phase: z.string().nullable(),
  kind: z.enum(["epic", "story", "issue"]),
  url: z.string(),
});

// Optional, versioned repository-authoritative plan. Semantic limits and
// dependency/link integrity are checked independently by normalizePlanning.
export const PlanningStateSchema = z.enum(["missing", "available", "invalid", "unavailable"]);
export const ProjectPlanningSchema = z.object({
  version: z.number(),
  projectId: z.string(),
  scope: z.string(),
  status: z.enum(["proposed", "approved"]),
  asOf: z.string(),
  sourceRoadmapCommit: z.string(),
  targetDate: z.string().optional(),
  assumptions: z.array(z.string()),
  resources: z.record(z.string(), z.number()),
  activities: z.array(z.object({
    id: z.string(),
    title: z.string(),
    resource: z.string(),
    optimistic: z.number(),
    mostLikely: z.number(),
    pessimistic: z.number(),
    predecessors: z.array(z.string()),
    roadmapTaskIds: z.array(z.string()),
    issueNumbers: z.array(z.number()).optional(),
    minimumWeeks: z.number().optional(),
  })),
});
export type ProjectPlanning = z.infer<typeof ProjectPlanningSchema>;

export const RoadmapSnapshotSchema = z.object({
  id: z.string(),
  title: z.string(),
  asOf: z.iso.date(),
  sourceCommit: z.string(),
  sourceUrl: z.string(),
  currentPhase: z.string(),
  nextPhase: z.string(),
  note: z.string(),
  phases: z.array(z.object({
    id: z.string(),
    title: z.string(),
    tasks: z.array(z.object({ id: z.string(), title: z.string(), status: z.enum(["planned", "prepared", "partial"]) })),
  })),
  milestones: z.array(z.object({ window: z.string(), goal: z.string() })),
  repository: z.string(),
  projectName: z.string().nullable(),
  syncedAt: z.iso.datetime(),
  syncStatus: z.enum(["synced", "stale"]),
  backlog: z.array(RoadmapIssueSchema),
  epics: z.array(z.object({ id: z.string(), title: z.string(), url: z.string() })),
  planningState: PlanningStateSchema.optional(),
  planning: ProjectPlanningSchema.optional(),
}).openapi("RoadmapSnapshot");
export type RoadmapSnapshot = z.infer<typeof RoadmapSnapshotSchema>;
