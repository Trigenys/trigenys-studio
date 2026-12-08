import { expect,test } from "@playwright/test";
import { betaPert,seededRandom,simulateRisk,type RiskOptions } from "../src/planning/risk";
import { preparePortfolioReplay,type PortfolioInput,type Scenario } from "../src/planning/portfolio";
import { mockApi } from "./api-mock";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
const job=(id:string,o:number,m:number,p:number,predecessors:string[]=[])=>({id,title:id,resource:"dev",optimistic:o,mostLikely:m,pessimistic:p,predecessors});
const first:PortfolioInput={id:"school",plan:{version:1,resources:{dev:10},activities:[job("A",10,10,10),job("B",10,10,10,["A"])]}};
const second:PortfolioInput={id:"virtual",plan:{version:1,resources:{dev:10},activities:[job("C",10,10,10)]}};
const scenario:Scenario={pools:{person:{hours:10,unavailable:[{start:0,end:1}]}},projects:[{projectId:"school",mapping:{dev:"person"},wip:1},{projectId:"virtual",mapping:{dev:"person"}}]};
const options:RiskOptions={samples:100,seed:7,deadlineWeeks:4,stressProbability:0,stressMultiplier:1.2};
test("Beta-PERT draws are bounded, seeded, and match theoretical mean",()=>{
 const rng=seededRandom(7);const draws=Array.from({length:20000},()=>betaPert(2,5,20,rng));
 expect(draws.every(x=>x>=2&&x<=20)).toBe(true);
 expect(Math.abs(draws.reduce((a,b)=>a+b,0)/draws.length-7)).toBeLessThan(.15);
 expect(betaPert(4,4,4,rng)).toBe(4);
 expect(seededRandom(123)()).toBe(seededRandom(123)());
});
test("fixed estimates respect shared resource, blackout and deadline, with reproducible output",()=>{
 const r=simulateRisk([first,second],scenario,options);
 expect(r.portfolio.p50).toBe(4);expect(r.portfolio.p90).toBe(4);expect(r.portfolio.onTime).toBe(1);
 expect(r.histogram.reduce((s,b)=>s+b.count,0)).toBe(100);
 expect(r.sensitivity.every(x=>x.correlation===null)).toBe(true);
 expect(simulateRisk([first,second],scenario,options)).toEqual(r);
 expect(simulateRisk([first,second],scenario,{...options,deadlineWeeks:3.9}).portfolio.onTime).toBe(0);
});
test("common stress propagates through constrained scheduling and quantiles",()=>{
 const r=simulateRisk([first,second],scenario,{...options,stressProbability:1,stressMultiplier:2});
 expect(r.stressedTrials).toBe(100);expect(r.portfolio.p90).toBe(7);expect(r.portfolio.onTime).toBe(0);
});
test("replay enforces WIP, cross-project precedence and calendar under sampled durations",()=>{
 const inputs:PortfolioInput[]=[{id:"school",plan:{version:1,resources:{dev:10,ux:10},activities:[job("A",10,10,10),{...job("B",10,10,10),resource:"ux"}]}},second];
 const s:Scenario={pools:{person:{hours:10,unavailable:[{start:1,end:2}]},other:{hours:10}},projects:[{projectId:"school",mapping:{dev:"person",ux:"other"},wip:1},{projectId:"virtual",mapping:{dev:"other"}}],dependencies:[{from:"school:A",to:"virtual:C"}]};
 const model=preparePortfolioReplay(inputs,s);
 const r=model.replay(new Map([["school:A",20],["school:B",15],["virtual:C",10]]),new Map());
 const a=r.placements.find(x=>x.id==="school:A")!,b=r.placements.find(x=>x.id==="school:B")!,c=r.placements.find(x=>x.id==="virtual:C")!;
 expect(a.start).toBeGreaterThanOrEqual(2);expect(c.start).toBeGreaterThanOrEqual(a.finish);
 expect(a.finish<=b.start||b.finish<=a.start).toBe(true);expect(b.finish<=c.start||c.finish<=b.start).toBe(true);
});
test("rejects invalid or oversized inputs and reports nondecreasing quantiles",()=>{
 for(const changes of [{samples:99},{samples:2001},{seed:-1},{stressProbability:1.1},{stressMultiplier:.9},{deadlineWeeks:NaN}])
  expect(()=>simulateRisk([first,second],scenario,{...options,...changes})).toThrow();
 const variable={...first,plan:{...first.plan,activities:[job("A",5,10,30),job("B",5,10,20,["A"])]}};
 const r=simulateRisk([variable,second],scenario,{...options,samples:500});
 expect(r.portfolio.p50).toBeLessThanOrEqual(r.portfolio.p80);expect(r.portfolio.p80).toBeLessThanOrEqual(r.portfolio.p90);
 expect(r.portfolio.p90).toBeLessThanOrEqual(r.portfolio.p95);expect(r.portfolio.onTime).toBeGreaterThanOrEqual(0);
 expect(r.sensitivity.some(s=>s.correlation!==null)).toBe(true);
 const large={id:"school",plan:{version:1 as const,resources:{dev:10},activities:Array.from({length:51},(_,i)=>job("A"+i,1,1,1))}};
 expect(()=>simulateRisk([large,second],scenario,{...options,samples:2000})).toThrow(/Budget/);
});
const fixture:RoadmapSnapshot={id:"school",title:"SchoolOS",asOf:"2026-12-02",sourceCommit:"a".repeat(40),sourceUrl:"https://github.com/example/school/blob/main/docs/roadmap.md",currentPhase:"01",nextPhase:"02",note:"Fixture",phases:[{id:"01",title:"POC",tasks:[{id:"01-A",title:"Fixture",status:"partial"}]},{id:"02",title:"Next",tasks:[]}],milestones:[],repository:"example/school",projectName:null,syncedAt:"2026-12-02T10:00:00.000Z",syncStatus:"synced",backlog:[],epics:[],planningState:"available",planning:{...first.plan,projectId:"school",scope:"Fixture",status:"proposed",asOf:"2026-12-02",sourceRoadmapCommit:"b".repeat(40),assumptions:[],activities:first.plan.activities.map(a=>({...a,roadmapTaskIds:["01-A"]}))}};
test("browser worker computes P90 and exposes assumptions, project forecast and sensitivity",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture]}));
 await page.goto("/roadmaps?tab=portfolio");
 await page.getByRole("button",{name:"Optimiser le scénario"}).click();
 const panel=page.getByRole("region",{name:"Prévisions probabilistes — Monte-Carlo"});
 await panel.getByLabel("Tirages (100–2000)").fill("100");
 await panel.getByRole("button",{name:"Simuler les délais"}).click();
 await expect(panel.getByText("P90",{exact:true})).toBeVisible();
 await expect(panel.getByText(/100 tirages, graine/)).toBeVisible();
 await expect(panel.getByLabel("Histogramme Monte-Carlo")).toBeVisible();
 await expect(panel.getByRole("heading",{name:"Sensibilité des délais"})).toBeVisible();
});

test("joint deadline frequency is computed from joint outcomes, not marginal probabilities",()=>{
 const a:PortfolioInput={id:"school",plan:{version:1,resources:{dev:10},activities:[job("A",5,10,25)]}};
 const b:PortfolioInput={id:"virtual",plan:{version:1,resources:{dev:10},activities:[job("B",5,10,25)]}};
 const s:Scenario={pools:{one:{hours:10},two:{hours:10}},projects:[{projectId:"school",mapping:{dev:"one"}},{projectId:"virtual",mapping:{dev:"two"}}]};
 const r=simulateRisk([a,b],s,{...options,samples:1000,deadlineWeeks:1.5});
 expect(r.portfolio.onTime).toBeLessThan(r.projects.school.onTime);
 expect(r.portfolio.onTime).toBeLessThan(r.projects.virtual.onTime);
 expect(r.portfolio.p90).toBeGreaterThanOrEqual(Math.max(r.projects.school.p90,r.projects.virtual.p90));
 expect(r.portfolio.maximum).toBe(Math.max(r.projects.school.maximum,r.projects.virtual.maximum));
 expect(r.histogram.reduce((sum,b)=>sum+b.count,0)).toBe(1000);
});
