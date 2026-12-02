import { expect,test } from "@playwright/test";
import { optimizePortfolio,type PortfolioInput,type Scenario } from "../src/planning/portfolio";

test("portfolio guardrails: every placement obeys capacity, calendar, precedence and WIP in a mixed scenario",()=>{
 const activity=(id:string,h:number,resource:string,predecessors:string[]=[])=>({id,title:id,resource,predecessors,optimistic:h,mostLikely:h,pessimistic:h});
 const inputs:PortfolioInput[]=[
  {id:"school",plan:{version:1,resources:{tech:10,product:10},activities:[activity("A",20,"tech"),activity("B",15,"product"),activity("C",10,"tech",["A","B"]),activity("D",0,"product",["C"])]}},
  {id:"virtual",plan:{version:1,resources:{application:10,simulation:10},activities:[activity("E",10,"application"),activity("F",25,"simulation"),activity("G",10,"application",["E","F"])]}}
 ];
 const s:Scenario={pools:{first:{hours:10,unavailable:[{start:1,end:2}]},second:{hours:10,unavailable:[{start:3,end:4}]}},projects:[{projectId:"school",mapping:{tech:"first",product:"second"},wip:1},{projectId:"virtual",mapping:{application:"first",simulation:"second"}}],dependencies:[{from:"school:D",to:"virtual:G"}]};
 const result=optimizePortfolio(inputs,s,0),rows=result.placements,eps=1e-8;
 expect(rows).toHaveLength(7);
 for(const r of rows){
  expect(r.finish-r.start).toBeCloseTo(r.duration,8);
  for(const p of r.predecessors)expect(r.start+eps).toBeGreaterThanOrEqual(rows.find(x=>x.id===p)!.finish);
  if(r.duration>eps)for(const w of s.pools[r.pool].unavailable??[])expect(r.finish<=w.start+eps||r.start>=w.end-eps).toBe(true);
 }
 const positive=rows.filter(r=>r.duration>eps);
 for(let i=0;i<positive.length;i++)for(let j=i+1;j<positive.length;j++){
  const a=positive[i],b=positive[j];
  if(a.pool===b.pool||(a.projectId==="school"&&b.projectId==="school"))expect(a.finish<=b.start+eps||b.finish<=a.start+eps).toBe(true);
 }
 expect(result.lowerBound).toBeLessThanOrEqual(result.scheduledWeeks+eps);
 expect(result.gapWeeks).toBeGreaterThanOrEqual(0);
});
