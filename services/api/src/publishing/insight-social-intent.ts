import type { InsightCms } from "../integrations/insight/cms.ts";
import { signEditorialEvidence } from "../editorial/signing.ts";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { decide, type Principal } from "../auth/rbac.ts";
import type { Db, Tx } from "../db/client.ts";
import { importItem, socialAccount } from "../db/schema.ts";
import { approvalIsValid, loadSnapshot, resourceOf, sha256 } from "../pipeline/engine.ts";
import { type Cms } from "../integrations/types.ts";
import { stableStringify } from "../visuals/canonical.ts";
import { ProblemError } from "../problem.ts";

// Explicit review format for a future, initial Insight social occurrence.
// All identities below are part of the content version that a human reviews.
// Ordinary post text and the existing article-review manifest are not permits.
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const SocialIntentReview = z.object({
  contract: z.literal("insight-social-intent-review-v2"),
  postId: z.number().int().positive().max(2147483647),
  locale: z.enum(["fr","en"]),
  accountId: z.uuid(),
  channelId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  channel: z.enum(["linkedin","facebook","threads"]),
  documentHash: digest,
  text: z.string().min(1).max(3000).refine(v=>v.trim().length>0),
  mediaId: z.number().int().positive().max(2147483647),
  imageSha256: digest,
  imageURL: z.url().max(2048),
  altText: z.string().min(1).max(2000),
  mimeType: z.enum(["image/png","image/jpeg","image/webp"]),
}).strict();

const reject = (reason:string):never => { throw new ProblemError(409,"Social intent review unavailable",{detail:reason}); };

type Review = z.infer<typeof SocialIntentReview>;
type ApprovalBinding = {taskId:string;approvalId:string;contentVersionId:string;contentHash:string;assetSetHash:string};

// Mirror of the existing Insight draftInput builder. Cross-runtime golden
// vectors pin its exact canonical projection; this is not a publisher.
export async function hashReviewedDraft(r: Review) {
  const providerInput = {channelId:r.channelId,text:r.text,schedulingType:"automatic",
    mode:"addToQueue",saveToDraft:true,needsApproval:false,
    assets:[{image:{url:r.imageURL,metadata:{altText:r.altText}}}],
    ...(r.channel==="facebook"?{metadata:{facebook:{type:"post"}}}:{}),
    source:"trigenys-insight",aiAssisted:true};
  return sha256(stableStringify({algorithm:"insight-buffer-draft-v1-sha256",
    postId:r.postId,locale:r.locale,mediaId:r.mediaId,imageSha256:r.imageSha256,providerInput}));
}

export async function hashSocialIntentReview(r: Review, binding: ApprovalBinding) {
  const providerPayloadSha256=await hashReviewedDraft(r);
  const manifest={algorithm:"insight-social-intent-v2-sha256",postId:r.postId,locale:r.locale,
    channelId:r.channelId,occurrenceKey:"campaign:initial",...binding,providerPayloadSha256,reviewedDocument:r};
  return {providerPayloadSha256,payloadSha256:await sha256(stableStringify(manifest))};
}

// Internal evidence projection only. Does not issue a permit or touch Insight.
// Existing approval and account rows are authoritative for Studio's local
// observation; neither a CMS public revision nor remote media is verified.
async function deriveReview(tx: Tx, principal: Principal, taskId: string) {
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
    if (r.channel === "threads" && (new TextEncoder().encode(r.text).length > 500 || (r.text.match(/https?:\/\/[^\s]+/gi) ?? []).length > 5))
      return reject("Reviewed Threads content exceeds provider limits");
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
    const hashes=await hashSocialIntentReview(r,{taskId:s.task.id,approvalId:a.id,
      contentVersionId:v.id,contentHash:v.contentHash,assetSetHash:a.assetSetHash});
    const evidence = {
      postId:r.postId,locale:r.locale,channelId:r.channelId,occurrenceKey,
      taskId:s.task.id,approvalId:a.id,...hashes,
      contentVersionId:v.id,documentHash:r.documentHash,observedAt:source.observedAt.toISOString(),
      publicRevisionVerified:false as const,mediaVerified:false as const,
      publicationAuthorized:false as const,providerCallAuthorized:false as const,
    };
    const envelope={reviewBody:v.body,taskId:s.task.id,approvalId:a.id,contentVersionId:v.id,
      contentHash:v.contentHash,assetSetHash:a.assetSetHash,...hashes};
    return {evidence,envelope};
}

export async function deriveInitialSocialIntent(db: Db, principal: Principal, taskId: string) {
  return db.transaction(async tx => (await deriveReview(tx,principal,taskId)).evidence);
}


// Reuse the inventory-only reader. No database lock is held during network IO.
// Re-read local approval and target after the CMS observation to detect edits.
// This is an observation, not an atomic cross-service fence or permit.
export async function observeApprovedPublicRevision(db: Db, principal: Principal, taskId: string, cms: Cms) {
  const before = await deriveInitialSocialIntent(db, principal, taskId);
  if (cms.name !== "insight-cms" || !cms.getPublishedRevisionManifest)
    return reject("Published revision reader unavailable");
  const started = Date.now();
  const published = await cms.getPublishedRevisionManifest(before.postId);
  const digest = /^[a-f0-9]{64}$/;
  if (published.postId !== before.postId || published.status !== "published" ||
      published.algorithm !== "insight-post-document-v1-sha256" ||
      !digest.test(published.localeHashes.fr) || !digest.test(published.localeHashes.en) ||
      published.documentHash !== await sha256(stableStringify({
        algorithm:published.algorithm, postId:published.postId, localeHashes:published.localeHashes
      })) || published.documentHash !== before.documentHash)
    return reject("Approved document is not the observed public revision");
  const after = await deriveInitialSocialIntent(db, principal, taskId);
  if (stableStringify(before) !== stableStringify(after))
    return reject("Local review evidence changed during CMS observation");
  if (Date.now() - started > 20000)
    return reject("Public revision observation expired");
  return { ...after, publicRevisionVerified: true as const,
    publicRevisionObservedAt: new Date().toISOString(),
    consistency: "non_atomic_observation" as const,
    publicationAuthorized:false as const, providerCallAuthorized:false as const };
}


// Internal, reservation-only handoff. No HTTP endpoint or live transport.
// The caller supplies the configured signing key; no new secret provisioned.
// The current article and social approval are independently checked. The
// signature attests only this blocked reservation, never a provider mutation.
export async function issueBlockedSocialHandoff(db: Db, principal: Principal, taskId: string,
  cms: Cms, secret: string | undefined, clock:()=>number=Date.now) {
  if (!secret || new TextEncoder().encode(secret).length < 32)
    throw new ProblemError(503,"Social reservation signing unavailable");
  const observed=await observeApprovedPublicRevision(db,principal,taskId,cms);
  return db.transaction(async tx=>{
    const current=await deriveReview(tx,principal,taskId);
    const {publicRevisionVerified,publicRevisionObservedAt,consistency,...rest}=observed;
    if (stableStringify({...rest,publicRevisionVerified:false})!==stableStringify(current.evidence) ||
        publicRevisionVerified!==true || consistency!=="non_atomic_observation" ||
        Date.now()-Date.parse(publicRevisionObservedAt)>20000)
      return reject("Approved observation no longer current");
    if (new TextEncoder().encode(current.envelope.reviewBody).length>24000)
      return reject("Social review envelope exceeds handoff limit");
    const issuedAt=clock();
    if (!Number.isSafeInteger(issuedAt) || issuedAt<=0 || issuedAt>Number.MAX_SAFE_INTEGER-120000)
      return reject("Invalid handoff clock");
    const claim={v:1,purpose:"reserve-blocked-social-intent",aud:"trigenys-insight",
      payloadSha256:current.envelope.payloadSha256,providerPayloadSha256:current.envelope.providerPayloadSha256,
      issuedAt,expiresAt:issuedAt+120000};
    const permit=await signEditorialEvidence("studio-social-reservation-v1.",claim,secret);
    return {envelope:current.envelope,permit,expiresAt:claim.expiresAt,
      publicationAuthorized:false as const,providerCallAuthorized:false as const};
  });
}

// Internal transport composition only. No UI/route/automatic caller.
// Fail closed unless explicitly configured and using a distinct key.
export async function transferBlockedSocialHandoff(db: Db,principal: Principal,taskId:string,cms:InsightCms,
  config:{enabled:boolean;secret:string|undefined;seriesSecret?:string}) {
  if(!config.enabled||!config.secret||config.secret===config.seriesSecret)
    throw new ProblemError(503,"Blocked social reservation transport unavailable");
  const handoff=await issueBlockedSocialHandoff(db,principal,taskId,cms,config.secret);
  return cms.reserveBlockedSocialIntent(handoff);
}
