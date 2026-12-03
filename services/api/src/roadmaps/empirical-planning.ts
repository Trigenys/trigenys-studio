import { EmpiricalPlanningSchema, type EmpiricalPlanning } from "./contract.ts";

const ident = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const sha = /^[a-f0-9]{40}$/;
const date = (s:string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const instant = (s:string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s) && date(s.slice(0,10)) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,19)===s.slice(0,19);
const bounded = (n:number,min:number,max:number) => Number.isFinite(n)&&n>=min&&n<=max;
const count = (n:number) => Number.isSafeInteger(n)&&bounded(n,0,1_000_000);
const unique = <T>(a:T[]) => new Set(a).size===a.length;
const validText = (s:string,max:number) => !!s.trim()&&s.length<=max;
// Only immutable SHA references or GitHub source/evidence links; never fetch a manifest-supplied URL.
const evidence = (s:string) => sha.test(s)|| /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/(?:pull\/[1-9]\d*|issues\/[1-9]\d*|commit\/[a-f0-9]{40}|actions\/runs\/[1-9]\d*|blob\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)$/.test(s)&&s.length<=500;
const statuses = new Set(["blocked_external","blocked_gate","partial","qualified_limited","planned","planned_conditional"]);
const kinds = new Set(["human","agent","mixed"]);
const sampleKinds = new Set(["visible_commit_to_evidence","pr_open_to_merge"]);

/** Version 1 is a calibration snapshot, not an approved forecast. Do not
 * infer elapsed effort, completion, or dates from a repository declaration.
 * A future calibrated forecast requires a reviewed versioned contract. */
export function normalizeEmpiricalPlanning(input:unknown, projectId:string, taskIds:Set<string>, now:number):EmpiricalPlanning|null {
  try {
    if(new TextEncoder().encode(JSON.stringify(input)).byteLength>100_000)return null;
  } catch {return null;}
  const parsed=EmpiricalPlanningSchema.safeParse(input);
  if(!parsed.success)return null;
  const p=parsed.data;
  if(p.version!==1||p.model!=="ai-assisted-empirical-delivery"||p.projectId!==projectId||
    p.status!=="calibrating"||p.canonicalForForecast!==true||!sha.test(p.sourceCommit)||
    !instant(p.asOf)||Date.parse(p.asOf)>now+60_000||!date(p.commercialTarget))return null;
  const l=p.legacyScenario;
  if(l.path!==".appfactory/project-planning.json"||!sha.test(l.originalBlob)||!bounded(l.pertHours,0,1_000_000)||!l.referenceOnly)return null;
  const obs=p.observations,days=Object.entries(obs.commitSearchByUtcDate);
  if(days.length>366||days.some(([d,n])=>!date(d)||d>p.asOf.slice(0,10)||!count(n))||
    !count(obs.mergedPRSearchCount)||!count(obs.qualifiedFoundationCriteria)||!count(obs.totalFoundationCriteria)||
    obs.qualifiedFoundationCriteria>obs.totalFoundationCriteria||obs.samples.length>200)return null;
  for(const s of obs.samples){
    if(!sampleKinds.has(s.kind)||!validText(s.class,80)||!validText(s.scope,500)||!instant(s.start)||!instant(s.end)||
      Date.parse(s.end)>Date.parse(p.asOf)||Date.parse(s.start)>Date.parse(s.end)||
      !bounded(s.elapsedMinutes,0,525_600)||Math.abs(s.elapsedMinutes-(Date.parse(s.end)-Date.parse(s.start))/60_000)>0.000001||
      !evidence(s.endRef)||(s.startRef!==undefined&&!evidence(s.startRef))||
      (s.kind==="visible_commit_to_evidence"&&s.startRef===undefined))return null;
  }
  const c=p.capacity;
  if(!validText(c.policy,1000)||
    (c.humanReviewHoursPerWeek!==null&&!bounded(c.humanReviewHoursPerWeek,0,168))||
    (c.agentConcurrencyObserved!==null&&(!Number.isSafeInteger(c.agentConcurrencyObserved)||!bounded(c.agentConcurrencyObserved,0,1000)))||
    [c.agentExecutionHours,c.ciWaitHours].some(n=>n!==null&&!bounded(n,0,1_000_000)))return null;
  const f=p.forecast;
  if(f.status!=="insufficient_comparable_full_slice_samples"||f.technicalReadyDate!==null||f.p50!==null||f.p80!==null||
    !validText(f.reason,2000)||!validText(f.scenarioRule,2000))return null;
  if(!p.packages.length||p.packages.length>200||!unique(p.packages.map(a=>a.id)))return null;
  const ids=new Set(p.packages.map(a=>a.id));
  for(const a of p.packages){
    if(!ident.test(a.id)||!validText(a.title,250)||!statuses.has(a.status)||!kinds.has(a.kind)||a.note.length>2000||
      a.remainingCalendarDays!==null||a.predecessors.length>200||!unique(a.predecessors)||
      a.predecessors.some(id=>id===a.id||!ids.has(id))||a.roadmapTaskIds.length>250||
      !unique(a.roadmapTaskIds)||a.roadmapTaskIds.some(id=>!taskIds.has(id))||
      a.evidence.length>30||a.evidence.some(s=>!evidence(s)))return null;
    if(a.status==="qualified_limited"&&!a.evidence.length)return null;
  }
  const done=new Set<string>();
  for(let i=0;i<p.packages.length;i++){
    const ready=p.packages.filter(a=>!done.has(a.id)&&a.predecessors.every(id=>done.has(id)));
    if(!ready.length)break;
    ready.forEach(a=>done.add(a.id));
  }
  return done.size===p.packages.length?p:null;
}
