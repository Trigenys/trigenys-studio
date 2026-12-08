import { expect, test } from "@playwright/test";
import type { RoadmapSnapshot } from "@trigenys/studio-contracts";
import { mockApi } from "./api-mock";
const fixture:RoadmapSnapshot={
 id:"schoolos",title:"SchoolOS",asOf:"2026-12-03",sourceCommit:"a".repeat(40),
 sourceUrl:"https://github.com/example/schoolos/blob/main/docs/roadmap.md",currentPhase:"01",nextPhase:"02",
 note:"Fixture",phases:[{id:"01",title:"Product",tasks:[{id:"01-01",title:"Terrain",status:"partial"}]},{id:"02",title:"Next",tasks:[]}],
 milestones:[],repository:"example/schoolos",projectName:null,syncedAt:"2026-12-03T10:00:00Z",syncStatus:"stale",backlog:[],epics:[],
 planningState:"available",planning:{version:1,projectId:"schoolos",scope:"Historique",status:"proposed",asOf:"2026-12-02",sourceRoadmapCommit:"b".repeat(40),assumptions:["REMPLACÉ par project-planning-empirical.json"],resources:{tech:10},activities:[{id:"A",title:"Legacy",resource:"tech",optimistic:1,mostLikely:2,pessimistic:3,predecessors:[],roadmapTaskIds:["01-01"]}]},
 empiricalPlanningState:"available",empiricalPlanning:{
 version:1,model:"ai-assisted-empirical-delivery",projectId:"schoolos",asOf:"2026-12-03T09:59:18Z",status:"calibrating",canonicalForForecast:true,sourceCommit:"c".repeat(40),commercialTarget:"2027-09-01",
 legacyScenario:{path:".appfactory/project-planning.json",originalBlob:"d".repeat(40),pertHours:2,referenceOnly:true},
 observations:{commitSearchByUtcDate:{"2026-12-01":50,"2026-12-02":32},mergedPRSearchCount:34,qualifiedFoundationCriteria:3,totalFoundationCriteria:36,samples:[{kind:"pr_open_to_merge",class:"database",start:"2026-12-03T08:00:00Z",end:"2026-12-03T08:03:00Z",elapsedMinutes:3,scope:"Fixture observée",endRef:"https://github.com/example/schoolos/pull/5"}]},
 capacity:{humanReviewHoursPerWeek:null,agentConcurrencyObserved:null,agentExecutionHours:null,ciWaitHours:null,policy:"WIP conservé"},
 forecast:{status:"insufficient_comparable_full_slice_samples",technicalReadyDate:null,p50:null,p80:null,reason:"Fixture insuffisante",scenarioRule:"Mesurer"},
 packages:[
 {id:"TERRAIN",title:"Validation terrain",status:"blocked_external",kind:"human",roadmapTaskIds:["01-01"],predecessors:[],evidence:[],note:"Entretien réel",remainingCalendarDays:null},
 {id:"PARENT",title:"Portail parents",status:"planned_conditional",kind:"mixed",roadmapTaskIds:[],predecessors:["TERRAIN"],evidence:["https://github.com/example/schoolos/pull/5"],note:"Conditionnel",remainingCalendarDays:null}]
 }};
test("empirical reference displays unknowns, source evidence and conditional lots without a fabricated forecast",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[fixture]}));
 await page.goto("/roadmaps?tab=planning");
 const panel=page.getByRole("region",{name:"Pilotage empirique — SchoolOS"});
 await expect(panel).toBeVisible();
 await expect(panel.getByText("Date technique non établie.",{exact:true})).toBeVisible();
 await expect(panel.getByText("Non mesuré",{exact:true})).toHaveCount(4);
 await expect(panel.getByText("Dernier état connu, non actualisé",{exact:false})).toBeVisible();
 await expect(panel.getByText("3/36",{exact:true})).toBeVisible();
 await expect(panel.getByRole("link",{name:"Manifeste empirique GitHub"})).toHaveAttribute("href","https://github.com/example/schoolos/blob/"+fixture.sourceCommit+"/.appfactory/project-planning-empirical.json");
 await expect(panel.getByRole("img",{name:"Réseau de dépendances empirique sans échelle temporelle"})).toBeVisible();
 await panel.getByLabel("Lot du réseau").selectOption("PARENT");
 await expect(panel.getByText("Durée restante : Non mesurée",{exact:false})).toBeVisible();
 await panel.getByRole("button",{name:"Gantt des observations"}).click();
 await expect(panel.getByRole("list",{name:"Gantt historique des observations"})).toBeVisible();
 await expect(panel.getByText("Gantt prévisionnel indisponible",{exact:false})).toBeVisible();
 await panel.getByText("Intervalles observés (1)",{exact:true}).click();
 await expect(panel.getByRole("table")).toBeVisible();await expect(panel.getByText("3 min",{exact:true})).toBeVisible();
 await panel.getByLabel("Filtrer par état").selectOption("planned_conditional");
 await expect(panel.getByText("1/2 lots affichés")).toBeVisible();
 await panel.getByText("PARENT — Portail parents",{exact:true}).click();
 await expect(panel.getByText("Prédécesseurs : TERRAIN")).toBeVisible();
 await expect(panel.getByText("Reste calendaire : Non mesuré",{exact:false})).toBeVisible();
 await expect(page.getByRole("region",{name:"Project Planning — SchoolOS"})).not.toBeVisible();
 await page.getByText("Simulation PERT/Gantt historique — comparaison uniquement",{exact:true}).click();
 await expect(page.getByRole("region",{name:"Project Planning — SchoolOS"})).toBeVisible();
});
test("missing or invalid empirical source never promotes a historical estimate to forecast",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",route=>route.request().resourceType()==="document"?route.continue():route.fulfill({json:[{...fixture,empiricalPlanning:undefined,empiricalPlanningState:"invalid"}]}));
 await page.goto("/roadmaps?tab=planning");
 await expect(page.getByText("Manifeste empirique invalide.",{exact:false})).toBeVisible();
 await expect(page.getByText("Simulation PERT/Gantt historique — comparaison uniquement",{exact:true})).toBeVisible();
 await expect(page.getByRole("region",{name:"Project Planning — SchoolOS"})).not.toBeVisible();
});
