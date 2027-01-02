import { useId,useMemo,useRef,useState } from "react";
import type { Timing } from "../planning/engine";
import { calendarTicks,layoutNetwork,NODE_WIDTH,NODE_HEIGHT,parseOrigin,WEEK_MS,type CalendarScale } from "../planning/visualization";
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
const dateFmt=(t:number)=>new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeZone:"UTC"}).format(t);
type Edge={from:string;to:string};
function expand(node:HTMLElement|null){if(node?.requestFullscreen)void node.requestFullscreen().catch(()=>{});}
export function PertNetwork({rows,criticalEdges}:{rows:Timing[];criticalEdges:Edge[]}){
 const layout=useMemo(()=>layoutNetwork(rows),[rows]);
 const [zoom,setZoom]=useState(100),[selected,setSelected]=useState<string|null>(null);
 const ref=useRef<HTMLDivElement>(null),uid=useId().replace(/:/g,"");
 const selection=rows.find(r=>r.id===selected);
 const critical=new Set(criticalEdges.map(e=>e.from+":"+e.to));
 return <div className="planning-visual stack" ref={ref}>
  <div className="planning-actions"><label>Zoom PERT <select value={zoom} onChange={e=>setZoom(Number(e.target.value))}>{[50,75,100,125,150,200].map(z=><option key={z} value={z}>{z} %</option>)}</select></label><button type="button" onClick={()=>expand(ref.current)}>Plein écran PERT</button><label>Activité <select value={selected??""} onChange={e=>setSelected(e.target.value||null)}><option value="">Choisir une activité</option>{rows.map(r=><option value={r.id} key={r.id}>{r.id} — {r.title}</option>)}</select></label></div>
  {selection&&<p role="status"><strong>{selection.id} — {selection.title}</strong> · {fmt(selection.duration)} sem. · {selection.resource} · marge {fmt(selection.totalFloat)} sem.</p>}
  <div className="planning-scroll" tabIndex={0} role="region" aria-label="Réseau PERT défilant">
   <svg width={layout.width*zoom/100} height={layout.height*zoom/100} viewBox={"0 0 "+layout.width+" "+layout.height} role="img" aria-label="Réseau PERT. Les détails textuels figurent dans la vue Marges et ressources.">
    <defs>{["normal","critical"].map(k=><marker key={k} id={uid+k} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill={k==="critical"?"#c45b51":"#8391a5"}/></marker>)}</defs>
    {layout.edges.map(e=>{const c=critical.has(e.from+":"+e.to);return <path key={e.from+":"+e.to} data-edge={e.from+":"+e.to} className={c?"planning-critical":"planning-normal"} d={e.points.map((p,i)=>(i?"L":"M")+" "+p.x+" "+p.y).join(" ")} fill="none" stroke="currentColor" strokeWidth={c?2.8:1.25} markerEnd={"url(#"+uid+(c?"critical":"normal")+")"}/>;})}
    {rows.map(r=>{const p=layout.positions.get(r.id)!;return <g key={r.id} className={r.critical?"planning-critical":"planning-normal"} onClick={()=>setSelected(r.id)}>
     <title>{r.id} — {r.title} · {fmt(r.duration)} sem.</title><rect x={p.x} y={p.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx={8} className="planning-node" stroke="currentColor" strokeWidth={selected===r.id?4:r.critical?2.5:1}/>
     <text x={p.x+10} y={p.y+19} fontSize="12" fill="currentColor" fontWeight="bold">{r.id.slice(0,18)} · {fmt(r.duration)} sem.</text>
     <text x={p.x+10} y={p.y+37} fontSize="11" fill="currentColor">{r.title.slice(0,30)}{r.title.length>30?"…":""}</text><text x={p.x+10} y={p.y+53} fontSize="10" fill="currentColor">{r.resource.slice(0,30)}</text>
    </g>;})}
   </svg>
  </div>
 </div>;
}
export type GanttRow={id:string;title:string;resource:string;start:number;finish:number;duration:number;predecessors:string[];critical?:boolean};
export function CalendarGantt({rows,weeks,origin:initialOrigin,label,targetDate,lockOrigin=false}:{rows:GanttRow[];weeks:number;origin:string;label:string;targetDate?:string;lockOrigin?:boolean}){
 const [origin,setOrigin]=useState(initialOrigin),[scale,setScale]=useState<CalendarScale>("month");
 const ref=useRef<HTMLDivElement>(null),uid=useId().replace(/:/g,"");
 const start=parseOrigin(origin),target=targetDate?parseOrigin(targetDate):null;
 const total=Math.max(weeks,1,target!==null&&start!==null?(target-start)/WEEK_MS:0);
 const width=Math.min(24000,Math.max(720,total*({day:420,week:90,month:32,quarter:12}[scale])));
 const ticks=start===null?[]:calendarTicks(start,total,scale);
 const x=(week:number)=>week/total*width;
 const rowHeight=54,positions=new Map(rows.map((r,i)=>[r.id,{r,i}]));
 const today=start===null?null:(Date.now()-start)/WEEK_MS;
 const valid=start!==null&&ticks.length>0&&Number.isFinite(weeks)&&rows.length>0;
 return <div className="planning-visual stack" ref={ref} aria-label={label}>
  <div className="planning-actions">{lockOrigin?<span>Origine commune S0 : {origin}</span>:<label>Origine du calendrier (S0)<input type="date" value={origin} onChange={e=>setOrigin(e.target.value)}/></label>}
   <label>Échelle temporelle <select value={scale} onChange={e=>setScale(e.target.value as CalendarScale)}><option value="day">Jours</option><option value="week">Semaines</option><option value="month">Mois</option><option value="quarter">Trimestres</option></select></label>
   <button type="button" onClick={()=>expand(ref.current)}>Plein écran Gantt</button>
  </div>
  <p className="muted">Dates prévisionnelles à partir de S0, en semaines calendaires continues. {lockOrigin?"Origine fixée par le point de situation.":"Hypothèse modifiable, sans modification du solveur."} Pas de calcul journalier des jours ouvrés. Les graduations sont espacées automatiquement sur les plans très longs.</p>
  {valid&&start!==null?<><p>Fin estimée : <strong>{dateFmt(start+weeks*WEEK_MS)}</strong>{targetDate?" · Cible indicative : "+targetDate:""}</p>
   <div className="planning-scroll calendar-scroll" tabIndex={0} role="region" aria-label="Calendrier Gantt défilant">
    <div className="calendar-grid" style={{gridTemplateColumns:"280px "+width+"px",width:280+width}}>
     <div className="calendar-label calendar-header">Activité / ressource</div>
     <div className="calendar-header calendar-axis" style={{width}}>{ticks.map(t=><span key={t.at} style={{left:x((t.at-start)/WEEK_MS)}}>{t.label}</span>)}</div>
     {rows.map((r,i)=><div key={r.id} className="calendar-label calendar-task" style={{height:rowHeight,gridColumn:1,gridRow:i+2}} title={r.title}><strong>{r.title}</strong><small>{r.resource} · {dateFmt(start+r.start*WEEK_MS)} → {dateFmt(start+r.finish*WEEK_MS)}</small></div>)}
     <svg className="calendar-chart" style={{gridColumn:2,gridRow:"2 / span "+rows.length}} width={width} height={rows.length*rowHeight} role="img" aria-label="Barres d'activités, dépendances et jalons prévisionnels">
      <defs><marker id={uid+"arrow"} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 L5 3 L0 6" fill="#8190a5"/></marker></defs>
      {rows.map((r,i)=><rect key={r.id} x="0" y={i*rowHeight} width={width} height={rowHeight} fill="currentColor" opacity={i%2===0?.045:.015}/>)}
      {ticks.map(t=><line key={t.at} x1={x((t.at-start)/WEEK_MS)} x2={x((t.at-start)/WEEK_MS)} y1="0" y2={rows.length*rowHeight} stroke="currentColor" opacity=".14"/>)}
      {today!==null&&today>=0&&today<=total&&<line x1={x(today)} x2={x(today)} y1="0" y2={rows.length*rowHeight} stroke="#25a674" strokeWidth="2"><title>Aujourd'hui</title></line>}
      {target!==null&&target>=start&&<line x1={x((target-start)/WEEK_MS)} x2={x((target-start)/WEEK_MS)} y1="0" y2={rows.length*rowHeight} stroke="#d99b37" strokeWidth="2" strokeDasharray="5 4"><title>Échéance indicative</title></line>}
      {rows.flatMap((r,i)=>r.predecessors.map(p=>{const a=positions.get(p);if(!a)return null;const from=x(a.r.finish),to=x(r.start),y=a.i*rowHeight+27,ty=i*rowHeight+27;const bend=Math.max(from+5,Math.min(to-5,(from+to)/2));return <path key={p+":"+r.id} d={"M "+from+" "+y+" H "+bend+" V "+ty+" H "+to} stroke="#8190a5" strokeWidth="1" fill="none" markerEnd={"url(#"+uid+"arrow)"} opacity=".85"/>;}))}
      {rows.map((r,i)=>{const y=i*rowHeight+18,xx=x(r.start),color=r.critical?"#c45b51":"#4286c5";return <g key={r.id}><title>{r.title} · {dateFmt(start+r.start*WEEK_MS)} – {dateFmt(start+r.finish*WEEK_MS)}</title>{r.duration===0?<path d={"M "+xx+" "+(y-1)+" l 8 9 l -8 9 l -8 -9 Z"} fill={color}/>:<rect x={xx} y={y} width={Math.max(1,x(r.duration))} height="18" rx="4" fill={color}/>}</g>;})}
     </svg>
    </div>
   </div>
   <p className="muted">Rouge : critique CPM (si calculé) · bleu : activité · losange : jalon de durée nulle · vert : aujourd'hui · orange : échéance indicative.</p>
  </>:<p role="alert">Choisissez une origine de calendrier valide.</p>}
 </div>;
}
