import { parsePlan } from "./engine";
import { optimizePortfolio,parseScenario,type PortfolioInput,type Scenario } from "./portfolio";

// Observations are explicit local inputs, never inferred from GitHub issue state.
// All times are continuous weeks from the same S0 as the nominal scenario.
export type Observation =
 | {id:string;state:"done";actualHours:number;evidence:string}
 | {id:string;state:"remaining";actualHours:number;remainingHours:number;minimumWeeksRemaining?:number};
export type ExecutionReview={asOfWeeks:number;deadlineWeeks:number;observations:Observation[]};
const finite=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const fail=(message:string):never=>{throw Error(message);};
const EPS=1e-8;

export function reforecastPortfolio(inputs:PortfolioInput[],rawScenario:unknown,review:ExecutionReview){
 const scenario=parseScenario(rawScenario);
 if(!review||!finite(review.asOfWeeks,0,520)||!finite(review.deadlineWeeks,0,520)||!Array.isArray(review.observations)||review.observations.length>100)
  return fail("Point de situation ou échéance invalide.");
 const nominal=optimizePortfolio(inputs,scenario);
 const jobs=new Map(nominal.placements.map(j=>[j.id,j]));
 const observations=new Map<string,Observation>();
 for(const o of review.observations){
  if(!o||typeof o.id!=="string"||!jobs.has(o.id)||observations.has(o.id)||!finite(o.actualHours,0,100000))
   return fail("Observation inconnue, dupliquée ou charge consommée invalide.");
  if(o.state==="done"){
   if(typeof o.evidence!=="string"||!o.evidence.trim()||o.evidence.length>500)
    return fail("Preuve explicite requise pour une activité déclarée terminée : "+o.id);
  }else if(o.state==="remaining"){
   if(!finite(o.remainingHours,0,100000)||!finite(o.minimumWeeksRemaining??0,0,520))
    return fail("Estimation restante invalide : "+o.id);
   const job=jobs.get(o.id)!;
   const initialMinimum=inputs.find(p=>p.id===job.projectId)?.plan.activities.find(a=>a.id===job.activityId)?.minimumWeeks??0;
   if(o.remainingHours===0&&(o.minimumWeeksRemaining??initialMinimum)===0&&job.duration>EPS)
    return fail("Une activité non terminée doit conserver un reste positif : "+o.id);
  }else return fail("État d'exécution inconnu.");
  observations.set(o.id,o);
 }
 const done=new Set([...observations].filter(([,o])=>o.state==="done").map(([id])=>id));
 // A completed or started task cannot have an unverified predecessor. The
 // model cannot represent exceptions, partial overlaps, or retroactive edits.
 for(const j of nominal.placements){
  const o=observations.get(j.id);
  if(o&&(o.state==="done"||o.actualHours>0)&&j.predecessors.some(p=>!done.has(p)))
   return fail("Prédécesseur non déclaré terminé pour "+j.id);
 }
 const remainingInputs:PortfolioInput[]=inputs.flatMap(input=>{
  const allocation=scenario.projects.find(p=>p.projectId===input.id);
  if(!allocation)return [];
  const plan=parsePlan(input.plan);
  const activities=plan.activities.filter(a=>!done.has(input.id+":"+a.id)).map(a=>{
   const id=input.id+":"+a.id,o=observations.get(id);
   const predecessors=a.predecessors.filter(p=>!done.has(input.id+":"+p));
   // Actual effort is not subtracted from the nominal estimate. Remaining
   // work is explicitly re-estimated; unknown jobs retain original O/M/P.
   return o?.state==="remaining"?{...a,predecessors,optimistic:o.remainingHours,mostLikely:o.remainingHours,pessimistic:o.remainingHours,
    minimumWeeks:o.minimumWeeksRemaining??a.minimumWeeks}: {...a,predecessors};
  });
  return activities.length?[{id:input.id,plan:{...plan,activities}}]:[];
 });
 const retained=new Set(remainingInputs.map(p=>p.id));
 const nextScenario:Scenario={
  pools:Object.fromEntries(Object.entries(scenario.pools).map(([id,p])=>[id,{...p,unavailable:(p.unavailable??[]).filter(w=>w.end>review.asOfWeeks).map(w=>({start:Math.max(0,w.start-review.asOfWeeks),end:w.end-review.asOfWeeks}))}])),
  projects:scenario.projects.filter(p=>retained.has(p.projectId)),
  dependencies:(scenario.dependencies??[]).filter(d=>!done.has(d.from)&&!done.has(d.to))
 };
 const remaining=remainingInputs.length?optimizePortfolio(remainingInputs,nextScenario):null;
 const remainingWeeks=remaining?.scheduledWeeks??0;
 const forecastWeek=review.asOfWeeks+remainingWeeks;
 const actualHours=[...observations.values()].reduce((sum,o)=>sum+o.actualHours,0);
 const observedPlannedHours=[...observations.keys()].reduce((sum,id)=>sum+jobs.get(id)!.effort,0);
 const remainingHours=remaining?.placements.reduce((sum,j)=>sum+j.effort,0)??0;
 const completedPlannedHours=nominal.placements.filter(j=>done.has(j.id)).reduce((sum,j)=>sum+j.effort,0);
 const unknown=nominal.placements.filter(j=>!observations.has(j.id));
 const projectForecasts=scenario.projects.map(p=>{
  const jobsLeft=remaining?.placements.filter(j=>j.projectId===p.projectId)??[];
  return {id:p.projectId,allDeclaredDone:!retained.has(p.projectId),
   // No historical completion date is claimed for already completed projects.
   forecastWeek:jobsLeft.length?review.asOfWeeks+Math.max(...jobsLeft.map(j=>j.finish)):null};
 });
 return {nominalWeek:nominal.scheduledWeeks,asOfWeeks:review.asOfWeeks,deadlineWeeks:review.deadlineWeeks,
  forecastWeek,remainingWeeks,slipWeeks:forecastWeek-nominal.scheduledWeeks,deadlineSlack:review.deadlineWeeks-forecastWeek,
  deadlineAtRisk:forecastWeek>review.deadlineWeeks+EPS,observedCount:observations.size,totalCount:jobs.size,
  doneCount:done.size,unknownCount:unknown.length,unknownHours:unknown.reduce((s,j)=>s+j.effort,0),
  actualHours,observedPlannedHours,remainingHours,completedPlannedHours,projectForecasts,
  remainingPlacements:(remaining?.placements??[]).map(j=>({...j,start:j.start+review.asOfWeeks,finish:j.finish+review.asOfWeeks})),
  // The rolling schedule is conditional, not a calibrated prediction.
  assumptions:["Les observations sont déclaratives et locales.","Les activités non observées conservent leurs estimations initiales.","Les tâches restantes sont réordonnancées à partir du point de situation; aucun travail historique n'est simulé.","Les heures réellement consommées ne sont pas déduites automatiquement du reste à faire."]};
}
