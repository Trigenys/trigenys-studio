import { useEffect, useRef, useState } from "react";
import type { PortfolioInput } from "../planning/portfolio";
import type { RiskOptions, simulateRisk } from "../planning/risk";
type Result=ReturnType<typeof simulateRisk>;
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n);
export function RiskForecast({inputs,scenario}:{inputs:PortfolioInput[];scenario:string}){
 const [samples,setSamples]=useState("1000"),[seed,setSeed]=useState("20261202"),[deadline,setDeadline]=useState("39"),[stress,setStress]=useState("0"),[factor,setFactor]=useState("1.2");
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const active=useRef<Worker|null>(null);
 useEffect(()=>()=>{active.current?.terminate();},[]);
 const cancel=()=>{active.current?.terminate();active.current=null;setBusy(false);};
 function run(){
  cancel();setResult(null);setError(null);
  if([samples,seed,deadline,stress,factor].some(x=>!x.trim())){setError("Tous les paramètres sont requis.");return;}
  const options:RiskOptions={samples:Number(samples),seed:Number(seed),deadlineWeeks:Number(deadline),stressProbability:Number(stress)/100,stressMultiplier:Number(factor)};
  try{
   const worker=new Worker(new URL("../planning/risk.worker.ts",import.meta.url),{type:"module"});
   active.current=worker;setBusy(true);
   worker.onmessage=(event:MessageEvent<{ok:true;result:Result}|{ok:false;error:string}>)=>{
    if(active.current!==worker)return;
    if(event.data.ok)setResult(event.data.result);else setError(event.data.error);
    cancel();
   };
   worker.onerror=()=>{if(active.current===worker){setError("Erreur du moteur de simulation.");cancel();}};
   worker.postMessage({inputs,scenario:JSON.parse(scenario),options});
  }catch(e){cancel();setError(e instanceof Error?e.message:"Simulation impossible.");}
 }
 return <section className="card stack planning" aria-labelledby="risk-heading">
  <h3 id="risk-heading">Prévisions probabilistes — Monte-Carlo</h3>
  <p>Les charges suivent une distribution Beta-PERT (O/M/P). Les tirages rejouent les priorités nominales en respectant les dépendances, les pools partagés, les indisponibilités et le WIP. Aucune réoptimisation anticipant les durées futures.</p>
  <p className="muted">Le stress commun est une hypothèse explicite : avec la probabilité indiquée, toutes les charges sont multipliées par le facteur choisi. Ce n'est pas une corrélation mesurée. Les résultats ne garantissent pas une date de lancement.</p>
  <div className="planning-actions">
   <label>Tirages (100–2000)<input type="number" min={100} max={2000} step={100} value={samples} onChange={e=>setSamples(e.target.value)}/></label>
   <label>Graine<input type="number" min={0} max={4294967295} step={1} value={seed} onChange={e=>setSeed(e.target.value)}/></label>
   <label>Échéance (semaines depuis S0)<input type="number" min={0} max={520} step="any" value={deadline} onChange={e=>setDeadline(e.target.value)}/></label>
   <label>Probabilité stress commun (%)<input type="number" min={0} max={100} step="any" value={stress} onChange={e=>setStress(e.target.value)}/></label>
   <label>Facteur de stress<input type="number" min={1} max={3} step="any" value={factor} onChange={e=>setFactor(e.target.value)}/></label>
  </div>
  <div className="planning-actions"><button type="button" onClick={run} disabled={busy}>Simuler les délais</button><button type="button" disabled={!busy} onClick={cancel}>Annuler la simulation</button></div>
  {busy&&<p role="status">Simulation en cours…</p>}
  {error&&<p role="alert">{error}</p>}
  {result&&<>
   <p>Résultat : {result.options.samples} tirages, graine {result.options.seed}, échéance S{fmt(result.options.deadlineWeeks)}, {result.stressedTrials} tirages avec stress (facteur {fmt(result.options.stressMultiplier)}).</p>
   <div className="planning-kpis">
    <div><span>P50</span><strong>{fmt(result.portfolio.p50)} sem.</strong></div>
    <div><span>P80</span><strong>{fmt(result.portfolio.p80)} sem.</strong></div>
    <div><span>P90</span><strong>{fmt(result.portfolio.p90)} sem.</strong></div>
    <div><span>P95</span><strong>{fmt(result.portfolio.p95)} sem.</strong></div>
    <div><span>Fréquence de respect de l'échéance</span><strong>{fmt(result.portfolio.onTime*100)} %</strong></div>
   </div>
   <p>Ordonnancement nominal : {fmt(result.nominalWeeks)} sem. · Moyenne simulée : {fmt(result.portfolio.mean)} sem.</p>
   <h4>Distribution des dates de fin</h4>
   <div className="stack" aria-label="Histogramme Monte-Carlo">{result.histogram.filter(b=>b.count>0).map(b=><div className="planning-gantt" key={b.start}><span>S{fmt(b.start)} à S{fmt(b.end)} : {b.count} tirages</span><div className="planning-track"><span className="planning-bar" style={{width:100*b.count/result.options.samples+"%"}}/></div></div>)}</div>
   <h4>Prévisions par produit</h4>
   <ul>{Object.entries(result.projects).map(([id,p])=><li key={id}>{id} — P50 {fmt(p.p50)} · P80 {fmt(p.p80)} · P90 {fmt(p.p90)} sem. · {fmt(p.onTime*100)} % avant l'échéance</li>)}</ul>
   <h4>Sensibilité des délais</h4>
   <p>Corrélation de Pearson entre charge échantillonnée et fin du portefeuille. Ce classement n'est pas une preuve de causalité ni un indice de criticité du chemin.</p>
   <ol>{result.sensitivity.slice(0,10).map(s=><li key={s.id}>{s.id} — {s.title} : {s.correlation===null?"non définie":fmt(s.correlation)}</li>)}</ol>
  </>}
 </section>;
}
