import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { authorize } from "../auth/middleware.ts";
import { recordAudit } from "../auth/audit.ts";
import type { AppEnv } from "../env.ts";
import { ProblemError } from "../problem.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

export const workflowContract = "studio-staging-r2:v1" as const;
const ContractSchema = z.literal(workflowContract);
const RequestSchema = z.strictObject({ contract: ContractSchema });
const ReceiptSchema = z.object({
  status: z.enum(["DISPATCHED", "ALREADY_DISPATCHED"]),
  contract: ContractSchema, runId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
const RunSchema = z.object({
  status: z.literal("AVAILABLE"), contract: ContractSchema,
  run: z.object({
    runId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    status: z.enum(["queued","in_progress","completed","waiting","requested","pending"]),
    conclusion: z.enum(["success","failure","cancelled","skipped","timed_out","action_required","neutral","stale","startup_failure"]).nullable(),
    url: z.string(),
  }),
});
export interface WorkflowBrokerBinding {
  probeApprovedWorkflow?(contract: typeof workflowContract): Promise<unknown>;
  dispatchApprovedWorkflow(contract: typeof workflowContract, actorId: string): Promise<unknown>;
  getApprovedWorkflowRun(contract: typeof workflowContract): Promise<unknown>;
}
const scope = () => ({ type: "workflow", id: workflowContract });
const responses = {
  400: problemResponse("Invalid contract"),
  401: problemResponse("No valid session"),
  403: problemResponse("Global administrator required"),
  409: problemResponse("Workflow recovery required"),
  503: problemResponse("Workflow broker unavailable"),
};
const dispatch = createRoute({
  method: "post", path: "/workflows/dispatch", tags: ["workflows"], security,
  summary: "Dispatch the explicitly approved staging R2 workflow once (global administrators only)",
  middleware: [authorize("workflow.dispatch", scope)] as const,
  request: { body: jsonBody(RequestSchema) },
  responses: { 200: { description: "Recorded dispatch receipt", content: { "application/json": { schema: ReceiptSchema } } }, ...responses },
});
const status = createRoute({
  method: "get", path: "/workflows/status", tags: ["workflows"], security,
  summary: "Read the exact recorded staging workflow run (global administrators only)",
  middleware: [authorize("workflow.read", scope)] as const,
  request: { query: RequestSchema },
  responses: { 200: { description: "Recorded workflow run", content: { "application/json": { schema: RunSchema } } }, ...responses },
});
const BlockedSchema = z.object({status:z.literal("BLOCKED"),code:z.enum([
  "WORKFLOW_BROKER_DISABLED","WORKFLOW_CONTRACT_FORBIDDEN","WORKFLOW_ACTOR_INVALID",
  "WORKFLOW_INSTALLATION_INVALID","WORKFLOW_TOKEN_SCOPE_INVALID","WORKFLOW_NOT_ACTIVE",
  "WORKFLOW_RECOVERY_REQUIRED","WORKFLOW_COORDINATION_UNAVAILABLE","WORKFLOW_RECEIPT_UNAVAILABLE",
  "WORKFLOW_BROKER_UNAVAILABLE","WORKFLOW_TOKEN_HTTP_403","WORKFLOW_TOKEN_HTTP_422",
  "WORKFLOW_PREFLIGHT_HTTP_403","WORKFLOW_PREFLIGHT_HTTP_404",
])});
function blocked(raw:unknown): never {
  const r=BlockedSchema.safeParse(raw);
  const code=r.success?r.data.code:"WORKFLOW_BROKER_UNAVAILABLE";
  throw new ProblemError(code==="WORKFLOW_RECOVERY_REQUIRED"?409:503, "Workflow blocked", {detail:code});
}
export const workflowRoutes = new OpenAPIHono<AppEnv>()
  .openapi(dispatch, async c => {
    c.header("Cache-Control","private, no-store");
    const broker=c.env.WORKFLOW_BROKER;
    if(c.env.WORKFLOW_DISPATCH_ENABLED!=="true"||!broker) throw new ProblemError(503,"Workflow broker disabled");
    const contract=c.req.valid("json").contract;
    const actor=c.var.principal!;
    // Audit the intent before the external side effect. AppFactory owns the
    // durable dispatch receipt; no cross-database transaction is assumed.
    await recordAudit(c.var.db,{actor,action:"workflow.dispatch",resource:scope(),outcome:"allowed",
      requestId:c.var.requestId,details:{stage:"requested"}});
    let raw:unknown;
    try { raw=await broker.dispatchApprovedWorkflow(contract,actor.userId); }
    catch { throw new ProblemError(503,"Workflow broker unavailable"); }
    const result=ReceiptSchema.safeParse(raw);
    if(!result.success) blocked(raw);
    await recordAudit(c.var.db,{actor,action:"workflow.dispatch",resource:scope(),outcome:"allowed",
      requestId:c.var.requestId,details:{stage:"receipt",status:result.data.status,runId:result.data.runId}});
    return c.json(result.data,200);
  })
  .openapi(status, async c => {
    c.header("Cache-Control","private, no-store");
    const broker=c.env.WORKFLOW_BROKER;
    if(c.env.WORKFLOW_DISPATCH_ENABLED!=="true"||!broker) throw new ProblemError(503,"Workflow broker disabled");
    let raw:unknown;
    try { raw=await broker.getApprovedWorkflowRun(c.req.valid("query").contract); }
    catch { throw new ProblemError(503,"Workflow broker unavailable"); }
    const result=RunSchema.safeParse(raw);
    if(!result.success) blocked(raw);
    if(result.data.run.url!=="https://github.com/Trigenys/trigenys-studio/actions/runs/"+result.data.run.runId)
      throw new ProblemError(503,"Workflow receipt invalid");
    return c.json(result.data,200);
  });
