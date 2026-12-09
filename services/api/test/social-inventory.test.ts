import { describe,expect,it } from "vitest";
import { readSocialInventory } from "../src/reporting/social-inventory.ts";
import { createHarness } from "./support/harness.ts";
import { importItem, product, socialAccount, task } from "../src/db/schema.ts";
const env={INSIGHT_BASE_URL:"https://insight.example",INSIGHT_STUDIO_INVENTORY_TOKEN:"test",INTEGRATION_CMS_MODE:"live" as const};
const canonical="https://insight.example/fr/posts/example";
const row={id:"00000000-0000-4000-8000-000000000001",postId:1,locale:"fr",state:"failed",channel:{id:"channel1",name:"Trigenys",service:"linkedin"},
  bufferPostId:"remote",bufferStatus:"sent",sourceURL:canonical+"?utm_source=linkedin",createdAt:"2026-12-01T08:00:00Z",updatedAt:"2026-12-02T08:00:00Z"};
const payload=(docs:unknown[],total=docs.length)=>({ok:true,docs,totalDocs:total,page:1,limit:100,hasNextPage:total>100});
describe("stored social inventory",()=>{
  it("does not call upstream outside Insight scope or in mock mode",async()=>{
    const noFetch=async()=>{throw Error("unexpected fetch")};
    expect(await readSocialInventory(env,["atelier"],noFetch)).toBeNull();
    expect(await readSocialInventory({...env,INTEGRATION_CMS_MODE:"mock"},["insight"],noFetch)).toBeNull();
  });
  it("counts stored exports once, requests no live refresh or mutation",async()=>{
    let requests=0;
    const result=await readSocialInventory(env,["insight"],async(_input,init)=>{
      requests++;
      expect(init?.redirect).toBe("manual");
      expect(JSON.parse(String(init?.body))).toEqual({operation:"buffer-list-posts",refresh:false,limit:100,page:1});
      return Response.json(payload([row]));
    });
    expect(requests).toBe(1);
    expect(result).toMatchObject({complete:true,total:1,accounts:[{accountRef:"channel1",states:{failed:1}}]});
    expect(result).not.toHaveProperty("reconciliation");
  });
  it("separates stored blocked scopes from verified provider metadata without extra calls",async()=>{
    let requests=0;
    const result=await readSocialInventory(env,["insight"],async()=>{
      requests++;
      return Response.json(payload([row,{...row,id:"00000000-0000-4000-8000-000000000002",
        postId:2,state:"blocked",channel:null,channelId:"channel1",bufferPostId:null,bufferStatus:null,sourceURL:null}]));
    });
    expect(requests).toBe(1);
    expect(result?.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({accountRef:"channel1",channel:"linkedin",states:{failed:1}}),
      expect.objectContaining({accountRef:"channel1",channel:"unknown",states:{blocked:1}})
    ]));
    expect(result?.accounts).toHaveLength(2);
  });
  it("does not report a malformed or partial inventory as a successful read",async()=>{
    expect(await readSocialInventory(env,["insight"],async()=>Response.json(payload([row],2)))).toBeNull();
    expect(await readSocialInventory(env,["insight"],async()=>new Response("",{status:403}))).toBeNull();
    let requests=0;
    expect(await readSocialInventory(env,["insight"],async(_input,init)=>{
      requests++;
      expect(init?.redirect).toBe("manual");
      return new Response(null,{status:307,headers:{location:"https://elsewhere.example/"}});
    })).toBeNull();
    expect(requests).toBe(1);
  });
  it("keeps historical unknown accounts and projects read-only reconciliation from the same inventory",async()=>{
    const h=await createHarness();
    try {
      await h.db.insert(product).values({id:"insight",name:"Insight"});
      await h.db.insert(importItem).values({origin:"cms",externalRef:"1:fr",title:"Example",url:canonical,
        observedAt:new Date(row.updatedAt)});
      await h.db.insert(socialAccount).values({productId:"insight",channel:"linkedin",provider:"buffer",
        externalRef:"channel1",handle:"@insight",displayName:"Insight"});
      const before=await h.db.select().from(importItem);
      let requests=0;
      const result=await readSocialInventory(env,["insight"],async()=>{requests++;return Response.json(payload([
        row,{...row,id:"00000000-0000-4000-8000-000000000002",postId:2,channel:null,bufferPostId:null,bufferStatus:null}
      ]))},h.db);
      expect(requests).toBe(1);
      expect(result?.accounts).toEqual(expect.arrayContaining([expect.objectContaining({accountRef:null})]));
      expect(result?.reconciliation).toEqual({sourceMatched:1,mappingMatched:1,linkedExports:0,observedSent:1,
        failedObservedSent:1,existingRemote:0,unconfirmedRemote:1,identityConflicts:1});
      // Same observed report, but a new upstream version supplies channelId
      // on every row. Explicit null is evidence of an unknown identity,
      // whereas an omitted field is an incomplete contract observation.
      const blocked={...row,id:"00000000-0000-4000-8000-000000000003",
        postId:2,state:"blocked",channel:null,channelId:"channel2",
        bufferPostId:null,bufferStatus:null,sourceURL:null};
      const current={...row,channelId:"channel1"};
      const read=async(docs:unknown[])=>readSocialInventory(env,["insight"],async()=>Response.json(payload(docs)),h.db);
      expect((await read([current,blocked]))?.reconciliation?.blockedScopeObserved).toBe(1);
      expect((await read([current]))?.reconciliation?.blockedScopeObserved).toBe(0);
      expect((await read([current,{...blocked,channelId:null}]))?.reconciliation?.blockedScopeObserved).toBe(0);
      expect((await read([row,blocked]))?.reconciliation).not.toHaveProperty("blockedScopeObserved");
      expect((await read([{...blocked,channelId:undefined}]))?.reconciliation).not.toHaveProperty("blockedScopeObserved");
      expect((await read([]))?.reconciliation?.blockedScopeObserved).toBe(0);
      expect(await h.db.select().from(importItem)).toEqual(before);
      expect(await h.db.select().from(task)).toHaveLength(0);
    }finally{await h.close()}
  });
});
