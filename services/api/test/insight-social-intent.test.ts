import { describe,expect,it } from "vitest";
import { eq } from "drizzle-orm";
import { approval, contentVersion, importItem, product, socialAccount, task } from "../src/db/schema.ts";
import { sha256 } from "../src/pipeline/engine.ts";
import { deriveInitialSocialIntent, observeApprovedPublicRevision, hashSocialIntentReview, SocialIntentReview, issueBlockedSocialHandoff } from "../src/publishing/insight-social-intent.ts";
import { createHarness } from "./support/harness.ts";
import type { Cms } from "../src/integrations/types.ts";
import { stableStringify } from "../src/visuals/canonical.ts";
import type { Principal } from "../src/auth/rbac.ts";

describe("review-bound initial Insight intent",()=>{
  it("derives exact evidence without authorization; rejects changed content, mapping, role and article approval",async()=>{
    const h=await createHarness();
    try {
      const token=await h.signIn("social-review@example.com");
      const userId=await h.userIdOf(token);
      const principal:Principal={userId,email:"social-review@example.com",name:"Operator",grants:[{role:"operator",productId:"insight"}]};
      await h.db.insert(product).values({id:"insight",name:"Insight"});
      const [account]=await h.db.insert(socialAccount).values({productId:"insight",provider:"buffer",channel:"linkedin",
        externalRef:"fixture-channel",handle:"@insight",displayName:"Insight"}).returning();
      const [t]=await h.db.insert(task).values({productId:"insight",type:"post",title:"Social review",state:"approved"}).returning();
      const localeHashes={fr:"a".repeat(64),en:"b".repeat(64)};
      const algorithm="insight-post-document-v1-sha256" as const;
      const documentHash=await sha256(stableStringify({algorithm,postId:42,localeHashes}));
      const reviewed={contract:"insight-social-intent-review-v2",postId:42,locale:"fr",accountId:account!.id,
        channelId:"fixture-channel",channel:"linkedin",documentHash,text:"Reviewed social text",mediaId:7,imageSha256:"a".repeat(64),
        imageURL:"https://insight.example/media/fixture.png",altText:"Reviewed banner",mimeType:"image/png"};
      const body=JSON.stringify(reviewed);
      const [v]=await h.db.insert(contentVersion).values({taskId:t!.id,n:1,channel:"linkedin",body,contentHash:await sha256(body)}).returning();
      const [a]=await h.db.insert(approval).values({taskId:t!.id,contentVersionId:v!.id,contentHash:v!.contentHash,
        assetSetHash:await sha256("[]"),approverId:userId,decision:"approved"}).returning();
      const [source]=await h.db.insert(importItem).values({origin:"cms",externalRef:"42:fr",title:"Article",
        url:"https://insight.example/fr/posts/article",payload:{isPublic:true},observedAt:new Date()}).returning();
      const read=()=>deriveInitialSocialIntent(h.db,principal,t!.id);
      const first=await read();
      expect(first).toMatchObject({postId:42,locale:"fr",channelId:"fixture-channel",occurrenceKey:"campaign:initial",
        taskId:t!.id,approvalId:a!.id,publicRevisionVerified:false,mediaVerified:false,publicationAuthorized:false,providerCallAuthorized:false});
      expect(first.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(await read()).toEqual(first);
      const manifest={postId:42,algorithm,documentHash,localeHashes,status:"published" as const,reviewUrl:"https://insight.example/admin"};
      const cms:Cms={name:"insight-cms",listArticles:async()=>[],getPublishedRevisionManifest:async()=>manifest};
      const verify=(adapter:Cms=cms)=>observeApprovedPublicRevision(h.db,principal,t!.id,adapter);
      expect(await verify()).toMatchObject({publicRevisionVerified:true,consistency:"non_atomic_observation",
        mediaVerified:false,publicationAuthorized:false,providerCallAuthorized:false});
      const secret="fixture-social-reservation-key-only-123456";
      const issuedAt=1760000000000;
      const handoff=await issueBlockedSocialHandoff(h.db,principal,t!.id,cms,secret,()=>issuedAt);
      expect(handoff.envelope).toMatchObject({reviewBody:body,taskId:t!.id,approvalId:a!.id,
        payloadSha256:first.payloadSha256,providerPayloadSha256:first.providerPayloadSha256});
      expect(handoff).toMatchObject({expiresAt:issuedAt+120000,publicationAuthorized:false,providerCallAuthorized:false});
      const [encoded,signature]=handoff.permit.split(".");
      const claim=JSON.parse(atob(encoded!.replace(/-/g,"+").replace(/_/g,"/")));
      expect(claim).toEqual({v:1,purpose:"reserve-blocked-social-intent",aud:"trigenys-insight",
        payloadSha256:first.payloadSha256,providerPayloadSha256:first.providerPayloadSha256,issuedAt,expiresAt:issuedAt+120000});
      const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
      const bytes=Uint8Array.from(signature!.match(/../g)!,x=>parseInt(x,16));
      expect(await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode("studio-social-reservation-v1."+encoded))).toBe(true);
      expect(await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode("studio-series-v1."+encoded))).toBe(false);
      await expect(issueBlockedSocialHandoff(h.db,principal,t!.id,cms,undefined)).rejects.toMatchObject({status:503});
      await expect(verify({...cms,name:"mock-cms"})).rejects.toMatchObject({status:409});
      await expect(verify({...cms,getPublishedRevisionManifest:async()=>({...manifest,status:"draft"})})).rejects.toMatchObject({status:409});
      await expect(verify({...cms,getPublishedRevisionManifest:async()=>({...manifest,localeHashes:{...localeHashes,en:"c".repeat(64)}})})).rejects.toMatchObject({status:409});
      const other={fr:"c".repeat(64),en:"d".repeat(64)};
      const otherHash=await sha256(stableStringify({algorithm,postId:42,localeHashes:other}));
      await expect(verify({...cms,getPublishedRevisionManifest:async()=>({...manifest,localeHashes:other,documentHash:otherHash})})).rejects.toMatchObject({status:409});
      await expect(verify({...cms,getPublishedRevisionManifest:async()=>{
        await h.db.update(socialAccount).set({active:false}).where(eq(socialAccount.id,account!.id));
        return manifest;
      }})).rejects.toMatchObject({status:409});
      await h.db.update(socialAccount).set({active:true}).where(eq(socialAccount.id,account!.id));
      await expect(deriveInitialSocialIntent(h.db,{...principal,grants:[{role:"reviewer",productId:"insight"}]},t!.id)).rejects.toMatchObject({status:403});
      await h.db.update(socialAccount).set({active:false}).where(eq(socialAccount.id,account!.id));
      await expect(read()).rejects.toMatchObject({status:409});
      await h.db.update(socialAccount).set({active:true}).where(eq(socialAccount.id,account!.id));
      await h.db.update(importItem).set({payload:{status:"published"}}).where(eq(importItem.id,source!.id));
      await expect(read()).rejects.toMatchObject({status:409});
      await h.db.update(importItem).set({payload:{isPublic:true}}).where(eq(importItem.id,source!.id));
      await h.db.update(contentVersion).set({body:JSON.stringify({...reviewed,text:"Edited"})}).where(eq(contentVersion.id,v!.id));
      await expect(read()).rejects.toMatchObject({status:409});
      await h.db.update(contentVersion).set({body}).where(eq(contentVersion.id,v!.id));
      await h.db.update(task).set({type:"article"}).where(eq(task.id,t!.id));
      await expect(read()).rejects.toMatchObject({status:409});
    } finally {await h.close()}
  }, 30000); // Multiple migrated-DB transactions and WebCrypto checks under parallel CI load.
});

// Shared fixed vector independently computed from sorted UTF-8 JSON.
it("matches the Insight v2 cross-runtime golden contract",async()=>{
  const vector={
  "reviewBody": "{\"accountId\":\"11111111-1111-4111-8111-111111111111\",\"altText\":\"Bannière approuvée\",\"channel\":\"facebook\",\"channelId\":\"fixture-channel\",\"contract\":\"insight-social-intent-review-v2\",\"documentHash\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"imageSha256\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"imageURL\":\"https://insight.trigenys.com/media/fixture.png\",\"locale\":\"fr\",\"mediaId\":7,\"mimeType\":\"image/png\",\"postId\":42,\"text\":\"Épreuve — texte approuvé\\nhttps://insight.trigenys.com/fr/posts/fixture\"}",
  "taskId": "22222222-2222-4222-8222-222222222222",
  "approvalId": "33333333-3333-4333-8333-333333333333",
  "contentVersionId": "44444444-4444-4444-8444-444444444444",
  "assetSetHash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  "contentHash": "d5eafd8db2f866c3a1a43bcb25d1bf670349e857a9d92697ead8b78a00f75972",
  "providerPayloadSha256": "ebd9b7b39c3bda865f4bd7a2e1cddf371d951ec6194ed22273c6cdba26e71094",
  "payloadSha256": "b3367818c53840d438b4289e9dcc255bed18648b741a0a585feab5a1de58d7ac"
};
  const {reviewBody,providerPayloadSha256,payloadSha256,...binding}=vector;
  const review=SocialIntentReview.parse(JSON.parse(reviewBody));
  expect(await sha256(reviewBody)).toBe(binding.contentHash);
  expect(await hashSocialIntentReview(review,binding)).toEqual({providerPayloadSha256,payloadSha256});
  for(const changed of [{...review,text:review.text+"!"},{...review,imageSha256:"d".repeat(64)},{...review,altText:"Changed"},{...review,channelId:"other"}]) {
    const result=await hashSocialIntentReview(changed,binding);
    expect(result.providerPayloadSha256).not.toBe(providerPayloadSha256);
    expect(result.payloadSha256).not.toBe(payloadSha256);
  }
});
