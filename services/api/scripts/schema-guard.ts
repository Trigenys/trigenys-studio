// Deploy-time schema guard, run by `npm run check` (the Workers Builds build
// command). A merge to the production branch deploys the Worker; this refuses
// the build, so the previous version keeps serving, when the production
// database has not applied every migration this version ships. The AppFactory
// infrastructure workflow migrates, then triggers a new build that passes.
//
// Fails only on positive evidence ("behind"). No readiness answer, or one
// without the migrations field (a version older than this guard), only warns:
// a production outage must never block the deployment of its fix.
// Escape hatch: SCHEMA_GUARD=off (logged). Local runs are a no-op.
import { readFileSync } from "node:fs";
import { journalEntries, missingMigrations, type JournalEntry } from "../src/db/migration-state.ts";

export type GuardDecision = { ok: boolean; message: string };

export function decide(entries: readonly JournalEntry[], readiness: unknown): GuardDecision {
  const migrations = (readiness as { migrations?: { latestAppliedAt?: unknown } } | null)?.migrations;
  const latest = migrations?.latestAppliedAt;
  if (typeof latest !== "number") return { ok: true, message: "WARN schema state not reported by production; guard skipped" };
  const missing = missingMigrations(entries, latest);
  if (missing.length === 0) return { ok: true, message: `schema current (latest applied ${latest})` };
  return {
    ok: false,
    message:
      `production database is behind this version: missing ${missing.map((m) => m.tag).join(", ")}. ` +
      "Apply them through the AppFactory infrastructure workflow (it redeploys once migrated), or set SCHEMA_GUARD=off to override.",
  };
}

export function productionUrl(wranglerConfig: string): string {
  const match = /"AUTH_BASE_URL"\s*:\s*"(https:\/\/[^"]+)"/.exec(wranglerConfig);
  if (!match?.[1]) throw new Error("AUTH_BASE_URL not found in wrangler.production.jsonc");
  return match[1].replace(/\/$/, "");
}

async function main(env: NodeJS.ProcessEnv): Promise<number> {
  if (env.WORKERS_CI !== "1") return log("schema guard: not a Workers Build, skipped");
  const branch = env.SCHEMA_GUARD_BRANCH ?? "main";
  if (env.WORKERS_CI_BRANCH && env.WORKERS_CI_BRANCH !== branch) return log(`schema guard: branch ${env.WORKERS_CI_BRANCH} is not ${branch}, skipped`);
  if (env.SCHEMA_GUARD === "off") return log("WARN schema guard: disabled by SCHEMA_GUARD=off");

  const entries = journalEntries(JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")));
  const url = `${env.SCHEMA_GUARD_URL ?? productionUrl(readFileSync("wrangler.production.jsonc", "utf8"))}/health/ready`;
  const readiness = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } })
    .then((res) => res.json())
    .catch((error: unknown) => {
      console.warn(`WARN schema guard: ${url} unreadable (${error instanceof Error ? error.message : "error"})`);
      return null;
    });
  const decision = decide(entries, readiness);
  if (decision.ok) return log(`schema guard: ${decision.message}`);
  console.error(`schema guard: ${decision.message}`);
  return 1;
}

function log(message: string): number {
  console.log(message);
  return 0;
}

if (process.argv[1]?.endsWith("schema-guard.ts")) process.exitCode = await main(process.env);
