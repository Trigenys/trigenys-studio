import { useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { parsePlan } from "../planning/engine";
import { optimizePortfolio, type Scenario } from "../planning/portfolio";
import "./project-planning.css";
import { RiskForecast } from "./RiskForecast";
import { CalendarGantt } from "./PlanningVisuals";
import { ScenarioEditor } from "./ScenarioEditor";
import { ExecutionReview } from "./ExecutionReview";

type Source=RoadmapSnapshot & {planning:NonNullable<RoadmapSnapshot["planning"]>};
type Result=ReturnType<typeof optimizePortfolio>;
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
function independent(sources:Source[]):Scenario {
 const pools:Scenario["pools"]={};let index=0;
 const projects=sources.map(r=>{
  const mapping=Object.fromEntries(Object.entries(r.planning.resources).map(([profile,hours])=>{
   const base=(r.id+"-"+profile).slice(0,55);let id=base;while(Object.hasOwn(pools,id))id=base+"-"+(++index);pools[id]={hours};return [profile,id];
  }));
  return {projectId:r.id,mapping};
 });
 return {pools,projects,dependencies:[]};
}
export function PortfolioPlanning({roadmaps}:{roadmaps:RoadmapSnapshot[]}) {
 const sources=roadmaps.filter((r):r is Source=>r.planningState==="available"&&!!r.planning);
 const initial=JSON.stringify(independent(sources),null,2);
 const [draft,setDraft]=useState(initial);
 const [result,setResult]=useState<Result|null>(null);
 const [baseline,setBaseline]=useState<Result|null>(null);
 const [error,setError]=useState<string|null>(null);
 const [lastInput,setLastInput]=useState("");
 function run(keepBaseline=false) {
  setError(null);
  if(draft.length>150000){setError("Configuration trop volumineuse.");setResult(null);return;}
  try {
   const inputs=sources.map(r=>({id:r.id,plan:parsePlan(r.planning)}));
   const next=optimizePortfolio(inputs,JSON.parse(draft));
   setResult(next);setLastInput(draft);if(keepBaseline)setBaseline(next);
  } catch(e){setResult(null);setError(e instanceof Error?e.message:"Scénario invalide.");}
 }
 return <section className="card stack planning" aria-labelledby="portfolio-heading">
  <h2 id="portfolio-heading">Planification multiprojet — Recherche opérationnelle</h2>
  <p>Simulez les capacités réellement partagées, les dépendances entre produits, les périodes d'indisponibilité et les limites WIP. Aucune modification des dépôts ou des affectations réelles.</p>
  {!sources.length?<p role="status">Aucun plan versionné synchronisé. Le portefeuille sera calculable après publication des plans dans GitHub.</p>:<>
   <ul aria-label="Plans sources">{sources.map(r=><li key={r.id}><strong>{r.title}</strong> · {r.planning.status==="proposed"?"Proposition non ratifiée":"Approuvé selon le manifeste"} · {r.sourceCommit.slice(0,8)}{r.syncStatus==="stale"?" · Source non actualisée":""}</li>)}</ul>
   {sources.length<2&&<p role="status">Un seul plan disponible : calcul possible, mais pas encore d'arbitrage entre plusieurs produits.</p>}
   <p className="muted">Par défaut, les profils sont indépendants : le partage réel des personnes doit être configuré explicitement. Les modifications sont des simulations locales.</p>
   <ScenarioEditor sources={sources} draft={draft} onChange={setDraft}/>
   <details>
    <summary>Configurer un scénario</summary>
    <p>Paramètres avancés — JSON d'import/export du scénario. Les modifications restent locales et ne changent pas GitHub.</p>
    <label>Scénario JSON<textarea rows={12} maxLength={150000} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
   </details>
   <div className="planning-actions">
    <button type="button" onClick={()=>run()}>Optimiser le scénario</button>
    <button type="button" onClick={()=>run(true)}>Calculer comme référence</button>
    <button type="button" onClick={()=>{setDraft(initial);setResult(null);setError(null);}}>Réinitialiser les allocations</button>
    <button type="button" disabled={!baseline} onClick={()=>setBaseline(null)}>Effacer la référence</button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {result&&lastInput!==draft&&<p role="status">Configuration modifiée : relancez le calcul. Le résultat ci-dessous correspond au scénario précédent.</p>}
   {result&&<>
    <div className="planning-kpis">
     <div><span>Durée réalisable</span><strong>{fmt(result.scheduledWeeks)} sem.</strong></div>
     <div><span>Borne inférieure prouvée</span><strong>{fmt(result.lowerBound)} sem.</strong></div>
     <div><span>Écart à la borne</span><strong>{fmt(result.gapPercent)} %</strong></div>
     <div><span>Statut du solveur</span><strong>{result.optimal?"Optimum démontré":"Solution heuristique"}</strong></div>
    </div>
    <p>{result.optimal?(result.proof==="bound"?"La solution atteint une borne inférieure.":"Énumération exhaustive des ordres admissibles."):"Aucune garantie d'optimalité : instance trop grande ou budget de recherche atteint."} · {result.nodes} nœuds explorés. Minimum CPM : {fmt(result.theoreticalWeeks)} sem. Première heuristique : {fmt(result.baselineWeeks)} sem.</p>
    {baseline&&<p>Comparaison avec le scénario de référence : {fmt(baseline.scheduledWeeks)} → {fmt(result.scheduledWeeks)} semaines, écart {fmt(result.scheduledWeeks-baseline.scheduledWeeks)} semaines. Les périmètres et capacités doivent être comparables pour attribuer le gain à l'optimisation.</p>}
    <h3>Jalons par projet</h3>
    <ul>{result.projects.map(p=><li key={p.id}>{p.id} : S{fmt(p.finish)} · WIP {p.wip===100?"sans limite spécifique":p.wip}</li>)}</ul>
    <h3>Capacités et goulots potentiels</h3>
    <ul>{[...result.loads].sort((a,b)=>b.occupiedWeeks-a.occupiedWeeks).map(l=><li key={l.id}>{l.id} : {fmt(l.effort)} h · {fmt(l.hoursPerWeek)} h/sem. · {fmt(l.occupiedWeeks)} semaines occupées · occupation {fmt(result.scheduledWeeks?100*l.occupiedWeeks/result.scheduledWeeks:0)} %</li>)}</ul>
    {lastInput===draft&&<RiskForecast key={lastInput} inputs={sources.map(r=>({id:r.id,plan:parsePlan(r.planning)}))} scenario={lastInput}/>}
    {lastInput===draft&&<ExecutionReview key={lastInput} inputs={sources.map(r=>({id:r.id,plan:parsePlan(r.planning)}))} scenario={lastInput} jobs={result.placements}
     initialOrigin={sources.filter(s=>result.projects.some(p=>p.id===s.id)).map(s=>s.planning.asOf).sort()[0]??""}
     initialDeadline={(()=>{const targets=sources.filter(s=>result.projects.some(p=>p.id===s.id)).map(s=>s.planning.targetDate);return targets.length>0&&targets.every(t=>t===targets[0])?targets[0]??"":"";})()}
     projectTitles={Object.fromEntries(sources.map(s=>[s.id,s.title]))}/>}
    <h3>Gantt du portefeuille</h3>
    <CalendarGantt label="Gantt multiprojet" origin={sources.map(s=>s.planning.asOf).sort()[0]??""} weeks={result.scheduledWeeks} rows={result.placements.map(j=>({...j,title:(sources.find(s=>s.id===j.projectId)?.title??j.projectId)+" · "+j.activityId+" — "+j.title,resource:j.pool}))}/>
   </>}
  </>}
 </section>;
}
