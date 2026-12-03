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

// Source-declared empirical observations; semantic validation is separate.
export const EmpiricalPlanningSchema = z.object({
  version: z.number(),
  model: z.string(),
  projectId: z.string(),
  asOf: z.string(),
  status: z.string(),
  canonicalForForecast: z.boolean(),
  sourceCommit: z.string(),
  commercialTarget: z.string(),
  legacyScenario: z.object({
    path: z.string(),
    originalBlob: z.string(),
    pertHours: z.number(),
    referenceOnly: z.boolean(),
  }),
  observations: z.object({
    commitSearchByUtcDate: z.record(z.string(), z.number()),
    mergedPRSearchCount: z.number(),
    qualifiedFoundationCriteria: z.number(),
    totalFoundationCriteria: z.number(),
    samples: z.array(z.object({
      kind: z.string(),
      class: z.string(),
      start: z.string(),
      end: z.string(),
      startRef: z.string().optional(),
      endRef: z.string(),
      scope: z.string(),
      elapsedMinutes: z.number(),
    })),
  }),
  capacity: z.object({
    humanReviewHoursPerWeek: z.number().nullable(),
    agentConcurrencyObserved: z.number().nullable(),
    agentExecutionHours: z.number().nullable(),
    ciWaitHours: z.number().nullable(),
    policy: z.string(),
  }),
  forecast: z.object({
    status: z.string(),
    technicalReadyDate: z.string().nullable(),
    p50: z.number().nullable(),
    p80: z.number().nullable(),
    reason: z.string(),
    scenarioRule: z.string(),
  }),
  packages: z.array(z.object({
    id: z.string(),
    title: z.string(),
    roadmapTaskIds: z.array(z.string()),
    predecessors: z.array(z.string()),
    status: z.string(),
    kind: z.string(),
    evidence: z.array(z.string()),
    note: z.string(),
    remainingCalendarDays: z.number().nullable(),
  })),
});
export type EmpiricalPlanning = z.infer<typeof EmpiricalPlanningSchema>;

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
  empiricalPlanningState: PlanningStateSchema.optional(),
  empiricalPlanning: EmpiricalPlanningSchema.optional(),
}).openapi("RoadmapSnapshot");
export type RoadmapSnapshot = z.infer<typeof RoadmapSnapshotSchema>;
