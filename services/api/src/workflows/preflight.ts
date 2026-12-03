import type { Bindings } from "../env.ts";
import { workflowContract } from "../routes/workflows.ts";

const safeCodes = new Set([
  "WORKFLOW_CONTRACT_FORBIDDEN","WORKFLOW_INSTALLATION_INVALID",
  "WORKFLOW_INSTALLATION_MISMATCH","WORKFLOW_INSTALLATION_UNAVAILABLE",
  "WORKFLOW_INSTALLATION_HTTP_401","WORKFLOW_INSTALLATION_HTTP_403","WORKFLOW_INSTALLATION_HTTP_404",
  "WORKFLOW_ACTIONS_WRITE_NOT_GRANTED","WORKFLOW_CONTENTS_READ_NOT_GRANTED",
  "WORKFLOW_TOKEN_HTTP_401","WORKFLOW_TOKEN_HTTP_403","WORKFLOW_TOKEN_HTTP_404","WORKFLOW_TOKEN_HTTP_422",
  "WORKFLOW_TOKEN_SCOPE_INVALID","WORKFLOW_PREFLIGHT_HTTP_401","WORKFLOW_PREFLIGHT_HTTP_403",
  "WORKFLOW_PREFLIGHT_HTTP_404","WORKFLOW_NOT_ACTIVE","WORKFLOW_BROKER_UNAVAILABLE",
]);

/** Reuse the existing Studio cron, not a public endpoint or a new schedule.
 * Probe mode cannot dispatch: the REST/MCP mutation requires the value true.
 * Only fixed receipt fields are logged; no provider body, token or arbitrary error.
 */
export async function probeWorkflowBroker(env: Bindings) {
  const broker = env.WORKFLOW_BROKER;
  if (env.WORKFLOW_DISPATCH_ENABLED !== "probe") return { enabled: false, passed: false };
  if (!broker?.probeApprovedWorkflow) return { enabled: true, passed: false, code: "WORKFLOW_PROBE_BINDING_MISSING" };
  try {
    const raw = await broker.probeApprovedWorkflow(workflowContract);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return { enabled: true, passed: false, code: "WORKFLOW_PROBE_INVALID" };
    const r = raw as Record<string, unknown>;
    if (r.status === "QUALIFIED" && r.contract === workflowContract &&
        r.actions === "write" && r.workflowActive === true)
      return { enabled: true, passed: true, contract: workflowContract, actions: "write", workflowActive: true };
    const code = r.status === "BLOCKED" && typeof r.code === "string" && safeCodes.has(r.code)
      ? r.code : "WORKFLOW_PROBE_INVALID";
    return { enabled: true, passed: false, code };
  } catch {
    return { enabled: true, passed: false, code: "WORKFLOW_PROBE_UNAVAILABLE" };
  }
}
