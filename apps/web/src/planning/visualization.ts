// Pure presentation geometry: no changes to scheduling or resource capacity.
export const NODE_WIDTH=210, NODE_HEIGHT=64, COLUMN=258, ROW=88;
export type Point={x:number;y:number};
type Ranked={id:string;rank:number;predecessors:string[]};
export function layoutNetwork(rows:Ranked[]){
 const columns=new Map<number,Ranked[]>();
 for(const row of rows){const list=columns.get(row.rank)??[];list.push(row);columns.set(row.rank,list);}
 const positions=new Map<string,Point>();
 const ranks=new Map(rows.map(r=>[r.id,r.rank]));
 const longEdges=rows.flatMap(r=>r.predecessors.filter(p=>r.rank-(ranks.get(p)??0)>1).map(p=>({from:p,to:r.id})));
 // Long dependencies share at most twelve overhead lanes. They never traverse cards.
 const lanes=Math.min(12,longEdges.length),top=24+lanes*10;
 for(const [rank,list] of [...columns.entries()].sort((a,b)=>a[0]-b[0])){
  const bary=(r:Ranked)=>r.predecessors.length?r.predecessors.reduce((s,p)=>s+(positions.get(p)?.y??top),0)/r.predecessors.length:top;
  list.sort((a,b)=>bary(a)-bary(b)||a.id.localeCompare(b.id));
  list.forEach((r,i)=>positions.set(r.id,{x:24+rank*COLUMN,y:top+i*ROW}));
 }
 const laneIndex=new Map(longEdges.map((e,i)=>[e.from+":"+e.to,i%Math.max(1,lanes)]));
 const edges=rows.flatMap(r=>r.predecessors.map(from=>{
  const a=positions.get(from)!,b=positions.get(r.id)!;
  const x=a.x+NODE_WIDTH,y=a.y+NODE_HEIGHT/2,tx=b.x,ty=b.y+NODE_HEIGHT/2;
  const lane=laneIndex.get(from+":"+r.id);
  const points:Point[]=lane===undefined?
   [{x,y},{x:x+24,y},{x:x+24,y:ty},{x:tx,y:ty}]:
   [{x,y},{x:x+12,y},{x:x+12,y:12+lane*10},{x:tx-12,y:12+lane*10},{x:tx-12,y:ty},{x:tx,y:ty}];
  return {from,to:r.id,points};
 }));
 return {positions,edges,width:Math.max(480,48+(Math.max(0,...rows.map(r=>r.rank))+1)*COLUMN),height:Math.max(120,top+Math.max(1,...[...columns.values()].map(v=>v.length))*ROW+12)};
}
export const DAY_MS=86400000;
export const WEEK_MS=7*DAY_MS;
export function parseOrigin(value:string):number|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const t=Date.parse(value+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:null;
}
export type CalendarScale="day"|"week"|"month"|"quarter";
export function calendarTicks(origin:number,weeks:number,scale:CalendarScale){
 const end=origin+Math.max(weeks,1)*WEEK_MS;
 if(!Number.isFinite(end)||end>8.64e15)return [];
 const ticks:{at:number;label:string}[]=[];
 const format=(t:number,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("fr-FR",{...options,timeZone:"UTC"}).format(t);
 const label=(t:number)=>scale==="day"?format(t,{day:"2-digit",month:"short"}):scale==="week"?format(t,{day:"2-digit",month:"short"}):scale==="month"?format(t,{month:"short",year:"numeric"}):"T"+(Math.floor(new Date(t).getUTCMonth()/3)+1)+" "+new Date(t).getUTCFullYear();
 let t=origin;
 const next=(at:number)=>{
  if(scale==="day")return at+DAY_MS;
  if(scale==="week"){const d=new Date(at).getUTCDay();return at+((8-d)%7||7)*DAY_MS;}
  const d=new Date(at),m=d.getUTCMonth(),step=scale==="month"?1:3-m%3;
  d.setUTCDate(1);d.setUTCMonth(m+step);return d.getTime();
 };
 const nominal=scale==="day"?DAY_MS:scale==="week"?WEEK_MS:scale==="month"?30*DAY_MS:91*DAY_MS;
 // Bound DOM size for extreme hypothetical plans. Tick skipping is explicit in UI.
 const stride=Math.max(1,Math.ceil((end-origin)/nominal/400));
 while(t<end&&ticks.length<402){ticks.push({at:t,label:label(t)});t=next(t);if(stride>1){if(scale==="day")t+=(stride-1)*DAY_MS;else if(scale==="week")t+=(stride-1)*WEEK_MS;else {const d=new Date(t);d.setUTCMonth(d.getUTCMonth()+(stride-1)*(scale==="month"?1:3));t=d.getTime();}}}
 return ticks;
}
