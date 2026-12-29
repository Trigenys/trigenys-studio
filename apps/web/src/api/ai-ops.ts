import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screens 10 and 11: what the assistant did and what it cost in tokens, then the
// Worker's scheduled jobs. Both are read-only: nothing here pauses or runs a job.

export type AiOperations = components["schemas"]["AiOperations"];
export type AiRecent = AiOperations["recent"][number];
export type AiStatus = AiRecent["status"];
export type Automation = components["schemas"]["Automation"];
export type AutomationRun = components["schemas"]["AutomationRun"];

export const AI_WINDOWS = [7, 30, 90] as const;
export const DEFAULT_AI_WINDOW = 30;

export function useAiOperations(days: number, enabled = true) {
  return useQuery<AiOperations, ApiError>({
    queryKey: ["ai-operations", days],
    enabled,
    // Switching the window keeps the previous figures on screen until the next land.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => unwrap(await api.GET("/ai/operations", { params: { query: { days } }, signal })),
  });
}

export function useAutomations(enabled = true) {
  return useQuery<Automation[], ApiError>({
    queryKey: ["automations"],
    enabled,
    queryFn: async ({ signal }) => unwrap(await api.GET("/automations", { signal })),
  });
}

/** What the assistant was asked to do. An unknown action still shows, by its id. */
export const AI_ACTIONS: Record<string, string> = {
  propose: "Proposer un texte",
  fix: "Corriger la version",
  summarize: "Synthétiser",
  adapt: "Décliner sur un canal",
};
export const aiActionLabel = (action: string) => AI_ACTIONS[action] ?? action;

export const AI_STATUS: Record<AiStatus, { label: string; tone: "warn" | "success" | "neutral" }> = {
  proposed: { label: "À décider", tone: "warn" },
  accepted: { label: "Acceptée", tone: "success" },
  dismissed: { label: "Écartée", tone: "neutral" },
};

/**
 * Every day of the window, oldest first, with the activity the Worker reported
 * (days without any interaction are absent from byDay and count zero here).
 */
export function fillDays(ops: Pick<AiOperations, "window" | "byDay">): AiOperations["byDay"] {
  const known = new Map(ops.byDay.map((d) => [d.day, d]));
  const end = new Date(ops.window.to);
  const days: AiOperations["byDay"] = [];
  for (let i = ops.window.days - 1; i >= 0; i--) {
    const day = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - i)).toISOString().slice(0, 10);
    days.push(known.get(day) ?? { day, interactions: 0, tokens: 0 });
  }
  return days;
}

const RUNS_PAGE = 50;

/** GET /automations/runs (global admin): finished runs, newest first, kept 14 days. */
export function useAutomationRuns(filters: { key?: string; outcome?: AutomationRun["outcome"] }, enabled = true) {
  return useInfiniteQuery<AutomationRun[], ApiError, { pages: AutomationRun[][] }, readonly unknown[], PageCursor | undefined>({
    queryKey: ["automations", "runs", filters],
    enabled,
    initialPageParam: undefined,
    getNextPageParam: (last) => nextCursor(last, RUNS_PAGE, (r) => r.startedAt),
    queryFn: async ({ pageParam, signal }) =>
      unwrap(
        await api.GET("/automations/runs", {
          params: { query: { key: filters.key || undefined, outcome: filters.outcome, limit: RUNS_PAGE, ...pageParam } },
          signal,
        }),
      ),
  });
}

/* ------------------------------------------------------------ automations -- */

type JobMeta = {
  label: string;
  /** What one run does, in the team's words. */
  does: string;
  /** What it leaves behind once it ran. */
  effect: string;
  /** Connector kind it relies on (see Audit & intégrations). */
  connector?: string;
  /** Service named in the label, for its logo. */
  brand?: string;
};

// What each Worker job does for Studio. An unknown key still shows, by the API's label.
export const JOBS: Record<string, JobMeta> = {
  "publishing.dispatch": {
    label: "File de publication",
    does: "Envoie au connecteur de publication les posts approuvés arrivés à leur heure.",
    effect: "Publications envoyées ou en échec",
    connector: "publisher",
  },
  "alerts.reconcile": {
    label: "Rapprochement des alertes",
    does: "Ouvre ou résout les alertes selon l'état réel des tâches et des publications, après la file de publication.",
    effect: "Alertes ouvertes ou résolues",
  },
  "metrics.refresh": {
    label: "Mesures d'audience vérifiées",
    does: "Relève par lots les performances des contenus publiés.",
    effect: "Mesures mises à jour",
    connector: "metrics",
  },
  "directory.sync": {
    label: "Annuaire Trigenys Auth",
    does: "Aligne les membres de Studio sur l'annuaire Trigenys Auth.",
    effect: "Membres synchronisés",
  },
  "roadmaps.refresh": {
    label: "Roadmaps AppFactory",
    does: "Recharge les plans, phases et jalons des produits depuis AppFactory.",
    effect: "Roadmaps rafraîchies",
  },
  "roadmaps.reconcile": {
    label: "Rapprochement GitHub",
    brand: "github",
    does: "Compare les tickets GitHub aux roadmaps et relève les écarts.",
    effect: "Écarts de rapprochement",
  },
  "workflows.probe": {
    label: "Pré-vol des workflows",
    does: "Vérifie que les workflows approuvés pourraient être déclenchés, sans en lancer aucun.",
    effect: "Rapport de pré-vol (journal du Worker)",
  },
};

export const jobMeta = (job: Automation): JobMeta => JOBS[job.key] ?? { label: job.label, does: "Tâche planifiée du Worker.", effect: "Non décrit" };

export const JOB_STATE: Record<Automation["state"], { label: string; tone: "success" | "warn" | "neutral"; hint: string }> = {
  active: { label: "Active", tone: "success", hint: "S'exécute à chaque échéance." },
  probe: { label: "Sonde", tone: "warn", hint: "Vérifie seulement la connexion : aucune écriture." },
  disabled: { label: "Désactivée", tone: "neutral", hint: "Ne s'exécute pas : non configurée sur ce déploiement." },
};

/** Jobs needing a look first: off, probing, or running on a simulated connector. */
export const attention = (job: Automation) => (job.state === "disabled" ? 0 : job.state === "probe" ? 1 : job.mode === "mock" ? 2 : 3);

/** The Worker describes schedules in plain English; say them in French. */
export function scheduleLabel(schedule: string): string {
  const s = schedule.trim().toLowerCase();
  const batched = /\(batched\)/.test(s);
  const base = s.replace(/\s*\(batched\)\s*/, "");
  const every = /^every (\d+) minutes?$/.exec(base);
  const text = every ? `Toutes les ${every[1]} minutes` : base === "hourly" ? "Toutes les heures" : base === "daily" ? "Chaque jour" : schedule;
  return batched ? `${text}, par lots` : text;
}

const rtf = new Intl.RelativeTimeFormat("fr-FR", { numeric: "auto" });
const STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** « il y a 4 minutes », « hier »… ; under a minute reads « à l'instant ». */
export function relativeTime(iso: string, now = Date.now()): string {
  const delta = new Date(iso).getTime() - now;
  for (const [unit, ms] of STEPS) {
    if (Math.abs(delta) >= ms) return rtf.format(Math.round(delta / ms), unit);
  }
  return "à l'instant";
}
