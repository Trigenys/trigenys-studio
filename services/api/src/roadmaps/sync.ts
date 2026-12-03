import { z } from "@hono/zod-openapi";
import type { Bindings } from "../env.ts";
import { PlanningStateSchema, RoadmapIssueSchema, RoadmapSnapshotSchema, type RoadmapSnapshot } from "./contract.ts";
import { normalizePlanning } from "./planning.ts";
import { normalizeEmpiricalPlanning } from "./empirical-planning.ts";

// Only this server-controlled key is used, never exposed via the media API.
// Existing Studio private R2 bucket, no PostgreSQL cache table or new cron trigger.
const KEY = "internal/roadmaps/v1/snapshot.json";
const MAX_BYTES = 512_000;
const FRESH_MS = 2 * 60 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const MAX_PROJECTS = 12;
const projectId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const repoName = z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/);
const ManifestSchema = RoadmapSnapshotSchema.pick({
  id: true, title: true, asOf: true, currentPhase: true, nextPhase: true,
  note: true, phases: true, milestones: true,
}).extend({
  schemaVersion: z.literal(1),
  roadmapPath: z.string().regex(/^docs\/[A-Za-z0-9_/-]+\.md$/),
});
const BrokerResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), repository: repoName, commit: z.string().regex(/^[a-f0-9]{40}$/),
    observedAt: z.iso.datetime(), manifest: ManifestSchema, projectName: z.string().nullable(),
    issues: z.array(RoadmapIssueSchema.omit({url:true})).max(300), planningState: PlanningStateSchema.optional(), planning: z.unknown().optional(), empiricalPlanningState: z.unknown().optional(), empiricalPlanning: z.unknown().optional() }),
  z.object({ status: z.literal("denied") }),
  z.object({ status: z.literal("unavailable") }),
  z.object({ status: z.literal("invalid") }),
]);
const CacheSchema = z.object({
  version: z.literal(1),
  attemptedAt: z.iso.datetime(),
  items: z.array(RoadmapSnapshotSchema).max(MAX_PROJECTS),
});
type Cache = z.infer<typeof CacheSchema>;
export interface RoadmapBrokerBinding {
  listRoadmapProjects(): Promise<unknown>;
  readRoadmap(projectId: string): Promise<unknown>;
  readReconciliationPilot?(): Promise<unknown>;
  authorizeRoadmapRefresh?(authorization: string): Promise<unknown>;
}

export function normalizeRoadmap(id: string, payload: unknown, now: number): RoadmapSnapshot {
  const r = BrokerResultSchema.parse(payload);
  if (r.status !== "ok" || r.manifest.id !== id || !projectId.safeParse(id).success) throw new Error("ROADMAP_INVALID");
  const m = r.manifest;
  const observed = Date.parse(r.observedAt);
  if (!Number.isFinite(observed) || observed > now + 60_000 || observed < now - FRESH_MS) throw new Error("ROADMAP_INVALID_TIME");
  if (m.title.length > 200 || m.note.length > 12_000 || m.phases.length < 1 || m.phases.length > 50 ||
      m.milestones.length > 100 || m.phases.some(p => p.title.length > 250 || p.tasks.length > 250 ||
      p.tasks.some(t => t.title.length > 800))) throw new Error("ROADMAP_LIMIT");
  const phases = new Set(m.phases.map(p => p.id));
  const tasks = m.phases.flatMap(p => p.tasks);
  if (phases.size !== m.phases.length || !phases.has(m.currentPhase) || !phases.has(m.nextPhase) ||
      new Set(tasks.map(t => t.id)).size !== tasks.length ||
      new Set(r.issues.map(i => i.number)).size !== r.issues.length ||
      r.issues.some(i => i.number <= 0 || i.title.length > 300)) throw new Error("ROADMAP_DUPLICATE_OR_SCOPE");
  const root = "https://github.com/" + r.repository;
  const backlog = r.issues.map(i => ({...i, url: root + "/issues/" + i.number})).sort((a,b) => a.number-b.number);
  const planning = r.planningState === "available" ? normalizePlanning(r.planning,id,new Set(tasks.map(t=>t.id)),new Set(r.issues.map(i=>i.number))) : null;
  const planningState = r.planningState === "available" ? (planning ? "available" : "invalid") : r.planningState ?? "unavailable";
  const empiricalState = PlanningStateSchema.safeParse(r.empiricalPlanningState);
  const empiricalPlanning = empiricalState.success && empiricalState.data === "available"
    ? normalizeEmpiricalPlanning(r.empiricalPlanning,id,new Set(tasks.map(t=>t.id)),now) : null;
  const empiricalPlanningState = empiricalState.success
    ? (empiricalState.data === "available" ? (empiricalPlanning ? "available" : "invalid") : empiricalState.data)
    : r.empiricalPlanningState === undefined ? "unavailable" : "invalid";
  // Never convert issue closure or AppFactory metadata into an engineering status.
  const {schemaVersion: _version, roadmapPath, ...plan} = m;
  return RoadmapSnapshotSchema.parse({
    ...plan, sourceCommit: r.commit, sourceUrl: root + "/blob/" + r.commit + "/" + roadmapPath,
    repository: r.repository, projectName: r.projectName, syncedAt: r.observedAt, syncStatus: "synced",
    planningState, ...(planning ? {planning} : {}),
    empiricalPlanningState, ...(empiricalPlanning ? {empiricalPlanning} : {}),
    backlog, epics: backlog.filter(i=>i.kind==="epic").map(i=>({id:String(i.number), title:i.title, url:i.url})),
  });
}
function age(item: RoadmapSnapshot, now: number): number { return now-Date.parse(item.syncedAt); }
export function displayRoadmaps(items: RoadmapSnapshot[], now: number): RoadmapSnapshot[] {
  return items.filter(i=>age(i,now)>=-60_000 && age(i,now)<=MAX_STALE_MS)
    .map(i=>({...i,syncStatus: i.syncStatus==="stale" || age(i,now)>FRESH_MS ? "stale" : "synced"}));
}
async function load(bucket: R2Bucket): Promise<{cache: Cache | null; etag: string | null}> {
  const object = await bucket.get(KEY);
  if (!object) return {cache:null,etag:null};
  if (object.size>MAX_BYTES) return {cache:null,etag:object.etag};
  try {
    const parsed=CacheSchema.safeParse(await object.json());
    return {cache:parsed.success?parsed.data:null,etag:object.etag};
  } catch { return {cache:null,etag:object.etag}; }
}
export async function cachedRoadmaps(env: Bindings, now=Date.now()): Promise<RoadmapSnapshot[]> {
  if (!env.VISUALS || !env.ROADMAP_BROKER) return [];
  const {cache}=await load(env.VISUALS);
  return displayRoadmaps(cache?.items??[],now);
}

// Public read is always cache-only. A transient source failure keeps the last
// good item (marked stale); definitive denied/invalid removes it. Removed
// registry ids are not retained on a successful registry read.
export async function refreshRoadmaps(env: Bindings, scheduledTime: number): Promise<{synced:number;stale:number;omitted:number;written:boolean}> {
  const empty={synced:0,stale:0,omitted:0,written:false};
  if (!env.VISUALS || !env.ROADMAP_BROKER || env.ROADMAP_SYNC_ENABLED !== "true") return empty;
  const bucket=env.VISUALS, broker=env.ROADMAP_BROKER;
  const prior=await load(bucket);
  if (prior.cache && Date.parse(prior.cache.attemptedAt)>=scheduledTime) return empty;
  const previous=new Map((prior.cache?.items??[]).map(i=>[i.id,i]));
  const ids=z.array(projectId).max(MAX_PROJECTS).parse(await broker.listRoadmapProjects());
  if (new Set(ids).size!==ids.length) throw new Error("ROADMAP_REGISTRY_DUPLICATE");
  const items: RoadmapSnapshot[]=[];
  let synced=0,stale=0,omitted=0;
  // Sequential projects keep the upstream request budget bounded and ensure an
  // unavailable source cannot prevent a healthy project from refreshing.
  for (const id of ids) {
    let result: unknown;
    try {result=await broker.readRoadmap(id);} catch {result={status:"unavailable"};}
    const parsed=BrokerResultSchema.safeParse(result);
    if (parsed.success && parsed.data.status==="ok") {
      try {items.push(normalizeRoadmap(id,parsed.data,Date.now()));synced++;continue;}
      catch {omitted++;continue;}
    }
    if (parsed.success && parsed.data.status==="unavailable") {
      const old=previous.get(id);
      if (old && age(old,Date.now())>=-60_000 && age(old,Date.now())<=MAX_STALE_MS) {
        items.push({...old,syncStatus:"stale"});stale++;continue;
      }
    }
    omitted++;
  }
  const doc: Cache={version:1,attemptedAt:new Date(scheduledTime).toISOString(),items};
  const json=JSON.stringify(doc);
  if (new TextEncoder().encode(json).byteLength>MAX_BYTES) throw new Error("ROADMAP_CACHE_LIMIT");
  // Conditional replacement prevents older concurrent refreshes overwriting a
  // newer result. No blind retry after a lost write lease.
  const written=await bucket.put(KEY,json,{
    httpMetadata:{contentType:"application/json"},
    onlyIf: prior.etag ? {etagMatches:prior.etag} : {etagDoesNotMatch:"*"},
  });
  return {synced,stale,omitted,written:written!==null};
}

// Explicit read-only rollout preflight. The same broker, schema and normalization
// as production refresh are used; neither R2 nor the HTTP API is touched.
// Only allowlisted, normalized IDs and bounded metadata are reported.
export async function probeRoadmaps(env: Bindings) {
  if (env.ROADMAP_SYNC_ENABLED !== "probe" || !env.ROADMAP_BROKER)
    return {enabled:false, passed:false, projects:[]};
  const broker=env.ROADMAP_BROKER;
  const ids=z.array(projectId).min(1).max(MAX_PROJECTS).parse(await broker.listRoadmapProjects());
  if (new Set(ids).size!==ids.length) throw new Error("ROADMAP_REGISTRY_DUPLICATE");
  const projects=[];
  for (const id of ids) {
    try {
      const result=BrokerResultSchema.safeParse(await broker.readRoadmap(id));
      if (!result.success) {projects.push({id,status:"invalid"});continue;}
      if (result.data.status!=="ok") {projects.push({id,status:result.data.status});continue;}
      const normalized=normalizeRoadmap(id,result.data,Date.now());
      projects.push({id,status:"ok",sourceCommit:normalized.sourceCommit,planningState:normalized.planningState,
        activities:normalized.planning?.activities.length??0});
    } catch {projects.push({id,status:"unavailable"});}
  }
  return {enabled:true,passed:projects.every(p=>p.status==="ok"&&p.planningState==="available"&&(p.activities??0)>0),projects};
}

const EventAuthorizationSchema = z.discriminatedUnion("status",[
  z.object({status:z.literal("ok"),projectId,commit:z.string().regex(/^[a-f0-9]{40}$/)}),
  z.object({status:z.literal("denied")}),
  z.object({status:z.literal("unavailable")}),
]);
// A targeted event does not advance the hourly slot or replace other projects.
// CAS prevents a concurrent event or cron from overwriting a newer cache.
export async function refreshRoadmapEvent(request: Request, env: Bindings): Promise<Response> {
  const reply=(status:number,result:string)=>Response.json({status:result},{status,headers:{"Cache-Control":"no-store"}});
  if(request.method!=="POST") return reply(405,"method-not-allowed");
  if(env.ROADMAP_EVENT_REFRESH_ENABLED!=="true" || env.ROADMAP_SYNC_ENABLED!=="true" ||
     !env.VISUALS || !env.ROADMAP_BROKER?.authorizeRoadmapRefresh) return reply(503,"unavailable");
  // No client-supplied project, commit, URL or payload. The signed claim chooses scope.
  const length=request.headers.get("content-length");
  if(new URL(request.url).search || (length!==null && length!=="0")) return reply(400,"invalid-request");
  const authorization=request.headers.get("authorization");
  if(!authorization || !/^Bearer [A-Za-z0-9_.-]+$/.test(authorization) || authorization.length>16384) return reply(401,"unauthorized");
  try {
    const bucket=env.VISUALS,broker=env.ROADMAP_BROKER;
    const grant=EventAuthorizationSchema.safeParse(await broker.authorizeRoadmapRefresh!(authorization));
    if(!grant.success || grant.data.status==="unavailable") return reply(503,"unavailable");
    if(grant.data.status==="denied") return reply(403,"forbidden");
    // Workers may expose a non-null ReadableStream for a zero-byte HTTP POST.
    // Inspect only after authentication; reject any payload, without buffering it.
    if(request.body!==null){
      const reader=request.body.getReader();
      let empty=false;
      try{
        for(let i=0;i<4;i++){
          const part=await reader.read();
          if(part.done){empty=true;break;}
          if(part.value.byteLength!==0)break;
        }
      }finally{
        void reader.cancel().catch(()=>undefined);
        reader.releaseLock();
      }
      if(!empty)return reply(400,"invalid-request");
    }
    const {projectId:id,commit}=grant.data;
    const prior=await load(bucket);
    const old=prior.cache?.items.find(i=>i.id===id);
    if(old?.sourceCommit===commit && old.syncStatus==="synced" && age(old,Date.now())>=-60_000 && age(old,Date.now())<=FRESH_MS)
      return reply(200,"already-current");
    const parsed=BrokerResultSchema.safeParse(await broker.readRoadmap(id));
    let next:RoadmapSnapshot|undefined;
    let result="refreshed",http=200;
    if(parsed.success && parsed.data.status==="ok"){
      try{next=normalizeRoadmap(id,parsed.data,Date.now());}catch{result="invalid";http=422;}
    } else if(parsed.success && parsed.data.status==="unavailable"){
      if(old && age(old,Date.now())>=-60_000 && age(old,Date.now())<=MAX_STALE_MS)next={...old,syncStatus:"stale"};
      result="unavailable";http=503;
    } else if(parsed.success && parsed.data.status==="denied"){
      result="source-denied";http=403;
    } else {result="invalid";http=422;}
    // Fail closed for definitive denial/invalidity, same as the hourly refresh.
    const items=(prior.cache?.items??[]).filter(i=>i.id!==id);
    if(next)items.push(next);
    const doc=CacheSchema.parse({version:1,attemptedAt:prior.cache?.attemptedAt??new Date(0).toISOString(),items});
    const json=JSON.stringify(doc);
    if(new TextEncoder().encode(json).byteLength>MAX_BYTES)return reply(503,"unavailable");
    const written=await bucket.put(KEY,json,{httpMetadata:{contentType:"application/json"},
      onlyIf:prior.etag?{etagMatches:prior.etag}:{etagDoesNotMatch:"*"}});
    if(written===null)return reply(409,"retry");
    return reply(http,result);
  }catch{return reply(503,"unavailable");}
}
