import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { editorialEpisode, editorialSeason, task } from "../db/schema.ts";
import type { Cms, CmsArticle } from "../integrations/types.ts";
import { ProblemError } from "../problem.ts";
import type { SeasonScope } from "./repository.ts";

const locales = ["fr", "en"] as const;
type Locale = typeof locales[number];
export type Observation = {
  locale: Locale; latestStatus: "draft" | "published" | null;
  isPublic: boolean | null; updatedAt: string | null;
};
type Episode = {
  episodeKey: string; title: string; prepareAt: Date; reviewBy: Date; publishAt: Date;
  taskId: string | null; cmsRef: string | null; cancelledAt: Date | null;
  taskState: string | null; archivedAt: Date | null;
};
export function assessEpisode(scope: SeasonScope, episode: Episode, now: Date, cmsRows: Record<Locale, CmsArticle[] | null>) {
  const match = /^insight:([1-9][0-9]{0,15})$/.exec(episode.cmsRef ?? "");
  const observations: Observation[] = match && scope.productId === "insight" ? locales.map(locale => {
    const rows = cmsRows[locale]?.filter(r => r.externalRef === match[1] + ":" + locale && r.locale === locale) ?? [];
    const row = rows.length === 1 ? rows[0] : undefined;
    if (!row || !Number.isFinite(Date.parse(row.updatedAt)) || !["draft", "published"].includes(row.status)) {
      return { locale, latestStatus: null, isPublic: null, updatedAt: null };
    }
    return { locale, latestStatus: row.status, isPublic: typeof row.isPublic === "boolean" ? row.isPublic : null, updatedAt: new Date(row.updatedAt).toISOString() };
  }) : [];
  const cmsState = !episode.cmsRef ? "unlinked" : observations.length !== 2 || observations.some(o => o.latestStatus === null || o.isPublic === null)
    ? "unknown" : observations.every(o => o.latestStatus === "published" && o.isPublic === true)
    ? "public_latest" : observations.some(o => o.isPublic === true) ? "public_with_revision_or_partial" : "not_public";
  const stage = episode.cancelledAt ? "cancelled" : episode.archivedAt ? "archived_task" :
    episode.taskId && !episode.taskState ? "missing_task" :
    episode.taskId ? "task_linked" : episode.publishAt <= now ? "expired" :
    episode.prepareAt <= now ? "due" : "future";
  return {
    episodeKey: episode.episodeKey, title: episode.title,
    productionKey: `series:${scope.productId}:${scope.seriesKey}:${scope.season}:${episode.episodeKey}`,
    taskId: episode.taskId, taskState: episode.taskState, cmsRef: episode.cmsRef,
    reviewBy: episode.reviewBy.toISOString(), publishAt: episode.publishAt.toISOString(),
    stage, cmsState, observations,
  };
}

// Read-only projection. DB snapshot and remote observations are deliberately
// separate: no network request inside a transaction, no mutation or approval.
export async function inspectEditorialSeason(db: Db, scope: SeasonScope, cms: Cms | null) {
  const snapshot = await db.transaction(async tx => {
    const [season] = await tx.select({ version: editorialSeason.version }).from(editorialSeason)
      .where(and(eq(editorialSeason.productId, scope.productId), eq(editorialSeason.seriesKey, scope.seriesKey), eq(editorialSeason.season, scope.season))).for("share");
    if (!season) throw new ProblemError(404, "Unknown editorial season");
    const rows = await tx.select({
      episodeKey: editorialEpisode.episodeKey, title: editorialEpisode.title,
      prepareAt: editorialEpisode.prepareAt, reviewBy: editorialEpisode.reviewBy, publishAt: editorialEpisode.publishAt,
      taskId: editorialEpisode.taskId, cmsRef: editorialEpisode.cmsRef, cancelledAt: editorialEpisode.cancelledAt,
      taskState: task.state, archivedAt: task.archivedAt,
    }).from(editorialEpisode).leftJoin(task, and(eq(task.id, editorialEpisode.taskId), eq(task.productId, scope.productId)))
      .where(and(eq(editorialEpisode.productId, scope.productId), eq(editorialEpisode.seriesKey, scope.seriesKey), eq(editorialEpisode.season, scope.season)))
      .orderBy(asc(editorialEpisode.position));
    return { version: season.version, rows, at: new Date() };
  });
  const cmsRows: Record<Locale, CmsArticle[] | null> = { fr: null, en: null };
  let inventoryState = "not_requested";
  if (scope.productId === "insight" && snapshot.rows.some(r => r.cmsRef)) {
    if (!cms || cms.name !== "insight-cms") inventoryState = "unavailable";
    else {
      const result = await Promise.allSettled(locales.map(locale => cms.listArticles({ limit: 200, locale })));
      for (let i = 0; i < locales.length; i++) {
        const r = result[i];
        if (r?.status === "fulfilled") cmsRows[locales[i]!] = r.value;
      }
      inventoryState = result.every(r => r.status === "fulfilled") ? "bounded" : result.some(r => r.status === "fulfilled") ? "partial" : "unavailable";
    }
  }
  return {
    version: snapshot.version, snapshotAt: snapshot.at.toISOString(), observedAt: new Date().toISOString(),
    inventoryState, episodes: snapshot.rows.map(e => assessEpisode(scope, e, snapshot.at, cmsRows)),
  };
}
