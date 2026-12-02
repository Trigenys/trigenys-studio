import { describe,expect,it } from "vitest";
import { readSocialInventory } from "../src/reporting/social-inventory.ts";
const env={INSIGHT_BASE_URL:"https://insight.example",INSIGHT_STUDIO_INVENTORY_TOKEN:"test",INTEGRATION_CMS_MODE:"live" as const};
const row={id:"1",postId:1,state:"scheduled",channel:{id:"channel1",name:"Trigenys",service:"linkedin"},bufferPostId:"remote",updatedAt:"2026-12-02T08:00:00Z"};
describe("stored social inventory",()=>{
  it("does not call upstream outside Insight scope or in mock mode",async()=>{
    const noFetch=async()=>{throw Error("unexpected fetch")};
    expect(await readSocialInventory(env,["atelier"],noFetch)).toBeNull();
    expect(await readSocialInventory({...env,INTEGRATION_CMS_MODE:"mock"},["insight"],noFetch)).toBeNull();
  });
  it("counts stored exports, requests no live refresh or mutation",async()=>{
    const result=await readSocialInventory(env,["insight"],async(_input,init)=>{
      expect(init?.redirect).toBe("manual");
      expect(JSON.parse(String(init?.body))).toEqual({operation:"buffer-list-posts",refresh:false,limit:100,page:1});
      return Response.json({ok:true,docs:[row],totalDocs:1,page:1,hasNextPage:false});
    });
    expect(result).toMatchObject({complete:true,total:1,accounts:[{accountRef:"channel1",states:{scheduled:1}}]});
  });
  it("does not claim completeness on duplicate pages or upstream failure",async()=>{
    const result=await readSocialInventory(env,["insight"],async(_input,init)=>{
      const page=JSON.parse(String(init?.body)).page;
      return Response.json({ok:true,docs:[row],totalDocs:2,page,hasNextPage:page===1});
    });
    expect(result?.complete).toBe(false);
    expect(await readSocialInventory(env,["insight"],async()=>new Response("",{status:403}))).toBeNull();
    let requests=0;
    expect(await readSocialInventory(env,["insight"],async(_input,init)=>{
      requests++;
      expect(init?.redirect).toBe("manual");
      return new Response(null,{status:307,headers:{location:"https://elsewhere.example/"}});
    })).toBeNull();
    expect(requests).toBe(1);
  });
});
