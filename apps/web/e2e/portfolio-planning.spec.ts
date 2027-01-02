import { expect, test } from "@playwright/test";
import { optimizePortfolio, type Scenario, type PortfolioInput } from "../src/planning/portfolio";
import { mockApi } from "./api-mock";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";

const job=(id:string,h:number,resource="dev",predecessors:string[]=[])=>({id,title:id,resource,optimistic:h,mostLikely:h,pessimistic:h,predecessors});
const plan=(id:string,activities:ReturnType<typeof job>[],resources={dev:10}):PortfolioInput=>({id,plan:{version:1,resources,activities}});
const one=plan("school",[job("A",20),job("B",10,"dev",["A"])]);
const two=plan("virtual",[job("C",10)]);
const shared:Scenario={pools:{person:{hours:10}},projects:[{projectId:"school",mapping:{dev:"person"}},{projectId:"virtual",mapping:{dev:"person"}}]};
test("shared pool never double-books a person, with exact load certificate",()=>{
 const p=optimizePortfolio([one,two],shared);
 expect(p.scheduledWeeks).toBe(4);expect(p.lowerBound).toBe(4);expect(p.optimal).toBe(true);
 expect(p.loads[0].effort).toBe(40);
 const jobs=p.placements;for(let i=1;i<jobs.length;i++)expect(jobs[i].start).toBeGreaterThanOrEqual(jobs[i-1].finish);
 const a=jobs.find(j=>j.id==="school:A")!,b=jobs.find(j=>j.id==="school:B")!;
 expect(b.start).toBeGreaterThanOrEqual(a.finish);
 expect(optimizePortfolio([one,two],shared)).toEqual(p);
});
test("separate pools, interproject dependencies and calendar blackout",()=>{
 const s:Scenario={pools:{first:{hours:10,unavailable:[{start:1,end:2}]},second:{hours:10}},
 projects:[{projectId:"school",mapping:{dev:"first"}},{projectId:"virtual",mapping:{dev:"second"}}],
 dependencies:[{from:"school:B",to:"virtual:C"}]};
 const r=optimizePortfolio([one,two],s);
 expect(r.placements.find(j=>j.id==="school:A")!.start).toBe(2);
 expect(r.placements.find(j=>j.id==="virtual:C")!.start).toBe(5);
 expect(r.scheduledWeeks).toBe(6);expect(r.optimal).toBe(true);
});
test("WIP limit serializes work across distinct pools, default allows parallelism",()=>{
 const p=plan("school",[job("A",20),job("B",10,"ux")],{dev:10,ux:10} as {dev:number;ux:number});
 const s:Scenario={pools:{first:{hours:10},second:{hours:10}},projects:[{projectId:"school",mapping:{dev:"first",ux:"second"}}]};
 expect(optimizePortfolio([p],s).scheduledWeeks).toBe(2);
 expect(optimizePortfolio([p],{...s,projects:[{...s.projects[0],wip:1}]}).scheduledWeeks).toBe(3);
});
test("rejects cross-project cycle, invalid capacity, mapping and overlapping calendar",()=>{
 const cyclic={...shared,dependencies:[{from:"school:B",to:"virtual:C"},{from:"virtual:C",to:"school:A"}]};
 expect(()=>optimizePortfolio([one,two],cyclic)).toThrow(/Cycle/);
 expect(()=>optimizePortfolio([one,two],{...shared,pools:{person:{hours:0}}})).toThrow();
 expect(()=>optimizePortfolio([one,two],{...shared,pools:{person:{hours:10,unavailable:[{start:1,end:3},{start:2,end:4}]}}})).toThrow();
 expect(()=>optimizePortfolio([one,two],{...shared,projects:[{projectId:"school",mapping:{bad:"person"}}]})).toThrow();
});
test("bounded search reports only a feasible result when calendar gap is unproven",()=>{
 const p=optimizePortfolio([one,two],{...shared,pools:{person:{hours:10,unavailable:[{start:0,end:2}]}}},0);
 expect(p.scheduledWeeks).toBe(6);expect(p.lowerBound).toBe(4);expect(p.optimal).toBe(false);expect(p.gapPercent).toBe(50);
});
test("small instance exhaustive calendar search can certify optimum",()=>{
 const p=optimizePortfolio([one,two],{...shared,pools:{person:{hours:10,unavailable:[{start:0,end:2}]}}});
 expect(p.scheduledWeeks).toBe(6);expect(p.lowerBound).toBe(6);expect(p.optimal).toBe(true);expect(p.proof).toBe("enumeration");
});
const fixture=(p:PortfolioInput):RoadmapSnapshot=>({id:p.id,title:p.id,asOf:"2026-12-02",sourceCommit:"a".repeat(40),sourceUrl:"https://github.com/example/school/blob/main/docs/roadmap.md",currentPhase:"01",nextPhase:"02",note:"Fixture",phases:[{id:"01",title:"POC",tasks:[{id:"01-A",title:"Fixture",status:"partial"}]},{id:"02",title:"Next",tasks:[]}],milestones:[],repository:"example/school",projectName:null,syncedAt:"2026-12-02T10:00:00.000Z",syncStatus:"synced",backlog:[],epics:[],planningState:"available",planning:{...p.plan,projectId:p.id,scope:"Fixture",status:"proposed",asOf:"2026-12-02",sourceRoadmapCommit:"b".repeat(40),assumptions:[],activities:p.plan.activities.map(a=>({...a,roadmapTaskIds:["01-A"]}))}});
test("admin compares independent and shared portfolio scenarios from synchronized sources",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture(one),fixture(two)]}));
 await page.goto("/roadmaps?tab=portfolio");
 const panel=page.getByRole("region",{name:"Planification multiprojet — Recherche opérationnelle"});
 await expect(panel.getByRole("list",{name:"Plans sources"})).toContainText("Proposition non ratifiée");
 await panel.getByRole("button",{name:"Calculer comme référence"}).click();
 await expect(panel.getByText("3 sem.",{exact:true}).first()).toBeVisible();
 const editor=panel.getByRole("textbox",{name:"Scénario JSON"});
 if(!await editor.isVisible())await panel.getByText("Configurer un scénario",{exact:true}).click();
 await editor.fill(JSON.stringify(shared));await panel.getByRole("button",{name:"Optimiser le scénario"}).click();
 await expect(panel.getByText("Optimum démontré",{exact:true})).toBeVisible();
 await expect(panel.getByText(/3 → 4 semaines/)).toBeVisible();
 await expect(panel.getByLabel("Gantt multiprojet")).toBeVisible();
});

test("visual resource assignment shares capacity without editing JSON",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture(one),fixture(two)]}));
 await page.goto("/roadmaps?tab=portfolio");
 const panel=page.getByRole("region",{name:"Planification multiprojet — Recherche opérationnelle"});
 await panel.getByLabel("Affectation virtual / dev",{exact:true}).selectOption("school-dev");
 await panel.getByRole("button",{name:"Optimiser le scénario"}).click();
 await expect(panel.getByText("4 sem.",{exact:true}).first()).toBeVisible();
 await expect(panel.getByLabel("Gantt multiprojet")).toBeVisible();
});

test("execution review accepts explicit observations and shows revised date, coverage and deadline risk",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture(one),fixture(two)]}));
 await page.goto("/roadmaps");
 const portfolio=page.getByRole("region",{name:"Planification multiprojet — Recherche opérationnelle"});
 await portfolio.getByLabel("Affectation virtual / dev",{exact:true}).selectOption("school-dev");
 await portfolio.getByRole("button",{name:"Optimiser le scénario"}).click();
 const panel=page.getByRole("region",{name:"Pilotage opérationnel — Réactualisation du planning"});
 await panel.getByLabel("Origine commune du suivi (S0)",{exact:true}).fill("2026-12-02");
 await panel.getByLabel("Date du point de situation",{exact:true}).fill("2026-12-23");
 await panel.getByLabel("Échéance de livraison",{exact:true}).fill("2027-01-06");
 await panel.getByLabel("Activité à observer",{exact:true}).selectOption("school:A");
 await panel.getByLabel("État observé",{exact:true}).selectOption("done");
 await panel.getByLabel("Heures consommées",{exact:true}).fill("25");
 await panel.getByRole("button",{name:"Valider l'observation locale"}).click();
 await expect(panel.getByRole("alert")).toContainText("Référence de preuve obligatoire");
 await panel.getByLabel("Référence de preuve",{exact:true}).fill("Recette explicite A");
 await panel.getByRole("button",{name:"Valider l'observation locale"}).click();
 await panel.getByLabel("Activité à observer",{exact:true}).selectOption("school:B");
 await panel.getByLabel("Heures consommées",{exact:true}).fill("5");
 await panel.getByLabel("Heures restantes réestimées",{exact:true}).fill("15");
 await expect(panel.getByRole("button",{name:"Actualiser la prévision"})).toBeDisabled();
 await panel.getByRole("button",{name:"Valider l'observation locale"}).click();
 await panel.getByRole("button",{name:"Actualiser la prévision"}).click();
 await expect(panel.getByText(/Échéance à risque selon cette simulation/)).toBeVisible();
 await expect(panel.getByText(/Couverture incomplète : 1 activités non observées/)).toBeVisible();
 const result=panel.getByLabel("Résultat du suivi opérationnel");
 await expect(result.getByText("30 h",{exact:true})).toBeVisible();
 await expect(result.getByText("25 h",{exact:true})).toBeVisible();
 await expect(result.getByLabel("Gantt du reste à faire")).toBeVisible();
 await panel.getByLabel("Échéance de livraison",{exact:true}).fill("2027-01-13");
 await expect(result).toHaveCount(0);
 await portfolio.getByLabel("Affectation virtual / dev",{exact:true}).selectOption("virtual-dev");
 await expect(panel).toHaveCount(0);
});
