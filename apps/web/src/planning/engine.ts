// Pure bounded planning kernel: hours of effort, weeks of elapsed time.
// No inferred completion, network, persistence, calendars or provider dependencies.
export type Activity = {
  id: string; title: string; predecessors: string[]; resource: string;
  optimistic: number; mostLikely: number; pessimistic: number; minimumWeeks?: number;
};
export type Plan = { version: 1; resources: Record<string, number>; activities: Activity[] };
export type Timing = Activity & {
  effort: number; duration: number; varianceHours: number; rank: number;
  es: number; ef: number; ls: number; lf: number; totalFloat: number; freeFloat: number;
  critical: boolean; start: number; finish: number;
};
const EPS = 1e-8;
const ident = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const number = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const fail = (message: string): never => { throw new Error(message); };

export function parsePlan(value: unknown): Plan {
  if (!object(value) || value.version !== 1 || !object(value.resources) || !Array.isArray(value.activities))
    return fail("Format attendu : version 1, resources et activities.");
  const entries = Object.entries(value.resources);
  if (!entries.length || entries.length > 30 || entries.some(([id, hours]) => !ident.test(id) || !number(hours, 0.25, 168)))
    return fail("Ressources : 1 à 30 identifiants, capacités entre 0,25 et 168 h/semaine.");
  const resources = Object.fromEntries(entries) as Record<string, number>;
  if (!value.activities.length || value.activities.length > 200) return fail("Le plan doit contenir 1 à 200 activités.");
  const activities: Activity[] = value.activities.map((a: unknown) => {
    if (!object(a) || typeof a.id !== "string" || !ident.test(a.id) ||
        typeof a.title !== "string" || !a.title.trim() || a.title.length > 250 ||
        typeof a.resource !== "string" || !Object.hasOwn(resources, a.resource) ||
        !Array.isArray(a.predecessors) || a.predecessors.length > 200 ||
        !a.predecessors.every((p: unknown) => typeof p === "string" && ident.test(p)) ||
        new Set(a.predecessors).size !== a.predecessors.length ||
        !number(a.optimistic, 0, 100000) || !number(a.mostLikely, a.optimistic, 100000) ||
        !number(a.pessimistic, a.mostLikely, 100000) ||
        (a.minimumWeeks !== undefined && !number(a.minimumWeeks, 0, 520)))
      return fail("Activité invalide : identifiant, ressource, prédécesseurs ou estimations O ≤ M ≤ P.");
    return { id:a.id, title:a.title, resource:a.resource, predecessors:a.predecessors as string[],
      optimistic:a.optimistic, mostLikely:a.mostLikely, pessimistic:a.pessimistic,
      ...(a.minimumWeeks === undefined ? {} : { minimumWeeks:a.minimumWeeks }) };
  });
  const ids = new Set(activities.map(a => a.id));
  if (ids.size !== activities.length) return fail("Identifiants d’activités en double.");
  for (const a of activities) for (const p of a.predecessors)
    if (p === a.id || !ids.has(p)) return fail("Dépendance inconnue ou réflexive : " + a.id + " → " + p);
  return { version:1, resources, activities };
}

export function calculatePlan(input: unknown) {
  const plan = parsePlan(input);
  const byId = new Map(plan.activities.map(a => [a.id,a]));
  const successors = new Map(plan.activities.map(a => [a.id,[] as string[]]));
  const indegree = new Map(plan.activities.map(a => [a.id,a.predecessors.length]));
  for (const a of plan.activities) for (const p of a.predecessors) successors.get(p)!.push(a.id);
  const ready = plan.activities.filter(a => !a.predecessors.length).map(a=>a.id).sort();
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!; order.push(id);
    for (const s of successors.get(id)!) {
      indegree.set(s,indegree.get(s)!-1);
      if (!indegree.get(s)) { ready.push(s); ready.sort(); }
    }
  }
  if (order.length !== plan.activities.length) return fail("Cycle détecté : les dépendances ne forment pas un DAG.");
  const rows = new Map<string,Timing>();
  for (const id of order) {
    const a = byId.get(id)!;
    const effort = (a.optimistic+4*a.mostLikely+a.pessimistic)/6;
    const duration = Math.max(effort/plan.resources[a.resource],a.minimumWeeks??0);
    const es = Math.max(0,...a.predecessors.map(p=>rows.get(p)!.ef));
    const rank = Math.max(0,...a.predecessors.map(p=>rows.get(p)!.rank+1));
    rows.set(id,{...a,effort,duration,varianceHours:((a.pessimistic-a.optimistic)/6)**2,
      rank,es,ef:es+duration,ls:0,lf:0,totalFloat:0,freeFloat:0,critical:false,start:0,finish:0});
  }
  const theoreticalWeeks = Math.max(...Array.from(rows.values(),r=>r.ef));
  for (const id of [...order].reverse()) {
    const r=rows.get(id)!, next=successors.get(id)!;
    r.lf=next.length?Math.min(...next.map(s=>rows.get(s)!.ls)):theoreticalWeeks;
    r.ls=r.lf-r.duration;
    r.totalFloat=Math.max(0,r.ls-r.es);
    r.freeFloat=Math.max(0,(next.length?Math.min(...next.map(s=>rows.get(s)!.es)):theoreticalWeeks)-r.ef);
    r.critical=r.totalFloat<EPS;
  }
  const criticalEdges = order.flatMap(id=>rows.get(id)!.predecessors.filter(p=>{
    const a=rows.get(p)!, b=rows.get(id)!;
    return a.critical&&b.critical&&Math.abs(a.ef-b.es)<EPS;
  }).map(from=>({from,to:id})));
  // Deterministic serial schedule generation: eligible tasks sorted by longest
  // remaining CPM path, earliest feasible start and stable id. One task/resource.
  // Feasible heuristic, NOT a certified optimum (RCPSP is NP-hard).
  const remaining=new Set(order), scheduled=new Set<string>(), available=new Map<string,number>();
  const resourceEdges: {from:string;to:string}[] = [], last=new Map<string,string>();
  const scheduleOrder:string[]=[];
  while(remaining.size) {
    const eligible=[...remaining].map(id=>rows.get(id)!).filter(r=>r.predecessors.every(p=>scheduled.has(p)));
    const earliest=(r:Timing)=>Math.max(available.get(r.resource)??0,...r.predecessors.map(p=>rows.get(p)!.finish),0);
    eligible.sort((a,b)=>earliest(a)-earliest(b)||a.totalFloat-b.totalFloat||b.duration-a.duration||a.id.localeCompare(b.id));
    const r=eligible[0]!;
    r.start=earliest(r); r.finish=r.start+r.duration;
    const prior=last.get(r.resource);
    if(prior) resourceEdges.push({from:prior,to:r.id});
    last.set(r.resource,r.id); available.set(r.resource,r.finish);
    remaining.delete(r.id); scheduled.add(r.id); scheduleOrder.push(r.id);
  }
  const scheduledWeeks=Math.max(...Array.from(rows.values(),r=>r.finish));
  const resourceHours=Object.fromEntries(Object.keys(plan.resources).map(id=>[id,
    Array.from(rows.values()).filter(r=>r.resource===id).reduce((sum,r)=>sum+r.effort,0)]));
  // Critical chain for this fixed resource order, not for all possible schedules.
  const chain:string[]=[];
  let current=Array.from(rows.values()).sort((a,b)=>b.finish-a.finish||a.id.localeCompare(b.id))[0];
  while(current){
    chain.unshift(current.id);
    const candidates=[...current.predecessors,...resourceEdges.filter(e=>e.to===current.id).map(e=>e.from)]
      .map(p=>rows.get(p)!).filter(p=>Math.abs(p.finish-current!.start)<EPS);
    if(!candidates.length)break;
    current=candidates.sort((a,b)=>a.id.localeCompare(b.id))[0];
  }
  return { rows:order.map(id=>rows.get(id)!), scheduleOrder, theoreticalWeeks, scheduledWeeks,
    totalHours:Object.values(resourceHours).reduce((a,b)=>a+b,0), resourceHours, criticalEdges, chain };
}
