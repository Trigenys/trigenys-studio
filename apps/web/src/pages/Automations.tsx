import { BrandLogo } from "../components/BrandLogo";
import type { Me } from "@trigenys/studio-contracts";
import { useId, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { CONNECTORS } from "../api/governance";
import {
  JOB_STATE,
  attention,
  jobMeta,
  relativeTime,
  scheduleLabel,
  useAutomationRuns,
  useAutomations,
  usePauseAutomation,
  useResumeAutomation,
  useRunAutomation,
  type Automation,
  type AutomationRun,
} from "../api/ai-ops";
import { idempotencyKey, type ApiError } from "../api/client";
import { ChevronRightIcon, WorkflowIcon } from "../components/icons";
import { getPermissions } from "../components/shell/nav-config";
import { UrlTabs } from "../components/DemoKit";
import { DataTable, Dialog, Drawer, EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, type DataColumn } from "../components/ui";

// Screen 11 « Automatisations »: the jobs the Worker runs on its own, each read
// as a small flow (trigger, condition, connector, effect) and inspectable in a
// drawer. `state` comes from the deployment's configuration and is shown as such;
// a pause is an administrator's decision on top of it, not a change of that state.

const stampFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit", second: "2-digit" });

const MODE: Record<NonNullable<Automation["mode"]>, { label: string; tone: "success" | "warn" }> = {
  live: { label: "Connecteur réel", tone: "success" },
  mock: { label: "Connecteur simulé", tone: "warn" },
};

const sortJobs = (jobs: readonly Automation[]) =>
  [...jobs].sort((a, b) => attention(a) - attention(b) || jobMeta(a).label.localeCompare(jobMeta(b).label, "fr"));

const connectorLabel = (job: Automation) => {
  const c = jobMeta(job).connector;
  if (!c) return null;
  const brand = CONNECTORS[c]?.brand;
  return <>{brand ? <BrandLogo brand={brand} size={16} /> : null}{CONNECTORS[c]?.label ?? c}</>;
};

const jobLabel = (job: Automation) => {
  const { brand, label } = jobMeta(job);
  return <>{brand ? <BrandLogo brand={brand} size={16} /> : null}{label}</>;
};

/** The configured state, plus the pause when there is one. */
function StateBadges({ job }: { job: Automation }) {
  return (
    <span className="auto-badges">
      {job.paused ? <StatusBadge tone="warn">En pause</StatusBadge> : null}
      <StatusBadge tone={JOB_STATE[job.state].tone}>{JOB_STATE[job.state].label}</StatusBadge>
    </span>
  );
}

const STRUCTURE_COLUMNS: DataColumn<Automation>[] = [
  { id: "key", header: "Identifiant", render: (j) => <span className="ds-mono">{j.key}</span> },
  { id: "label", header: "Tâche", sortValue: (j) => jobMeta(j).label, render: (j) => <strong>{jobLabel(j)}</strong> },
  { id: "trigger", header: "Déclencheur", render: (j) => scheduleLabel(j.schedule) },
  { id: "connector", header: "Connecteur", render: (j) => connectorLabel(j) ?? <span className="muted">Aucun</span> },
  { id: "effect", header: "Effet", render: (j) => jobMeta(j).effect },
  { id: "state", header: "État", sortValue: (j) => attention(j), render: (j) => <StateBadges job={j} /> },
];

const RUN_COLUMNS: DataColumn<Automation>[] = [
  { id: "label", header: "Tâche", sortValue: (j) => jobMeta(j).label, render: (j) => <strong>{jobLabel(j)}</strong> },
  { id: "last", header: "Dernier effet", sortValue: (j) => j.lastActivityAt ?? "", render: (j) => <LastEffect at={j.lastActivityAt} /> },
  { id: "mode", header: "Connecteur", render: (j) => (j.mode ? <StatusBadge tone={MODE[j.mode].tone}>{MODE[j.mode].label}</StatusBadge> : <span className="muted">Aucun</span>) },
  { id: "state", header: "État", render: (j) => <StateBadges job={j} /> },
];

export function AutomationsPage({ me }: { me: Me }) {
  const permitted = getPermissions(me).roadmapAdmin;
  const [params, setParams] = useSearchParams();
  const jobs = useAutomations(permitted);
  if (!permitted) return <Navigate to="/today" replace />;

  const tab = params.get("tab");
  const selected = jobs.data?.find((j) => j.key === params.get("job")) ?? null;
  const select = (key: string | null) => {
    const next = new URLSearchParams(params);
    if (key) next.set("job", key);
    else next.delete("job");
    setParams(next, { replace: true });
  };

  return (
    <article className="auto-page" aria-labelledby="auto-title">
      <PageHeader title={<span id="auto-title">Automatisations</span>} />
      <p className="org-intro">
        Les tâches que le Worker exécute seul, à heure fixe. Ouvrez-en une pour la mettre en pause, la reprendre ou la lancer quand elle n'appelle aucun service
        externe. Les connecteurs dont elles dépendent se vérifient dans <Link to="/governance?tab=integrations">Audit & intégrations</Link>.
      </p>

      {jobs.isPending ? <SkeletonStack rows={4} /> : null}
      {jobs.isError ? <ErrorState error={jobs.error} retry={() => void jobs.refetch()} /> : null}
      {jobs.data && jobs.data.length === 0 ? (
        <EmptyState title="Aucune tâche planifiée" description="Ce déploiement du Worker n'annonce aucune automatisation." />
      ) : null}
      {jobs.data && jobs.data.length > 0 ? (
        <>
          <Summary jobs={jobs.data} />
          <UrlTabs
            ariaLabel="Vues des automatisations"
            tabs={[
              {
                id: "flows",
                label: "Flux",
                content: (
                  <ul className="auto-grid" aria-label="Tâches planifiées">
                    {sortJobs(jobs.data).map((job) => (
                      <li key={job.key}>
                        <JobCard job={job} onOpen={() => select(job.key)} />
                      </li>
                    ))}
                  </ul>
                ),
              },
              // Rendered only when active: a hidden panel would duplicate every job label.
              {
                id: "table",
                label: "Vue structurée",
                content:
                  tab === "table" ? (
                    <DataTable ariaLabel="Automatisations, vue structurée" columns={STRUCTURE_COLUMNS} rows={sortJobs(jobs.data)} rowKey={(j) => j.key} stackable />
                  ) : null,
              },
              {
                id: "runs",
                label: "Exécutions & journaux",
                content:
                  tab === "runs" ? (
                    <>
                      <DataTable ariaLabel="Dernier effet de chaque tâche" columns={RUN_COLUMNS} rows={sortJobs(jobs.data)} rowKey={(j) => j.key} stackable />
                      <RunHistory jobs={jobs.data} />
                    </>
                  ) : null,
              },
            ]}
          />
        </>
      ) : null}

      <Drawer open={selected !== null} onClose={() => select(null)} title={selected ? jobLabel(selected) : "Automatisation"} className="auto-drawer">
        {selected ? <Inspector key={selected.key} job={selected} /> : null}
      </Drawer>
    </article>
  );
}

const OUTCOME: Record<AutomationRun["outcome"], { label: string; tone: "success" | "danger" }> = {
  success: { label: "Réussie", tone: "success" },
  failure: { label: "Échec", tone: "danger" },
};

const durationLabel = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1).replace(".", ",")} s` : `${Math.round(ms / 60_000)} min`);

/** GET /automations/runs: every finished run of the last 14 days, filtered in the URL. */
function RunHistory({ jobs }: { jobs: readonly Automation[] }) {
  const [params, setParams] = useSearchParams();
  const key = params.get("runKey") ?? "";
  const outcomeParam = params.get("outcome");
  const outcome = outcomeParam === "success" || outcomeParam === "failure" ? outcomeParam : undefined;
  const runs = useAutomationRuns({ key: key || undefined, outcome });
  const rows = useMemo(() => (runs.data?.pages ?? []).flat(), [runs.data]);
  const ids = useId();
  const labelOf = (run: AutomationRun) => {
    const job = jobs.find((j) => j.key === run.key);
    return job ? jobMeta(job).label : run.label;
  };
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const columns: DataColumn<AutomationRun>[] = [
    {
      id: "startedAt",
      header: "Début",
      render: (r) => (
        <time dateTime={r.startedAt} title={stampFmt.format(new Date(r.startedAt))}>
          {relativeTime(r.startedAt)}
        </time>
      ),
    },
    { id: "label", header: "Tâche", render: (r) => <strong>{labelOf(r)}</strong> },
    { id: "duration", header: "Durée", render: (r) => <span className="ds-mono">{durationLabel(r.durationMs)}</span> },
    { id: "outcome", header: "Résultat", render: (r) => <StatusBadge tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</StatusBadge> },
    { id: "error", header: "Erreur", render: (r) => (r.error ? <span className="auto-run-error">{r.error}</span> : <span className="muted">Aucune</span>) },
  ];
  return (
    <section className="auto-runs" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="auto-runs-title">
        Historique des exécutions
      </h2>
      <div className="auto-runs-filters">
        <div className="set-field">
          <label htmlFor={`${ids}-key`}>Tâche</label>
          <select id={`${ids}-key`} value={key} onChange={(e) => set("runKey", e.target.value)}>
            <option value="">Toutes</option>
            {sortJobs(jobs).map((j) => (
              <option key={j.key} value={j.key}>
                {jobMeta(j).label}
              </option>
            ))}
          </select>
        </div>
        <div className="set-field">
          <label htmlFor={`${ids}-outcome`}>Résultat</label>
          <select id={`${ids}-outcome`} value={outcome ?? ""} onChange={(e) => set("outcome", e.target.value)}>
            <option value="">Tous</option>
            <option value="success">Réussies</option>
            <option value="failure">Échecs</option>
          </select>
        </div>
      </div>
      {runs.isPending ? <SkeletonStack rows={4} label="Chargement des exécutions" /> : null}
      {runs.isError ? <ErrorState error={runs.error} retry={() => void runs.refetch()} /> : null}
      {runs.isSuccess && rows.length === 0 ? (
        <EmptyState
          title="Aucune exécution enregistrée"
          description={key || outcome ? "Aucune exécution ne correspond à ces filtres." : "Les exécutions sont enregistrées depuis peu et conservées 14 jours."}
        />
      ) : null}
      {rows.length > 0 ? <DataTable ariaLabel="Exécutions terminées" columns={columns} rows={rows} rowKey={(r) => r.id} stackable /> : null}
      {runs.hasNextPage ? (
        <button type="button" className="btn btn-sm auto-runs-more" disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
          {runs.isFetchingNextPage ? "Chargement…" : "Afficher les exécutions plus anciennes"}
        </button>
      ) : null}
      <p className="auto-note">Chaque exécution terminée est conservée 14 jours. Une tâche ignorée par configuration n'est pas enregistrée.</p>
    </section>
  );
}

function Summary({ jobs }: { jobs: readonly Automation[] }) {
  // A paused job is counted as paused only: it runs on no schedule, whatever it is configured for.
  const n = (state: Automation["state"]) => jobs.filter((j) => j.state === state && !j.paused).length;
  const mocked = jobs.filter((j) => j.mode === "mock" && j.state !== "disabled").length;
  const paused = jobs.filter((j) => j.paused).length;
  const parts = [
    paused ? `${paused} en pause` : null,
    `${n("active")} active${n("active") > 1 ? "s" : ""}`,
    n("probe") ? `${n("probe")} en sonde` : null,
    n("disabled") ? `${n("disabled")} désactivée${n("disabled") > 1 ? "s" : ""}` : null,
    mocked ? `${mocked} sur connecteur simulé` : null,
  ].filter(Boolean);
  return (
    <p className="auto-summary" role="status">
      <strong>
        {jobs.length} tâche{jobs.length > 1 ? "s" : ""} planifiée{jobs.length > 1 ? "s" : ""}
      </strong>{" "}
      · {parts.join(" · ")}
    </p>
  );
}

function LastEffect({ at }: { at: string | null }) {
  if (!at) return <span className="muted">Non traçable</span>;
  return (
    <time dateTime={at} title={stampFmt.format(new Date(at))}>
      {relativeTime(at)}
    </time>
  );
}

function JobCard({ job, onOpen }: { job: Automation; onOpen: () => void }) {
  const meta = jobMeta(job);
  const doesId = useId();
  // The title is the button; its ::after stretches over the card so the whole
  // card stays clickable while the accessible name remains the visible title.
  return (
    <div className="auto-card" data-state={job.state}>
      <span className="auto-card-top">
        <span className="ds-mono auto-key">{job.key}</span>
        <StateBadges job={job} />
      </span>
      <h2 className="auto-card-title">
        <button type="button" className="auto-card-open" aria-haspopup="dialog" aria-describedby={doesId} onClick={onOpen}>
          {jobLabel(job)}
        </button>
      </h2>
      <span className="auto-card-does" id={doesId}>
        {meta.does}
      </span>
      <span className="auto-flow" aria-hidden="true">
        <span className="auto-flow-node">{scheduleLabel(job.schedule)}</span>
        <ChevronRightIcon size={14} className="auto-flow-arrow" />
        <span className="auto-flow-node">{meta.effect}</span>
      </span>
      <span className="auto-card-foot">
        <span>
          Dernier effet : <LastEffect at={job.lastActivityAt} />
        </span>
        {job.mode ? <StatusBadge tone={MODE[job.mode].tone}>{MODE[job.mode].label}</StatusBadge> : null}
      </span>
    </div>
  );
}

/** The job as a four-step flow, the way screen 11 draws a workflow. */
function Inspector({ job }: { job: Automation }) {
  const meta = jobMeta(job);
  const state = JOB_STATE[job.state];
  const connector = connectorLabel(job);
  const pause = usePauseAutomation(job.key);
  const resume = useResumeAutomation(job.key);
  const run = useRunAutomation(job.key);
  const [confirm, setConfirm] = useState<"pause" | "run" | null>(null);
  const [done, setDone] = useState<"paused" | "resumed" | "ran" | null>(null);
  const open = (which: "pause" | "run") => {
    pause.reset();
    run.reset();
    resume.reset();
    setDone(null);
    setConfirm(which);
  };
  const close = () => setConfirm(null);
  const succeeded = (what: "paused" | "resumed" | "ran") => {
    setDone(what);
    close();
  };
  return (
    <div className="auto-inspector">
      <p className="auto-inspector-lead">
        <WorkflowIcon size={16} className="auto-inspector-icon" />
        {meta.does}
      </p>
      <ol className="auto-steps" aria-label="Déroulé de la tâche">
        <li className="auto-step">
          <span className="auto-step-kicker ds-mono">01 · Déclencheur</span>
          <strong>{scheduleLabel(job.schedule)}</strong>
          <span className="muted">Horloge du Worker · {job.schedule}</span>
        </li>
        <li className="auto-step" data-state={job.state}>
          <span className="auto-step-kicker ds-mono">02 · Condition</span>
          <strong>
            <StateBadges job={job} />
          </strong>
          {job.paused ? (
            <span>
              Mise en pause {job.paused.by ? `par ${job.paused.by.name} ` : ""}le{" "}
              <time dateTime={job.paused.at}>{stampFmt.format(new Date(job.paused.at))}</time>.
              {job.paused.reason ? ` Motif : ${job.paused.reason}` : " Aucun motif indiqué."}
            </span>
          ) : null}
          <span className="muted">{job.paused ? `Ne s'exécute plus à ses échéances. Une fois reprise : ${state.hint.toLowerCase()}` : state.hint}</span>
        </li>
        <li className="auto-step">
          <span className="auto-step-kicker ds-mono">03 · Connecteur</span>
          {connector ? (
            <>
              <strong>{connector}</strong>
              {job.mode ? <StatusBadge tone={MODE[job.mode].tone}>{MODE[job.mode].label}</StatusBadge> : null}
              {job.mode === "mock" ? <span className="muted">Les effets sont simulés : rien ne sort de Studio.</span> : null}
            </>
          ) : (
            <span className="muted">Aucun : la tâche travaille sur les données de Studio.</span>
          )}
        </li>
        <li className="auto-step">
          <span className="auto-step-kicker ds-mono">04 · Effet</span>
          <strong>{meta.effect}</strong>
          <span className="muted">
            Dernier effet enregistré : <LastEffect at={job.lastActivityAt} />
          </span>
        </li>
      </ol>
      <dl className="auto-facts">
        <div>
          <dt>Identifiant</dt>
          <dd className="ds-mono">{job.key}</dd>
        </div>
        <div>
          <dt>Libellé du Worker</dt>
          <dd>{job.label}</dd>
        </div>
      </dl>
      <div className="auto-actions">
        {job.paused ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={resume.isPending}
            onClick={() => {
              setDone(null);
              resume.mutate(undefined, { onSuccess: () => succeeded("resumed") });
            }}
          >
            {resume.isPending ? "Reprise…" : "Reprendre"}
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => open("pause")}>
            Mettre en pause
          </button>
        )}
        {job.runnable ? (
          <button type="button" className="btn btn-primary" onClick={() => open("run")}>
            Lancer maintenant
          </button>
        ) : null}
        <span className="auto-hint" role="status">
          {done === "paused" ? "Tâche mise en pause." : null}
          {done === "resumed" ? "Tâche reprise : elle s'exécutera à sa prochaine échéance." : null}
          {done === "ran" ? (
            <>
              Exécution terminée. <Link to={`/automations?tab=runs&runKey=${job.key}`}>Voir l'historique</Link>
            </>
          ) : null}
        </span>
      </div>
      {!job.runnable && !job.paused ? <p className="muted auto-hint">Cette tâche ne se lance pas à la demande : elle ne s'exécute qu'à ses échéances.</p> : null}
      {resume.isError ? (
        <p className="org-error" role="alert">
          {jobProblem(resume.error)}
        </p>
      ) : null}
      {connector ? (
        <p className="auto-note">
          <Link to="/governance?tab=integrations">Vérifier le connecteur</Link>
        </p>
      ) : null}
      <Dialog open={confirm === "pause"} onClose={close} title="Mettre la tâche en pause">
        <PauseForm
          error={pause.error}
          pending={pause.isPending}
          onCancel={close}
          onConfirm={(reason) => pause.mutate(reason, { onSuccess: () => succeeded("paused") })}
        />
      </Dialog>
      <Dialog open={confirm === "run"} onClose={close} title="Lancer la tâche maintenant">
        <RunForm
          job={job}
          error={run.error}
          pending={run.isPending}
          onCancel={close}
          onConfirm={(headers) => run.mutate(headers, { onSuccess: () => succeeded("ran") })}
        />
      </Dialog>
    </div>
  );
}

const jobProblem = (e: ApiError) => {
  if (e.problem?.title === "Automation paused") return "La tâche est en pause : reprenez-la avant de la lancer.";
  if (e.problem?.title === "Not runnable on demand") return "Cette tâche appelle un service externe : elle ne s'exécute qu'à ses échéances.";
  if (e.status === 404) return "Cette tâche n'existe plus sur le Worker.";
  if (e.status === 403) return "Votre rôle ne permet pas de piloter les tâches planifiées.";
  return e.message;
};

type ConfirmProps = { error: ApiError | null; pending: boolean; onCancel: () => void };

function PauseForm({ error, pending, onCancel, onConfirm }: ConfirmProps & { onConfirm: (reason: string) => void }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onConfirm(reason.trim());
  };
  return (
    <form className="org-form" onSubmit={submit}>
      <p>Seul le rythme automatique s'arrête : une exécution commencée se termine, et les commandes manuelles qui font le même travail restent possibles.</p>
      <div className="stack">
        <label htmlFor={id}>Motif (facultatif)</label>
        <textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {error ? (
        <p className="org-error" role="alert">
          {jobProblem(error)}
        </p>
      ) : null}
      <div className="actions org-form-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Mise en pause…" : "Mettre en pause"}
        </button>
      </div>
    </form>
  );
}

function RunForm({ job, error, pending, onCancel, onConfirm }: ConfirmProps & { job: Automation; onConfirm: (headers: ReturnType<typeof idempotencyKey>) => void }) {
  // One key per confirmation: sending it again does not run the job twice.
  const [headers] = useState(idempotencyKey);
  return (
    <form
      className="org-form"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(headers);
      }}
    >
      <p>
        <strong>{jobMeta(job).label}</strong> s'exécute une fois, sans attendre sa prochaine échéance. {jobMeta(job).does}
        {job.mode === "mock" ? " Le connecteur est simulé : rien ne sort de Studio." : ""}
      </p>
      {error ? (
        <p className="org-error" role="alert">
          {jobProblem(error)}
        </p>
      ) : null}
      <div className="actions org-form-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Exécution…" : "Lancer"}
        </button>
      </div>
    </form>
  );
}
