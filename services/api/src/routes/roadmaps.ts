import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { authorize } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { RoadmapSnapshotSchema } from "../roadmaps/contract.ts";
import { cachedRoadmaps } from "../roadmaps/sync.ts";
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
export const roadmapRoutes = new OpenAPIHono<AppEnv>().openapi(list, async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await cachedRoadmaps(c.env), 200);
});
