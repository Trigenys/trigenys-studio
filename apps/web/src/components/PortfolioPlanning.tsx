import { useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { parsePlan } from "../planning/engine";
import { optimizePortfolio, type Scenario } from "../planning/portfolio";
import "./project-planning.css";
import { RiskForecast } from "./RiskForecast";

type Source=RoadmapSnapshot & {planning:NonNullable<RoadmapSnapshot["planning"]>};
type Result=ReturnType<typeof optimizePortfolio>;
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
function independent(sources:Source[]):Scenario {
 const pools:Scenario["pools"]={};let index=0;
 const projects=sources.map(r=>{
  const mapping=Object.fromEntries(Object.entries(r.planning.resources).map(([profile,hours])=>{
   const id="pool-"+(++index);pools[id]={hours};return [profile,id];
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
   <p className="muted">Configuration initiale : profils indépendants. Associez explicitement les profils de plusieurs projets au même pool pour partager une personne. Les heures sont des capacités nettes hebdomadaires constantes ; une activité occupe son pool jusqu'à sa fin. Les indisponibilités bloquent le pool en semaines relatives à S0 ; aucune tâche n'est interrompue.</p>
   <details open={!result||undefined}>
    <summary>Configurer un scénario</summary>
    <p>Chaque pool possède hours et, facultativement, unavailable : [{'{'}start, end{'}'}]. Chaque projet possède mapping (profil → pool) et, facultativement, wip (nombre maximal d'activités simultanées). Les dépendances interprojets utilisent les identifiants projet:activité et les champs from/to. Retirez un projet de projects pour l'exclure de la simulation.</p>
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
    <h3>Gantt du portefeuille</h3>
    <div className="stack" aria-label="Gantt multiprojet">{result.placements.map(j=><div className="planning-gantt" key={j.id}>
     <span>{j.projectId} · {j.activityId} — {j.title} · {j.pool}</span>
     <div className="planning-track"><span className="planning-bar" style={{marginLeft:100*j.start/(result.scheduledWeeks||1)+"%",width:100*j.duration/(result.scheduledWeeks||1)+"%"}}/></div>
     <small>S{fmt(j.start)} → S{fmt(j.finish)}</small>
    </div>)}</div>
   </>}
  </>}
 </section>;
}
