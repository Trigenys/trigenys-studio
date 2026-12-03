import { useId, useMemo, useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { layoutNetwork, NODE_WIDTH, NODE_HEIGHT } from "../planning/visualization";

type Plan=NonNullable<RoadmapSnapshot["empiricalPlanning"]>;
type Lot=Plan["packages"][number];
type Sample=Plan["observations"]["samples"][number];
type RankedLot=Lot&{rank:number};

export function rankEmpiricalLots(lots:Lot[]):RankedLot[]|null{
 const ids=new Set(lots.map(l=>l.id));
 if(ids.size!==lots.length||lots.some(l=>l.predecessors.some(p=>!ids.has(p))))return null;
 const ranks=new Map<string,number>();
 const remaining=new Map(lots.map(l=>[l.id,l]));
 while(remaining.size){
  let progress=false;
  for(const [id,l] of remaining){
   if(!l.predecessors.every(p=>ranks.has(p)))continue;
   ranks.set(id,l.predecessors.length?1+Math.max(...l.predecessors.map(p=>ranks.get(p)!)):0);
   remaining.delete(id);progress=true;
  }
  if(!progress)return null;
 }
 return lots.map(l=>({...l,rank:ranks.get(l.id)!}));
}

export function observedIntervals(samples:Sample[]){
 const rows=samples.map((s,i)=>({sample:s,index:i,start:Date.parse(s.start),end:Date.parse(s.end)}))
  .filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>=s.start)
  .sort((a,b)=>a.start-b.start||a.end-b.end||a.index-b.index);
 if(!rows.length)return null;
 const start=rows[0]!.start,end=Math.max(...rows.map(r=>r.end)),span=Math.max(1,end-start);
 return {start,end,rows:rows.map(r=>({...r,left:(r.start-start)/span*100,width:(r.end-r.start)/span*100}))};
}
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
const utc=(s:string)=>s.replace("T"," ").replace(/Z$/," UTC");
const statuses:Record<string,string>={blocked_external:"Bloqué externe",blocked_gate:"Gate bloquant",partial:"Partiel",qualified_limited:"Qualification limitée",planned:"Planifié",planned_conditional:"Conditionnel"};
export function EmpiricalVisuals({plan}:{plan:Plan}){
 const uid=useId().replace(/:/g,"");
 const [view,setView]=useState<"network"|"observed">("network");
 const [selected,setSelected]=useState("");
 const [zoom,setZoom]=useState(100);
 const ranked=useMemo(()=>rankEmpiricalLots(plan.packages),[plan.packages]);
 const layout=useMemo(()=>ranked&&ranked.reduce((n,l)=>n+l.predecessors.length,0)<=1000?layoutNetwork(ranked):null,[ranked]);
 const timeline=useMemo(()=>observedIntervals(plan.observations.samples),[plan.observations.samples]);
 const lot=plan.packages.find(l=>l.id===selected);
 return <section className="stack planning-visual" aria-label="Visualisations empiriques">
  <h4>Réseau et chronologie empiriques</h4>
  <nav className="planning-actions" aria-label="Vues empiriques">
   <button type="button" aria-pressed={view==="network"} onClick={()=>setView("network")}>Réseau de dépendances</button>
   <button type="button" aria-pressed={view==="observed"} onClick={()=>setView("observed")}>Gantt des observations</button>
  </nav>
  {view==="network"?<>
   <p>Réseau topologique : les colonnes indiquent les niveaux de dépendance, pas des dates. Le chemin critique temporel reste non calculable sans durées résiduelles fiables.</p>
   {ranked&&layout?<><div className="planning-actions"><label>Zoom du réseau empirique <select value={zoom} onChange={e=>setZoom(Number(e.target.value))}>{[50,75,100,125,150,200].map(z=><option key={z} value={z}>{z} %</option>)}</select></label>
   <label>Lot du réseau <select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choisir un lot</option>{ranked.map(l=><option key={l.id} value={l.id}>{l.id} — {l.title}</option>)}</select></label></div>
   {lot&&<p role="status"><strong>{lot.id} — {lot.title}</strong> · {statuses[lot.status]??lot.status} · Prédécesseurs : {lot.predecessors.join(", ")||"Aucun"} · Durée restante : {lot.remainingCalendarDays===null?"Non mesurée":fmt(lot.remainingCalendarDays)+" j"}</p>}
   <div className="planning-scroll" tabIndex={0} role="region" aria-label="Réseau empirique défilant">
    <svg width={layout.width*zoom/100} height={layout.height*zoom/100} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Réseau de dépendances empirique sans échelle temporelle">
     <defs><marker id={uid+"arrow"} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="currentColor"/></marker></defs>
     {layout.edges.map(e=><path key={e.from+":"+e.to} d={e.points.map((p,i)=>(i?"L":"M")+" "+p.x+" "+p.y).join(" ")} fill="none" stroke="currentColor" opacity=".6" markerEnd={`url(#${uid}arrow)`}/>)}
     {ranked.map(l=>{const p=layout.positions.get(l.id)!;return <g key={l.id} onClick={()=>setSelected(l.id)}>
      <title>{l.id} — {l.title} · {statuses[l.status]??l.status}</title>
      <rect x={p.x} y={p.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx={8} className="planning-node" stroke="currentColor" strokeWidth={selected===l.id?3:1} strokeDasharray={l.status==="planned_conditional"?"5 3":undefined}/>
      <text x={p.x+10} y={p.y+18} fontSize="12" fontWeight="bold" fill="currentColor">{l.id.slice(0,25)}</text>
      <text x={p.x+10} y={p.y+35} fontSize="11" fill="currentColor">{l.title.slice(0,30)}{l.title.length>30?"…":""}</text>
      <text x={p.x+10} y={p.y+51} fontSize="10" fill="currentColor">{statuses[l.status]??l.status}</text>
     </g>;})}
    </svg>
   </div></>:<p role="status">Réseau indisponible ou trop dense ; les dépendances restent consultables dans la liste des lots.</p>}
  </>:<>
   <p>Intervalles historiques sur une échelle calendaire UTC commune. Les chevauchements ne prouvent pas une exécution parallèle des agents. Aucune barre future ni date de fin prévisionnelle n’est inventée.</p>
   {timeline?<><p>Fenêtre observée : {utc(new Date(timeline.start).toISOString())} → {utc(new Date(timeline.end).toISOString())}</p>
    <ul className="stack empirical-timeline" aria-label="Gantt historique des observations">{timeline.rows.map(r=><li key={r.index}>
     <strong>{r.sample.scope}</strong><small>{r.sample.kind==="pr_open_to_merge"?"Cycle PR":"Commit → preuve"} · {utc(r.sample.start)} → {utc(r.sample.end)} · {fmt(r.sample.elapsedMinutes)} min</small>
     <div className="planning-track empirical-time-track" aria-hidden="true"><span className="planning-bar" style={{position:"absolute",left:r.left+"%",width:r.width+"%",minWidth:r.width===0?0:1}}/>{r.width===0&&<span className="empirical-time-point" style={{left:r.left+"%"}}/>}</div>
    </li>)}</ul></>:<p>Aucun intervalle historique disponible.</p>}
   <p role="status">Gantt prévisionnel indisponible — calibration des durées et capacités requise.</p>
  </>}
 </section>;
}
