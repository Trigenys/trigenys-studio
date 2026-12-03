import { expect,test } from "@playwright/test";
import { rankEmpiricalLots,observedIntervals } from "../src/components/EmpiricalVisuals";
const lot=(id:string,predecessors:string[])=>({id,title:id,predecessors,roadmapTaskIds:[],status:"planned",kind:"mixed",evidence:[],note:"",remainingCalendarDays:null});
test("empirical network ranks only dependencies, not unknown durations",()=>{
 const input=[lot("C",["A","B"]),lot("A",[]),lot("B",["A"])];
 const ranks=new Map(rankEmpiricalLots(input)?.map(l=>[l.id,l.rank]));
 expect([...ranks.entries()].sort()).toEqual([["A",0],["B",1],["C",2]]);
 expect(input.every(l=>l.remainingCalendarDays===null)).toBe(true);
 expect(rankEmpiricalLots([lot("A",["B"]),lot("B",["A"])])).toBeNull();
 expect(rankEmpiricalLots([lot("A",["missing"])])).toBeNull();
 expect(rankEmpiricalLots([lot("A",[]),lot("A",[])])).toBeNull();
});
const sample=(start:string,end:string)=>({kind:"pr_open_to_merge",class:"database",scope:"fixture",start,end,endRef:"https://github.com/example/schoolos/pull/5",elapsedMinutes:(Date.parse(end)-Date.parse(start))/60000});
test("observed Gantt preserves actual overlapping intervals and never schedules future lots",()=>{
 const a=sample("2026-12-03T08:00:00Z","2026-12-03T10:00:00Z"),b=sample("2026-12-03T09:00:00Z","2026-12-03T09:30:00Z");
 const t=observedIntervals([b,a])!;
 expect(t.rows.map(r=>[r.left,r.width])).toEqual([[0,100],[50,25]]);
 expect(observedIntervals([])).toBeNull();
 expect(observedIntervals([sample("invalid","invalid")])).toBeNull();
 expect(observedIntervals([sample(a.start,a.start)])?.rows[0]?.width).toBe(0);
});
