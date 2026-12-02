import { useMemo, useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { calculatePlan } from "../planning/engine";
import "./project-planning.css";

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
  const layout=useMemo(()=>{
    if(!result)return null;
    const ranks=new Map<number,number>();
    const positions=new Map<string,{x:number;y:number}>();
    for(const r of result.rows){
      const row=ranks.get(r.rank)??0;
      ranks.set(r.rank,row+1);positions.set(r.id,{x:20+r.rank*190,y:20+row*76});
    }
    return {positions,width:Math.max(480,40+ranks.size*190),height:Math.max(120,40+Math.max(...ranks.values())*76)};
  },[result]);
  return <section className="card stack planning" aria-labelledby="planning-heading">
    <h3 id="planning-heading">Project Planning — {projectTitle}</h3>
    <p className="muted">{isCanonical?"Plan GitHub en lecture seule":"Simulation locale, non enregistrée"} · roadmap {sourceCommit.slice(0,8)}. Aucun statut GitHub n'est modifié.</p>
    {canonical&&planning?<div className="stack">
      <p><strong>{planning.status==="proposed"?"Proposition non ratifiée":"Approuvé selon le manifeste"}</strong> · {planning.scope} · estimations du {planning.asOf}{syncStatus==="stale"?" · Dernier état connu, non actualisé":""}</p>
      {!isCanonical&&<p role="status">Simulation modifiée : les valeurs ne correspondent plus au plan source.</p>}
      <p><a href={"https://github.com/"+repository+"/blob/"+sourceCommit+"/.appfactory/project-planning.json"} target="_blank" rel="noreferrer">Plan de référence GitHub</a>{planning.targetDate?" · Cible indicative : "+planning.targetDate:""}</p>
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
    {result&&layout&&<>
      <div className="planning-kpis">
        <div><span>Charge estimée</span><strong>{fmt(result.totalHours)} h</strong></div>
        <div><span>Minimum théorique CPM</span><strong>{fmt(result.theoreticalWeeks)} sem.</strong></div>
        <div><span>Planning réalisable (heuristique)</span><strong>{fmt(result.scheduledWeeks)} sem.</strong></div>
        <div><span>Surcoût de capacité</span><strong>{fmt(result.scheduledWeeks-result.theoreticalWeeks)} sem.</strong></div>
      </div>
      <p>Chaîne critique du planning calculé : <strong>{result.chain.join(" → ")}</strong></p>
      <p className="muted">L'ordonnancement respecte les précédences et une activité à la fois par ressource. Il ne garantit pas l'optimum. Pas de calendrier de congés, de disponibilité inter-projets ou de simulation probabiliste dans cette version.</p>
      <nav className="planning-actions" aria-label="Vues de planification">
        {([["network","PERT"],["gantt","Gantt"],["details","Marges et ressources"]] as const).map(([id,title])=>
          <button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>{title}</button>)}
      </nav>
      {view==="network"&&<>
        <p>Contour renforcé : activité critique. Traits renforcés : dépendance critique.</p>
        <div className="planning-scroll" tabIndex={0} role="region" aria-label="Réseau PERT défilant">
          <svg width={layout.width} height={layout.height} role="img" aria-label="Réseau PERT. Les détails textuels figurent dans la vue Marges et ressources.">
            {result.rows.flatMap(r=>r.predecessors.map(p=>{
              const a=layout.positions.get(p)!, b=layout.positions.get(r.id)!;
              const critical=result.criticalEdges.some(e=>e.from===p&&e.to===r.id);
              const x=a.x+156,y=a.y+24,tx=b.x,ty=b.y+24;
              return <g key={p+":"+r.id} className={critical?"planning-critical":"planning-normal"}>
                <path d={`M ${x} ${y} C ${x+18} ${y}, ${tx-18} ${ty}, ${tx-5} ${ty}`} fill="none" stroke="currentColor" strokeWidth={critical?3:1.3}/>
                <path d={`M ${tx-10} ${ty-4} L ${tx-3} ${ty} L ${tx-10} ${ty+4}`} fill="none" stroke="currentColor"/>
              </g>;
            }))}
            {result.rows.map(r=>{const p=layout.positions.get(r.id)!;return <g key={r.id} className={r.critical?"planning-critical":"planning-normal"}>
              <title>{r.id} — {r.title} · {fmt(r.duration)} sem. · marge {fmt(r.totalFloat)} sem.</title>
              <rect x={p.x} y={p.y} width={156} height={48} rx={6} className="planning-node" stroke="currentColor" strokeWidth={r.critical?3:1}/>
              <text x={p.x+8} y={p.y+18} fontSize={12} fill="currentColor">{r.id.slice(0,15)} · {fmt(r.duration)} sem.</text>
              <text x={p.x+8} y={p.y+36} fontSize={11} fill="currentColor">{r.title.length>23?r.title.slice(0,22)+"…":r.title}</text>
            </g>;})}
          </svg>
        </div>
      </>}
      {view==="gantt"&&<div className="stack" aria-label="Planning Gantt">
        {result.scheduleOrder.map(id=>{
          const r=result.rows.find(x=>x.id===id)!;
          const scale=result.scheduledWeeks||1;
          return <div key={id} className="planning-gantt">
            <span>{r.id} — {r.title} · {r.resource}</span>
            <div className="planning-track"><span className={r.critical?"planning-bar critical":"planning-bar"} style={{marginLeft:100*r.start/scale+"%",width:100*r.duration/scale+"%"}}/></div>
            <small>S{fmt(r.start)} → S{fmt(r.finish)}</small>
          </div>;
        })}
      </div>}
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
