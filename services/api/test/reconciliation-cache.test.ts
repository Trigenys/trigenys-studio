import {expect,it} from "vitest";
import type {Bindings} from "../src/env.ts";
import {normalizeReconciliation,refreshReconciliation,cachedReconciliation,probeReconciliation} from "../src/roadmaps/reconciliation.ts";
const now=Date.parse("2026-12-03T12:30:00Z"),date=(n:number)=>new Date(n).toISOString();
function fixture(){return {status:"validated",artifactId:43,expiresAt:date(now+7*86400_000),snapshot:{schemaVersion:1,repository:"Trigenys/trigenys-seo-monitor",runId:42,runAttempt:1,workflowRevision:"a".repeat(40),runtimeRevision:"133b6916e7411b5d6af9c28c01a6b613e6d6f7ce",startedAt:date(now-1000),finishedAt:date(now),mode:"read-only",applyEnabled:false,scan:{issues:1,mergedPullRequests:1,candidateCount:1,incomplete:false},candidates:[{issue:3,uncheckedTasks:2,prs:[{number:21,relationship:"text-reference"}],prsTruncated:false}],enrichment:{incomplete:false,rows:[{issue:3,decision:"blocked",reasons:["APPLY_DISABLED"],revision:"a".repeat(40),stable:true,facts:[{pr:21,merged:true,defaultBranch:true,exactRevision:false}],unavailable:[]}]}}};}
function harness(){
 let raw:unknown=fixture(),value:string|null=null,etag=0,calls=0;
 const bucket={async get(key:string){expect(key).toBe("internal/roadmaps/v1/reconciliation.json");return value===null?null:{etag:String(etag),size:value.length,json:async()=>JSON.parse(value!)};},async put(_key:string,next:string,opts:{onlyIf:{etagMatches?:string;etagDoesNotMatch?:string}}){if(value===null?opts.onlyIf.etagDoesNotMatch!=="*":opts.onlyIf.etagMatches!==String(etag))return null;value=next;return {etag:String(++etag)};}};
 const env:Bindings={RECONCILIATION_SYNC_ENABLED:"true",VISUALS:bucket as unknown as R2Bucket,ROADMAP_BROKER:{listRoadmapProjects:async()=>[],readRoadmap:async()=>null,readReconciliationPilot:async()=>{calls++;return raw;}}};
 return {env,set:(x:unknown)=>{raw=x;},calls:()=>calls,value:()=>value};
}
it("strictly normalizes source and excludes unrelated fields",()=>{
 expect(normalizeReconciliation({...fixture(),privateBody:"secret"},now)).not.toHaveProperty("privateBody");
 for(const mutate of [(x:ReturnType<typeof fixture>)=>{x.snapshot.repository="other/repo";},(x:ReturnType<typeof fixture>)=>{x.snapshot.applyEnabled=true;},(x:ReturnType<typeof fixture>)=>{x.snapshot.enrichment.rows[0]!.facts[0]!.pr=999;}]){
  const x=fixture();mutate(x);expect(()=>normalizeReconciliation(x,now)).toThrow();
 }
});
it("uses existing private cache and deduplicates refresh slot",async()=>{
 const h=harness();expect((await refreshReconciliation(h.env,now,now)).written).toBe(true);
 expect((await refreshReconciliation(h.env,now,now)).written).toBe(false);
 expect((await cachedReconciliation(h.env,now)).state).toBe("available");
 expect(h.calls()).toBe(1);
 expect((await cachedReconciliation(h.env,now+3*3600_000)).state).toBe("stale");
 expect((await cachedReconciliation(h.env,now+25*3600_000)).report).toBeNull();
});
it("only transient failure retains bounded stale data; denial removes it",async()=>{
 const h=harness();await refreshReconciliation(h.env,now,now);
 h.set({status:"unavailable"});await refreshReconciliation(h.env,now+1,now+1);
 expect((await cachedReconciliation(h.env,now+1)).state).toBe("stale");
 h.set({status:"actions-permission-missing"});await refreshReconciliation(h.env,now+2,now+2);
 expect(await cachedReconciliation(h.env,now+2)).toEqual({state:"actions-permission-missing",report:null});
});
it("opt-in probe has no storage writes and disabled mode makes no requests",async()=>{
 const h=harness();const probe={...h.env,RECONCILIATION_SYNC_ENABLED:"probe"};
 expect(await probeReconciliation(probe,now)).toEqual({enabled:true,state:"available",runId:42,candidates:1});
 expect((await refreshReconciliation(probe,now,now)).written).toBe(false);
 expect(h.value()).toBeNull();expect(h.calls()).toBe(1);
 expect((await refreshReconciliation({...h.env,RECONCILIATION_SYNC_ENABLED:undefined},now,now)).written).toBe(false);
 expect(h.calls()).toBe(1);
});
