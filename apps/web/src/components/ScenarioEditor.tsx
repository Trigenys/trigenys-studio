import { useState } from "react";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { parseScenario,type Scenario } from "../planning/portfolio";
type Source=RoadmapSnapshot & {planning:NonNullable<RoadmapSnapshot["planning"]>};
export function ScenarioEditor({sources,draft,onChange}:{sources:Source[];draft:string;onChange:(s:string)=>void}){
 const [message,setMessage]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 let scenario:Scenario;
 try{scenario=parseScenario(JSON.parse(draft));}catch{return <p role="status">Le scénario JSON est invalide. Corrigez-le dans les paramètres avancés ou réinitialisez les allocations.</p>;}
 const pools=Object.keys(scenario.pools),projects=new Map(scenario.projects.map(p=>[p.projectId,p]));
 const commit=(next:Scenario)=>{try{parseScenario(next);onChange(JSON.stringify(next,null,2));setMessage("");return true;}catch(e){setMessage(e instanceof Error?e.message:"Configuration invalide.");return false;}};
 const editPool=(id:string,p:Scenario["pools"][string])=>commit({...scenario,pools:{...scenario.pools,[id]:p}});
 const editProject=(id:string,patch:Partial<Scenario["projects"][number]>)=>commit({...scenario,projects:scenario.projects.map(p=>p.projectId===id?{...p,...patch}:p)});
 const freeId=()=>{let i=1;while(Object.hasOwn(scenario.pools,"ressource-"+i))i++;return "ressource-"+i;};
 const used=(id:string)=>scenario.projects.some(p=>Object.values(p.mapping).includes(id));
 const activities=sources.filter(s=>projects.has(s.id)).flatMap(s=>s.planning.activities.map(a=>({id:s.id+":"+a.id,label:s.title+" — "+a.id+" "+a.title})));
 return <div className="stack scenario-editor">
  <p>Une ressource représente une personne ou une capacité de travail exclusive. Sélectionnez la même ressource pour les profils de plusieurs projets via la liste d'affectation pour éviter de compter deux fois la même disponibilité.</p>
  <h3>Ressources et disponibilités</h3>
  {pools.map(id=>{const p=scenario.pools[id];return <fieldset key={id} className="scenario-fieldset"><legend>{id}</legend>
   <div className="planning-actions"><label>Nom de la ressource<input key={id} defaultValue={id} maxLength={64} onBlur={e=>{
    const name=e.target.value.trim().replace(/\s+/g,"-");if(name===id)return;
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)||Object.hasOwn(scenario.pools,name)){setMessage("Nom unique : lettres, chiffres, tirets ou underscore.");e.target.value=id;return;}
    const entries=Object.entries(scenario.pools).map(([k,v])=>[k===id?name:k,v]);
    commit({...scenario,pools:Object.fromEntries(entries),projects:scenario.projects.map(p=>({...p,mapping:Object.fromEntries(Object.entries(p.mapping).map(([k,v])=>[k,v===id?name:v]))}))});
   }}/></label><label>Capacité nette (h/semaine)<input type="number" min=".25" max="168" step=".25" key={id+":"+p.hours} defaultValue={p.hours} onBlur={e=>{if(!editPool(id,{...p,hours:Number(e.target.value)}))e.target.value=String(p.hours);}}/></label>
   <button type="button" disabled={used(id)||pools.length===1} onClick={()=>commit({...scenario,pools:Object.fromEntries(Object.entries(scenario.pools).filter(([k])=>k!==id))})}>Supprimer {id}</button></div>
   <details><summary>Indisponibilités ({p.unavailable?.length??0})</summary><p className="muted">Intervalles en semaines depuis S0, sans interruption d'activité.</p>
   {(p.unavailable??[]).map((w,i)=><div key={i} className="planning-actions"><label>Début indisponibilité<input type="number" step=".25" min="0" max="520" defaultValue={w.start} key={"start"+w.start} onBlur={e=>{if(!editPool(id,{...p,unavailable:p.unavailable?.map((v,j)=>j===i?{...v,start:Number(e.target.value)}:v)}))e.target.value=String(w.start);}}/></label><label>Fin indisponibilité<input type="number" step=".25" min="0" max="520" defaultValue={w.end} key={"end"+w.end} onBlur={e=>{if(!editPool(id,{...p,unavailable:p.unavailable?.map((v,j)=>j===i?{...v,end:Number(e.target.value)}:v)}))e.target.value=String(w.end);}}/></label><button type="button" onClick={()=>editPool(id,{...p,unavailable:p.unavailable?.filter((_,j)=>j!==i)})}>Retirer la période {i+1}</button></div>)}
   <button type="button" disabled={(p.unavailable?.length??0)>=40||Math.max(0,...(p.unavailable??[]).map(w=>w.end))>=519} onClick={()=>{const start=Math.max(0,...(p.unavailable??[]).map(w=>w.end));editPool(id,{...p,unavailable:[...(p.unavailable??[]),{start,end:start+1}]});}}>Ajouter une indisponibilité</button></details>
  </fieldset>;})}
  <button type="button" disabled={pools.length>=40} onClick={()=>commit({...scenario,pools:{...scenario.pools,[freeId()]:{hours:10}}})}>Ajouter une ressource</button>
  <h3>Affectations par projet</h3>
  {sources.map(s=>{const p=projects.get(s.id);return <fieldset className="scenario-fieldset" key={s.id}><legend>{s.title}</legend><label className="scenario-toggle"><input type="checkbox" checked={!!p} disabled={!!p&&scenario.projects.length===1} onChange={e=>{
   if(!e.target.checked){commit({...scenario,projects:scenario.projects.filter(a=>a.projectId!==s.id),dependencies:scenario.dependencies?.filter(d=>!d.from.startsWith(s.id+":")&&!d.to.startsWith(s.id+":"))});return;}
   const added={...scenario.pools};let i=1;const mapping=Object.fromEntries(Object.entries(s.planning.resources).map(([profile,hours])=>{while(Object.hasOwn(added,"ressource-"+i))i++;const id="ressource-"+i++;added[id]={hours};return [profile,id];}));
   commit({...scenario,pools:added,projects:[...scenario.projects,{projectId:s.id,mapping}]});
  }}/> Inclure {s.title}</label>{p&&<>
   <label>Activités simultanées max. (WIP)<select aria-label={"Activités simultanées max. (WIP) — "+s.title} value={p.wip??100} onChange={e=>editProject(s.id,{wip:Number(e.target.value)})}><option value={100}>Sans limite spécifique</option>{Array.from({length:99},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>
   {Object.keys(s.planning.resources).map(profile=><label key={profile}>Affectation {s.title} / {profile}<select aria-label={"Affectation "+s.title+" / "+profile} value={p.mapping[profile]} onChange={e=>editProject(s.id,{mapping:{...p.mapping,[profile]:e.target.value}})}>{pools.map(id=><option key={id} value={id}>{id}</option>)}</select></label>)}
  </>}</fieldset>;})}
  <h3>Dépendances entre projets</h3>
  {(scenario.dependencies??[]).map((d,i)=><div className="planning-actions" key={i}><span>{activities.find(a=>a.id===d.from)?.label??d.from} → {activities.find(a=>a.id===d.to)?.label??d.to}</span><button type="button" onClick={()=>commit({...scenario,dependencies:scenario.dependencies?.filter((_,j)=>j!==i)})}>Retirer le lien {i+1}</button></div>)}
  <div className="planning-actions"><label>Activité préalable<select aria-label="Activité préalable" value={from} onChange={e=>{setFrom(e.target.value);setTo("");}}><option value="">Choisir</option>{activities.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label><label>Activité suivante<select aria-label="Activité suivante" value={to} onChange={e=>setTo(e.target.value)}><option value="">Choisir</option>{activities.filter(a=>!from||a.id.split(":")[0]!==from.split(":")[0]).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
   <button type="button" disabled={!activities.some(a=>a.id===from)||!activities.some(a=>a.id===to)||from.split(":")[0]===to.split(":")[0]||(scenario.dependencies??[]).some(d=>d.from===from&&d.to===to)} onClick={()=>{commit({...scenario,dependencies:[...(scenario.dependencies??[]),{from,to}]});setFrom("");setTo("");}}>Ajouter la dépendance</button></div>
  {message&&<p role="alert">{message}</p>}
 </div>;
}
