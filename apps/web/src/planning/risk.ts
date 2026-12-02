import { parsePlan } from "./engine";
import { preparePortfolioReplay, type PortfolioInput } from "./portfolio";

export type RiskOptions={samples:number;seed:number;deadlineWeeks:number;stressProbability:number;stressMultiplier:number};
const MAX_SAMPLES=2000,MAX_WORK=100000;
const finite=(x:number,lo:number,hi:number)=>Number.isFinite(x)&&x>=lo&&x<=hi;
// Mulberry32, reproducible unsigned 32-bit seed, not a cryptographic RNG.
export function seededRandom(seed:number) {
 let state=seed>>>0;
 return ()=>{state=(state+0x6D2B79F5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
}
function gamma(shape:number,rng:()=>number):number {
 const d=shape-1/3,c=1/Math.sqrt(9*d);
 for(let n=0;n<1000;n++){
  const x=Math.sqrt(-2*Math.log(Math.max(Number.MIN_VALUE,rng())))*Math.cos(2*Math.PI*rng());
  const v=(1+c*x)**3;if(v<=0)continue;
  const u=rng();
  if(u<1-.0331*x**4||Math.log(Math.max(Number.MIN_VALUE,u))<.5*x*x+d*(1-v+Math.log(v)))return d*v;
 }
 throw Error("Échantillonnage Gamma non convergent.");
}
export function betaPert(o:number,m:number,p:number,rng:()=>number):number {
 if(o===p)return o;
 const alpha=1+4*(m-o)/(p-o),beta=1+4*(p-m)/(p-o);
 const a=gamma(alpha,rng),b=gamma(beta,rng);
 return o+(p-o)*a/(a+b);
}
function summarize(values:number[],deadline:number){
 const sorted=[...values].sort((a,b)=>a-b);
 const q=(p:number)=>sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
 const mean=values.reduce((a,b)=>a+b,0)/values.length;
 return {mean,p50:q(.5),p80:q(.8),p90:q(.9),p95:q(.95),minimum:sorted[0],maximum:sorted[sorted.length-1],
  onTime:values.filter(v=>v<=deadline).length/values.length};
}
export function simulateRisk(inputs:PortfolioInput[],raw:unknown,opts:RiskOptions){
 if(!Number.isInteger(opts.samples)||!finite(opts.samples,100,MAX_SAMPLES)||!Number.isInteger(opts.seed)||!finite(opts.seed,0,4294967295)||
  !finite(opts.deadlineWeeks,0,520)||!finite(opts.stressProbability,0,1)||!finite(opts.stressMultiplier,1,3))
  throw Error("Paramètres Monte-Carlo invalides : 100–2000 tirages, graine uint32, échéance 0–520 semaines, stress 0–100 %, facteur 1–3.");
 const model=preparePortfolioReplay(inputs,raw);
 if(model.priority.length*opts.samples>MAX_WORK)throw Error("Budget dépassé : 100 000 activités-tirages maximum. Réduisez le nombre de tirages.");
 const estimates=new Map(inputs.flatMap(p=>parsePlan(p.plan).activities.map(a=>[p.id+":"+a.id,a] as const)));
 const minimums=new Map(model.priority.map(j=>[j.id,estimates.get(j.id)!.minimumWeeks??0]));
 const rng=seededRandom(opts.seed),finishes:number[]=[];
 const projectValues=new Map(model.scenario.projects.map(p=>[p.projectId,[] as number[]]));
 const stats=new Map(model.priority.map(j=>[j.id,{sum:0,sq:0,cross:0}]));
 const samples=new Map<string,number>();let total=0,squares=0,stressCount=0;
 const bins=20;
 for(let i=0;i<opts.samples;i++){
  // A common stress event is explicit, not an estimated historical
  // correlation. It inflates all effort after independent Beta-PERT draws.
  const stressed=rng()<opts.stressProbability;if(stressed)stressCount++;
  for(const j of model.priority){
   const a=estimates.get(j.id)!;
   samples.set(j.id,betaPert(a.optimistic,a.mostLikely,a.pessimistic,rng)*(stressed?opts.stressMultiplier:1));
  }
  const outcome=model.replay(samples,minimums);
  const y=outcome.finish;finishes.push(y);total+=y;squares+=y*y;
  for(const [id,v] of Object.entries(outcome.projects))projectValues.get(id)!.push(v);
  for(const [id,x] of samples){const s=stats.get(id)!;s.sum+=x;s.sq+=x*x;s.cross+=x*y;}
 }
 const sensitivity=model.priority.map(j=>{
  const s=stats.get(j.id)!,n=opts.samples,vx=Math.max(0,n*s.sq-s.sum*s.sum),vy=Math.max(0,n*squares-total*total);
  const corr=vx>1e-8&&vy>1e-8?Math.max(-1,Math.min(1,(n*s.cross-s.sum*total)/Math.sqrt(vx*vy))):null;
  return {id:j.id,title:j.title,correlation:corr};
 }).sort((a,b)=>Math.abs(b.correlation??0)-Math.abs(a.correlation??0)||a.id.localeCompare(b.id));
 const portfolio=summarize(finishes,opts.deadlineWeeks);
 const width=(portfolio.maximum-portfolio.minimum)/bins||1;
 const counts=Array.from({length:bins},()=>0);
 for(const f of finishes)counts[Math.min(bins-1,Math.max(0,Math.floor((f-portfolio.minimum)/width)))]++;
 return {options:opts,nominalWeeks:model.nominal.scheduledWeeks,portfolio,
  projects:Object.fromEntries([...projectValues].map(([id,v])=>[id,summarize(v,opts.deadlineWeeks)])),
  sensitivity,histogram:counts.map((count,i)=>({start:portfolio.minimum+i*width,end:portfolio.minimum+(i+1)*width,count})),
  stressedTrials:stressCount};
}
