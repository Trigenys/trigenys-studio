import { afterAll, beforeAll, expect, it } from "vitest";
import { product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";
const contract="studio-staging-r2:v1";
let h:Harness, admin:string, scoped:string, operator:string;
const calls:Array<{contract:string;actorId:string}>=[];
let result:unknown={status:"DISPATCHED",contract,runId:12345};
let status:unknown={status:"AVAILABLE",contract,run:{runId:12345,status:"completed",conclusion:"success",url:"https://github.com/Trigenys/trigenys-studio/actions/runs/12345"}};
beforeAll(async()=>{
 h=await createHarness({env:{WORKFLOW_DISPATCH_ENABLED:"true",WORKFLOW_BROKER:{
   dispatchApprovedWorkflow:async(c,actorId)=>{calls.push({contract:c,actorId});return result;},
   getApprovedWorkflowRun:async()=>status,
 }}});
 admin=await h.signIn("workflow-admin@example.com");
 scoped=await h.signIn("workflow-scoped@example.com");
 operator=await h.signIn("workflow-operator@example.com");
 await h.db.insert(product).values({id:"insight",name:"Insight"});
 await h.grant(await h.userIdOf(admin),"admin");
 await h.grant(await h.userIdOf(scoped),"admin","insight");
 await h.grant(await h.userIdOf(operator),"operator");
});
afterAll(()=>h.close());
const post=(token:string|undefined,body:unknown={contract})=>h.request("/workflows/dispatch",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)},token);
it("denies unauthenticated, scoped admins and operators before calling RPC",async()=>{
 expect((await post(undefined)).status).toBe(401);
 expect((await post(scoped)).status).toBe(403);
 expect((await post(operator)).status).toBe(403);
 expect((await h.request("/workflows/status?contract="+contract,{},operator)).status).toBe(403);
 expect(calls).toHaveLength(0);
});
it("rejects arbitrary targets and actor fields; derives actor from verified principal",async()=>{
 expect((await post(admin,{contract,actorId:"spoofed"})).status).toBe(400);
 expect((await post(admin,{contract:"production"})).status).toBe(400);
 expect(calls).toHaveLength(0);
 const res=await post(admin);
 expect(res.status).toBe(200);
 expect(await res.json()).toEqual(result);
 expect(calls).toEqual([{contract,actorId:await h.userIdOf(admin)}]);
});
it("preserves a safe blocked response and validates recorded run scope",async()=>{
 result={status:"BLOCKED",code:"WORKFLOW_RECOVERY_REQUIRED"};
 expect((await post(admin)).status).toBe(409);
 const res=await h.request("/workflows/status?contract="+contract,{},admin);
 expect(res.status).toBe(200);
 expect(await res.json()).toEqual(status);
 status={status:"AVAILABLE",contract,run:{runId:12345,status:"completed",conclusion:"success",url:"https://wrong.example"}};
 expect((await h.request("/workflows/status?contract="+contract,{},admin)).status).toBe(503);
});
it("MCP dispatch replays the same global-admin policy",async()=>{
 const res=await h.request("/mcp",{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"dispatch_approved_workflow",arguments:{contract}}})},operator);
 expect(res.status).toBe(200);
 const reply=await res.json() as {result:{isError:boolean;content:Array<{text:string}>}};
 expect(reply.result.isError).toBe(true);
 expect(JSON.parse(reply.result.content[0]!.text).status).toBe(403);
});
