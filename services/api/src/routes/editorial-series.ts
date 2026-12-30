import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, eq } from "drizzle-orm";
import { authorize } from "../auth/middleware.ts";
import { editorialEpisode, editorialSeason, editorialSeries, task } from "../db/schema.ts";
import { createEditorialSeason, materializeEditorialTasks, rescheduleEditorialEpisode, addEditorialEpisode, cancelEditorialEpisode, linkEditorialCms, claimEditorialProduction, renewEditorialProduction, releaseEditorialProduction, completeEditorialProduction } from "../editorial/repository.ts";
import { prepareSeriesReview, issueSeriesPublicationPermit } from "../editorial/review.ts";
import { inspectEditorialSeason } from "../editorial/reconciliation.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

export const EditorialSeasonSummarySchema = z.object({
  productId: z.string(),
  seriesKey: z.string(),
  season: z.number().int(),
  seriesTitle: z.string(),
  timeZone: z.string(),
  version: z.number().int(),
  updatedAt: z.iso.datetime(),
}).openapi("EditorialSeasonSummary");

export const EditorialEpisodeSummarySchema = z.object({
  key: z.string(),
  position: z.number().int(),
  title: z.string(),
  prepareAt: z.iso.datetime(),
  reviewBy: z.iso.datetime(),
  publishAt: z.iso.datetime(),
  taskId: z.uuid().nullable(),
  cmsRef: z.string().nullable(),
  taskArchived: z.boolean(),
  cancelledAt: z.iso.datetime().nullable(),
  cancellationReason: z.string().nullable(),
}).openapi("EditorialEpisodeSummary");

export const EditorialSeasonDetailSchema = z.object({
  productId: z.string(),
  seriesKey: z.string(),
  season: z.number().int(),
  seriesTitle: z.string(),
  timeZone: z.string(),
  version: z.number().int(),
  updatedAt: z.iso.datetime(),
  episodes: z.array(EditorialEpisodeSummarySchema),
}).openapi("EditorialSeasonDetail");

export const EditorialSeasonCreateResultSchema = z.object({
  created: z.boolean(),
  version: z.number().int(),
}).openapi("EditorialSeasonCreateResult");

export const EditorialEpisodeInputSchema = z.object({
  key: z.string().min(1).max(40),
  title: z.string().min(1).max(200),
  brief: z.string().min(1).max(19000),
  prepareAt: z.iso.datetime({ offset: true }),
  reviewBy: z.iso.datetime({ offset: true }),
  publishAt: z.iso.datetime({ offset: true }),
}).openapi("EditorialEpisodeInput");

export const EditorialEpisodeAdditionSchema = EditorialEpisodeInputSchema.extend({
  version: z.number().int().min(1).openapi({ description: "Season version read before adding" }),
}).openapi("EditorialEpisodeAddition");

export const EditorialSeasonInputSchema = z.object({
  seriesTitle: z.string().min(1).max(200),
  timeZone: z.string().min(1).max(100),
  episodes: z.array(EditorialEpisodeInputSchema).min(1).max(100),
}).openapi("EditorialSeasonInput");

export const EditorialMaterializeResultSchema = z.object({
  version: z.number().int(),
  createdTaskIds: z.array(z.uuid()),
  linkedTaskIds: z.array(z.uuid()),
  expiredEpisodeKeys: z.array(z.string()),
}).openapi("EditorialMaterializeResult");
export const EditorialRescheduleInputSchema = z.object({
  version: z.number().int().min(1).max(2147483647),
  prepareAt: z.iso.datetime({ offset: true }),
  reviewBy: z.iso.datetime({ offset: true }),
  publishAt: z.iso.datetime({ offset: true }),
  reason: z.string().min(1).max(2000),
}).openapi("EditorialRescheduleInput");

export const EditorialRescheduleResultSchema = z.object({
  changed: z.boolean(),
  version: z.number().int(),
}).openapi("EditorialRescheduleResult");
export const EditorialCancelInputSchema = z.object({
  version: z.number().int().min(1).max(2147483647),
  reason: z.string().min(1).max(2000),
}).openapi("EditorialCancelInput");

export const EditorialCmsLinkInputSchema = z.object({
  version: z.number().int().min(1).max(2147483647),
  reason: z.string().min(1).max(2000),
  cmsArticleId: z.string().min(1).max(16),
}).openapi("EditorialCmsLinkInput");

const EditorialCmsObservationSchema = z.object({
  locale: z.enum(["fr", "en"]),
  latestStatus: z.enum(["draft", "published"]).nullable(),
  isPublic: z.boolean().nullable(),
  updatedAt: z.iso.datetime().nullable(),
}).openapi("EditorialCmsObservation");

const EditorialEpisodeObservationSchema = z.object({
  episodeKey: z.string(),
  title: z.string(),
  productionKey: z.string(),
  taskId: z.uuid().nullable(),
  taskState: z.string().nullable(),
  cmsRef: z.string().nullable(),
  reviewBy: z.iso.datetime(),
  publishAt: z.iso.datetime(),
  stage: z.string(),
  cmsState: z.string(),
  observations: z.array(EditorialCmsObservationSchema),
}).openapi("EditorialEpisodeObservation");

const EditorialReconciliationSchema = z.object({
  version: z.number().int(),
  snapshotAt: z.iso.datetime(),
  observedAt: z.iso.datetime(),
  inventoryState: z.string(),
  episodes: z.array(EditorialEpisodeObservationSchema),
}).openapi("EditorialReconciliation");

export const EditorialLeaseClaimInputSchema = z.object({
  runId: z.uuid(),
  minutes: z.number().int().min(5).max(30),
}).openapi("EditorialLeaseClaimInput");

export const EditorialLeaseRenewInputSchema = z.object({
  runId: z.uuid(),
  fence: z.number().int().min(1).max(2147483647),
  minutes: z.number().int().min(5).max(30),
}).openapi("EditorialLeaseRenewInput");

export const EditorialLeaseReleaseInputSchema = z.object({
  runId: z.uuid(),
  fence: z.number().int().min(1).max(2147483647),
}).openapi("EditorialLeaseReleaseInput");

export const EditorialLeaseCompleteInputSchema = z.object({
  version: z.number().int().min(1).max(2147483647),
  reason: z.string().min(1).max(2000),
  cmsArticleId: z.string().min(1).max(16),
  runId: z.uuid(),
  fence: z.number().int().min(1).max(2147483647),
}).openapi("EditorialLeaseCompleteInput");

const EditorialLeaseResultSchema = z.object({
  productionKey: z.string(),
  taskId: z.uuid(),
  runId: z.uuid(),
  fence: z.number().int(),
  expiresAt: z.iso.datetime(),
}).openapi("EditorialLeaseResult");

const EditorialLeaseReleaseResultSchema = z.object({
  released: z.boolean(),
}).openapi("EditorialLeaseReleaseResult");

const EditorialReviewResultSchema = z.object({
  changed: z.boolean(),
  contentVersionId: z.uuid(),
  documentHash: z.string(),
  reviewUrl: z.string(),
}).openapi("EditorialReviewResult");

const EditorialPermitResultSchema = z.object({
  permit: z.string(),
  postId: z.number().int(),
  approvalId: z.uuid(),
  taskId: z.uuid(),
  documentHash: z.string(),
  expiresAt: z.iso.datetime(),
}).openapi("EditorialPermitResult");

const ProductParams = z.object({
  productId: z.string().min(1).max(40),
});
const ScopeParams = z.object({
  productId: z.string().min(1).max(40),
  seriesKey: z.string().min(1).max(40),
  season: z.coerce.number().int().min(1).max(9999),
});
const ListQuery = z.object({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const head = {
  productId: editorialSeason.productId, seriesKey: editorialSeason.seriesKey,
  season: editorialSeason.season, seriesTitle: editorialSeries.title, timeZone: editorialSeason.timeZone,
  version: editorialSeason.version, updatedAt: editorialSeason.updatedAt,
};
const seriesJoin = and(eq(editorialSeason.productId, editorialSeries.productId), eq(editorialSeason.seriesKey, editorialSeries.seriesKey));
const serialize = (r: { updatedAt: Date; productId: string; seriesKey: string; season: number; seriesTitle: string; timeZone: string; version: number }) =>
  ({ ...r, updatedAt: r.updatedAt.toISOString() });

const listSeasons = createRoute({
  method: "get", path: "/editorial-series/{productId}", tags: ["editorial-series"],
  summary: "List editorial seasons for one product", security,
  middleware: [authorize("content.read", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ProductParams, query: ListQuery },
  responses: {
    200: { description: "Seasons", content: { "application/json": { schema: z.array(EditorialSeasonSummarySchema) } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
  },
});

const getSeason = createRoute({
  method: "get", path: "/editorial-series/{productId}/{seriesKey}/{season}", tags: ["editorial-series"],
  summary: "Read editorial season and episode links", security,
  middleware: [authorize("content.read", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams },
  responses: {
    200: { description: "Season", content: { "application/json": { schema: EditorialSeasonDetailSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown editorial season"),
  },
});

const createSeason = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}", tags: ["editorial-series"],
  summary: "Create editorial season or replay the identical plan", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams, body: jsonBody(EditorialSeasonInputSchema) },
  responses: {
    200: { description: "Identical plan", content: { "application/json": { schema: EditorialSeasonCreateResultSchema } } },
    201: { description: "Season created", content: { "application/json": { schema: EditorialSeasonCreateResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown product"),
    409: problemResponse("Conflicting plan"),
  },
});

const materialize = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/materialize", tags: ["editorial-series"],
  summary: "Create due production tasks atomically without publishing", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams },
  responses: {
    200: { description: "Materialization result", content: { "application/json": { schema: EditorialMaterializeResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown editorial season"),
    409: problemResponse("Conflicting link"),
  },
});

const addEpisode = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes", tags: ["editorial-series"],
  summary: "Append an episode to an existing season using its current version; replaying the same episode is a no-op", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams, body: jsonBody(EditorialEpisodeAdditionSchema) },
  responses: {
    200: { description: "Addition result", content: { "application/json": { schema: EditorialRescheduleResultSchema } } },
    400: problemResponse("Invalid episode or dates"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown editorial season"),
    409: problemResponse("Stale version, or the key is used by another episode"),
  },
});

const reschedule = createRoute({
  method: "patch", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}", tags: ["editorial-series"],
  summary: "Reschedule an unlinked episode using the current season version", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialRescheduleInputSchema) },
  responses: {
    200: { description: "Reschedule result", content: { "application/json": { schema: EditorialRescheduleResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Stale version or linked episode"),
  },
});

const cancelEpisode = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cancel", tags: ["editorial-series"],
  summary: "Cancel an unlinked episode without remote side effects", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialCancelInputSchema) },
  responses: {
    200: { description: "Episode decision result", content: { "application/json": { schema: EditorialRescheduleResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting episode decision"),
  },
});

const linkCms = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cms-link", tags: ["editorial-series"],
  summary: "Link bilingual CMS observations to the existing production task", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialCmsLinkInputSchema) },
  responses: {
    200: { description: "Episode decision result", content: { "application/json": { schema: EditorialRescheduleResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting episode decision"),
  },
});

const reconcileSeason = createRoute({
  method: "get", path: "/editorial-series/{productId}/{seriesKey}/{season}/reconciliation", tags: ["editorial-series"],
  summary: "Observe production tasks and bounded bilingual CMS inventory without mutation", security,
  middleware: [authorize("content.read", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams },
  responses: {
    200: { description: "Editorial observations", content: { "application/json": { schema: EditorialReconciliationSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown editorial season"),
  },
});

const claimProduction = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/claim", tags: ["editorial-series"],
  summary: "Reserve an eligible editorial production attempt", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialLeaseClaimInputSchema) },
  responses: {
    200: { description: "Production lease", content: { "application/json": { schema: EditorialLeaseResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting production reservation"),
  },
});

const renewProduction = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/renew", tags: ["editorial-series"],
  summary: "Renew the current production reservation", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialLeaseRenewInputSchema) },
  responses: {
    200: { description: "Production lease", content: { "application/json": { schema: EditorialLeaseResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting production reservation"),
  },
});

const releaseProduction = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/release", tags: ["editorial-series"],
  summary: "Release the current production reservation", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialLeaseReleaseInputSchema) },
  responses: {
    200: { description: "Release result", content: { "application/json": { schema: EditorialLeaseReleaseResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting production reservation"),
  },
});

const completeProduction = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/complete", tags: ["editorial-series"],
  summary: "Complete the current reservation and attach bilingual CMS observations", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }), body: jsonBody(EditorialLeaseCompleteInputSchema) },
  responses: {
    200: { description: "Completion result", content: { "application/json": { schema: EditorialRescheduleResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Conflicting production reservation"),
  },
});

const prepareReview = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/review", tags: ["editorial-series"],
  summary: "Capture the current bilingual CMS fingerprint as a reviewable Studio content version", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }) },
  responses: {
    200: { description: "Review version", content: { "application/json": { schema: EditorialReviewResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Review or publication conflict"),
    503: problemResponse("Live revision or signing unavailable"),
  },
});

const publicationPermit = createRoute({
  method: "post", path: "/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/publication-permit", tags: ["editorial-series"],
  summary: "Issue a short-lived publication permit for the due approved CMS revision", security,
  middleware: [authorize("content.write", c => ({ type: "editorial_season", productId: c.req.param("productId") ?? "" }))] as const,
  request: { params: ScopeParams.extend({ episodeKey: z.string().min(1).max(40) }) },
  responses: {
    200: { description: "Publication permit", content: { "application/json": { schema: EditorialPermitResultSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed on this product"),
    404: problemResponse("Unknown season or episode"),
    409: problemResponse("Review or publication conflict"),
    503: problemResponse("Live revision or signing unavailable"),
  },
});

export const editorialSeriesRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listSeasons, async c => {
    const { productId } = c.req.valid("param");
    const { limit, offset } = c.req.valid("query");
    const rows = await c.var.db.select(head).from(editorialSeason).innerJoin(editorialSeries, seriesJoin)
      .where(eq(editorialSeason.productId, productId))
      .orderBy(asc(editorialSeason.seriesKey), asc(editorialSeason.season)).limit(limit).offset(offset);
    return c.json(rows.map(serialize), 200);
  })
  .openapi(getSeason, async c => {
    const scope = c.req.valid("param");
    // Shared lock gives the header and episode list a coherent aggregate view.
    // Task archival is independently observed, not an editorial approval.
    const result = await c.var.db.transaction(async tx => {
      const [row] = await tx.select(head).from(editorialSeason).innerJoin(editorialSeries, seriesJoin)
        .where(and(eq(editorialSeason.productId, scope.productId), eq(editorialSeason.seriesKey, scope.seriesKey), eq(editorialSeason.season, scope.season)))
        .for("share");
      if (!row) throw new ProblemError(404, "Unknown editorial season");
      const episodes = await tx.select({ episode: editorialEpisode, archivedAt: task.archivedAt })
        .from(editorialEpisode).leftJoin(task, and(eq(task.id, editorialEpisode.taskId), eq(task.productId, editorialEpisode.productId)))
        .where(and(eq(editorialEpisode.productId, scope.productId), eq(editorialEpisode.seriesKey, scope.seriesKey), eq(editorialEpisode.season, scope.season)))
        .orderBy(asc(editorialEpisode.position));
      return { ...serialize(row), episodes: episodes.map(({ episode: e, archivedAt }) => ({
        key: e.episodeKey, position: e.position, title: e.title, prepareAt: e.prepareAt.toISOString(),
        reviewBy: e.reviewBy.toISOString(), publishAt: e.publishAt.toISOString(), taskId: e.taskId, cmsRef: e.cmsRef, taskArchived: archivedAt !== null,
        cancelledAt: e.cancelledAt?.toISOString() ?? null, cancellationReason: e.cancellationReason,
      })) };
    });
    return c.json(result, 200);
  })
  .openapi(createSeason, async c => {
    const result = await createEditorialSeason(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId },
      { ...c.req.valid("param"), ...c.req.valid("json") });
    return result.created ? c.json(result, 201) : c.json(result, 200);
  })
  .openapi(addEpisode, async c => c.json(
    await addEditorialEpisode(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, c.req.valid("param"), c.req.valid("json")),
    200,
  ))
  .openapi(materialize, async c => {
    const result = await materializeEditorialTasks(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, c.req.valid("param"));
    return c.json(result, 200);
  })
  .openapi(reschedule, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    const result = await rescheduleEditorialEpisode(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json"));
    return c.json(result, 200);
  })
  .openapi(cancelEpisode, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await cancelEditorialEpisode(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(linkCms, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await linkEditorialCms(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(reconcileSeason, async c => {
    const cms = c.env.INTEGRATION_CMS_MODE === "live" ? c.var.integrations.cms : null;
    const result = await inspectEditorialSeason(c.var.db, c.req.valid("param"), cms);
    c.header("Cache-Control", "no-store");
    return c.json(result, 200);
  })
  .openapi(claimProduction, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await claimEditorialProduction(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(renewProduction, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await renewEditorialProduction(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(releaseProduction, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await releaseEditorialProduction(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(completeProduction, async c => {
    const { episodeKey, ...scope } = c.req.valid("param");
    return c.json(await completeEditorialProduction(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, scope, episodeKey, c.req.valid("json")), 200);
  })
  .openapi(prepareReview, async c => {
    const cms = c.env.INTEGRATION_CMS_MODE === "live" ? c.var.integrations.cms : null;
    const result = await prepareSeriesReview(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, c.req.valid("param"), cms);
    c.header("Cache-Control", "no-store");
    return c.json(result, 200);
  })
  .openapi(publicationPermit, async c => {
    const cms = c.env.INTEGRATION_CMS_MODE === "live" ? c.var.integrations.cms : null;
    const result = await issueSeriesPublicationPermit(c.var.db, { principal: c.var.principal!, requestId: c.var.requestId }, c.req.valid("param"), cms, c.env.INSIGHT_SERIES_PERMIT_SECRET);
    c.header("Cache-Control", "no-store");
    return c.json(result, 200);
  });
