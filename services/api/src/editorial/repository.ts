import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { recordAudit } from "../auth/audit.ts";
import { decide, type Principal } from "../auth/rbac.ts";
import type { Db, Tx } from "../db/client.ts";
import { editorialEpisode, editorialProductionLease, editorialSeason, editorialSeries, importItem, product, task, taskSource } from "../db/schema.ts";
import { pipelineDefinition } from "../pipeline/definition.ts";
import { ProblemError } from "../problem.ts";
import { stableStringify } from "../visuals/canonical.ts";
import { createSeriesPlan, planProduction, type SeriesInput, type SeriesPlan } from "./series.ts";

export type SeasonScope = Pick<SeriesInput, "productId" | "seriesKey" | "season">;
export type EditorialActor = { principal: Principal; requestId?: string };
type EpisodeRow = typeof editorialEpisode.$inferSelect;
type SeasonRow = typeof editorialSeason.$inferSelect;
const seriesWhere = (s: SeasonScope) => and(eq(editorialSeries.productId, s.productId), eq(editorialSeries.seriesKey, s.seriesKey));
const seasonWhere = (s: SeasonScope) => and(eq(editorialSeason.productId, s.productId), eq(editorialSeason.seriesKey, s.seriesKey), eq(editorialSeason.season, s.season));
const episodeWhere = (s: SeasonScope) => and(eq(editorialEpisode.productId, s.productId), eq(editorialEpisode.seriesKey, s.seriesKey), eq(editorialEpisode.season, s.season));
const identity = (s: SeasonScope) => `series:${s.productId}:${s.seriesKey}:${s.season}`;

async function authorizeWrite(db: Db, scope: SeasonScope, actor: EditorialActor, action: string) {
  // Reject empty scopes before policy evaluation; a missing product must not
  // be treated as a wildcard grant.
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(scope.productId) ||
      !/^[a-z0-9][a-z0-9-]{0,39}$/.test(scope.seriesKey) ||
      !Number.isInteger(scope.season) || scope.season < 1 || scope.season > 9999) {
    throw new ProblemError(400, "Invalid editorial scope");
  }
  const resource = { type: "editorial_season", id: identity(scope), productId: scope.productId };
  const decision = decide("content.write", actor.principal, resource);
  if (!decision.allowed) {
    await recordAudit(db, { actor: actor.principal, action, resource, outcome: "denied", requestId: actor.requestId, details: { reason: decision.reason } });
    throw new ProblemError(403, "Forbidden");
  }
}

async function lockedSeason(tx: Tx, scope: SeasonScope): Promise<SeasonRow | undefined> {
  const [row] = await tx.select().from(editorialSeason).where(seasonWhere(scope)).for("update");
  return row;
}
const loadEpisodes = (tx: Tx, scope: SeasonScope) => tx.select().from(editorialEpisode).where(episodeWhere(scope)).orderBy(asc(editorialEpisode.position));

function storedPlan(s: SeasonRow, rows: EpisodeRow[]): SeriesPlan {
  return createSeriesPlan({
    productId: s.productId, seriesKey: s.seriesKey, season: s.season, timeZone: s.timeZone,
    episodes: rows.map(e => ({
      key: e.episodeKey, title: e.title, brief: e.brief, prepareAt: e.prepareAt.toISOString(),
      reviewBy: e.reviewBy.toISOString(), publishAt: e.publishAt.toISOString(),
    })),
  });
}

// Application repository: one transaction and one serialization point per
// season. Series creation additionally locks the parent series to serialize
// competing first creates. No remote call, publication or task assignment.
export async function createEditorialSeason(db: Db, actor: EditorialActor, input: SeriesInput & { seriesTitle: string }) {
  await authorizeWrite(db, input, actor, "editorial.season.create");
  let plan: SeriesPlan;
  const title = input.seriesTitle.trim();
  try {
    if (!title || title.length > 200) throw new RangeError("Invalid series title");
    plan = createSeriesPlan(input);
  } catch (e) {
    if (e instanceof RangeError) throw new ProblemError(400, "Invalid editorial plan", { detail: e.message });
    throw e;
  }
  const scope = { productId: plan.productId, seriesKey: plan.seriesKey, season: plan.season };
  return db.transaction(async tx => {
    const [p] = await tx.select({ id: product.id }).from(product).where(eq(product.id, scope.productId));
    if (!p) throw new ProblemError(404, "Unknown product");
    await tx.insert(editorialSeries).values({ productId: scope.productId, seriesKey: scope.seriesKey, title })
      .onConflictDoNothing({ target: [editorialSeries.productId, editorialSeries.seriesKey] });
    const [series] = await tx.select().from(editorialSeries).where(seriesWhere(scope)).for("update");
    if (!series || series.title !== title) throw new ProblemError(409, "Series identity already has a different title");
    const existing = await lockedSeason(tx, scope);
    if (existing) {
      const current = storedPlan(existing, await loadEpisodes(tx, scope));
      if (stableStringify(current) !== stableStringify(plan)) throw new ProblemError(409, "Season already exists with a different plan");
      return { created: false, version: existing.version };
    }
    await tx.insert(editorialSeason).values({ ...scope, timeZone: plan.timeZone });
    await tx.insert(editorialEpisode).values(plan.episodes.map(e => ({
      ...scope, episodeKey: e.key, position: e.position, title: e.title, brief: e.brief,
      prepareAt: new Date(e.prepareAt), reviewBy: new Date(e.reviewBy), publishAt: new Date(e.publishAt),
    })));
    await recordAudit(tx, { actor: actor.principal, action: "editorial.season.create",
      resource: { type: "editorial_season", id: identity(scope), productId: scope.productId },
      outcome: "allowed", requestId: actor.requestId, details: { episodeCount: plan.episodes.length } });
    return { created: true, version: 1 };
  });
}

// now is a trusted application clock dependency, never supplied by an HTTP
// or MCP caller. An overdue *publication* is reported, not auto-rescheduled.
export async function materializeEditorialTasks(db: Db, actor: EditorialActor, scope: SeasonScope, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.season.materialize");
  return db.transaction(async tx => {
    const season = await lockedSeason(tx, scope);
    if (!season) throw new ProblemError(404, "Unknown editorial season");
    const rows = await loadEpisodes(tx, scope);
    const plan = storedPlan(season, rows);
    const byKey = new Map(rows.map(e => [e.episodeKey, e]));
    const links = plan.episodes.flatMap(e => {
      const row = byKey.get(e.key)!;
      return row.taskId ? [{ productionKey: e.productionKey, productId: scope.productId, taskId: row.taskId }] : [];
    });
    const now = clock();
    const cancelledKeys = new Set(plan.episodes.filter(e => byKey.get(e.key)!.cancelledAt).map(e => e.productionKey));
    const intents = planProduction(plan, now.toISOString(), links).filter(i => !cancelledKeys.has(i.idempotencyKey));
    const createdTaskIds: string[] = [];
    const keyToEpisode = new Map(plan.episodes.map(e => [e.productionKey, e.key]));
    for (const intent of intents) {
      const episodeKey = keyToEpisode.get(intent.idempotencyKey)!;
      // Same initial state and creation semantics as the existing pipeline.
      // No assignee: no assignment notice or external side effect.
      const [created] = await tx.insert(task).values({
        productId: intent.productId, type: intent.type, title: intent.title, brief: intent.brief,
        dueAt: new Date(intent.dueAt), state: pipelineDefinition.initial, createdBy: actor.principal.userId,
        seriesKey: scope.seriesKey,
      }).returning();
      if (!created) throw new Error("Task insert returned no row");
      const [linked] = await tx.update(editorialEpisode).set({ taskId: created.id, updatedAt: now })
        .where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey), isNull(editorialEpisode.taskId))).returning();
      if (!linked) throw new ProblemError(409, "Episode already linked");
      await recordAudit(tx, { actor: actor.principal, action: "task.create",
        resource: { type: "task", id: created.id, productId: scope.productId }, outcome: "allowed",
        requestId: actor.requestId, details: { productionKey: intent.idempotencyKey, source: "editorial_series" } });
      createdTaskIds.push(created.id);
    }
    if (createdTaskIds.length) {
      const [updated] = await tx.update(editorialSeason).set({ version: season.version + 1, updatedAt: now })
        .where(and(seasonWhere(scope), eq(editorialSeason.version, season.version))).returning();
      if (!updated) throw new ProblemError(409, "Stale editorial season");
      await recordAudit(tx, { actor: actor.principal, action: "editorial.season.materialize",
        resource: { type: "editorial_season", id: identity(scope), productId: scope.productId }, outcome: "allowed",
        requestId: actor.requestId, details: { createdTaskIds } });
    }
    return {
      version: season.version + (createdTaskIds.length ? 1 : 0), createdTaskIds,
      linkedTaskIds: links.map(l => l.taskId),
      expiredEpisodeKeys: rows.filter(e => !e.taskId && !e.cancelledAt && e.publishAt.getTime() <= now.getTime()).map(e => e.episodeKey),
    };
  });
}

// Reschedule only unlinked episodes. Once production starts, coordination
// across task/CMS/delivery is a distinct workflow, never a silent date edit.
export type RescheduleEpisode = {
  version: number; prepareAt: string; reviewBy: string; publishAt: string; reason: string;
};

export async function rescheduleEditorialEpisode(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  change: RescheduleEpisode, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.episode.reschedule");
  const reason = change.reason.trim();
  if (!Number.isSafeInteger(change.version) || change.version < 1 ||
      !/^[a-z0-9][a-z0-9-]{0,39}$/.test(episodeKey) || !reason || reason.length > 2000) {
    throw new ProblemError(400, "Invalid reschedule command");
  }
  return db.transaction(async tx => {
    const season = await lockedSeason(tx, scope);
    if (!season) throw new ProblemError(404, "Unknown editorial season");
    if (season.version !== change.version) throw new ProblemError(409, "Stale editorial season");
    const rows = await loadEpisodes(tx, scope);
    const target = rows.find(e => e.episodeKey === episodeKey);
    if (!target) throw new ProblemError(404, "Unknown editorial episode");
    if (target.cancelledAt || target.taskId || target.cmsRef) throw new ProblemError(409, "Cancelled or linked episode requires coordinated rescheduling");
    const current = storedPlan(season, rows);
    let next: SeriesPlan;
    try {
      next = createSeriesPlan({ ...current, episodes: current.episodes.map(e => e.key === episodeKey
        ? { ...e, prepareAt: change.prepareAt, reviewBy: change.reviewBy, publishAt: change.publishAt } : e) });
    } catch (e) {
      if (e instanceof RangeError) throw new ProblemError(400, "Invalid editorial plan", { detail: e.message });
      throw e;
    }
    const before = current.episodes.find(e => e.key === episodeKey)!;
    const after = next.episodes.find(e => e.key === episodeKey)!;
    const now = clock();
    const dates = (e: typeof before) => ({ prepareAt: e.prepareAt, reviewBy: e.reviewBy, publishAt: e.publishAt });
    if (stableStringify(dates(before)) === stableStringify(dates(after))) return { changed: false, version: season.version };
    if (new Date(after.publishAt).getTime() <= now.getTime()) throw new ProblemError(400, "Publication target must be in the future");
    const [updated] = await tx.update(editorialEpisode).set({
      prepareAt: new Date(after.prepareAt), reviewBy: new Date(after.reviewBy), publishAt: new Date(after.publishAt), updatedAt: now,
    }).where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey), isNull(editorialEpisode.taskId), isNull(editorialEpisode.cmsRef))).returning();
    if (!updated) throw new ProblemError(409, "Episode already linked");
    const [bumped] = await tx.update(editorialSeason).set({ version: season.version + 1, updatedAt: now })
      .where(and(seasonWhere(scope), eq(editorialSeason.version, change.version))).returning();
    if (!bumped) throw new ProblemError(409, "Stale editorial season");
    await recordAudit(tx, { actor: actor.principal, action: "editorial.episode.reschedule",
      resource: { type: "editorial_episode", id: identity(scope) + ":" + episodeKey, productId: scope.productId },
      outcome: "allowed", requestId: actor.requestId, details: { reason, before: dates(before), after: dates(after), version: bumped.version } });
    return { changed: true, version: bumped.version };
  });
}

export type EpisodeAddition = { version: number; key: string; title: string; brief: string; prepareAt: string; reviewBy: string; publishAt: string };

// Appends an episode to an existing season. A plan is strictly ordered by
// publication, so the new episode always comes last. Replaying the same
// addition is a no-op, even with the version the first call has consumed.
export async function addEditorialEpisode(db: Db, actor: EditorialActor, scope: SeasonScope, input: EpisodeAddition, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.episode.add");
  return db.transaction(async tx => {
    const season = await lockedSeason(tx, scope);
    if (!season) throw new ProblemError(404, "Unknown editorial season");
    const current = storedPlan(season, await loadEpisodes(tx, scope));
    const { version, ...episode } = input;
    const others = current.episodes.filter(e => e.key !== episode.key);
    const known = current.episodes.find(e => e.key === episode.key);
    let next: SeriesPlan;
    try {
      next = createSeriesPlan({ ...current, episodes: known
        ? current.episodes.map(e => e.key === episode.key ? episode : e) : [...others, episode] });
    } catch (e) {
      if (known) throw new ProblemError(409, "Episode key already used by a different episode");
      if (e instanceof RangeError) throw new ProblemError(400, "Invalid editorial plan", { detail: e.message });
      throw e;
    }
    if (known) {
      if (stableStringify(next) !== stableStringify(current)) throw new ProblemError(409, "Episode key already used by a different episode");
      return { changed: false, version: season.version };
    }
    if (season.version !== version) throw new ProblemError(409, "Stale editorial season");
    const added = next.episodes.at(-1)!;
    const now = clock();
    if (new Date(added.publishAt).getTime() <= now.getTime()) throw new ProblemError(400, "Publication target must be in the future");
    await tx.insert(editorialEpisode).values({ productId: scope.productId, seriesKey: scope.seriesKey, season: scope.season,
      episodeKey: added.key, position: added.position, title: added.title, brief: added.brief,
      prepareAt: new Date(added.prepareAt), reviewBy: new Date(added.reviewBy), publishAt: new Date(added.publishAt) });
    return finishDecision(tx, actor, scope, added.key, version, now, "editorial.episode.add", { position: added.position, publishAt: added.publishAt });
  });
}

export type EpisodeDecision = { version: number; reason: string };
function validateDecision(episodeKey: string, input: EpisodeDecision) {
  const reason = input.reason.trim();
  if (!Number.isSafeInteger(input.version) || input.version < 1 ||
      !/^[a-z0-9][a-z0-9-]{0,39}$/.test(episodeKey) || !reason || reason.length > 2000) throw new ProblemError(400, "Invalid episode decision");
  return reason;
}
async function decisionContext(tx: Tx, scope: SeasonScope, episodeKey: string, version: number) {
  const season = await lockedSeason(tx, scope);
  if (!season) throw new ProblemError(404, "Unknown editorial season");
  if (season.version !== version) throw new ProblemError(409, "Stale editorial season");
  const [episode] = await tx.select().from(editorialEpisode).where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey))).for("update");
  if (!episode) throw new ProblemError(404, "Unknown editorial episode");
  return { season, episode };
}
async function finishDecision(tx: Tx, actor: EditorialActor, scope: SeasonScope, episodeKey: string, version: number,
  now: Date, action: string, details: Record<string, unknown>) {
  const [bumped] = await tx.update(editorialSeason).set({ version: version + 1, updatedAt: now })
    .where(and(seasonWhere(scope), eq(editorialSeason.version, version))).returning();
  if (!bumped) throw new ProblemError(409, "Stale editorial season");
  await recordAudit(tx, { actor: actor.principal, action, resource: { type: "editorial_episode", id: identity(scope) + ":" + episodeKey, productId: scope.productId },
    outcome: "allowed", requestId: actor.requestId, details: { ...details, version: bumped.version } });
  return { changed: true, version: bumped.version };
}

// Cancellation is terminal for this increment. A reserved publication slot is
// retained in the plan for history. No remote cancellation is inferred.
export async function cancelEditorialEpisode(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string, input: EpisodeDecision) {
  await authorizeWrite(db, scope, actor, "editorial.episode.cancel");
  const reason = validateDecision(episodeKey, input);
  return db.transaction(async tx => {
    const { season, episode } = await decisionContext(tx, scope, episodeKey, input.version);
    if (episode.cancelledAt) {
      if (episode.cancellationReason === reason) return { changed: false, version: season.version };
      throw new ProblemError(409, "Episode already cancelled");
    }
    if (episode.taskId || episode.cmsRef) throw new ProblemError(409, "Linked episode requires coordinated cancellation");
    const now = new Date();
    await tx.update(editorialEpisode).set({ cancelledAt: now, cancellationReason: reason, updatedAt: now })
      .where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey)));
    return finishDecision(tx, actor, scope, episodeKey, season.version, now, "editorial.episode.cancel", { reason });
  });
}

// Link an existing task to two locale observations of the SAME CMS article.
// Import inventory is evidence of observation, not proof of current remote state
// or a publication grant. Require a deliberate operator decision.
export async function linkEditorialCms(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  input: EpisodeDecision & { cmsArticleId: string }, token?: ProductionLeaseToken) {
  const action = token ? "editorial.production.complete" : "editorial.episode.link_cms";
  await authorizeWrite(db, scope, actor, action);
  if (token) validateLease(episodeKey, token.runId, undefined, token.fence);
  const reason = validateDecision(episodeKey, input);
  if (scope.productId !== "insight" || !/^[1-9][0-9]{0,15}$/.test(input.cmsArticleId) || !Number.isSafeInteger(Number(input.cmsArticleId))) {
    throw new ProblemError(400, "Invalid Insight CMS article identity");
  }
  const cmsRef = "insight:" + input.cmsArticleId;
  const refs = ["en", "fr"].map(locale => input.cmsArticleId + ":" + locale);
  return db.transaction(async tx => {
    const { season, episode } = await decisionContext(tx, scope, episodeKey, input.version);
    if (episode.cancelledAt || !episode.taskId) throw new ProblemError(409, "Episode needs an active production task");
    if (episode.cmsRef && episode.cmsRef !== cmsRef) throw new ProblemError(409, "Episode already linked to another CMS article");
    const [lease] = await tx.select().from(editorialProductionLease).where(leaseWhere(scope, episodeKey)).orderBy(desc(editorialProductionLease.fence)).limit(1);
    if (token) {
      assertLeaseToken(lease, actor, token, new Date());
      if (episode.cmsRef) throw new ProblemError(409, "Episode already linked");
    } else if (activeLease(lease, new Date())) throw new ProblemError(409, "Active production reservation requires fenced completion");
    const [linkedTask] = await tx.select().from(task).where(and(eq(task.id, episode.taskId), eq(task.productId, scope.productId))).for("update");
    if (!linkedTask || linkedTask.archivedAt || linkedTask.type !== "article") throw new ProblemError(409, "Invalid or archived production task");
    const imports = await tx.select().from(importItem).where(and(eq(importItem.origin, "cms"), inArray(importItem.externalRef, refs)))
      .orderBy(asc(importItem.externalRef)).for("update");
    if (imports.length !== 2 || imports.some(i => i.payload.locale !== i.externalRef.split(":")[1] ||
      !i.title.trim() || typeof i.payload.updatedAt !== "string" || !Number.isFinite(Date.parse(i.payload.updatedAt)))) {
      throw new ProblemError(409, "Both CMS locale observations are required");
    }
    if (imports.some(i => (i.status !== "new" && !(i.status === "linked" && i.taskId === linkedTask.id)) || (i.taskId && i.taskId !== linkedTask.id))) {
      throw new ProblemError(409, "CMS import already decided or linked elsewhere");
    }
    const [other] = await tx.select().from(editorialEpisode).where(eq(editorialEpisode.cmsRef, cmsRef)).limit(1);
    if (other && (other.productId !== scope.productId || other.seriesKey !== scope.seriesKey || other.season !== scope.season || other.episodeKey !== episodeKey)) {
      throw new ProblemError(409, "CMS article already belongs to another episode");
    }
    if (episode.cmsRef === cmsRef && imports.every(i => i.status === "linked" && i.taskId === linkedTask.id)) return { changed: false, version: season.version };
    // Do not change the provenance of frozen/reviewed content. A same-link replay
    // remains safe, but new attachment requires a pre-review production task.
    if (!["qualifying", "preparing"].includes(linkedTask.state)) throw new ProblemError(409, "CMS linking requires a pre-review task");
    const now = new Date();
    if (token) {
      // Recheck after acquiring the task and import locks. No remote call
      // is performed under a lease, and completion cannot imply approval.
      const current = assertLeaseToken(lease, actor, token, now);
      if (now >= episode.publishAt) throw new ProblemError(409, "Production window expired");
      const [released] = await tx.update(editorialProductionLease).set({ releasedAt: now })
        .where(and(leaseWhere(scope, episodeKey), eq(editorialProductionLease.fence, current.fence))).returning();
      if (!released) throw new ProblemError(409, "Production lease changed");
    }
    for (const item of imports) {
      if (item.status === "linked") continue;
      const [claimed] = await tx.update(importItem).set({ status: "linked", taskId: linkedTask.id, decidedBy: actor.principal.userId, decidedAt: now })
        .where(and(eq(importItem.id, item.id), eq(importItem.status, "new"))).returning();
      if (!claimed) throw new ProblemError(409, "CMS import already decided");
      await tx.insert(taskSource).values({ taskId: linkedTask.id, origin: "cms", title: item.title, url: item.url,
        note: "CMS observation " + item.externalRef + " at " + item.syncedAt.toISOString(), addedBy: actor.principal.userId });
    }
    await tx.update(editorialEpisode).set({ cmsRef, updatedAt: now }).where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey)));
    return finishDecision(tx, actor, scope, episodeKey, season.version, now, action,
      { reason, cmsRef, ...(token ? { runId: token.runId, fence: token.fence } : {}), taskId: linkedTask.id, observations: imports.map(i => ({ importId: i.id, externalRef: i.externalRef, syncedAt: i.syncedAt.toISOString(), upstreamUpdatedAt: i.payload.updatedAt })) });
  });
}

export type ProductionLeaseCommand = { runId: string; minutes: number };
export type ProductionLeaseToken = { runId: string; fence: number };
type LeaseRow = typeof editorialProductionLease.$inferSelect;
const leaseWhere = (s: SeasonScope, episodeKey: string) => and(
  eq(editorialProductionLease.productId, s.productId), eq(editorialProductionLease.seriesKey, s.seriesKey),
  eq(editorialProductionLease.season, s.season), eq(editorialProductionLease.episodeKey, episodeKey));
const runPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateLease(episodeKey: string, runId: string, minutes?: number, fence?: number) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(episodeKey) || !runPattern.test(runId) ||
      (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 5 || minutes > 30)) ||
      (fence !== undefined && (!Number.isInteger(fence) || fence < 1 || fence > 2147483647))) {
    throw new ProblemError(400, "Invalid production lease command");
  }
}
async function leaseContext(tx: Tx, scope: SeasonScope, episodeKey: string) {
  const season = await lockedSeason(tx, scope);
  if (!season) throw new ProblemError(404, "Unknown editorial season");
  const [episode] = await tx.select().from(editorialEpisode).where(and(episodeWhere(scope), eq(editorialEpisode.episodeKey, episodeKey))).for("update");
  if (!episode) throw new ProblemError(404, "Unknown editorial episode");
  const [latest] = await tx.select().from(editorialProductionLease).where(leaseWhere(scope, episodeKey))
    .orderBy(desc(editorialProductionLease.fence)).limit(1);
  return { episode, latest };
}
function activeLease(row: LeaseRow | undefined, now: Date): boolean {
  return !!row && !row.releasedAt && row.expiresAt > now;
}
async function assertProductionEligible(tx: Tx, scope: SeasonScope, episode: EpisodeRow, now: Date) {
  if (episode.cancelledAt || episode.cmsRef || !episode.taskId || now < episode.prepareAt || now >= episode.publishAt) {
    throw new ProblemError(409, "Episode is not eligible for production");
  }
  const [t] = await tx.select().from(task).where(and(eq(task.productId, scope.productId), eq(task.id, episode.taskId))).for("update");
  if (!t || t.archivedAt || t.type !== "article" || !["qualifying", "preparing"].includes(t.state)) {
    throw new ProblemError(409, "Production task is not eligible");
  }
}
const leaseResult = (scope: SeasonScope, episode: EpisodeRow, row: LeaseRow) => ({
  productionKey: identity(scope) + ":" + episode.episodeKey,
  taskId: episode.taskId!, runId: row.runId, fence: row.fence, expiresAt: row.expiresAt.toISOString(),
});
async function auditLease(tx: Tx, actor: EditorialActor, scope: SeasonScope, episodeKey: string, action: string, row: LeaseRow) {
  await recordAudit(tx, { actor: actor.principal, action, resource: { type: "editorial_episode", id: identity(scope) + ":" + episodeKey, productId: scope.productId },
    outcome: "allowed", requestId: actor.requestId, details: { runId: row.runId, fence: row.fence, expiresAt: row.expiresAt.toISOString() } });
}

// A run identity is a durable attempt receipt, not the CMS idempotency key.
// Replaying a completed or expired run cannot claim again. Every new claim
// increments the fence. All writers take season -> episode -> task locks.
export async function claimEditorialProduction(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  input: ProductionLeaseCommand, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.production.claim");
  validateLease(episodeKey, input.runId, input.minutes);
  return db.transaction(async tx => {
    const { episode, latest } = await leaseContext(tx, scope, episodeKey);
    const now = clock();
    await assertProductionEligible(tx, scope, episode, now);
    const runId = input.runId.toLowerCase();
    const [existing] = await tx.select().from(editorialProductionLease)
      .where(and(leaseWhere(scope, episodeKey), eq(editorialProductionLease.runId, runId)));
    if (existing) {
      if (existing.fence !== latest?.fence || existing.ownerId !== actor.principal.userId || !activeLease(existing, now)) {
        throw new ProblemError(409, "Production attempt is no longer active");
      }
      return leaseResult(scope, episode, existing);
    }
    if (activeLease(latest, now)) throw new ProblemError(409, "Episode is already reserved");
    const fence = (latest?.fence ?? 0) + 1;
    if (fence > 2147483647) throw new ProblemError(409, "Production attempt limit reached");
    const expiresAt = new Date(Math.min(now.getTime() + input.minutes * 60_000, episode.publishAt.getTime()));
    const [row] = await tx.insert(editorialProductionLease).values({
      ...scope, episodeKey, fence, runId, ownerId: actor.principal.userId, acquiredAt: now, expiresAt,
    }).returning();
    if (!row) throw new Error("Missing production lease");
    await auditLease(tx, actor, scope, episodeKey, "editorial.production.claim", row);
    return leaseResult(scope, episode, row);
  });
}
function assertLeaseToken(latest: LeaseRow | undefined, actor: EditorialActor, token: ProductionLeaseToken, now: Date): LeaseRow {
  if (!latest || !activeLease(latest, now) || latest.ownerId !== actor.principal.userId ||
      latest.runId !== token.runId.toLowerCase() || latest.fence !== token.fence) {
    throw new ProblemError(409, "Production lease is expired or superseded");
  }
  return latest;
}
export async function renewEditorialProduction(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  input: ProductionLeaseCommand & ProductionLeaseToken, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.production.renew");
  validateLease(episodeKey, input.runId, input.minutes, input.fence);
  return db.transaction(async tx => {
    const { episode, latest } = await leaseContext(tx, scope, episodeKey);
    const now = clock();
    const row = assertLeaseToken(latest, actor, input, now);
    await assertProductionEligible(tx, scope, episode, now);
    const expiresAt = new Date(Math.min(episode.publishAt.getTime(), Math.max(row.expiresAt.getTime(), now.getTime() + input.minutes * 60_000)));
    if (expiresAt.getTime() === row.expiresAt.getTime()) return leaseResult(scope, episode, row);
    const [updated] = await tx.update(editorialProductionLease).set({ expiresAt })
      .where(and(leaseWhere(scope, episodeKey), eq(editorialProductionLease.fence, row.fence))).returning();
    if (!updated) throw new ProblemError(409, "Production lease changed");
    await auditLease(tx, actor, scope, episodeKey, "editorial.production.renew", updated);
    return leaseResult(scope, episode, updated);
  });
}
export async function releaseEditorialProduction(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  input: ProductionLeaseToken, clock: () => Date = () => new Date()) {
  await authorizeWrite(db, scope, actor, "editorial.production.release");
  validateLease(episodeKey, input.runId, undefined, input.fence);
  return db.transaction(async tx => {
    const { latest } = await leaseContext(tx, scope, episodeKey);
    const now = clock();
    if (latest?.releasedAt && latest.ownerId === actor.principal.userId && latest.runId === input.runId.toLowerCase() && latest.fence === input.fence) return { released: false };
    const row = assertLeaseToken(latest, actor, input, now);
    const [updated] = await tx.update(editorialProductionLease).set({ releasedAt: now })
      .where(and(leaseWhere(scope, episodeKey), eq(editorialProductionLease.fence, row.fence))).returning();
    if (!updated) throw new ProblemError(409, "Production lease changed");
    await auditLease(tx, actor, scope, episodeKey, "editorial.production.release", updated);
    return { released: true };
  });
}

export async function completeEditorialProduction(db: Db, actor: EditorialActor, scope: SeasonScope, episodeKey: string,
  input: EpisodeDecision & { cmsArticleId: string } & ProductionLeaseToken) {
  return linkEditorialCms(db, actor, scope, episodeKey, input, { runId: input.runId, fence: input.fence });
}
