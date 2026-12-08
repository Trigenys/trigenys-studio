import { describe, expect, it } from "vitest";
import { InsightCms } from "../src/integrations/insight/cms.ts";
const item = (n: number) => ({
  id: "00000000-0000-4000-8000-" + String(n).padStart(12,"0"),
  postId:n, locale:"fr", channel:{id:"channel",service:"linkedin",name:"Provider name"},
  state:"failed", bufferPostId:null, bufferStatus:null, sourceURL:"https://insight.example/fr/posts/article",
  createdAt:new Date(Date.UTC(2026,0,1,0,0,200-n)).toISOString(),
  updatedAt:"2026-02-01T00:00:00Z", text:"Never expose stored content", lastError:"Private details"
});
const rows = Array.from({length:133},(_,i)=>item(i+1));
const response = (page:number, docs=rows.slice((page-1)*100,page*100), total=rows.length) =>
  ({ok:true,docs,totalDocs:total,page,limit:100,hasNextPage:page*100<total});
function fixture(handler:(page:number)=>Response|Promise<Response>) {
  const requests: {body:unknown; signal:AbortSignal|null|undefined}[] = [];
  const fetcher = (async (url:string|URL|Request,init?:RequestInit)=>{
    expect(String(url)).toBe("https://insight.example/api/editorial-os");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("manual");
    expect((init?.headers as Record<string,string>).authorization).toBe("Bearer fixture-token");
    const body=JSON.parse(String(init?.body));
    requests.push({body,signal:init?.signal});
    return handler(body.page);
  }) as typeof fetch;
  return { requests,cms:new InsightCms({baseUrl:"https://insight.example",token:"fixture-token",fetch:fetcher}) };
}
describe("Insight restricted stored social inventory",()=>{
  it("reconciles two complete pages through the exact existing read-only operation",async()=>{
    const f=fixture(page=>Response.json(response(page)));
    const out=await f.cms.listSocialExports();
    expect(out).toMatchObject({total:133,consistency:"bounded_non_atomic",publicationAuthorized:false,liveDeliveryVerified:false});
    expect(out.rows).toHaveLength(133);
    expect(out.rows[0]).not.toHaveProperty("text");
    expect(out.rows[0]).not.toHaveProperty("lastError");
    expect(out.rows[0]!.channel).toMatchObject({name:"Provider name"});
    expect(f.requests.map(x=>x.body)).toEqual([1,2].map(page=>({operation:"buffer-list-posts",page,limit:100,refresh:false})));
    expect(f.requests[0]!.signal).toBe(f.requests[1]!.signal);
  });
  it("returns an explicit empty bounded observation, not a publication grant",async()=>{
    const f=fixture(()=>Response.json(response(1,[],0)));
    expect(await f.cms.listSocialExports()).toMatchObject({rows:[],total:0,publicationAuthorized:false});
  });
  it("rejects count changes, repeated identity, missing page rows and reversed order",async()=>{
    const cases=[
      (p:number)=>response(p,undefined,p===2?134:133),
      (p:number)=>response(p,p===2?[rows[0]!,...rows.slice(101)]:undefined),
      (p:number)=>response(p,p===2?rows.slice(101):undefined),
      (p:number)=>response(p,p===2?rows.slice(100).reverse():undefined),
      (p:number)=>({...response(p),hasNextPage:false}),
    ];
    for(const c of cases) await expect(fixture(p=>Response.json(c(p))).cms.listSocialExports()).rejects.toThrow();
  });
  it("rejects denied, redirected, oversized and malformed inventories without retry",async()=>{
    for(const res of [new Response("",{status:403}),new Response("",{status:307}),
      Response.json(response(1,rows.slice(0,100),501)),
      Response.json({...response(1),docs:[{...item(1),channel:{id:"",service:"linkedin"}}]}),
      Response.json({...response(1),padding:"a".repeat(8*1024*1024)})]){
      const f=fixture(()=>res);
      await expect(f.cms.listSocialExports()).rejects.toThrow();
      expect(f.requests).toHaveLength(1);
    }
  });
});
