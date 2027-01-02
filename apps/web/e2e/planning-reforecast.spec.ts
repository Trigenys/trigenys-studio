import {expect,test} from "@playwright/test";
import {reforecastPortfolio,type ExecutionReview} from "../src/planning/reforecast";
import type {PortfolioInput,Scenario} from "../src/planning/portfolio";

const activity=(id:string,h:number,predecessors:string[]=[])=>({id,title:id,resource:"dev",predecessors,optimistic:h,mostLikely:h,pessimistic:h});
const inputs:PortfolioInput[]=[
 {id:"school",plan:{version:1,resources:{dev:10},activities:[activity("A",20),activity("B",10,["A"])]}},
 {id:"virtual",plan:{version:1,resources:{dev:10},activities:[activity("C",10)]}}
];
const scenario:Scenario={pools:{person:{hours:10}},projects:[{projectId:"school",mapping:{dev:"person"}},{projectId:"virtual",mapping:{dev:"person"}}],dependencies:[{from:"school:B",to:"virtual:C"}]};
const done={id:"school:A",state:"done" as const,actualHours:25,evidence:"Recette explicite A"};
const review:ExecutionReview={asOfWeeks:3,deadlineWeeks:5,observations:[done,{id:"school:B",state:"remaining",actualHours:5,remainingHours:15}]};
test("rolling forecast preserves actuals, explicit remaining effort and unknown estimates",()=>{
 const r=reforecastPortfolio(inputs,scenario,review);
 expect(r.nominalWeek).toBe(4);expect(r.forecastWeek).toBe(5.5);
 expect(r.remainingWeeks).toBe(2.5);expect(r.actualHours).toBe(30);
 expect(r.remainingHours).toBe(25);expect(r.completedPlannedHours).toBe(20);
 expect(r.unknownCount).toBe(1);expect(r.unknownHours).toBe(10);
 expect(r.slipWeeks).toBe(1.5);expect(r.deadlineSlack).toBe(-.5);expect(r.deadlineAtRisk).toBe(true);
 expect(r.remainingPlacements.map(j=>[j.id,j.start,j.finish])).toEqual([["school:B",3,4.5],["virtual:C",4.5,5.5]]);
 expect(reforecastPortfolio(inputs,scenario,review)).toEqual(r);
});
test("calendar blackouts are clipped and shifted relative to observation date",()=>{
 const s={...scenario,pools:{person:{hours:10,unavailable:[{start:0,end:1},{start:2,end:4}]}}};
 const r=reforecastPortfolio(inputs,s,review);
 expect(r.remainingPlacements[0].start).toBe(4);expect(r.forecastWeek).toBe(6.5);
});
test("unknown work remains; no automatic completion or actuals inferred",()=>{
 const r=reforecastPortfolio(inputs,scenario,{asOfWeeks:5,deadlineWeeks:8,observations:[]});
 expect(r.doneCount).toBe(0);expect(r.unknownCount).toBe(3);expect(r.remainingHours).toBe(40);
 expect(r.actualHours).toBe(0);expect(r.forecastWeek).toBe(9);expect(r.deadlineAtRisk).toBe(true);
});
test("completed project removed without inventing a historical completion date",()=>{
 const r=reforecastPortfolio(inputs,scenario,{asOfWeeks:5,deadlineWeeks:6,observations:[done,{id:"school:B",state:"done",actualHours:12,evidence:"Recette B"}]});
 expect(r.remainingPlacements.map(j=>j.id)).toEqual(["virtual:C"]);
 expect(r.projectForecasts[0]).toEqual({id:"school",allDeclaredDone:true,forecastWeek:null});
 expect(r.forecastWeek).toBe(6);expect(r.deadlineAtRisk).toBe(false);
 const all=reforecastPortfolio(inputs,scenario,{asOfWeeks:5,deadlineWeeks:6,observations:[done,{id:"school:B",state:"done",actualHours:12,evidence:"Recette B"},{id:"virtual:C",state:"done",actualHours:10,evidence:"Recette C"}]});
 expect(all.remainingWeeks).toBe(0);expect(all.remainingPlacements).toEqual([]);expect(all.doneCount).toBe(3);
});
test("rejects duplicate, unsupported, unproven or inconsistent observations",()=>{
 for(const observations of [
 [done,done],[{...done,evidence:""}],[{...done,id:"missing:A"}],[{...done,actualHours:-1}],
 [{...done,id:"virtual:C"}],[{id:"school:B",state:"remaining" as const,actualHours:5,remainingHours:10}],
 [done,{id:"school:B",state:"remaining" as const,actualHours:5,remainingHours:0}]
 ])expect(()=>reforecastPortfolio(inputs,scenario,{...review,observations})).toThrow();
 expect(()=>reforecastPortfolio(inputs,scenario,{...review,asOfWeeks:NaN})).toThrow();
});

test("zero remaining effort preserves a nonzero initial calendar minimum unless explicitly overridden",()=>{
 const minimumInputs:PortfolioInput[]=[{id:"school",plan:{version:1,resources:{dev:10},activities:[{...activity("A",10),minimumWeeks:2}]}}];
 const s:Scenario={pools:{person:{hours:10}},projects:[{projectId:"school",mapping:{dev:"person"}}]};
 const observed:ExecutionReview={asOfWeeks:1,deadlineWeeks:4,observations:[{id:"school:A",state:"remaining",actualHours:10,remainingHours:0}]};
 expect(reforecastPortfolio(minimumInputs,s,observed).remainingWeeks).toBe(2);
 expect(()=>reforecastPortfolio(minimumInputs,s,{...observed,observations:[{id:"school:A",state:"remaining",actualHours:10,remainingHours:0,minimumWeeksRemaining:0}]})).toThrow(/reste positif/);
});
