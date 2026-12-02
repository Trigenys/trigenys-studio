import { parsePlan, type Plan } from "./engine";

export type Blackout = { start: number; end: number };
export type Pool = { hours: number; unavailable?: Blackout[] };
export type ProjectAllocation = { projectId:string; mapping:Record<string,string>; wip?:number };
export type Scenario = { pools:Record<string,Pool>; projects:ProjectAllocation[]; dependencies?:{from:string;to:string}[] };
export type PortfolioInput = { id:string; plan:Plan };
export type Job = { id:string; projectId:string; activityId:string; title:string; pool:string; effort:number; duration:number; predecessors:string[] };
export type Placement = Job & { start:number; finish:number };
const EPS=1e-8;
const MAX_JOBS=100;
const MAX_SEARCH=5000;
const ident=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const bounded=(x:unknown,lo:number,hi:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=lo&&x<=hi;
const fail=(m:string):never=>{throw Error(m);};
const key=(p:string,a:string)=>p+":"+a;
const overlap=(a:number,b:number,c:number,d:number)=>a<d-EPS&&c<b-EPS;

export function parseScenario(raw:unknown):Scenario {
 if(!record(raw)||!record(raw.pools)||!Array.isArray(raw.projects))return fail("Scénario invalide : pools et projects attendus.");
 const entries=Object.entries(raw.pools);
 if(!entries.length||entries.length>40)return fail("1 à 40 ressources partagées.");
 const pools=Object.fromEntries(entries.map(([id,v])=>{
  if(!ident.test(id)||!record(v)||!bounded(v.hours,.25,168))return fail("Capacité invalide : "+id);
  const windows=v.unavailable??[];
  if(!Array.isArray(windows)||windows.length>40)return fail("Calendrier invalide : "+id);
  const unavailable=windows.map((w:unknown)=>{
   if(!record(w)||!bounded(w.start,0,520)||!bounded(w.end,0,520)||w.end<=w.start)return fail("Indisponibilité invalide : "+id);
   return {start:w.start,end:w.end};
  }).sort((a,b)=>a.start-b.start);
  if(unavailable.some((w,i)=>i>0&&w.start<unavailable[i-1].end))return fail("Indisponibilités superposées : "+id);
  return [id,{hours:v.hours,unavailable}] as const;
 })) as Record<string,Pool>;
 if(!raw.projects.length||raw.projects.length>12)return fail("1 à 12 projets.");
 const projects:ProjectAllocation[]=raw.projects.map((p:unknown)=>{
  if(!record(p)||typeof p.projectId!=="string"||!ident.test(p.projectId)||!record(p.mapping)||
   (p.wip!==undefined&&(!bounded(p.wip,1,MAX_JOBS)||!Number.isInteger(p.wip))))return fail("Allocation projet invalide.");
  const pairs=Object.entries(p.mapping);
  if(!pairs.length||pairs.length>30||pairs.some(([k,v])=>!ident.test(k)||typeof v!=="string"||!Object.hasOwn(pools,v)))return fail("Correspondance ressource invalide : "+p.projectId);
  return {projectId:p.projectId,mapping:Object.fromEntries(pairs) as Record<string,string>,...(p.wip===undefined?{}:{wip:p.wip as number})};
 });
 if(new Set(projects.map(p=>p.projectId)).size!==projects.length)return fail("Projet dupliqué.");
 const links=raw.dependencies??[];
 if(!Array.isArray(links)||links.length>200)return fail("Dépendances interprojets invalides.");
 const dependencies=links.map((d:unknown)=>{
  if(!record(d)||typeof d.from!=="string"||typeof d.to!=="string"||d.from.length>129||d.to.length>129)return fail("Dépendance interprojet invalide.");
  return {from:d.from,to:d.to};
 });
 return {pools,projects,dependencies};
}

function build(inputs:PortfolioInput[], scenario:Scenario) {
 const sources=new Map(inputs.map(p=>[p.id,p.plan]));
 if(sources.size!==inputs.length)return fail("Source projet dupliquée.");
 const jobs:Job[]=[];const limits=new Map<string,number>();
 for(const p of scenario.projects) {
  const raw=sources.get(p.projectId);if(!raw)return fail("Plan absent : "+p.projectId);
  const plan=parsePlan(raw);
  if(Object.keys(p.mapping).length!==Object.keys(plan.resources).length||Object.keys(plan.resources).some(k=>!Object.hasOwn(p.mapping,k)))return fail("Chaque profil doit être associé explicitement : "+p.projectId);
  limits.set(p.projectId,p.wip??MAX_JOBS);
  for(const a of plan.activities) {
   const pool=p.mapping[a.resource], effort=(a.optimistic+4*a.mostLikely+a.pessimistic)/6;
   jobs.push({id:key(p.projectId,a.id),projectId:p.projectId,activityId:a.id,title:a.title,pool,effort,
    duration:Math.max(effort/scenario.pools[pool].hours,a.minimumWeeks??0),predecessors:a.predecessors.map(x=>key(p.projectId,x))});
  }
 }
 if(jobs.length>MAX_JOBS)return fail("100 activités maximum par scénario.");
 const byId=new Map(jobs.map(j=>[j.id,j]));
 for(const d of scenario.dependencies??[]) {
  const from=byId.get(d.from),to=byId.get(d.to);
  if(!from||!to||from.projectId===to.projectId||to.predecessors.includes(from.id))return fail("Lien interprojet inconnu, interne ou dupliqué.");
  to.predecessors.push(from.id);
 }
 const ordered:Job[]=[];const seen=new Set<string>();
 while(ordered.length<jobs.length) {
  const ready=jobs.filter(j=>!seen.has(j.id)&&j.predecessors.every(p=>seen.has(p))).sort((a,b)=>a.id.localeCompare(b.id));
  if(!ready.length)return fail("Cycle détecté dans les dépendances du portefeuille.");
  for(const j of ready){ordered.push(j);seen.add(j.id);}
 }
 const ends=new Map<string,number>(),tails=new Map<string,number>();
 for(const j of ordered)ends.set(j.id,Math.max(0,...j.predecessors.map(p=>ends.get(p)!))+j.duration);
 for(const j of [...ordered].reverse())tails.set(j.id,j.duration+Math.max(0,...jobs.filter(k=>k.predecessors.includes(j.id)).map(k=>tails.get(k.id)!)));
 const theoreticalWeeks=Math.max(0,...ends.values());
 const loads=Object.entries(scenario.pools).map(([id,p])=>{
  const assigned=jobs.filter(j=>j.pool===id);
  return {id,hoursPerWeek:p.hours,effort:assigned.reduce((s,j)=>s+j.effort,0),occupiedWeeks:assigned.reduce((s,j)=>s+j.duration,0)};
 });
 const wipBound=Math.max(0,...scenario.projects.map(p=>jobs.filter(j=>j.projectId===p.projectId).reduce((s,j)=>s+j.duration,0)/limits.get(p.projectId)!));
 // Calendar exclusions are ignored in this valid (possibly weak) lower bound.
 const lowerBound=Math.max(theoreticalWeeks,wipBound,...loads.map(l=>l.occupiedWeeks));
 return {jobs:ordered,limits,tails,theoreticalWeeks,loads,lowerBound};
}

// Serial schedule generation with earliest feasible insertion. Resource pools
// have capacity one concurrent job; their hours/week set job duration. Project
// WIP is a separate renewable cardinality constraint. Jobs are non-preemptive.
function earliest(j:Job,placed:Map<string,Placement>,scenario:Scenario,limits:Map<string,number>):number {
 let t=Math.max(0,...j.predecessors.map(p=>placed.get(p)!.finish));
 if(j.duration<=EPS)return t;
 const existing=[...placed.values()].filter(x=>x.duration>EPS);
 const resource=existing.filter(x=>x.pool===j.pool);
 const project=existing.filter(x=>x.projectId===j.projectId);
 const blackout=scenario.pools[j.pool].unavailable??[];
 // Every unsuccessful iteration advances to the end of an existing interval.
 for(let i=0;i<=existing.length+blackout.length+1;i++){
  const end=t+j.duration;
  const blocked=[...resource,...blackout.map(w=>({start:w.start,finish:w.end}))].filter(x=>overlap(t,end,x.start,x.finish));
  if(blocked.length){t=Math.min(...blocked.map(x=>x.finish));continue;}
  const active=project.filter(x=>overlap(t,end,x.start,x.finish));
  const checkpoints=[t,...active.map(x=>x.start).filter(x=>x>t+EPS&&x<end-EPS)].sort((a,b)=>a-b);
  let bump:number|undefined;
  for(const point of checkpoints){
   const running=active.filter(x=>x.start<=point+EPS&&x.finish>point+EPS);
   if(running.length>=limits.get(j.projectId)!){bump=Math.min(...running.map(x=>x.finish));break;}
  }
  if(bump!==undefined){t=bump;continue;}
  return t;
 }
 return fail("Impossible de construire un créneau valide.");
}

export function optimizePortfolio(inputs:PortfolioInput[],raw:unknown,requestedNodes=MAX_SEARCH) {
 const scenario=parseScenario(raw);
 const {jobs,limits,tails,theoreticalWeeks,loads,lowerBound}=build(inputs,scenario);
 const nodeLimit=Number.isInteger(requestedNodes)&&requestedNodes>=0?Math.min(requestedNodes,MAX_SEARCH):0;
 const eligible=(placed:Map<string,Placement>)=>jobs.filter(j=>!placed.has(j.id)&&j.predecessors.every(p=>placed.has(p)));
 const score=(placed:Map<string,Placement>)=>Math.max(0,...Array.from(placed.values(),p=>p.finish));
 const put=(placed:Map<string,Placement>,j:Job,start:number)=>placed.set(j.id,{...j,start,finish:start+j.duration});
 const order=(placed:Map<string,Placement>,strategy:number)=>{
  const options=eligible(placed).map(j=>({j,start:earliest(j,placed,scenario,limits)}));
  return options.sort((a,b)=>{
   const tail=tails.get(b.j.id)!-tails.get(a.j.id)!;
   const start=a.start-b.start;
   return (strategy===0?start||tail:strategy===1?tail||start:b.j.duration-a.j.duration||tail||start)||a.j.id.localeCompare(b.j.id);
  });
 };
 let best=new Map<string,Placement>(),bestWeeks=Infinity,baselineWeeks=0;
 for(let strategy=0;strategy<3;strategy++){
  const placed=new Map<string,Placement>();
  while(placed.size<jobs.length){const {j,start}=order(placed,strategy)[0];put(placed,j,start);}
  const duration=score(placed);if(strategy===0)baselineWeeks=duration;
  if(duration<bestWeeks-EPS){best=placed;bestWeeks=duration;}
 }
 let nodes=0, truncated=false;
 const exactEligible=jobs.length<=12&&nodeLimit>0;
 // Enumerate precedence-feasible priority lists via serial SGS for small
 // instances. Regular makespan objective with fixed nonpreemptive durations
 // and renewable resources: active schedules contain an optimum. Calendars
 // are fixed forbidden intervals. Lower bound may certify even large graphs.
 const search=(placed:Map<string,Placement>)=>{
  if(bestWeeks-lowerBound<=EPS)return;
  if(nodes>=nodeLimit){truncated=true;return;}nodes++;
  if(score(placed)>=bestWeeks-EPS)return;
  if(placed.size===jobs.length){best=new Map(placed);bestWeeks=score(placed);return;}
  for(const {j,start} of order(placed,1)){
   put(placed,j,start);search(placed);placed.delete(j.id);
   if(truncated||bestWeeks-lowerBound<=EPS)break;
  }
 };
 if(exactEligible)search(new Map());
 const boundClosed=bestWeeks-lowerBound<=EPS;
 const exhaustive=exactEligible&&!truncated;
 const certified=boundClosed||exhaustive;
 const provenLowerBound=certified?bestWeeks:lowerBound;
 const placements=[...best.values()].sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
 const projects=scenario.projects.map(p=>({id:p.projectId,finish:Math.max(0,...placements.filter(j=>j.projectId===p.projectId).map(j=>j.finish)),wip:limits.get(p.projectId)!}));
 return {placements,projects,loads,theoreticalWeeks,baselineWeeks,scheduledWeeks:bestWeeks,lowerBound:provenLowerBound,
  gapWeeks:Math.max(0,bestWeeks-provenLowerBound),gapPercent:provenLowerBound>0?100*(bestWeeks-provenLowerBound)/provenLowerBound:0,
  optimal:certified,proof:boundClosed?"bound":exhaustive?"enumeration":"bounded-heuristic",nodes,truncated,exactEligible};
}

// Reusable replay kernel for risk simulation. Freeze the precedence-feasible
// priority list from the nominal schedule; sample durations, not clairvoyant
// reoptimization. Every replay rechecks shared pools, WIP and blackout windows.
export function preparePortfolioReplay(inputs:PortfolioInput[],raw:unknown) {
 const scenario=parseScenario(raw);
 const {jobs,limits}=build(inputs,scenario);
 const nominal=optimizePortfolio(inputs,scenario);
 const rank=new Map(nominal.placements.map((p,i)=>[p.id,i]));
 const priority:Job[]=[];const seen=new Set<string>();
 while(priority.length<jobs.length){
  const next=jobs.filter(j=>!seen.has(j.id)&&j.predecessors.every(p=>seen.has(p)))
   .sort((a,b)=>rank.get(a.id)!-rank.get(b.id)!)[0]!;
  priority.push(next);seen.add(next.id);
 }
 return {nominal,priority,scenario,replay(efforts:ReadonlyMap<string,number>,minimums:ReadonlyMap<string,number>){
  const placed=new Map<string,Placement>();
  for(const j of priority){
   const effort=efforts.get(j.id);
   if(effort===undefined||!Number.isFinite(effort)||effort<0)throw Error("Effort simulé invalide.");
   const duration=Math.max(effort/scenario.pools[j.pool].hours,minimums.get(j.id)??0);
   const sampled={...j,effort,duration};
   const start=earliest(sampled,placed,scenario,limits);
   placed.set(j.id,{...sampled,start,finish:start+duration});
  }
  const placements=[...placed.values()];
  const projects=Object.fromEntries(scenario.projects.map(p=>[p.projectId,Math.max(0,...placements.filter(j=>j.projectId===p.projectId).map(j=>j.finish))]));
  return {placements,projects,finish:Math.max(0,...Object.values(projects))};
 }};
}
