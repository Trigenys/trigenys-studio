import { z } from "@hono/zod-openapi";
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { CI_STATES, deliverable, type DeliverablePullRequest } from "../db/schema.ts";
import type { Bindings } from "../env.ts";

/** Read-only capability of the shared AppFactory broker, which owns the GitHub
 * identity and decides which repositories may be read. */
export interface PullRequestCiBinding {
  readPullRequestCi?(repository: string, number: number): Promise<unknown>;
}

const ReadSchema = z.object({
  status: z.literal("ok"),
  repository: z.string(),
  number: z.number().int(),
  // The state is that of the current head commit, never of an older one.
  headSha: z.string().regex(/^[0-9a-f]{40}$/),
  ci: z.enum(CI_STATES),
});

const PARALLEL = 5;
const DEADLINE_MS = 15_000;

/** Current CI state of each pull request. Whatever cannot be verified (broker
 * absent or too old, refusal, timeout, answer about something else) is
 * `pending`: an earlier green is never kept on trust. Never throws. */
export async function readCi(
  env: Pick<Bindings, "ROADMAP_BROKER"> | undefined,
  prs: DeliverablePullRequest[],
  deadlineMs = DEADLINE_MS,
): Promise<DeliverablePullRequest[]> {
  const broker = env?.ROADMAP_BROKER;
  const out = prs.map((p) => ({ ...p, ci: "pending" as DeliverablePullRequest["ci"] }));
  if (!broker || !out.length) return out;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(null);
    }, deadlineMs);
  });
  const read = async (p: DeliverablePullRequest) => {
    try {
      // An RPC stub answers to any name: a missing method only shows up as a rejected call.
      const raw = await Promise.race([broker.readPullRequestCi?.(p.repository, p.number), deadline]);
      const r = ReadSchema.safeParse(raw);
      if (r.success && r.data.number === p.number && r.data.repository.toLowerCase() === p.repository.toLowerCase()) p.ci = r.data.ci;
    } catch {
      // Stays pending.
    }
  };
  try {
    for (let i = 0; i < out.length && !expired; i += PARALLEL) await Promise.all(out.slice(i, i + PARALLEL).map(read));
  } finally {
    clearTimeout(timer);
  }
  return out;
}

/** Stores what was just read. A CI state is an observation, not an edit of the
 * evidence: revision, author and sign-offs are untouched. The version guard
 * drops the result if the list changed meanwhile; an accepted deliverable stays frozen. */
export async function refreshCi(env: Bindings | undefined, db: Db, id: string): Promise<void> {
  const [row] = await db.select().from(deliverable).where(eq(deliverable.id, id));
  if (!row || row.status === "accepted" || !row.pullRequests.length) return;
  const pullRequests = await readCi(env, row.pullRequests);
  if (pullRequests.every((p, i) => p.ci === row.pullRequests[i]!.ci)) return;
  await db
    .update(deliverable)
    .set({ pullRequests })
    .where(and(eq(deliverable.id, id), eq(deliverable.version, row.version), ne(deliverable.status, "accepted")));
}
