import { expect, it, vi } from "vitest";
import { probeWorkflowBroker } from "../src/workflows/preflight.ts";
import type { Bindings } from "../src/env.ts";
const contract="studio-staging-r2:v1";
function fixture(result:unknown) {
  const probe=vi.fn(async()=>result);
  const dispatch=vi.fn(async()=>{throw Error("unexpected dispatch");});
  const read=vi.fn(async()=>{throw Error("unexpected status");});
  const env:Bindings={WORKFLOW_DISPATCH_ENABLED:"probe",WORKFLOW_BROKER:{
    probeApprovedWorkflow:probe,dispatchApprovedWorkflow:dispatch,getApprovedWorkflowRun:read,
  }};
  return {env,probe,dispatch,read};
}
it("probes only the exact contract and returns safe metadata",async()=>{
  const f=fixture({status:"QUALIFIED",contract,actions:"write",workflowActive:true,token:"secret-fixture"});
  expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:true,contract,actions:"write",workflowActive:true});
  expect(f.probe).toHaveBeenCalledExactlyOnceWith(contract);
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(f.read).not.toHaveBeenCalled();
});
it("probe never runs outside probe mode or exposes arbitrary provider errors",async()=>{
  const f=fixture({status:"BLOCKED",code:"private provider detail"});
  for(const mode of ["true","false",undefined]){
    expect(await probeWorkflowBroker({...f.env,WORKFLOW_DISPATCH_ENABLED:mode})).toEqual({enabled:false,passed:false});
  }
  expect(f.probe).not.toHaveBeenCalled();
  expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:false,code:"WORKFLOW_PROBE_INVALID"});
  expect(f.dispatch).not.toHaveBeenCalled();
});
it("reports denied permissions and missing binding without attempting a mutation",async()=>{
  const f=fixture({status:"BLOCKED",code:"WORKFLOW_TOKEN_HTTP_422"});
  expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:false,code:"WORKFLOW_TOKEN_HTTP_422"});
  expect(await probeWorkflowBroker({WORKFLOW_DISPATCH_ENABLED:"probe"})).toEqual({enabled:true,passed:false,code:"WORKFLOW_PROBE_BINDING_MISSING"});
  expect(f.dispatch).not.toHaveBeenCalled();
});
it("rejects wrong contract, action scope and unavailable RPC",async()=>{
  for(const value of [
    {status:"QUALIFIED",contract:"other",actions:"write",workflowActive:true},
    {status:"QUALIFIED",contract,actions:"read",workflowActive:true},
    {status:"QUALIFIED",contract,actions:"write",workflowActive:false},
  ]){
    const f=fixture(value);
    expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:false,code:"WORKFLOW_PROBE_INVALID"});
  }
  const f=fixture(null);f.probe.mockRejectedValueOnce(Error("secret provider detail"));
  expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:false,code:"WORKFLOW_PROBE_UNAVAILABLE"});
});

it("preserves allowlisted installation permission refusals without dispatch",async()=>{
  for(const code of ["WORKFLOW_ACTIONS_WRITE_NOT_GRANTED","WORKFLOW_CONTENTS_READ_NOT_GRANTED","WORKFLOW_INSTALLATION_MISMATCH","WORKFLOW_INSTALLATION_HTTP_404"]){
    const f=fixture({status:"BLOCKED",code});
    expect(await probeWorkflowBroker(f.env)).toEqual({enabled:true,passed:false,code});
    expect(f.dispatch).not.toHaveBeenCalled();
  }
});
