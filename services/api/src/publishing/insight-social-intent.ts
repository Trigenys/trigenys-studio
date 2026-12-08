import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { decide, type Principal } from "../auth/rbac.ts";
import type { Db } from "../db/client.ts";
import { importItem, socialAccount } from "../db/schema.ts";
import { approvalIsValid, loadSnapshot, resourceOf, sha256 } from "../pipeline/engine.ts";
import { SOCIAL_CHANNELS } from "../integrations/types.ts";
import { stableStringify } from "../visuals/canonical.ts";
import { ProblemError } from "../problem.ts";

// Explicit review format for a future, initial Insight social occurrence.
// All identities below are part of the content version that a human reviews.
// Ordinary post text and the existing article-review manifest are not permits.
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const SocialIntentReview = z.object({
  contract: z.literal("insight-social-intent-review-v1"),
  postId: z.number().int().positive().max(2147483647),
  locale: z.enum(["fr","en"]),
  accountId: z.uuid(),
  channelId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  channel: z.enum(SOCIAL_CHANNELS),
  documentHash: digest,
  text: z.string().min(1).max(3000).refine(v=>v.trim().length>0),
}).strict();

const reject = (reason:string):never => { throw new ProblemError(409,"Social intent review unavailable",{detail:reason}); };

// Internal evidence projection only. Does not issue a permit or touch Insight.
// Existing approval and account rows are authoritative for Studio's local
// observation; neither a CMS public revision nor remote media is verified.
export async function deriveInitialSocialIntent(db: Db, principal: Principal, taskId: string) {
  return db.transaction(async tx => {
    const s = await loadSnapshot(tx,taskId,true);
    if (!s || s.task.productId !== "insight" || s.task.type !== "post" ||
        s.task.archivedAt !== null || s.task.state !== "approved")
      return reject("A current approved Insight social task is required");
    if (!decide("content.publish",principal,await resourceOf(s)).allowed)
      throw new ProblemError(403,"Not allowed to publish this product");
    const v=s.latestVersion, a=s.latestApproval;
    if (!v || !a || !a.approverId || a.contentVersionId !== v.id ||
        a.taskId !== s.task.id || v.taskId !== s.task.id || !(await approvalIsValid(s)) ||
        await sha256(v.body) !== v.contentHash)
      return reject("Approval does not bind the exact current content and assets");
    let parsed:unknown;
    try { parsed=JSON.parse(v.body); } catch { return reject("Explicit social review document required"); }
    const review=SocialIntentReview.safeParse(parsed);
    if (!review.success) return reject("Explicit social review document required");
    const r=review.data;
    const [account]=await tx.select().from(socialAccount).where(and(eq(socialAccount.id,r.accountId),
      eq(socialAccount.productId,"insight"))).for("share");
    if (!account || !account.active || account.provider!=="buffer" ||
        account.externalRef!==r.channelId || account.channel!==r.channel || v.channel!==r.channel)
      return reject("Reviewed target account no longer matches Studio");
    const [source]=await tx.select().from(importItem).where(and(eq(importItem.origin,"cms"),
      eq(importItem.externalRef,`${r.postId}:${r.locale}`))).for("share");
    if (!source || !source.url || source.payload.isPublic!==true)
      return reject("Explicit public CMS observation is required");
    // A cached visibility observation is not the approved public digest.
    // The full envelope, including account and CMS identities, is hashed.
    // Initial is server-defined, never derived from a task UUID or retry nonce.
    const occurrenceKey="campaign:initial";
    const manifest={algorithm:"insight-social-intent-v1-sha256",postId:r.postId,locale:r.locale,
      channelId:r.channelId,occurrenceKey,taskId:s.task.id,approvalId:a.id,
      contentVersionId:v.id,contentHash:v.contentHash,assetSetHash:a.assetSetHash,
      reviewedDocument:r};
    return {
      postId:r.postId,locale:r.locale,channelId:r.channelId,occurrenceKey,
      taskId:s.task.id,approvalId:a.id,payloadSha256:await sha256(stableStringify(manifest)),
      contentVersionId:v.id,documentHash:r.documentHash,observedAt:source.observedAt.toISOString(),
      publicRevisionVerified:false as const,mediaVerified:false as const,
      publicationAuthorized:false as const,providerCallAuthorized:false as const,
    };
  });
}
