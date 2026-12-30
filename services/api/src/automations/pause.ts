import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { automationPause } from "../db/schema.ts";

// Runs a scheduled job unless an administrator paused it; a paused job returns
// null, the "nothing ran" result of recordRun. Fails closed: when the pause
// cannot be read, the job does not run and the error is reported.
export async function unlessPaused<T>(db: () => Db, key: string, job: () => Promise<T>): Promise<T | null> {
  const [paused] = await db().select({ key: automationPause.key }).from(automationPause).where(eq(automationPause.key, key));
  if (paused) {
    console.log("automation paused", key);
    return null;
  }
  return job();
}
