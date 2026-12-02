import { simulateRisk, type RiskOptions } from "./risk";
import type { PortfolioInput } from "./portfolio";
type Request={inputs:PortfolioInput[];scenario:unknown;options:RiskOptions};
const port=self as unknown as {onmessage:((event:MessageEvent<Request>)=>void)|null;postMessage:(value:unknown)=>void};
port.onmessage=({data})=>{
 try{port.postMessage({ok:true,result:simulateRisk(data.inputs,data.scenario,data.options)});}
 catch(e){port.postMessage({ok:false,error:e instanceof Error?e.message:"Simulation impossible."});}
};
