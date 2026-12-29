import { probeRoadmaps, refreshRoadmaps, refreshRoadmapEvent } from "./roadmaps/sync.ts";
import { probeReconciliation, refreshReconciliation } from "./roadmaps/reconciliation.ts";
import { createApp } from "./app.ts";
import { probeWorkflowBroker } from "./workflows/preflight.ts";
import { pausable, pruneRuns, recorded } from "./automations/runs.ts";
import type { Bindings } from "./env.ts";
import { withWebApp } from "./web/spa.ts";
import { runScheduledAlerts, runScheduledDirectory, runScheduledDispatch, runScheduledMetrics } from "./publishing/scheduled.ts";

const app = createApp();
const webFetch = withWebApp<Bindings, ExecutionContext>(app.fetch);

// HTTP API plus the cron-driven jobs: the publishing outbox then the alerts
// (which read its outcome), and the metrics refresh beside them; one failing
// job never blocks the others.
const dispatchThenAlerts = async (env: Bindings) => {
  await recorded(env, "publishing.dispatch", () => runScheduledDispatch(env)).catch((e: unknown) => console.error("dispatch", e instanceof Error ? e.message : e));
  await recorded(env, "alerts.reconcile", () => runScheduledAlerts(env));
};

export default {
  // Machine-only route: never reaches user session middleware or SPA fallback.
  fetch(request,env,ctx) {
    if(new URL(request.url).pathname==="/internal/roadmaps/refresh") return refreshRoadmapEvent(request,env);
    return webFetch(request,env,ctx);
  },
  scheduled: (event, env, ctx) => {
    const jobs: Promise<unknown>[] = [
      dispatchThenAlerts(env),
      recorded(env, "metrics.refresh", () => runScheduledMetrics(env)),
      recorded(env, "directory.sync", () => runScheduledDirectory(env)),
    ];
    if (new Date(event.scheduledTime).getUTCMinutes() === 0) jobs.push(pruneRuns(env));
    // Reuse the existing five-minute cron; one roadmap refresh per UTC hour.
    if (env.ROADMAP_SYNC_ENABLED === "probe") {
      jobs.push(pausable(env, "roadmaps.refresh", () => probeRoadmaps(env)).then(report => console.log("roadmap_rpc_preflight", JSON.stringify(report)))
        .catch(() => console.error("roadmap_rpc_preflight failed")));
    } else if (new Date(event.scheduledTime).getUTCMinutes() === 0) {
      const refresh = () => refreshRoadmaps(env, event.scheduledTime);
      // Disabled, the refresh returns an empty report: not a run to record.
      jobs.push((env.ROADMAP_SYNC_ENABLED === "true" ? recorded(env, "roadmaps.refresh", refresh) : refresh()).then(report => console.log("roadmaps", JSON.stringify(report)))
        .catch(() => console.error("roadmap refresh failed")));
    }
    // Independent feature flag, same existing hourly slot; no additional cron.
    if (env.RECONCILIATION_SYNC_ENABLED === "probe") {
      jobs.push(pausable(env, "roadmaps.reconcile", () => probeReconciliation(env)).then(report=>console.log("reconciliation_preflight",JSON.stringify(report))).catch(()=>console.error("reconciliation preflight failed")));
    } else if (env.RECONCILIATION_SYNC_ENABLED === "true" && new Date(event.scheduledTime).getUTCMinutes() === 0) {
      jobs.push(recorded(env, "roadmaps.reconcile", () => refreshReconciliation(env, event.scheduledTime)).then(report=>console.log("reconciliation",JSON.stringify(report))).catch(()=>console.error("reconciliation refresh failed")));
    }
    // Existing cron only. No workflow mutation is enabled in probe mode.
    // Permission configuration errors are not transient; bound the probe to one existing hourly slot.
    if (env.WORKFLOW_DISPATCH_ENABLED === "probe" && new Date(event.scheduledTime).getUTCMinutes() === 0) {
      jobs.push(pausable(env, "workflows.probe", () => probeWorkflowBroker(env)).then(report => console.log("workflow_rpc_preflight", JSON.stringify(report)))
        .catch(() => console.error("workflow_rpc_preflight failed")));
    }
    ctx.waitUntil(Promise.allSettled(jobs));
  },
} satisfies ExportedHandler<Bindings>;
