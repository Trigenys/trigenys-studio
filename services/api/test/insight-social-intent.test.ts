import { describe,expect,it } from "vitest";
import { eq } from "drizzle-orm";
import { approval, contentVersion, importItem, product, socialAccount, task } from "../src/db/schema.ts";
import { sha256 } from "../src/pipeline/engine.ts";
import { deriveInitialSocialIntent, observeApprovedPublicRevision } from "../src/publishing/insight-social-intent.ts";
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
      const reviewed={contract:"insight-social-intent-review-v1",postId:42,locale:"fr",accountId:account!.id,
        channelId:"fixture-channel",channel:"linkedin",documentHash,text:"Reviewed social text"};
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
  });
});
