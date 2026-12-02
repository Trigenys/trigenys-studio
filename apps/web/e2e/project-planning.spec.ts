import { expect, test } from "@playwright/test";
import { calculatePlan } from "../src/planning/engine";
import { mockApi } from "./api-mock";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";

const activity=(id:string,resource:string,predecessors:string[],h:number)=>({id,title:id,resource,predecessors,optimistic:h,mostLikely:h,pessimistic:h});
const graph={version:1,resources:{tech:10,product:10},activities:[
  activity("A","tech",[],20),activity("B","product",[],10),
  activity("C","tech",["A","B"],10),activity("D","product",["B"],5)
]};
test("CPM handles joins, multiple sinks, total/free float, critical edges and effort",()=>{
  const p=calculatePlan(graph), rows=new Map(p.rows.map(r=>[r.id,r]));
  expect(p.theoreticalWeeks).toBe(3);
  expect(p.scheduledWeeks).toBe(3);
  expect(p.totalHours).toBe(45);
  expect(rows.get("B")!.totalFloat).toBe(1);
  expect(rows.get("B")!.freeFloat).toBe(0);
  expect(rows.get("D")!.freeFloat).toBe(1.5);
  expect(p.criticalEdges).toEqual([{from:"A",to:"C"}]);
  expect(p.chain).toEqual(["A","C"]);
});
test("finite capacity prevents overlap without violating dependencies",()=>{
  const plan={version:1,resources:{tech:10,product:10},activities:[
    activity("A","tech",[],20),activity("B","tech",[],30),activity("C","product",["A","B"],10)
  ]};
  const p=calculatePlan(plan);
  expect(p.theoreticalWeeks).toBe(4);expect(p.scheduledWeeks).toBe(6);
  const [a,b]=p.rows.filter(r=>r.resource==="tech").sort((a,b)=>a.start-b.start);
  expect(a.finish).toBeLessThanOrEqual(b.start);
  expect(p.rows.find(r=>r.id==="C")!.start).toBe(5);
  expect(calculatePlan({...plan,activities:[...plan.activities].reverse()})).toEqual(p);
});
test("PERT weighted mean, variance and calendar minimum",()=>{
  const p=calculatePlan({version:1,resources:{tech:10},activities:[{
    ...activity("A","tech",[],10),optimistic:4,pessimistic:28,minimumWeeks:3
  }]});
  expect(p.totalHours).toBe(12);expect(p.rows[0].varianceHours).toBe(16);expect(p.theoreticalWeeks).toBe(3);
});
test("invalid graphs and estimates fail closed",()=>{
  for(const activities of [
    [activity("A","tech",["B"],1),activity("B","tech",["A"],1)],
    [activity("A","tech",["missing"],1)],
    [activity("A","tech",["A"],1)],
    [activity("A","tech",[],1),activity("A","tech",[],1)],
    [activity("A","unknown",[],1)],
    [{...activity("A","tech",[],1),optimistic:2}],
    [{...activity("A","tech",[],1),pessimistic:Infinity}],
    [activity("A","constructor",[],1)]
  ]) expect(()=>calculatePlan({...graph,activities})).toThrow();
  expect(()=>calculatePlan({...graph,resources:{tech:0}})).toThrow();
  expect(()=>calculatePlan({...graph,activities:[]})).toThrow();
  expect(()=>calculatePlan({...graph,activities:Array.from({length:201},(_,i)=>activity("a"+i,"tech",[],1))})).toThrow();
});
test("all tied critical paths are reported, zero-duration milestones are supported",()=>{
  const p=calculatePlan({version:1,resources:{tech:10,product:10},activities:[
    activity("A","tech",[],10),activity("B","product",[],10),activity("C","tech",["A","B"],0)
  ]});
  expect(p.criticalEdges).toEqual([{from:"A",to:"C"},{from:"B",to:"C"}]);
  expect(p.rows.every(r=>r.critical)).toBe(true);
  expect(p.theoreticalWeeks).toBe(1);expect(p.scheduledWeeks).toBe(1);
});
const fixture:RoadmapSnapshot={id:"schoolos",title:"SchoolOS",asOf:"2026-12-02",sourceCommit:"a".repeat(40),
  sourceUrl:"https://github.com/example/schoolos/blob/main/docs/roadmap.md",currentPhase:"04",nextPhase:"05",note:"Fixture",
  phases:[{id:"04",title:"Storage",tasks:[{id:"ST-02",title:"Storage",status:"partial"}]},{id:"05",title:"Operations",tasks:[]}],
  milestones:[],repository:"example/schoolos",projectName:null,syncedAt:"2026-12-02T11:00:00.000Z",syncStatus:"synced",backlog:[],epics:[]};
test("admin can simulate a plan from roadmap, see PERT/Gantt/margins and fix invalid input",async({page})=>{
  await mockApi(page,{admin:true});
  await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture]}));
  await page.goto("/roadmaps");
  const panel=page.getByRole("region",{name:"Project Planning — SchoolOS"});
  await expect(panel.getByText("Aucun plan chargé.",{exact:false})).toBeVisible();
  await panel.getByRole("button",{name:"Charger un exemple fictif"}).click();
  await expect(panel.getByRole("img",{name:/Réseau PERT/})).toBeVisible();
  await panel.getByRole("button",{name:"Gantt",exact:true}).click();
  await expect(panel.getByLabel("Planning Gantt")).toBeVisible();
  await panel.getByRole("button",{name:"Marges et ressources"}).click();
  await expect(panel.getByRole("table")).toBeVisible();
  const editor=panel.getByRole("textbox",{name:"Plan JSON"});
  if(!await editor.isVisible())await panel.getByText("Plan de travail JSON",{exact:true}).click();
  await editor.fill(JSON.stringify({...graph,activities:[activity("A","tech",["B"],1),activity("B","tech",["A"],1)]}));
  await expect(panel.getByRole("alert")).toContainText("Cycle détecté");
  await expect(panel.getByRole("table")).toHaveCount(0);
  await editor.fill(JSON.stringify(graph));
  await expect(panel.getByRole("table")).toBeVisible();
  await expect(panel.getByText("45 h",{exact:true})).toBeVisible();
});
test("planning retains existing global-admin boundary",async({page})=>{
  await mockApi(page);
  await page.goto("/roadmaps");
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole("heading",{name:/Project Planning/})).toHaveCount(0);
});

test("source plan loads automatically; local changes never masquerade as approved source",async({page})=>{
 await mockApi(page,{admin:true});
 const synchronized:RoadmapSnapshot={...fixture,planningState:"available",planning:{
  ...graph,projectId:"schoolos",scope:"P0",status:"proposed",asOf:"2026-12-02",
  sourceRoadmapCommit:"b".repeat(40),assumptions:["Hypothèse de test"],
  activities:graph.activities.map(a=>({...a,roadmapTaskIds:["ST-02"]}))
 }};
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[synchronized]}));
 await page.goto("/roadmaps");
 const panel=page.getByRole("region",{name:"Project Planning — SchoolOS"});
 await expect(panel.getByText("Proposition non ratifiée",{exact:true})).toBeVisible();
 await expect(panel.getByRole("img",{name:/Réseau PERT/})).toBeVisible();
 await expect(panel.getByText("45 h",{exact:true})).toBeVisible();
 await panel.getByRole("button",{name:"Marges et ressources"}).click();
 await panel.getByText("Correspondance avec la roadmap et les issues",{exact:true}).click();
 await expect(panel.getByText("ST-02 — Storage").first()).toBeVisible();
 await panel.getByText("Plan de travail JSON",{exact:true}).click();
 await panel.getByRole("button",{name:"Charger un exemple fictif"}).click();
 await expect(panel.getByText("Simulation modifiée",{exact:false})).toBeVisible();
 await panel.getByRole("button",{name:"Revenir au plan GitHub"}).click();
 await expect(panel.getByText("45 h",{exact:true})).toBeVisible();
 await expect(panel.getByRole("button",{name:"Revenir au plan GitHub"})).toBeDisabled();
});
