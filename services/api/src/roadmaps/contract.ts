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
}).openapi("RoadmapSnapshot");
export type RoadmapSnapshot = z.infer<typeof RoadmapSnapshotSchema>;
