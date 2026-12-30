import type { Page, Request, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type AiOperations = components["schemas"]["AiOperations"];
type Automation = components["schemas"]["Automation"];

const LAUNCH = "11111111-1111-4111-8111-111111111111";
const EDITO = "22222222-2222-4222-8222-222222222222";
const PRECIS = "33333333-3333-4333-8333-333333333333";

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Recent interventions: every action, both models, all three decisions, a removed account. */
export const aiRecent: AiOperations["recent"] = [
  {
    id: "r0000001-0000-4000-8000-000000000001",
    taskId: LAUNCH,
    taskTitle: "Lancement Insight sur LinkedIn",
    productId: "insight",
    action: "adapt",
    model: "claude-sonnet-5-5",
    status: "proposed",
    tokensIn: 1840,
    tokensOut: 620,
    actor: { id: "u-operator", name: "Opératrice" },
    createdAt: ago(4 * MIN),
  },
  {
    id: "r0000001-0000-4000-8000-000000000002",
    taskId: EDITO,
    taskTitle: "Édito de novembre",
    productId: "insight",
    action: "fix",
    model: "claude-haiku-5-5",
    status: "accepted",
    tokensIn: 920,
    tokensOut: 410,
    actor: { id: "u-operator", name: "Opératrice" },
    createdAt: ago(3 * HOUR),
  },
  {
    id: "r0000001-0000-4000-8000-000000000003",
    taskId: EDITO,
    taskTitle: "Édito de novembre",
    productId: "insight",
    action: "propose",
    model: "claude-sonnet-5-5",
    status: "dismissed",
    tokensIn: 2400,
    tokensOut: 1300,
    actor: { id: "u-reviewer", name: "Relecteur" },
    createdAt: ago(DAY + 2 * HOUR),
  },
  {
    id: "r0000001-0000-4000-8000-000000000004",
    taskId: PRECIS,
    taskTitle: "Précis : étude de cas traduction",
    productId: "precis",
    action: "summarize",
    model: "claude-haiku-5-5",
    status: "accepted",
    tokensIn: 3100,
    tokensOut: 540,
    actor: null,
    createdAt: ago(3 * DAY),
  },
  {
    id: "r0000001-0000-4000-8000-000000000005",
    taskId: PRECIS,
    taskTitle: "Précis : étude de cas traduction",
    productId: "precis",
    action: "propose",
    model: "claude-sonnet-5-5",
    status: "proposed",
    tokensIn: 2050,
    tokensOut: 980,
    actor: { id: "u-operator", name: "Opératrice" },
    createdAt: ago(5 * DAY),
  },
];

/** A window ending today, with a few idle days so the chart shows real gaps. */
export function aiOperations(days: number): AiOperations {
  const to = new Date();
  const byDay: AiOperations["byDay"] = [];
  for (let i = days - 1; i >= 0; i--) {
    if (i % 4 === 2) continue; // idle days are absent, like the Worker reports them
    const interactions = 1 + ((i * 7) % 6);
    byDay.push({
      day: new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() - i)).toISOString().slice(0, 10),
      interactions,
      tokens: interactions * 1650 + (i % 3) * 400,
    });
  }
  const interactions = byDay.reduce((a, d) => a + d.interactions, 0);
  const tokens = byDay.reduce((a, d) => a + d.tokens, 0);
  const proposed = 2;
  const accepted = Math.round((interactions - proposed) * 0.7);
  const dismissed = interactions - proposed - accepted;
  const tokensIn = Math.round(tokens * 0.72);
  const sonnet = Math.round(interactions * 0.6);
  return {
    window: { from: new Date(to.getTime() - days * DAY).toISOString(), to: to.toISOString(), days },
    totals: {
      interactions,
      byStatus: { proposed, accepted, dismissed },
      acceptanceRate: accepted / (accepted + dismissed),
      tokensIn,
      tokensOut: tokens - tokensIn,
    },
    byModel: [
      {
        model: "claude-haiku-5-5",
        interactions: interactions - sonnet,
        tokensIn: Math.round(tokensIn * 0.3),
        tokensOut: Math.round((tokens - tokensIn) * 0.3),
      },
      {
        model: "claude-sonnet-5-5",
        interactions: sonnet,
        tokensIn: tokensIn - Math.round(tokensIn * 0.3),
        tokensOut: tokens - tokensIn - Math.round((tokens - tokensIn) * 0.3),
      },
    ],
    byAction: [
      { action: "propose", interactions: Math.round(interactions * 0.4), accepted: Math.round(interactions * 0.22) },
      { action: "fix", interactions: Math.round(interactions * 0.3), accepted: Math.round(interactions * 0.27) },
      { action: "adapt", interactions: Math.round(interactions * 0.2), accepted: Math.round(interactions * 0.12) },
      {
        action: "summarize",
        interactions: interactions - Math.round(interactions * 0.4) - Math.round(interactions * 0.3) - Math.round(interactions * 0.2),
        accepted: 1,
      },
    ],
    byDay,
    recent: aiRecent,
  };
}

/** The Worker's seven jobs, in the states a partly configured deployment reports. */
export const automations: Automation[] = [
  { key: "publishing.dispatch", label: "Publishing queue", schedule: "every 5 minutes", state: "active", mode: "mock", lastActivityAt: ago(6 * MIN), paused: null, runnable: true },
  { key: "alerts.reconcile", label: "Alerts reconcile", schedule: "every 5 minutes", state: "active", mode: null, lastActivityAt: ago(2 * MIN), paused: null, runnable: true },
  { key: "metrics.refresh", label: "Verified metrics", schedule: "every 5 minutes (batched)", state: "active", mode: "live", lastActivityAt: ago(40 * MIN), paused: null, runnable: false },
  { key: "directory.sync", label: "Directory sync", schedule: "hourly", state: "disabled", mode: null, lastActivityAt: null, paused: null, runnable: false },
  { key: "roadmaps.refresh", label: "Roadmaps refresh", schedule: "hourly", state: "active", mode: null, lastActivityAt: ago(25 * MIN), paused: null, runnable: false },
  { key: "roadmaps.reconcile", label: "GitHub reconcile", schedule: "hourly", state: "active", mode: null, lastActivityAt: ago(DAY), paused: null, runnable: false },
  { key: "workflows.probe", label: "Workflows preflight", schedule: "hourly", state: "probe", mode: null, lastActivityAt: null, paused: null, runnable: false },
];

export async function mockAiOps(page: Page, { status = 200, empty = false }: { status?: 200 | 503; empty?: boolean } = {}) {
  const requests: Request[] = [];
  const state = { status };
  const json = (route: Route, code: number, body: unknown) =>
    route.request().resourceType() === "document"
      ? route.continue()
      : route.fulfill({ status: code, contentType: code >= 400 ? "application/problem+json" : "application/json", body: JSON.stringify(body) });
  await page.route(/\/ai\/operations(\?.*)?$/, (route) => {
    requests.push(route.request());
    if (state.status !== 200) return json(route, state.status, { type: "about:blank", title: "Reporting unavailable", status: state.status });
    const days = Number(new URL(route.request().url()).searchParams.get("days") ?? 30);
    const ops = aiOperations(days);
    return json(
      route,
      200,
      empty
        ? {
            ...ops,
            totals: { interactions: 0, byStatus: {}, acceptanceRate: null, tokensIn: 0, tokensOut: 0 },
            byModel: [],
            byAction: [],
            byDay: [],
            recent: [],
          }
        : ops,
    );
  });
  return {
    requests,
    setStatus: (next: 200 | 503) => {
      state.status = next;
    },
  };
}

/**
 * Admin only: registered after mockApi({ admin: true }) so it wins over the empty default.
 * Pause, resume and run behave like the Worker's; returns the commands received.
 */
export async function mockAutomations(page: Page, jobs: Automation[] = automations) {
  const state = jobs.map((job) => ({ ...job }));
  const calls: { key: string; action: string; body: unknown; idempotencyKey: string | undefined }[] = [];
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status >= 400 ? "application/problem+json" : "application/json", body: JSON.stringify(body) });
  const problem = (route: Route, status: number, title: string) => json(route, status, { type: "about:blank", title, status });
  await page.route(/\/automations$/, (route) => (route.request().resourceType() === "document" ? route.continue() : json(route, 200, state)));
  await page.route(/\/automations\/[^/]+\/(pause|resume|run)$/, (route) => {
    const request = route.request();
    const [, key, action] = /\/automations\/([^/]+)\/(pause|resume|run)$/.exec(new URL(request.url()).pathname)!;
    const body = request.postData() ? (request.postDataJSON() as { reason?: string }) : null;
    calls.push({ key: key!, action: action!, body, idempotencyKey: request.headers()["idempotency-key"] });
    const job = state.find((j) => j.key === key);
    if (!job) return problem(route, 404, "Unknown automation");
    const runsLocally = jobs.find((j) => j.key === key)!.runnable;
    if (action === "run") {
      if (!runsLocally) return problem(route, 422, "Not runnable on demand");
      if (job.paused) return problem(route, 409, "Automation paused");
      return json(route, 200, { key, report: {} });
    }
    if (action === "pause") job.paused ??= { at: ago(0), by: { id: "user-1", name: "Awa Ndiaye" }, reason: body?.reason ?? null };
    else job.paused = null;
    job.runnable = !job.paused && runsLocally;
    return json(route, 200, job);
  });
  return calls;
}

type AutomationRun = components["schemas"]["AutomationRun"];

function run(index: number, key: string, label: string, startedMinAgo: number, durationMs: number, error: string | null = null): AutomationRun {
  const startedAt = ago(startedMinAgo * MIN);
  return {
    id: `a0000001-0000-4000-8000-${String(index).padStart(12, "0")}`,
    key,
    label,
    startedAt,
    finishedAt: new Date(Date.parse(startedAt) + durationMs).toISOString(),
    durationMs,
    outcome: error === null ? "success" : "failure",
    error,
  };
}

/** Newest first, like the Worker returns them: three jobs, one failure. */
export const automationRuns = (): AutomationRun[] => [
  run(1, "alerts.reconcile", "Alerts reconcile", 2, 340),
  run(2, "publishing.dispatch", "Publishing queue", 6, 1_820),
  run(3, "alerts.reconcile", "Alerts reconcile", 7, 290),
  run(4, "metrics.refresh", "Verified metrics", 40, 61_000, "Provider timed out after 60 s"),
];

/** Applies the key, outcome, (before, beforeId) and limit filters; returns the requested URLs. */
export async function mockAutomationRuns(page: Page, runs: AutomationRun[] = automationRuns()) {
  const requests: URL[] = [];
  await page.route(/\/automations\/runs(\?.*)?$/, (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    const url = new URL(route.request().url());
    requests.push(url);
    const { key, outcome, before, beforeId, limit } = Object.fromEntries(url.searchParams);
    const rows = runs
      .filter((r) => (!key || r.key === key) && (!outcome || r.outcome === outcome) && (!before || r.startedAt < before || (!!beforeId && r.startedAt === before && r.id < beforeId)))
      .slice(0, Number(limit ?? 50));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  });
  return requests;
}
