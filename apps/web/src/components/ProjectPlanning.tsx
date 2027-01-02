import { BrandLogo } from "./BrandLogo";
import { useMemo, useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { calculatePlan } from "../planning/engine";
import "./project-planning.css";
import { CalendarGantt, PertNetwork } from "./PlanningVisuals";

const example = JSON.stringify({version:1,resources:{tech:12,produit:8},activities:[
  {id:"A",title:"Cadrage",resource:"produit",predecessors:[],optimistic:8,mostLikely:12,pessimistic:20},
  {id:"B",title:"Socle technique",resource:"tech",predecessors:[],optimistic:8,mostLikely:16,pessimistic:24},
  {id:"C",title:"Prototype",resource:"produit",predecessors:["A"],optimistic:8,mostLikely:16,pessimistic:24},
  {id:"D",title:"Intégration",resource:"tech",predecessors:["B","C"],optimistic:8,mostLikely:12,pessimistic:24}
]},null,2);
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);

export function ProjectPlanning({ roadmap }: { roadmap:RoadmapSnapshot }) {
  const {title:projectTitle,sourceCommit,planning,planningState,syncStatus,repository}=roadmap;
  const canonical=planningState==="available"&&planning?JSON.stringify(planning,null,2):"";
  const [draft,setDraft]=useState(canonical);
  const isCanonical=!!canonical&&draft===canonical;
  const taskTitles=new Map(roadmap.phases.flatMap(p=>p.tasks.map(t=>[t.id,t.title] as const)));
  const issues=new Map(roadmap.backlog.map(i=>[i.number,i]));

  const [view,setView]=useState<"network"|"gantt"|"details">("network");
  const analysis=useMemo(()=>{
    if(!draft.trim())return {result:null,error:null};
    if(draft.length>256000)return {result:null,error:"Plan trop volumineux (256 000 caractères maximum)."};
    try{return {result:calculatePlan(JSON.parse(draft)),error:null};}
    catch(e){return {result:null,error:e instanceof Error?e.message:"Plan invalide."};}
  },[draft]);
  const result=analysis.result;
  return <section className="card stack planning" aria-labelledby="planning-heading">
    <h3 id="planning-heading">Project Planning — {projectTitle}</h3>
    <p className="muted">{isCanonical?"Plan GitHub en lecture seule":"Simulation locale, non enregistrée"} · roadmap {sourceCommit.slice(0,8)}. Aucun statut GitHub n'est modifié.</p>
    {canonical&&planning?<div className="stack">
      <p><strong>{planning.status==="proposed"?"Proposition non ratifiée":"Approuvé selon le manifeste"}</strong> · {planning.scope} · estimations du {planning.asOf}{syncStatus==="stale"?" · Dernier état connu, non actualisé":""}</p>
      {!isCanonical&&<p role="status">Simulation modifiée : les valeurs ne correspondent plus au plan source.</p>}
      <p><a href={"https://github.com/"+repository+"/blob/"+sourceCommit+"/.appfactory/project-planning.json"} target="_blank" rel="noreferrer"><BrandLogo brand="github" size={16} />Plan de référence GitHub</a>{planning.targetDate?" · Cible indicative : "+planning.targetDate:""}</p>
      <details><summary>Hypothèses du plan</summary><ul>{planning.assumptions.map((a,i)=><li key={i}>{a}</li>)}</ul><p>Roadmap de cadrage : {planning.sourceRoadmapCommit.slice(0,8)}. Les rattachements ne prouvent pas la validation des tâches.</p></details>
      <button type="button" onClick={()=>setDraft(canonical)} disabled={isCanonical}>Revenir au plan GitHub</button>
    </div>:<p role="status">{planningState==="invalid"?"Plan GitHub invalide : aucune estimation synchronisée.":planningState==="missing"?"Aucun plan versionné dans ce dépôt.":"Synchronisation du plan indisponible ou ancienne version du broker."}</p>}
    <details open={!draft || undefined}>
      <summary>Plan de travail JSON</summary>
      <p>Collez un plan version 1 : ressources en heures nettes/semaine, activités, prédécesseurs, estimations optimiste / probable / pessimiste en heures. Un minimum de durée calendaire peut être défini par minimumWeeks.</p>
      <label>Plan JSON
        <textarea rows={10} value={draft} maxLength={256000} onChange={e=>setDraft(e.target.value)} />
      </label>
      <div className="planning-actions">
        <button type="button" onClick={()=>setDraft(example)}>Charger un exemple fictif</button>
        <button type="button" disabled={!draft} onClick={()=>setDraft("")}>Effacer la simulation</button>
        <label>Importer un fichier JSON <input type="file" accept=".json,application/json" onChange={async e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value="";
          if(!file)return;
          if(file.size>256000){setDraft("Fichier trop volumineux");return;}
          try{setDraft(await file.text());}catch{setDraft("Lecture du fichier impossible");}
        }}/></label>
      </div>
    </details>
    {!draft.trim()&&<p role="status">Aucun plan chargé. Importez des estimations approuvées pour calculer le chemin critique.</p>}
    {analysis.error&&<p role="alert">{analysis.error}</p>}
    {result&&<>
      <div className="planning-kpis">
        <div><span>Charge estimée</span><strong>{fmt(result.totalHours)} h</strong></div>
        <div><span>Minimum théorique CPM</span><strong>{fmt(result.theoreticalWeeks)} sem.</strong></div>
        <div><span>Planning réalisable (heuristique)</span><strong>{fmt(result.scheduledWeeks)} sem.</strong></div>
        <div><span>Surcoût de capacité</span><strong>{fmt(result.scheduledWeeks-result.theoreticalWeeks)} sem.</strong></div>
      </div>
      <p>Chaîne critique du planning calculé : <strong>{result.chain.join(" → ")}</strong></p>
      <p className="muted">L'ordonnancement respecte les précédences et une activité à la fois par ressource. Il ne garantit pas l'optimum. Cette vue individuelle ne tient pas compte des indisponibilités ni des arbitrages multiprojets : utilisez le scénario de portefeuille pour ces calculs.</p>
      <nav className="planning-actions" aria-label="Vues de planification">
        {([["network","PERT"],["gantt","Gantt"],["details","Marges et ressources"]] as const).map(([id,title])=>
          <button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>{title}</button>)}
      </nav>
      {view==="network"&&<>
        <p>Contour renforcé : activité critique. Traits renforcés : dépendance critique.</p>
        <PertNetwork rows={result.rows} criticalEdges={result.criticalEdges}/>
      </>}
      {view==="gantt"&&<CalendarGantt rows={result.scheduleOrder.map(id=>result.rows.find(r=>r.id===id)!)} weeks={result.scheduledWeeks} origin={planning?.asOf??roadmap.asOf} label="Planning Gantt" targetDate={planning?.targetDate??undefined}/>}
      {view==="details"&&<>
        <h4>Charge par ressource</h4>
        <ul>{Object.entries(result.resourceHours).map(([id,h])=><li key={id}>{id} : {fmt(h)} h</li>)}</ul>
        {isCanonical&&planning&&<details><summary>Correspondance avec la roadmap et les issues</summary><ul className="stack">{planning.activities.map(a=><li key={a.id}><strong>{a.id} — {a.title}</strong><ul>{a.roadmapTaskIds.map(id=><li key={id}>{id} — {taskTitles.get(id)??"Tâche inconnue"}</li>)}{a.issueNumbers?.map(n=><li key={n}><a href={issues.get(n)?.url} target="_blank" rel="noreferrer">#{n} — {issues.get(n)?.title}</a> · {issues.get(n)?.state==="closed"?"Fermée (non preuve de validation)":"Ouverte"}</li>)}</ul></li>)}</ul></details>}
        <div className="planning-scroll" tabIndex={0} role="region" aria-label="Tableau des marges">
          <table><caption>Dates relatives en semaines, origine S0. Les marges sont celles du CPM sans nivellement.</caption>
            <thead><tr>{["Activité","Prédécesseurs","Effort (h)","Début tôt","Fin tôt","Début tard","Fin tard","Marge totale","Marge libre","Critique"].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
            <tbody>{result.rows.map(r=><tr key={r.id}><th scope="row">{r.id} — {r.title}</th><td>{r.predecessors.join(", ")||"—"}</td><td>{fmt(r.effort)}</td><td>{fmt(r.es)}</td><td>{fmt(r.ef)}</td><td>{fmt(r.ls)}</td><td>{fmt(r.lf)}</td><td>{fmt(r.totalFloat)}</td><td>{fmt(r.freeFloat)}</td><td>{r.critical?"Oui":"Non"}</td></tr>)}</tbody>
          </table>
        </div>
      </>}
    </>}
  </section>;
}
