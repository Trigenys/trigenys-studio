import { and, eq } from "drizzle-orm";
import { recordAudit } from "../auth/audit.ts";
import { decide } from "../auth/rbac.ts";
import type { Db, Tx } from "../db/client.ts";
import { editorialEpisode, editorialSeason } from "../db/schema.ts";
import type { Cms, CmsRevisionManifest } from "../integrations/types.ts";
import { pipelineDefinition } from "../pipeline/definition.ts";
import { approvalIsValid, loadSnapshot, resourceOf, sha256 } from "../pipeline/engine.ts";
import { ProblemError } from "../problem.ts";
import { insertVersion } from "../routes/tasks.ts";
import { stableStringify } from "../visuals/canonical.ts";
import type { EditorialActor, SeasonScope } from "./repository.ts";

type Context = SeasonScope & { episodeKey: string };
const scopeWhere = (s: Context) => and(eq(editorialSeason.productId, s.productId), eq(editorialSeason.seriesKey, s.seriesKey), eq(editorialSeason.season, s.season));
async function snapshot(db: Db | Tx, scope: Context) {
  const [season] = await db.select({ version: editorialSeason.version }).from(editorialSeason).where(scopeWhere(scope)).for("share");
  if (!season) throw new ProblemError(404, "Unknown editorial season");
  const [episode] = await db.select().from(editorialEpisode).where(and(
    eq(editorialEpisode.productId, scope.productId), eq(editorialEpisode.seriesKey, scope.seriesKey),
    eq(editorialEpisode.season, scope.season), eq(editorialEpisode.episodeKey, scope.episodeKey)));
  if (!episode) throw new ProblemError(404, "Unknown editorial episode");
  const match = /^insight:([1-9][0-9]{0,15})$/.exec(episode.cmsRef ?? "");
  if (scope.productId !== "insight" || episode.cancelledAt || !episode.taskId || !match || !Number.isSafeInteger(Number(match[1])))
    throw new ProblemError(409, "Episode has no linked bilingual CMS article");
  const s = await loadSnapshot(db, episode.taskId, true);
  if (!s || s.task.productId !== scope.productId || s.task.archivedAt)
    throw new ProblemError(409, "Episode production task unavailable");
  return { season, episode, s, postId: Number(match[1]), productionKey: `series:${scope.productId}:${scope.seriesKey}:${scope.season}:${scope.episodeKey}` };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
function authorize(actor: EditorialActor, ctx: Snapshot) {
  const d = decide("content.write", actor.principal, { type: "task", id: ctx.s.task.id, productId: ctx.s.task.productId });
  if (!d.allowed) throw new ProblemError(403, d.reason);
}
function same(before: Snapshot, after: Snapshot) {
  if (before.season.version !== after.season.version || before.postId !== after.postId ||
      before.s.task.id !== after.s.task.id || before.s.task.version !== after.s.task.version ||
      before.s.latestVersion?.id !== after.s.latestVersion?.id)
    throw new ProblemError(409, "Editorial state changed; reload before retry");
}
function reviewBody(ctx: Snapshot, manifest: CmsRevisionManifest) {
  return stableStringify({
    kind: "insight-series-review-v1", productionKey: ctx.productionKey, taskId: ctx.s.task.id,
    postId: ctx.postId, publishAt: ctx.episode.publishAt.toISOString(),
    algorithm: manifest.algorithm, documentHash: manifest.documentHash, localeHashes: manifest.localeHashes,
    reviewUrl: manifest.reviewUrl,
    instruction: "Review both FR and EN in Insight, including images and sources, before approving this fingerprint. A content edit requires new review.",
  });
}
async function liveManifest(cms: Cms | null, postId: number) {
  if (!cms || !cms.getRevisionManifest) throw new ProblemError(503, "Live CMS revision reading unavailable");
  return cms.getRevisionManifest(postId);
}
export async function prepareSeriesReview(db: Db, actor: EditorialActor, scope: Context, cms: Cms | null) {
  const before = await db.transaction(tx => snapshot(tx, scope));
  authorize(actor, before);
  const manifest = await liveManifest(cms, before.postId);
  if (manifest.status !== "draft") throw new ProblemError(409, "Review preparation requires a draft");
  return db.transaction(async tx => {
    const current = await snapshot(tx, scope);
    same(before, current);
    authorize(actor, current);
    const body = reviewBody(current, manifest);
    const previous = current.s.latestVersion;
    if (previous?.channel === "article" && previous.body === body)
      return { changed: false, contentVersionId: previous.id, documentHash: manifest.documentHash, reviewUrl: manifest.reviewUrl };
    if (pipelineDefinition.frozen.includes(current.s.task.state)) throw new ProblemError(409, "Task content is frozen");
    const version = await insertVersion(tx, current.s, { channel: "article", body, aiAssisted: false }, actor.principal);
    await recordAudit(tx, { actor: actor.principal, requestId: actor.requestId, action: "editorial.series.review.prepare",
      resource: { type: "task", id: current.s.task.id, productId: scope.productId }, outcome: "allowed",
      details: { documentHash: manifest.documentHash, contentVersionId: version.id, postId: current.postId } });
    return { changed: true, contentVersionId: version.id, documentHash: manifest.documentHash, reviewUrl: manifest.reviewUrl };
  });
}
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
async function signPermit(claim: object, secret: string) {
  const encoded = base64url(new TextEncoder().encode(JSON.stringify(claim)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("studio-series-v1." + encoded)));
  return encoded + "." + Array.from(signature, b => b.toString(16).padStart(2, "0")).join("");
}
export async function issueSeriesPublicationPermit(db: Db, actor: EditorialActor, scope: Context, cms: Cms | null, secret: string | undefined, clock: () => Date = () => new Date()) {
  if (!secret || secret.length < 32) throw new ProblemError(503, "Series publication signing unavailable");
  const before = await db.transaction(tx => snapshot(tx, scope));
  authorize(actor, before);
  const manifest = await liveManifest(cms, before.postId);
  return db.transaction(async tx => {
    const current = await snapshot(tx, scope);
    same(before, current);
    const d = decide("content.publish", actor.principal, await resourceOf(current.s));
    if (!d.allowed) throw new ProblemError(403, d.reason);
    const v = current.s.latestVersion;
    const a = current.s.latestApproval;
    if (current.s.task.state !== "approved" || !v || !a || !a.approverId ||
        a.contentVersionId !== v.id || !await approvalIsValid(current.s) ||
        v.channel !== "article" || v.body !== reviewBody(current, manifest) || v.contentHash !== await sha256(v.body))
      throw new ProblemError(409, "Current CMS revision does not match the reviewed content");
    const issuedAt = clock().getTime();
    const publishAt = current.episode.publishAt.getTime();
    if (issuedAt < publishAt) throw new ProblemError(409, "Episode is not due for publication");
    const expiresAt = issuedAt + 120000;
    const permit = await signPermit({ v: 1, postId: current.postId, documentHash: manifest.documentHash, approvalId: a.id,
      taskId: current.s.task.id, productionKey: current.productionKey, publishAt, issuedAt, expiresAt }, secret);
    await recordAudit(tx, { actor: actor.principal, requestId: actor.requestId, action: "editorial.series.publication.permit",
      resource: { type: "task", id: current.s.task.id, productId: scope.productId }, outcome: "allowed",
      details: { approvalId: a.id, contentVersionId: v.id, documentHash: manifest.documentHash, expiresAt: new Date(expiresAt).toISOString() } });
    return { permit, postId: current.postId, approvalId: a.id, taskId: current.s.task.id,
      documentHash: manifest.documentHash, expiresAt: new Date(expiresAt).toISOString() };
  });
}
