import { BrandLogo } from "./BrandLogo";
import { useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import "./project-planning.css";
import { EmpiricalVisuals } from "./EmpiricalVisuals";

const statuses:Record<string,string>={
 blocked_external:"Bloqué — décision externe",blocked_gate:"Bloqué — gate",partial:"Partiel",
 qualified_limited:"Qualification limitée",planned:"Planifié",planned_conditional:"Conditionnel",
};
const kinds:Record<string,string>={human:"Humain",agent:"Agent IA",mixed:"Mixte"};
const fmt=(v:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(v);
const measured=(v:number|null,unit:string)=>v===null?"Non mesuré":fmt(v)+unit;
const utc=(v:string)=>v.replace("T"," ").replace(/Z$/," UTC");
const safeGitHub=(s:string)=>/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/(?:pull\/[1-9]\d*|issues\/[1-9]\d*|commit\/[a-f0-9]{40}|actions\/runs\/[1-9]\d*|blob\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)$/.test(s);
function Evidence({value,repository}:{value:string;repository:string}){
 const href=/^[a-f0-9]{40}$/.test(value)?"https://github.com/"+repository+"/commit/"+value:safeGitHub(value)?value:null;
 return href?<a href={href} target="_blank" rel="noreferrer">{value.replace("https://github.com/","")}</a>:<span>{value}</span>;
}
export function isHistoricalPlanning(roadmap:RoadmapSnapshot){
 return (roadmap.empiricalPlanningState==="available"&&roadmap.empiricalPlanning?.canonicalForForecast===true)||
  !!roadmap.planning?.assumptions.some(a=>a.includes("project-planning-empirical.json")&&a.includes("REMPLACÉ"));
}
export function EmpiricalPlanning({roadmap}:{roadmap:RoadmapSnapshot}){
 const [filter,setFilter]=useState("all");
 const [query,setQuery]=useState("");
 const p=roadmap.empiricalPlanningState==="available"?roadmap.empiricalPlanning:undefined;
 if(!p){
  if(!isHistoricalPlanning(roadmap)&&(!roadmap.empiricalPlanningState||roadmap.empiricalPlanningState==="missing"||roadmap.empiricalPlanningState==="unavailable"))return null;
  return <section className="card stack" aria-label="Pilotage empirique"><h3>Pilotage empirique</h3><p role="status">{roadmap.empiricalPlanningState==="invalid"?"Manifeste empirique invalide.":"Données empiriques indisponibles ou non synchronisées."} Aucune prévision empirique ne peut être affichée.</p></section>;
 }
 const obs=p.observations;
 const dates=Object.entries(obs.commitSearchByUtcDate).sort(([a],[b])=>a.localeCompare(b));
 const max=Math.max(1,...dates.map(([,v])=>v));
 const visible=p.packages.filter(a=>(filter==="all"||a.status===filter)&&
   (a.id+" "+a.title+" "+a.note+" "+a.roadmapTaskIds.join(" ")).toLocaleLowerCase("fr").includes(query.toLocaleLowerCase("fr")));
 const blocked=p.packages.filter(a=>a.status==="blocked_external"||a.status==="blocked_gate").length;
 return <section className="card stack planning" aria-labelledby="empirical-heading">
  <h3 id="empirical-heading">Pilotage empirique — {roadmap.title}</h3>
  <p><strong>Référence de prévision · Calibration en cours</strong>{roadmap.syncStatus==="stale"?" · Dernier état connu, non actualisé":""}</p>
  <p className="muted">Observations arrêtées au {utc(p.asOf)} · base {p.sourceCommit.slice(0,8)} · synchronisation {roadmap.sourceCommit.slice(0,8)}.</p>
  <p><a href={"https://github.com/"+roadmap.repository+"/blob/"+roadmap.sourceCommit+"/.appfactory/project-planning-empirical.json"} target="_blank" rel="noreferrer"><BrandLogo brand="github" size={16} />Manifeste empirique GitHub</a></p>
  <div className="planning-kpis">
   <div><span>Lots de travail</span><strong>{p.packages.length}</strong></div>
   <div><span>Lots bloqués (déclarés)</span><strong>{blocked}</strong></div>
   <div><span>PR fusionnées recensées</span><strong>{obs.mergedPRSearchCount}</strong></div>
   <div><span>Critères fondation qualifiés</span><strong>{obs.qualifiedFoundationCriteria}/{obs.totalFoundationCriteria}</strong></div>
  </div>
  <h4>Prévision de livraison</h4>
  <p role="status"><strong>Date technique non établie.</strong> Échantillons de tranches complètes comparables insuffisants. P50/P80 non calculés. Cible commerciale indicative : {p.commercialTarget}.</p>
  <p className="muted">{p.forecast.reason}</p>
  <div className="planning-kpis">
   <div><span>Supervision humaine / semaine</span><strong>{measured(p.capacity.humanReviewHoursPerWeek," h")}</strong></div>
   <div><span>Agents simultanés observés</span><strong>{measured(p.capacity.agentConcurrencyObserved,"")}</strong></div>
   <div><span>Exécution agents</span><strong>{measured(p.capacity.agentExecutionHours," h")}</strong></div>
   <div><span>Attente CI</span><strong>{measured(p.capacity.ciWaitHours," h")}</strong></div>
  </div>
  <p className="muted">{p.capacity.policy}</p>
  <h4>Cadence observée</h4>
  <p>Résultats de recherche de commits par date UTC : {dates.reduce((n,[,v])=>n+v,0)}. Ces décomptes ne mesurent ni des heures de travail, ni une vélocité de tranches qualifiées.</p>
  {dates.length?<ul className="stack empirical-bars" aria-label="Commits recensés par jour">{dates.map(([d,v])=><li key={d}><span>{d} — <strong>{v}</strong></span><span className="planning-track" aria-hidden="true"><span className="planning-bar" style={{width:(v/max*100)+"%"}}/></span></li>)}</ul>:<p>Aucune observation de commits.</p>}
  <details><summary>Intervalles observés ({obs.samples.length})</summary>
   <p>Les cycles PR et les intervalles commit → preuve peuvent se chevaucher. Ne pas les additionner ni les interpréter comme de l'effort.</p>
   <div className="planning-scroll" tabIndex={0} role="region" aria-label="Mesures historiques"><table><caption>Observations datées, pas des prévisions</caption>
   <thead><tr>{["Périmètre","Type de mesure","Début UTC","Fin UTC","Durée calendaire","Preuves"].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
   <tbody>{obs.samples.map((s,i)=><tr key={i}><th scope="row">{s.scope}</th><td>{s.kind==="pr_open_to_merge"?"Ouverture → fusion PR":"Commit visible → preuve"}</td><td>{utc(s.start)}</td><td>{utc(s.end)}</td><td>{fmt(s.elapsedMinutes)} min</td><td>{s.startRef&&<><Evidence value={s.startRef} repository={roadmap.repository}/>{" · "}</>}<Evidence value={s.endRef} repository={roadmap.repository}/></td></tr>)}</tbody></table></div>
  </details>
  <EmpiricalVisuals plan={p}/>
  <h4>Lots et dépendances</h4>
  <p>États et preuves déclarés dans le manifeste, sans validation indépendante. Les durées inconnues ne valent pas zéro. Les branches conditionnelles ne sont pas des engagements.</p>
  <div className="planning-actions"><label>Filtrer par état <select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Tous</option>{Object.entries(statuses).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Rechercher un lot <input value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
  <p role="status">{visible.length}/{p.packages.length} lots affichés</p>
  <ul className="stack empirical-lots">{visible.map(a=><li key={a.id}><details><summary><strong>{a.id} — {a.title}</strong> · {statuses[a.status]??a.status}</summary><p>{a.note}</p><p>Type : {kinds[a.kind]??a.kind} · Reste calendaire : {measured(a.remainingCalendarDays," j")}</p><p>Prédécesseurs : {a.predecessors.join(", ")||"Aucun"}</p><p>Roadmap : {a.roadmapTaskIds.join(", ")||"Gate transversal"}</p>{a.evidence.length?<ul>{a.evidence.map((e,i)=><li key={i}><Evidence value={e} repository={roadmap.repository}/></li>)}</ul>:<p>Aucune preuve liée.</p>}</details></li>)}</ul>
 </section>;
}
