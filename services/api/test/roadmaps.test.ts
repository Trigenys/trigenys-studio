import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { product } from "../src/db/schema.ts";
import { normalizeRoadmap, displayRoadmaps, probeRoadmaps, refreshRoadmaps, refreshRoadmapEvent } from "../src/roadmaps/sync.ts";
import type { Bindings } from "../src/env.ts";
import { createHarness, type Harness } from "./support/harness.ts";

const now=Date.now();
const success={status:"ok",repository:"EagleFox31/CamerSchool",commit:"a".repeat(40),
 observedAt:new Date(now).toISOString(),projectName:"SchoolOS Development",
 manifest:{schemaVersion:1,id:"schoolos",title:"SchoolOS",asOf:"2026-12-02",roadmapPath:"docs/product/ROADMAP_V1.md",
 currentPhase:"01",nextPhase:"02",note:"Candidate only",
 phases:[{id:"01",title:"Architecture",tasks:[{id:"1-a",title:"POC",status:"planned"}]},{id:"02",title:"Storage",tasks:[]}],milestones:[]},
 issues:[{number:3,title:"[Epic E01] POC",state:"closed",priority:"P0",phase:"POC",kind:"epic"}]};
function fakeStorage(){
 let value:string|null=null,etag=0;
 const bucket={
   async get(){return value===null?null:{etag:String(etag),size:value.length,json:async()=>JSON.parse(value!)};},
   async put(_key:string,next:string,options:{onlyIf:{etagMatches?:string;etagDoesNotMatch?:string}}){
    if(value!==null&&options.onlyIf.etagMatches!==String(etag))return null;
    if(value===null&&options.onlyIf.etagDoesNotMatch!=="*")return null;
    value=next;etag++;return {etag:String(etag)};
   },
 };
 return {bucket:bucket as unknown as R2Bucket,value:()=>value===null?null:JSON.parse(value)};
}
it("pins plan source, shows actual GitHub closure without marking POC prepared",()=>{
 const r=normalizeRoadmap("schoolos",success,now);
 expect(r.sourceUrl).toContain(success.commit);
 expect(r.backlog[0]?.state).toBe("closed");
 expect(r.phases[0]?.tasks[0]?.status).toBe("planned");
 expect(displayRoadmaps([r],now+3*3600_000)[0]?.syncStatus).toBe("stale");
 expect(displayRoadmaps([r],now+25*3600_000)).toEqual([]);
 expect(()=>normalizeRoadmap("wrong-id",success,now)).toThrow();
 expect(()=>normalizeRoadmap("schoolos",{...success,issues:[success.issues[0],success.issues[0]]},now)).toThrow();
});
it("keeps transient fallback, never retains a definitively denied source on successful refresh, prevents repeated slot writes",async()=>{
 const s=fakeStorage();let result:unknown=success;let calls=0;
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_BROKER:{
  listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>{calls++;return result;}
 }};
 const slot=now-1000;
 expect((await refreshRoadmaps(env,slot)).synced).toBe(1);
 expect((await refreshRoadmaps(env,slot)).written).toBe(false);
 expect(calls).toBe(1);
 result={status:"unavailable"};expect((await refreshRoadmaps(env,slot+1)).stale).toBe(1);
 expect(s.value()?.items[0].syncStatus).toBe("stale");
 result={status:"denied"};expect((await refreshRoadmaps(env,slot+2)).omitted).toBe(1);
 expect(s.value()?.items).toEqual([]);
});
let h: Harness;let admin:string;let scoped:string;let operator:string;
beforeAll(async()=>{
 const s=fakeStorage();
 const broker={listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>success};
 await refreshRoadmaps({VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_BROKER:broker},now-1000);
 h=await createHarness({env:{VISUALS:s.bucket,ROADMAP_BROKER:broker}});
 admin=await h.signIn("roadmap-admin@example.com");scoped=await h.signIn("roadmap-scoped@example.com");operator=await h.signIn("roadmap-operator@example.com");
 await h.db.insert(product).values({id:"insight",name:"Insight"});
 await h.grant(await h.userIdOf(admin),"admin");await h.grant(await h.userIdOf(scoped),"admin","insight");await h.grant(await h.userIdOf(operator),"operator");
});
afterAll(()=>h.close());
it("serves private cache only to global admin",async()=>{
 expect((await h.request("/roadmaps")).status).toBe(401);
 expect((await h.request("/roadmaps",{},scoped)).status).toBe(403);
 expect((await h.request("/roadmaps",{},operator)).status).toBe(403);
 const res=await h.request("/roadmaps",{},admin);
 expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toBe("private, no-store");
 const rows=await res.json() as Array<{id:string;backlog:unknown[]}>;
 expect(rows[0]?.id).toBe("schoolos");expect(rows[0]?.backlog).toHaveLength(1);
});

const proposedPlan={version:1,projectId:"schoolos",scope:"P0",status:"proposed",asOf:"2026-12-02",
 sourceRoadmapCommit:"b".repeat(40),targetDate:"2027-09-01",assumptions:["Capacité hypothétique"],
 resources:{tech:12},activities:[{id:"A",title:"POC",resource:"tech",optimistic:1,mostLikely:2,pessimistic:3,predecessors:[],roadmapTaskIds:["1-a"],issueNumbers:[3]}]};
it("normalizes a versioned proposal without conflating closed issue or approval",()=>{
 const result=normalizeRoadmap("schoolos",{...success,planningState:"available",planning:proposedPlan},now);
 expect(result.planningState).toBe("available");expect(result.planning).toEqual(proposedPlan);
 expect(result.phases[0]?.tasks[0]?.status).toBe("planned");
 expect(displayRoadmaps([result],now+3*3600_000)[0]?.syncStatus).toBe("stale");
});
it("rejects invalid optional graph, bounds, scope and missing task/issue links without dropping roadmap",()=>{
 const a=proposedPlan.activities[0]!;
 for(const plan of [
  {...proposedPlan,projectId:"other"},
  {...proposedPlan,status:"done"},
  {...proposedPlan,asOf:"2026-02-31"},
  {...proposedPlan,resources:{tech:0}},
  {...proposedPlan,activities:[{...a,optimistic:4}]},
  {...proposedPlan,activities:[{...a,predecessors:["missing"]}]},
  {...proposedPlan,activities:[{...a,roadmapTaskIds:["missing"]}]},
  {...proposedPlan,activities:[{...a,issueNumbers:[999]}]},
  {...proposedPlan,activities:[a,{...a}]},
  {...proposedPlan,activities:[{...a,predecessors:["B"]},{...a,id:"B",predecessors:["A"]}]}
 ]){
  const r=normalizeRoadmap("schoolos",{...success,planningState:"available",planning:plan},now);
  expect(r.planningState).toBe("invalid");expect(r.planning).toBeUndefined();expect(r.phases).toHaveLength(2);
 }
 expect(normalizeRoadmap("schoolos",success,now).planningState).toBe("unavailable");
 expect(normalizeRoadmap("schoolos",{...success,planningState:"missing",planning:proposedPlan},now).planning).toBeUndefined();
});
it("does not retain an old plan after a successful source refresh reports missing or invalid",async()=>{
 const s=fakeStorage();let result:unknown={...success,planningState:"available",planning:proposedPlan};
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_BROKER:{listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>result}};
 const slot=now-1000;
 await refreshRoadmaps(env,slot);expect(s.value()?.items[0].planning.status).toBe("proposed");
 result={...success,planningState:"missing"};await refreshRoadmaps(env,slot+1);
 expect(s.value()?.items[0].planningState).toBe("missing");expect(s.value()?.items[0].planning).toBeUndefined();
});

it("preflight uses named RPC, normalizes proposals and never touches R2",async()=>{
 const s=fakeStorage();let calls=0;let payload:unknown={...success,planningState:"available",planning:proposedPlan};
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"probe",ROADMAP_BROKER:{
  listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>{calls++;return payload;}
 }};
 expect(await probeRoadmaps(env)).toEqual({enabled:true,passed:true,projects:[{id:"schoolos",status:"ok",sourceCommit:success.commit,planningState:"available",activities:1}]});
 expect(s.value()).toBeNull();
 expect((await refreshRoadmaps(env,now)).written).toBe(false);
 expect(calls).toBe(1);
 payload={status:"denied"};expect((await probeRoadmaps(env)).passed).toBe(false);
 payload={...success,planningState:"available",planning:{...proposedPlan,projectId:"other"}};
 expect((await probeRoadmaps(env)).passed).toBe(false);
 expect(s.value()).toBeNull();
 for(const mode of ["false","true",undefined])expect((await probeRoadmaps({...env,ROADMAP_SYNC_ENABLED:mode})).enabled).toBe(false);
 expect(calls).toBe(3);
});
it("preflight rejects invalid registry without exposing source payloads",async()=>{
 const env:Bindings={ROADMAP_SYNC_ENABLED:"probe",ROADMAP_BROKER:{listRoadmapProjects:async()=>["schoolos","schoolos"],readRoadmap:async()=>success}};
 await expect(probeRoadmaps(env)).rejects.toThrow("ROADMAP_REGISTRY_DUPLICATE");
 await expect(probeRoadmaps({...env,ROADMAP_BROKER:{...env.ROADMAP_BROKER!,listRoadmapProjects:async()=>[]}})).rejects.toThrow();
});

const empiricalPlan=JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),"fixtures","empirical-planning.schoolos.json")).toString("utf8"));
const empiricalNow=Math.max(now,Date.parse(empiricalPlan.asOf)+1000);
const empiricalSource={...success,observedAt:new Date(empiricalNow).toISOString(),manifest:{...success.manifest,
 phases:[{id:"01",title:"Fixture",tasks:[...new Set<string>(empiricalPlan.packages.flatMap((p:{roadmapTaskIds:string[]})=>p.roadmapTaskIds))].map(id=>({id,title:id,status:"planned"}))},{id:"02",title:"Next",tasks:[]}]},
 empiricalPlanningState:"available",empiricalPlanning:empiricalPlan};
it("preserves actual empirical source fixture, dependencies and null forecast without inferring completion",()=>{
 const r=normalizeRoadmap("schoolos",empiricalSource,empiricalNow);
 expect(r.empiricalPlanningState).toBe("available");expect(r.empiricalPlanning).toEqual(empiricalPlan);
 expect(r.empiricalPlanning?.packages).toHaveLength(24);
 expect(r.empiricalPlanning?.forecast.technicalReadyDate).toBeNull();
 expect(r.empiricalPlanning?.capacity.agentExecutionHours).toBeNull();
 expect(r.planningState).toBe("unavailable");
 expect(r.phases[0]?.tasks.every(t=>t.status==="planned")).toBe(true);
});
it("isolates invalid empirical plan from roadmap and rejects fabricated timing, unsafe references and cyclic dependencies",()=>{
 const p=empiricalPlan, a=p.packages[0], b=p.packages[1], sample=p.observations.samples[0];
 for(const empiricalPlanning of [
  {...p,projectId:"other"}, {...p,version:2}, {...p,canonicalForForecast:false},
  {...p,forecast:{...p.forecast,p50:5}}, {...p,asOf:"2026-02-31T00:00:00Z"},
  {...p,capacity:{...p.capacity,agentConcurrencyObserved:-1}},
  {...p,observations:{...p.observations,qualifiedFoundationCriteria:37}},
  {...p,observations:{...p.observations,samples:[{...sample,elapsedMinutes:42}]}},
  {...p,observations:{...p.observations,samples:[{...sample,endRef:"https://example.invalid/private"}]}},
  {...p,packages:[{...a,roadmapTaskIds:["unknown"]}]},
  {...p,packages:[{...a,remainingCalendarDays:0}]},
  {...p,packages:[a,a]}, {...p,packages:[{...a,predecessors:[b.id]},{...b,predecessors:[a.id]}]},
  {...p,packages:[{...a,predecessors:["missing"]}]},
  {...p,packages:[{...a,evidence:["javascript:alert(1)"]}]}
 ]){
  const r=normalizeRoadmap("schoolos",{...empiricalSource,empiricalPlanning},empiricalNow);
  expect(r.empiricalPlanningState).toBe("invalid");expect(r.empiricalPlanning).toBeUndefined();expect(r.phases).toHaveLength(2);
 }
 expect(normalizeRoadmap("schoolos",{...empiricalSource,empiricalPlanningState:"unknown"},empiricalNow).empiricalPlanningState).toBe("invalid");
 for(const state of ["missing","unavailable"]){
  const r=normalizeRoadmap("schoolos",{...empiricalSource,empiricalPlanningState:state},empiricalNow);
  expect(r.empiricalPlanningState).toBe(state);expect(r.empiricalPlanning).toBeUndefined();
 }
 expect(normalizeRoadmap("schoolos",success,now).empiricalPlanningState).toBe("unavailable");
});
it("stores empirical source in private cache, clears it on successful missing response, omits denied source",async()=>{
 const s=fakeStorage();let result:unknown={...empiricalSource,observedAt:new Date().toISOString()};
 // A clock prior to this historical source cannot legitimately validate it.
 const clock=Date.now();
 if(clock< Date.parse(empiricalPlan.asOf)-60_000){
  result={...empiricalSource,observedAt:new Date(clock).toISOString(),empiricalPlanning:{...empiricalPlan,asOf:new Date(clock).toISOString(),observations:{...empiricalPlan.observations,commitSearchByUtcDate:{},samples:[]}}};
 }
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_BROKER:{listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>result}};
 await refreshRoadmaps(env,clock-1000);
 expect(s.value()?.items[0].empiricalPlanningState).toBe("available");
 result={...success,observedAt:new Date().toISOString(),empiricalPlanningState:"missing"};
 await refreshRoadmaps(env,clock-999);
 expect(s.value()?.items[0].empiricalPlanningState).toBe("missing");expect(s.value()?.items[0].empiricalPlanning).toBeUndefined();
 result={status:"denied"};await refreshRoadmaps(env,clock-998);expect(s.value()?.items).toEqual([]);
});

it("reconciliation view is cache-only, disabled by default and restricted to global admin",async()=>{
 expect((await h.request("/roadmaps/reconciliation")).status).toBe(401);
 expect((await h.request("/roadmaps/reconciliation",{},scoped)).status).toBe(403);
 expect((await h.request("/roadmaps/reconciliation",{},operator)).status).toBe(403);
 const res=await h.request("/roadmaps/reconciliation",{},admin);
 expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toBe("private, no-store");
 expect(await res.json()).toEqual({state:"disabled",repository:"Trigenys/trigenys-seo-monitor"});
});

it("event refresh only updates authorized project, skips exact replay, leaves hourly slot intact",async()=>{
 const s=fakeStorage(),slot=now-1000;
 const vl={...success,repository:"Trigenys/Virtual-Learn",commit:"c".repeat(40),manifest:{...success.manifest,id:"virtual-learn",title:"Virtual Learn"}};
 let latest=success,calls:string[]=[],grant:unknown={status:"ok",projectId:"schoolos",commit:"b".repeat(40)};
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_EVENT_REFRESH_ENABLED:"true",ROADMAP_BROKER:{
  listRoadmapProjects:async()=>["schoolos","virtual-learn"],
  readRoadmap:async id=>{calls.push(id);return id==="schoolos"?latest:vl;},
  authorizeRoadmapRefresh:async token=>{expect(token).toBe("Bearer fixture.jwt.sig");return grant;}
 }};
 await refreshRoadmaps(env,slot); const original=s.value(); calls=[];
 latest={...success,commit:"b".repeat(40),manifest:{...success.manifest,note:"New roadmap"}};
 const request=()=>new Request("https://studio.example/internal/roadmaps/refresh",{method:"POST",headers:{authorization:"Bearer fixture.jwt.sig"}});
 expect(await (await refreshRoadmapEvent(request(),env)).json()).toEqual({status:"refreshed"});
 expect(calls).toEqual(["schoolos"]);
 expect(s.value().attemptedAt).toBe(original.attemptedAt);
 expect(s.value().items.find((i:{id:string})=>i.id==="virtual-learn")).toEqual(original.items.find((i:{id:string})=>i.id==="virtual-learn"));
 expect(s.value().items.find((i:{id:string})=>i.id==="schoolos").note).toBe("New roadmap");
 expect(await (await refreshRoadmapEvent(request(),env)).json()).toEqual({status:"already-current"});
 expect(calls).toEqual(["schoolos"]);
 // An older delivery reads current authoritative main, not the caller SHA.
 grant={status:"ok",projectId:"schoolos",commit:"a".repeat(40)};
 expect((await refreshRoadmapEvent(request(),env)).status).toBe(200);
 expect(s.value().items.find((i:{id:string})=>i.id==="schoolos").sourceCommit).toBe(latest.commit);
 grant={status:"denied"}; const previous=s.value();
 expect((await refreshRoadmapEvent(request(),env)).status).toBe(403);
 expect(s.value()).toEqual(previous);
 expect((await refreshRoadmapEvent(request(),{...env,ROADMAP_EVENT_REFRESH_ENABLED:"false"})).status).toBe(503);
 expect((await refreshRoadmapEvent(new Request(request().url,{method:"POST"}),env)).status).toBe(401);
 expect((await refreshRoadmapEvent(new Request(request().url+"?project=virtual-learn",{method:"POST",headers:{authorization:"Bearer fixture.jwt.sig"}}),env)).status).toBe(400);
 grant={status:"ok",projectId:"schoolos",commit:"b".repeat(40)};
 const emptyPost=new Request(request().url,{method:"POST",body:new Uint8Array(0),headers:{authorization:"Bearer fixture.jwt.sig","content-length":"0"}});
 expect(emptyPost.body).not.toBeNull();
 expect(await (await refreshRoadmapEvent(emptyPost,env)).json()).toEqual({status:"already-current"});
 expect((await refreshRoadmapEvent(new Request(request().url,{method:"POST",body:"{}",headers:{authorization:"Bearer fixture.jwt.sig"}}),env)).status).toBe(400);
 expect((await refreshRoadmapEvent(new Request(request().url,{method:"POST",body:"{}",headers:{authorization:"Bearer fixture.jwt.sig","content-length":"0"}}),env)).status).toBe(400);
 expect((await refreshRoadmapEvent(new Request(request().url,{method:"POST",headers:{authorization:"Bearer fixture.jwt.sig","content-length":"2"}}),env)).status).toBe(400);
 expect((await refreshRoadmapEvent(new Request(request().url),env)).status).toBe(405);
 expect(s.value()).toEqual(previous);
});
it("event CAS conflict is retryable; transient failure marks stale and definitive denial removes only source",async()=>{
 const s=fakeStorage(),slot=now-1000;
 let payload:unknown=success;
 const env:Bindings={VISUALS:s.bucket,ROADMAP_SYNC_ENABLED:"true",ROADMAP_EVENT_REFRESH_ENABLED:"true",ROADMAP_BROKER:{
  listRoadmapProjects:async()=>["schoolos"],readRoadmap:async()=>payload,
  authorizeRoadmapRefresh:async()=>({status:"ok",projectId:"schoolos",commit:"b".repeat(40)})
 }};
 await refreshRoadmaps(env,slot);
 const request=()=>new Request("https://studio.example/internal/roadmaps/refresh",{method:"POST",headers:{authorization:"Bearer fixture.jwt.sig"}});
 const previous=s.value();
 const conflict={get:s.bucket.get.bind(s.bucket),put:async()=>null} as unknown as R2Bucket;
 expect((await refreshRoadmapEvent(request(),{...env,VISUALS:conflict})).status).toBe(409);
 expect(s.value()).toEqual(previous);
 payload={status:"unavailable"};expect((await refreshRoadmapEvent(request(),env)).status).toBe(503);
 expect(s.value().items[0].syncStatus).toBe("stale");
 payload={status:"denied"};expect((await refreshRoadmapEvent(request(),env)).status).toBe(403);
 expect(s.value().items).toEqual([]);
 expect(s.value().attemptedAt).toBe(previous.attemptedAt);
});
