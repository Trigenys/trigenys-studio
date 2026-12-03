import { z } from "@hono/zod-openapi";
import type { Bindings } from "../env.ts";

const KEY="internal/roadmaps/v1/reconciliation.json";
const REPO="Trigenys/trigenys-seo-monitor";
const RUNTIME="133b6916e7411b5d6af9c28c01a6b613e6d6f7ce";
const MAX_BYTES=512_000;
const MAX_AGE=24*3600_000;
const FRESH=2*3600_000;
const id=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const sha=z.string().regex(/^[a-f0-9]{40}$/);
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const reason=z.enum(["ACCEPTANCE_AUTHORITY_NOT_VERIFIED","CI_AND_DEPLOYMENT_PROOFS_NOT_COLLECTED","APPLY_DISABLED","EVIDENCE_INCOMPLETE","ISSUE_NO_LONGER_OPEN","NO_UNCHECKED_TASKS_NOT_ACCEPTANCE","ADVISORY_LINKS_ONLY","PR_REFERENCE_LIMIT","EVIDENCE_READ_FAILED"]);
const Snapshot=z.object({
 schemaVersion:z.literal(1),repository:z.literal(REPO),runId:id,runAttempt:id,workflowRevision:sha,runtimeRevision:z.literal(RUNTIME),
 startedAt:z.iso.datetime(),finishedAt:z.iso.datetime(),mode:z.literal("read-only"),applyEnabled:z.literal(false),
 scan:z.object({issues:count.max(2000),mergedPullRequests:count.max(500),candidateCount:count.max(2000),incomplete:z.boolean()}),
 candidates:z.array(z.object({issue:id,uncheckedTasks:count,prsTruncated:z.boolean(),prs:z.array(z.object({number:id,relationship:z.enum(["text-reference","closing-reference"])})).min(1).max(50)})).max(100),
 enrichment:z.object({incomplete:z.boolean(),rows:z.array(z.object({issue:id,decision:z.literal("blocked"),reasons:z.array(reason).min(1).max(10),revision:sha.nullable(),stable:z.boolean(),facts:z.array(z.object({pr:id,merged:z.boolean(),defaultBranch:z.boolean(),exactRevision:z.boolean()})).max(50),unavailable:z.array(id).max(50)})).max(5)})
});
const Report=z.object({status:z.literal("validated"),snapshot:Snapshot,artifactId:id,expiresAt:z.iso.datetime()});
const Failure=z.enum(["denied","invalid","missing","actions-permission-missing","unavailable"]);
const Cache=z.object({version:z.literal(1),attemptedAt:z.iso.datetime(),state:z.enum(["available","stale","denied","invalid","missing","actions-permission-missing","unavailable"]),report:Report.nullable()});
type Cached=z.infer<typeof Cache>;
type ReportValue=z.infer<typeof Report>;

export function normalizeReconciliation(raw:unknown,now:number):ReportValue {
 const v=Report.parse(raw),s=v.snapshot;
 const start=Date.parse(s.startedAt),end=Date.parse(s.finishedAt),expiry=Date.parse(v.expiresAt);
 if(end<start||end-start>600_000||end>now+60_000||now-end>MAX_AGE||expiry<=now||
   s.scan.candidateCount>s.scan.issues||s.candidates.length!==Math.min(100,s.scan.candidateCount)||
   (s.scan.candidateCount>100&&!s.scan.incomplete)||(!s.enrichment.incomplete&&s.enrichment.rows.length!==s.scan.candidateCount))throw Error("RECONCILIATION_SCOPE");
 const seen=new Map<number,Set<number>>();
 for(const c of s.candidates){
   const refs=new Set(c.prs.map(p=>p.number));
   if(seen.has(c.issue)||refs.size!==c.prs.length||(c.prsTruncated&&!s.scan.incomplete))throw Error("RECONCILIATION_DUPLICATE");
   seen.set(c.issue,refs);
 }
 const rows=new Set<number>();
 for(const e of s.enrichment.rows){
   const refs=seen.get(e.issue),ids=[...e.facts.map(f=>f.pr),...e.unavailable];
   if(!refs||rows.has(e.issue)||new Set(ids).size!==ids.length||ids.some(n=>!refs.has(n)))throw Error("RECONCILIATION_SCOPE");
   rows.add(e.issue);
 }
 return v;
}
async function load(bucket:R2Bucket):Promise<{cache:Cached|null;etag:string|null}>{
 const obj=await bucket.get(KEY);
 if(!obj)return {cache:null,etag:null};
 if(obj.size>MAX_BYTES)return {cache:null,etag:obj.etag};
 try{const parsed=Cache.safeParse(await obj.json());return {cache:parsed.success?parsed.data:null,etag:obj.etag};}
 catch{return {cache:null,etag:obj.etag};}
}
export async function cachedReconciliation(env:Bindings,now=Date.now()){
 if(env.RECONCILIATION_SYNC_ENABLED!=="true"||!env.VISUALS||!env.ROADMAP_BROKER)return {state:"disabled" as const,report:null};
 const {cache}=await load(env.VISUALS);
 if(!cache)return {state:"unavailable" as const,report:null};
 if(!cache.report)return {state:cache.state==="available"||cache.state==="stale"?"unavailable" as const:cache.state,report:null};
 if(cache.state!=="available"&&cache.state!=="stale")return {state:cache.state,report:null};
 try{
  const report=normalizeReconciliation(cache.report,now);
  const stale=cache.state==="stale"||now-Date.parse(report.snapshot.finishedAt)>FRESH;
  return {state:stale?"stale" as const:"available" as const,report};
 }catch{return {state:"unavailable" as const,report:null};}
}
async function readBroker(env:Bindings,now:number):Promise<{state:Cached["state"];report:ReportValue|null}>{
 try{
  const broker=env.ROADMAP_BROKER;
  if(!broker?.readReconciliationPilot)return {state:"unavailable",report:null};
  const raw=await broker.readReconciliationPilot();
  const status=raw&&typeof raw==="object"&&"status" in raw?raw.status:null;
  if(status==="validated"){
    try{return {state:"available",report:normalizeReconciliation(raw,now)};}
    catch{return {state:"invalid",report:null};}
  }
  const parsed=Failure.safeParse(status);
  return {state:parsed.success?parsed.data:"invalid",report:null};
 }catch{return {state:"unavailable",report:null};}
}
export async function probeReconciliation(env:Bindings,now=Date.now()){
 if(env.RECONCILIATION_SYNC_ENABLED!=="probe")return {enabled:false,state:"disabled"};
 const {state,report}=await readBroker(env,now);
 return {enabled:true,state,...(report?{runId:report.snapshot.runId,candidates:report.snapshot.scan.candidateCount}: {})};
}
export async function refreshReconciliation(env:Bindings,scheduledTime:number,now=Date.now()){
 if(env.RECONCILIATION_SYNC_ENABLED!=="true"||!env.VISUALS||!env.ROADMAP_BROKER)return {written:false,state:"disabled"};
 const bucket=env.VISUALS,prior=await load(bucket);
 if(prior.cache&&Date.parse(prior.cache.attemptedAt)>=scheduledTime)return {written:false,state:"already-attempted"};
 let {state,report}=await readBroker(env,now);
 if(state==="unavailable"&&prior.cache?.report&&(prior.cache.state==="available"||prior.cache.state==="stale")){
  try{report=normalizeReconciliation(prior.cache.report,now);state="stale";}catch{/* expired or invalid: never serve */}
 }
 const doc:Cached={version:1,attemptedAt:new Date(scheduledTime).toISOString(),state,report};
 const json=JSON.stringify(doc);
 if(new TextEncoder().encode(json).byteLength>MAX_BYTES)throw Error("RECONCILIATION_CACHE_LIMIT");
 const written=await bucket.put(KEY,json,{httpMetadata:{contentType:"application/json"},onlyIf:prior.etag?{etagMatches:prior.etag}:{etagDoesNotMatch:"*"}});
 return {written:written!==null,state};
}
