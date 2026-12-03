import { useState } from "react";
import { reforecastPortfolio,type Observation } from "../planning/reforecast";
import { type PortfolioInput,type Placement } from "../planning/portfolio";
import { parseOrigin,WEEK_MS } from "../planning/visualization";
import { CalendarGantt } from "./PlanningVisuals";

type State="remaining"|"done";
type Draft={state:State;actual:string;remaining:string;minimum:string;evidence:string};
type Result=ReturnType<typeof reforecastPortfolio>;
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
const empty=():Draft=>({state:"remaining",actual:"",remaining:"",minimum:"",evidence:""});
const fields=(o:Observation|undefined):Draft=>!o?empty():o.state==="done"
 ?{...empty(),state:"done",actual:String(o.actualHours),evidence:o.evidence}
 :{...empty(),actual:String(o.actualHours),remaining:String(o.remainingHours),minimum:o.minimumWeeksRemaining===undefined?"":String(o.minimumWeeksRemaining)};
function numeric(value:string,label:string,max=100000){
 const n=Number(value);if(!value.trim()||!Number.isFinite(n)||n<0||n>max)throw Error(label+" : valeur attendue entre 0 et "+max+".");return n;
}
const dateAt=(origin:number,weeks:number)=>{const time=origin+weeks*WEEK_MS;return Number.isFinite(new Date(time).getTime())?new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeZone:"UTC"}).format(time):"Hors plage calendaire";};
export function ExecutionReview({inputs,scenario,jobs,initialOrigin,initialDeadline,projectTitles}:{inputs:PortfolioInput[];scenario:string;jobs:Placement[];initialOrigin:string;initialDeadline:string;projectTitles:Record<string,string>}){
 const [origin,setOrigin]=useState(initialOrigin),[cutoff,setCutoff]=useState(""),[deadline,setDeadline]=useState(initialDeadline);
 const [observations,setObservations]=useState<Observation[]>([]);
 const [selected,setSelected]=useState(""),[draft,setDraft]=useState<Draft>(empty);
 const [dirty,setDirty]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState("");
 const job=jobs.find(j=>j.id===selected);
 const label=(j:Placement)=>(projectTitles[j.projectId]??j.projectId)+" · "+j.activityId+" — "+j.title;
 const edit=(patch:Partial<Draft>)=>{setDraft(d=>({...d,...patch}));setDirty(true);setResult(null);setError("");};
 const invalidate=()=>{setResult(null);setError("");};
 function select(id:string){setSelected(id);setDraft(fields(observations.find(o=>o.id===id)));setDirty(false);setError("");}
 function save(){
  if(!job)return;
  try{
   const actualHours=numeric(draft.actual,"Heures consommées");
   let entry:Observation;
   if(draft.state==="done"){
    const evidence=draft.evidence.trim();if(!evidence||evidence.length>500)throw Error("Référence de preuve obligatoire (500 caractères maximum).");
    entry={id:job.id,state:"done",actualHours,evidence};
   }else{
    const remainingHours=numeric(draft.remaining,"Heures restantes");
    const minimumWeeksRemaining=draft.minimum.trim()?numeric(draft.minimum,"Durée minimale restante",520):undefined;
    entry={id:job.id,state:"remaining",actualHours,remainingHours,...(minimumWeeksRemaining===undefined?{}:{minimumWeeksRemaining})};
   }
   setObservations(old=>[...old.filter(o=>o.id!==entry.id),entry]);setDirty(false);invalidate();
  }catch(e){setError(e instanceof Error?e.message:"Observation invalide.");}
 }
 function calculate(){
  invalidate();
  try{
   if(dirty)throw Error("Enregistrez ou annulez la saisie en cours avant le calcul.");
   const a=parseOrigin(origin),b=parseOrigin(cutoff),c=parseOrigin(deadline);
   if(a===null||b===null||c===null)throw Error("Renseignez les trois dates du point de situation.");
   setResult(reforecastPortfolio(inputs,JSON.parse(scenario),{asOfWeeks:(b-a)/WEEK_MS,deadlineWeeks:(c-a)/WEEK_MS,observations}));
  }catch(e){setError(e instanceof Error?e.message:"Recalcul impossible.");}
 }
 const start=parseOrigin(origin);
 return <section className="card stack planning" aria-labelledby="execution-review-heading">
  <h3 id="execution-review-heading">Pilotage opérationnel — Réactualisation du planning</h3>
  <p className="muted">Simulation locale : aucune observation n'est enregistrée sur le serveur ni déduite des issues GitHub. Une preuve renseignée reste déclarative. Les données non renseignées sont inconnues, pas terminées. Changer de scénario ou de commit réinitialise cette simulation.</p>
  <div className="planning-actions">
   <label>Origine commune du suivi (S0)<input aria-label="Origine commune du suivi (S0)" type="date" value={origin} onChange={e=>{setOrigin(e.target.value);invalidate();}}/></label>
   <label>Date du point de situation<input aria-label="Date du point de situation" type="date" value={cutoff} onChange={e=>{setCutoff(e.target.value);invalidate();}}/></label>
   <label>Échéance de livraison<input aria-label="Échéance de livraison" type="date" value={deadline} onChange={e=>{setDeadline(e.target.value);invalidate();}}/></label>
  </div>
  <p>Observations saisies : <strong>{observations.length} / {jobs.length}</strong> · Terminées déclarées : {observations.filter(o=>o.state==="done").length} · Sans observation : {jobs.length-observations.length}</p>
  <fieldset className="scenario-fieldset"><legend>Observation d'une activité</legend>
   <label>Activité à observer<select aria-label="Activité à observer" value={selected} disabled={dirty} onChange={e=>select(e.target.value)}><option value="">Choisir une activité</option>{jobs.map(j=><option key={j.id} value={j.id}>{label(j)}{observations.some(o=>o.id===j.id)?" · renseignée":""}</option>)}</select></label>
   {job&&<>
    <p>Charge initiale : {fmt(job.effort)} h · Ressource : {job.pool}</p>
    <p>Prédécesseurs : {job.predecessors.join(", ")||"aucun"}</p>
    <label>État observé<select aria-label="État observé" value={draft.state} onChange={e=>edit({state:e.target.value as State})}><option value="remaining">Travail restant</option><option value="done">Terminée — preuve déclarée</option></select></label>
    <label>Heures consommées<input aria-label="Heures consommées" type="number" min="0" max="100000" step="any" value={draft.actual} onChange={e=>edit({actual:e.target.value})}/></label>
    {draft.state==="remaining"?<>
     <label>Heures restantes réestimées<input aria-label="Heures restantes réestimées" type="number" min="0" max="100000" step="any" value={draft.remaining} onChange={e=>edit({remaining:e.target.value})}/></label>
     <label>Durée minimale restante (semaines, facultatif)<input aria-label="Durée minimale restante" type="number" min="0" max="520" step="any" value={draft.minimum} onChange={e=>edit({minimum:e.target.value})}/></label>
     <small>Vide : conserve le minimum calendaire initial de l'activité, le cas échéant.</small>
    </>:<label>Référence de preuve (recette, rapport ou commit)<textarea aria-label="Référence de preuve" maxLength={500} rows={3} value={draft.evidence} onChange={e=>edit({evidence:e.target.value})}/></label>}
    <div className="planning-actions"><button type="button" onClick={save}>Valider l'observation locale</button><button type="button" disabled={!dirty} onClick={()=>select(selected)}>Annuler la saisie</button><button type="button" disabled={!observations.some(o=>o.id===selected)} onClick={()=>{setObservations(old=>old.filter(o=>o.id!==selected));setDraft(empty());setDirty(false);invalidate();}}>Retirer l'observation</button></div>
    {dirty&&<p role="status">Saisie non validée. Validez ou annulez avant de choisir une autre activité.</p>}
   </>}
  </fieldset>
  {observations.length>0&&<details><summary>Observations déclarées ({observations.length})</summary><ul className="stack">{observations.map(o=><li key={o.id}><strong>{o.id}</strong> · {fmt(o.actualHours)} h consommées · {o.state==="done"?"Terminée — preuve déclarée : "+o.evidence:fmt(o.remainingHours)+" h restantes"}</li>)}</ul></details>}
  <div className="planning-actions"><button type="button" disabled={dirty} onClick={calculate}>Actualiser la prévision</button><button type="button" onClick={()=>{setObservations([]);setSelected("");setDraft(empty());setDirty(false);invalidate();}}>Réinitialiser les observations</button></div>
  {error&&<p role="alert">{error}</p>}
  {result&&start!==null&&<div className="stack" aria-label="Résultat du suivi opérationnel">
   <p role="status">{result.doneCount===result.totalCount?"Toutes les activités sont déclarées terminées. Date de fin historique inconnue.":result.deadlineAtRisk?"Échéance à risque selon cette simulation.":"Échéance compatible avec cette simulation."} {result.unknownCount>0?"Couverture incomplète : "+result.unknownCount+" activités non observées.":""}</p>
   <div className="planning-kpis">
    <div><span>Fin nominale</span><strong>{dateAt(start,result.nominalWeek)}</strong></div>
    <div><span>{result.doneCount===result.totalCount?"Date du constat":"Fin prévisionnelle actualisée"}</span><strong>{dateAt(start,result.forecastWeek)}</strong></div>
    <div><span>Heures déclarées consommées</span><strong>{fmt(result.actualHours)} h</strong></div>
    <div><span>Charge restante estimée</span><strong>{fmt(result.remainingHours)} h</strong></div>
    {result.doneCount!==result.totalCount&&<><div><span>Écart au scénario nominal</span><strong>{fmt(result.slipWeeks)} sem.</strong></div><div><span>Marge avant échéance</span><strong>{fmt(result.deadlineSlack)} sem.</strong></div></>}
   </div>
   <p>{fmt(result.unknownHours)} h de charge nominale restent non observées. Les heures consommées déclarées ne constituent pas une mesure exhaustive.</p>
   <h4>Prévision par projet</h4>
   <ul>{result.projectForecasts.map(p=><li key={p.id}>{projectTitles[p.id]??p.id} — {p.forecastWeek===null?"Toutes les activités déclarées terminées, date inconnue":dateAt(start,p.forecastWeek)}</li>)}</ul>
   {result.remainingPlacements.length>0&&<CalendarGantt key={origin+":"+deadline} rows={result.remainingPlacements.map(j=>({...j,title:label(j),resource:j.pool}))} weeks={result.forecastWeek} origin={origin} targetDate={deadline} label="Gantt du reste à faire" lockOrigin/>}
   <details><summary>Hypothèses et limites du recalcul</summary><ul>{result.assumptions.map(a=><li key={a}>{a}</li>)}</ul></details>
  </div>}
 </section>;
}
