import { lt } from "drizzle-orm";
import { createDb, type Db } from "../db/client.ts";
import { automationRun, type AutomationOutcome } from "../db/schema.ts";
import type { Bindings } from "../env.ts";
import { unlessPaused } from "./pause.ts";

export const RUN_RETENTION_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

// First line only (a failed query puts its parameters on the next ones),
// without credentials embedded in a URL.
export function runError(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return (message.split("\n")[0] ?? "").replace(/\/\/[^/\s@]+@/g, "//***@").slice(0, 200);
}

// Runs a job and records how it ended. The job's result and error pass
// through unchanged, and a recording failure never fails the job. A job that
// returns null was skipped by configuration: nothing ran, nothing is written.
export async function recordRun<T>(db: () => Db, key: string, job: () => Promise<T>): Promise<T> {
  const startedAt = new Date();
  const save = async (outcome: AutomationOutcome, error: string | null) => {
    try {
      await db().insert(automationRun).values({ key, startedAt, finishedAt: new Date(), outcome, error });
    } catch (e) {
      console.error("automation run not recorded", key, runError(e));
    }
  };
  let result: T;
  try {
    result = await job();
  } catch (e) {
    await save("failure", runError(e));
    throw e;
  }
  if (result !== null) await save("success", null);
  return result;
}

const dbOf = (env: Bindings): Db => {
  if (!env.HYPERDRIVE) throw new Error("HYPERDRIVE binding is required to record automation runs");
  return createDb(env.HYPERDRIVE.connectionString);
};

// A scheduled job: skipped while an administrator paused it, recorded otherwise.
export const recorded = <T>(env: Bindings, key: string, job: () => Promise<T>) =>
  recordRun(() => dbOf(env), key, () => unlessPaused(() => dbOf(env), key, job));

// The same pause for the hourly probes, which are logged and not recorded.
export const pausable = <T>(env: Bindings, key: string, job: () => Promise<T>) => unlessPaused(() => dbOf(env), key, job);

export async function deleteOldRuns(db: Db, now = new Date()): Promise<void> {
  await db.delete(automationRun).where(lt(automationRun.startedAt, new Date(now.getTime() - RUN_RETENTION_DAYS * DAY)));
}

export async function pruneRuns(env: Bindings): Promise<void> {
  try {
    await deleteOldRuns(dbOf(env));
  } catch (e) {
    console.error("automation runs not pruned", runError(e));
  }
}
