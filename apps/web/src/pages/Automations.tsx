import { BrandLogo } from "../components/BrandLogo";
import type { Me } from "@trigenys/studio-contracts";
import { useId, useMemo } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { CONNECTORS } from "../api/governance";
import { JOB_STATE, attention, jobMeta, relativeTime, scheduleLabel, useAutomationRuns, useAutomations, type Automation, type AutomationRun } from "../api/ai-ops";
import { ChevronRightIcon, WorkflowIcon } from "../components/icons";
import { getPermissions } from "../components/shell/nav-config";
import { UrlTabs } from "../components/DemoKit";
import { DataTable, Drawer, EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, type DataColumn } from "../components/ui";

// Screen 11 « Automatisations »: the jobs the Worker runs on its own, each read
// as a small flow (trigger, condition, connector, effect) and inspectable in a
// drawer. Their state comes from the deployment's configuration, so this page
// shows it honestly and offers no switch that would not do anything.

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

const STRUCTURE_COLUMNS: DataColumn<Automation>[] = [
  { id: "key", header: "Identifiant", render: (j) => <span className="ds-mono">{j.key}</span> },
  { id: "label", header: "Tâche", sortValue: (j) => jobMeta(j).label, render: (j) => <strong>{jobLabel(j)}</strong> },
  { id: "trigger", header: "Déclencheur", render: (j) => scheduleLabel(j.schedule) },
  { id: "connector", header: "Connecteur", render: (j) => connectorLabel(j) ?? <span className="muted">Aucun</span> },
  { id: "effect", header: "Effet", render: (j) => jobMeta(j).effect },
  { id: "state", header: "État", sortValue: (j) => attention(j), render: (j) => <StatusBadge tone={JOB_STATE[j.state].tone}>{JOB_STATE[j.state].label}</StatusBadge> },
];

const RUN_COLUMNS: DataColumn<Automation>[] = [
  { id: "label", header: "Tâche", sortValue: (j) => jobMeta(j).label, render: (j) => <strong>{jobLabel(j)}</strong> },
  { id: "last", header: "Dernier effet", sortValue: (j) => j.lastActivityAt ?? "", render: (j) => <LastEffect at={j.lastActivityAt} /> },
  { id: "mode", header: "Connecteur", render: (j) => (j.mode ? <StatusBadge tone={MODE[j.mode].tone}>{MODE[j.mode].label}</StatusBadge> : <span className="muted">Aucun</span>) },
  { id: "state", header: "État", render: (j) => <StatusBadge tone={JOB_STATE[j.state].tone}>{JOB_STATE[j.state].label}</StatusBadge> },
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
      <PageHeader title={<span id="auto-title">Automatisations</span>} actions={<StatusBadge>Lecture seule</StatusBadge>} />
      <p className="org-intro">
        Les tâches que le Worker exécute seul, à heure fixe. Leur état découle de la configuration du déploiement : on les suit ici, elles ne se mettent pas en
        pause depuis Studio. Les connecteurs dont elles dépendent se vérifient dans <Link to="/governance?tab=integrations">Audit & intégrations</Link>.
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
        {selected ? <Inspector job={selected} /> : null}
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
  const n = (state: Automation["state"]) => jobs.filter((j) => j.state === state).length;
  const mocked = jobs.filter((j) => j.mode === "mock" && j.state !== "disabled").length;
  const parts = [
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
  const state = JOB_STATE[job.state];
  const doesId = useId();
  // The title is the button; its ::after stretches over the card so the whole
  // card stays clickable while the accessible name remains the visible title.
  return (
    <div className="auto-card" data-state={job.state}>
      <span className="auto-card-top">
        <span className="ds-mono auto-key">{job.key}</span>
        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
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
            <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
          </strong>
          <span className="muted">{state.hint}</span>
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
      <p className="auto-note">
        Suspendre ou lancer une tâche à la demande n'est pas encore possible depuis Studio : son état se règle dans la configuration du Worker.
        {connector ? (
          <>
            {" "}
            <Link to="/governance?tab=integrations">Vérifier le connecteur</Link>
          </>
        ) : null}
      </p>
    </div>
  );
}
