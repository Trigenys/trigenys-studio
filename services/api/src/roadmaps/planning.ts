import { ProjectPlanningSchema, type ProjectPlanning } from "./contract.ts";

const ident = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const date = (s:string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const bounded = (n:number,min:number,max:number) => Number.isFinite(n)&&n>=min&&n<=max;
const unique = <T>(a:T[]) => new Set(a).size===a.length;
const validText = (s:string,max:number) => !!s.trim()&&s.length<=max;

/** Source is untrusted, even when read through the private broker.
 * Invalid optional plans are omitted without losing the engineering roadmap.
 * Status is the repository declaration, never inferred from GitHub issue state.
 */
export function normalizePlanning(input:unknown, projectId:string, taskIds:Set<string>, issueIds:Set<number>):ProjectPlanning|null {
  const parsed=ProjectPlanningSchema.safeParse(input);
  if(!parsed.success)return null;
  const p=parsed.data;
  if(p.version!==1||p.projectId!==projectId||!validText(p.scope,250)||!date(p.asOf)||
    !/^[a-f0-9]{40}$/.test(p.sourceRoadmapCommit)||(p.targetDate!==undefined&&!date(p.targetDate))||
    p.assumptions.length>30||p.assumptions.some(a=>!validText(a,500)))return null;
  const resources=Object.entries(p.resources);
  if(!resources.length||resources.length>30||resources.some(([id,h])=>!ident.test(id)||!bounded(h,.25,168)))return null;
  if(!p.activities.length||p.activities.length>200||!unique(p.activities.map(a=>a.id)))return null;
  const ids=new Set(p.activities.map(a=>a.id));
  for(const a of p.activities) {
    if(!ident.test(a.id)||!validText(a.title,250)||!Object.hasOwn(p.resources,a.resource)||
      !bounded(a.optimistic,0,100000)||!bounded(a.mostLikely,a.optimistic,100000)||!bounded(a.pessimistic,a.mostLikely,100000)||
      (a.minimumWeeks!==undefined&&!bounded(a.minimumWeeks,0,520))||
      a.predecessors.length>200||!unique(a.predecessors)||a.predecessors.some(id=>id===a.id||!ids.has(id))||
      !a.roadmapTaskIds.length||a.roadmapTaskIds.length>110||!unique(a.roadmapTaskIds)||a.roadmapTaskIds.some(id=>!taskIds.has(id))||
      (a.issueNumbers!==undefined&&(a.issueNumbers.length>100||!unique(a.issueNumbers)||a.issueNumbers.some(id=>!Number.isSafeInteger(id)||!issueIds.has(id)))))return null;
  }
  // Topological validation; no recursive stack and bounded work.
  const done=new Set<string>();
  for(let i=0;i<p.activities.length;i++){
    const ready=p.activities.filter(a=>!done.has(a.id)&&a.predecessors.every(id=>done.has(id)));
    if(!ready.length)break;
    ready.forEach(a=>done.add(a.id));
  }
  if(done.size!==p.activities.length||new TextEncoder().encode(JSON.stringify(p)).byteLength>100_000)return null;
  return p;
}
