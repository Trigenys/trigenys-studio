import type { Me } from "@trigenys/studio-contracts";
import { useId, useMemo, useState, type CSSProperties } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import {
  AI_STATUS,
  AI_WINDOWS,
  DEFAULT_AI_WINDOW,
  aiActionLabel,
  fillDays,
  relativeTime,
  useAiOperations,
  type AiOperations,
  type AiRecent,
  type AiStatus,
} from "../api/ai-ops";
import { BotIcon } from "../components/icons";
import { UrlTabs } from "../components/DemoKit";
import { getPermissions } from "../components/shell/nav-config";
import { AgentsTab, GuardrailsTab } from "./AiOpsDemoTabs";
import { DataTable, type DataColumn, EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge } from "../components/ui";

// Screen 10 « Centre d'opérations IA »: what the assistant was asked, what the
// team kept, and the tokens it took. The assistant never publishes: every
// proposal waits for a human decision in its task, which is what this page
// puts first. Read-only; there is no agent to pause, only proposals to decide.

const int = new Intl.NumberFormat("fr-FR");
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
// byDay holds UTC calendar days.
const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const longDayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const stampFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const dayLabel = (day: string, fmt = dayFmt) => fmt.format(new Date(`${day}T00:00:00Z`));
const plural = (n: number, one: string, many: string) => `${int.format(n)} ${n > 1 ? many : one}`;

type Metric = "interactions" | "tokens";
type StatusFilter = AiStatus | "all";

export function AiOperationsPage({ me }: { me: Me }) {
  const permitted = getPermissions(me).reporter;
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get("days"));
  const days = (AI_WINDOWS as readonly number[]).includes(asked) ? asked : DEFAULT_AI_WINDOW;
  const ops = useAiOperations(days, permitted);
  if (!permitted) return <Navigate to="/today" replace />;

  const setDays = (next: number) => {
    const p = new URLSearchParams(params);
    if (next === DEFAULT_AI_WINDOW) p.delete("days");
    else p.set("days", String(next));
    setParams(p, { replace: true });
  };

  return (
    <article className="aiops-page" aria-labelledby="aiops-title" aria-busy={ops.isFetching}>
      <PageHeader
        title={<span id="aiops-title">Centre d'opérations IA</span>}
        actions={
          <div className="product-filter" role="group" aria-label="Période analysée">
            {AI_WINDOWS.map((w) => (
              <button key={w} type="button" className="chip-btn" aria-pressed={w === days} onClick={() => setDays(w)}>
                {w} jours
              </button>
            ))}
          </div>
        }
      />
      <p className="org-intro">
        L'assistant rédige, corrige, synthétise et décline les contenus ; il ne publie rien. Chaque proposition attend la décision d'un membre de l'équipe, dans
        le dossier de sa tâche.
      </p>

      <UrlTabs
        ariaLabel="Vues du centre d'opérations IA"
        tabs={[
          {
            id: "overview",
            label: "Vue d'ensemble",
            content: (
              <>
                {ops.isPending ? <SkeletonStack rows={6} /> : null}
                {ops.isError && !ops.data ? <ErrorState error={ops.error} retry={() => void ops.refetch()} /> : null}
                {ops.data ? <Overview ops={ops.data} onWiden={days < 90 ? () => setDays(90) : undefined} /> : null}
              </>
            ),
          },
          { id: "agents", label: "Agents & règles", content: <AgentsTab /> },
          { id: "guardrails", label: "Playbooks & garde-fous", content: <GuardrailsTab /> },
        ]}
      />
    </article>
  );
}

function Overview({ ops, onWiden }: { ops: AiOperations; onWiden?: () => void }) {
  const { totals } = ops;
  if (totals.interactions === 0) {
    return (
      <EmptyState
        title={`Aucune intervention de l'assistant sur les ${ops.window.days} derniers jours`}
        description="L'assistant s'ouvre depuis le dossier d'une tâche : ses propositions et leur décision apparaîtront ici."
        action={
          onWiden ? (
            <button type="button" className="btn btn-ghost" onClick={onWiden}>
              Voir les 90 derniers jours
            </button>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <Kpis ops={ops} />
      <Activity ops={ops} />
      <div className="aiops-split">
        <ByAction ops={ops} />
        <ByModel ops={ops} />
      </div>
      <Recent ops={ops} />
    </>
  );
}

/* ------------------------------------------------------------------ KPIs -- */

function Kpis({ ops }: { ops: AiOperations }) {
  const { totals } = ops;
  const accepted = totals.byStatus.accepted ?? 0;
  const dismissed = totals.byStatus.dismissed ?? 0;
  const pending = totals.byStatus.proposed ?? 0;
  const tokens = totals.tokensIn + totals.tokensOut;
  return (
    <dl className="aiops-kpis" aria-label="Indicateurs de la période">
      <div className="aiops-kpi">
        <dt>Interventions</dt>
        <dd className="aiops-kpi-value">{int.format(totals.interactions)}</dd>
        <dd className="aiops-kpi-sub">sur {ops.window.days} jours</dd>
      </div>
      <div className="aiops-kpi" data-tone={pending > 0 ? "warn" : undefined}>
        <dt>En attente de décision</dt>
        <dd className="aiops-kpi-value">{int.format(pending)}</dd>
        <dd className="aiops-kpi-sub">{pending > 0 ? "propositions sans réponse humaine" : "toutes les propositions sont tranchées"}</dd>
      </div>
      <div className="aiops-kpi">
        <dt>Taux d'acceptation</dt>
        <dd className="aiops-kpi-value">{totals.acceptanceRate === null ? "—" : pct.format(totals.acceptanceRate)}</dd>
        <dd className="aiops-kpi-sub">
          {totals.acceptanceRate === null
            ? "aucune décision encore"
            : `${plural(accepted, "acceptée", "acceptées")} · ${plural(dismissed, "écartée", "écartées")}`}
        </dd>
      </div>
      <div className="aiops-kpi">
        <dt>Tokens consommés</dt>
        <dd className="aiops-kpi-value" title={`${int.format(tokens)} tokens`}>
          {compact.format(tokens)}
        </dd>
        <dd className="aiops-kpi-sub">
          {compact.format(totals.tokensIn)} en entrée · {compact.format(totals.tokensOut)} en sortie
        </dd>
      </div>
    </dl>
  );
}

/* -------------------------------------------------------------- Activity -- */

function Activity({ ops }: { ops: AiOperations }) {
  const [metric, setMetric] = useState<Metric>("interactions");
  const [hover, setHover] = useState<number | null>(null);
  const headingId = useId();
  const days = useMemo(() => fillDays(ops), [ops]);
  const values = days.map((d) => d[metric]);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const peak = days[values.indexOf(Math.max(...values))]!;
  const unit = (n: number) => (metric === "interactions" ? plural(n, "intervention", "interventions") : plural(n, "token", "tokens"));
  const summary = `${metric === "interactions" ? "Interventions" : "Tokens"} par jour, du ${dayLabel(days[0]!.day)} au ${dayLabel(days.at(-1)!.day)} : ${unit(total)} au total, pic le ${dayLabel(peak.day)} avec ${unit(peak[metric])}.`;
  const shown = hover === null ? null : days[hover]!;
  const ticks = [0, Math.floor((days.length - 1) / 2), days.length - 1];

  return (
    <section className="aiops-card aiops-activity" aria-labelledby={headingId}>
      <header className="aiops-card-head">
        <h2 id={headingId}>Activité quotidienne</h2>
        <div className="product-filter" role="group" aria-label="Mesure affichée">
          <button type="button" className="chip-btn" aria-pressed={metric === "interactions"} onClick={() => setMetric("interactions")}>
            Interventions
          </button>
          <button type="button" className="chip-btn" aria-pressed={metric === "tokens"} onClick={() => setMetric("tokens")}>
            Tokens
          </button>
        </div>
      </header>
      <figure className="aiops-chart">
        <figcaption className="visually-hidden">{summary}</figcaption>
        <div className="aiops-plot" aria-hidden="true" onMouseLeave={() => setHover(null)}>
          <span className="aiops-axis-max">{metric === "tokens" ? compact.format(max) : int.format(max)}</span>
          <div className="aiops-bars" style={{ "--n": days.length } as CSSProperties} data-dense={days.length > 45 || undefined}>
            {days.map((d, i) => (
              <div key={d.day} className="aiops-col" data-active={hover === i || undefined} onMouseEnter={() => setHover(i)}>
                <span className="aiops-bar" style={{ height: `${(d[metric] / max) * 100}%` }} data-zero={d[metric] === 0 || undefined} />
              </div>
            ))}
            {shown ? (
              <div className="aiops-tip" style={{ "--x": (hover! + 0.5) / days.length } as CSSProperties}>
                <strong>{dayLabel(shown.day, longDayFmt)}</strong>
                <span>{plural(shown.interactions, "intervention", "interventions")}</span>
                <span>{plural(shown.tokens, "token", "tokens")}</span>
              </div>
            ) : null}
          </div>
          <div className="aiops-axis-x">
            {ticks.map((t, i) => (
              <span key={`${t}-${i}`}>{dayLabel(days[t]!.day)}</span>
            ))}
          </div>
        </div>
      </figure>
      <details className="aiops-data">
        <summary>Voir les données jour par jour</summary>
        <table>
          <caption className="visually-hidden">Activité de l'assistant par jour</caption>
          <thead>
            <tr>
              <th scope="col">Jour</th>
              <th scope="col">Interventions</th>
              <th scope="col">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.day}>
                <th scope="row">{dayLabel(d.day, longDayFmt)}</th>
                <td>{int.format(d.interactions)}</td>
                <td>{int.format(d.tokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

/* ------------------------------------------------------------- Breakdowns -- */

function Meter({ value, label }: { value: number; label: string }) {
  return (
    <span className="aiops-meter" role="img" aria-label={label}>
      <span style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
    </span>
  );
}

function ByAction({ ops }: { ops: AiOperations }) {
  const headingId = useId();
  const rows = [...ops.byAction].sort((a, b) => b.interactions - a.interactions);
  return (
    <section className="aiops-card" aria-labelledby={headingId}>
      <header className="aiops-card-head">
        <h2 id={headingId}>Par intervention</h2>
        <span className="muted">part acceptée</span>
      </header>
      <ul className="aiops-rows">
        {rows.map((a) => (
          <li key={a.action} className="aiops-row">
            <span className="aiops-row-label">{aiActionLabel(a.action)}</span>
            <Meter value={a.interactions ? a.accepted / a.interactions : 0} label={`${a.accepted} acceptées sur ${a.interactions}`} />
            <span className="aiops-row-figure ds-mono">
              {int.format(a.accepted)}
              <span className="muted"> / {int.format(a.interactions)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ByModel({ ops }: { ops: AiOperations }) {
  const headingId = useId();
  const total = Math.max(1, ops.totals.tokensIn + ops.totals.tokensOut);
  const rows = [...ops.byModel].sort((a, b) => b.tokensIn + b.tokensOut - (a.tokensIn + a.tokensOut));
  return (
    <section className="aiops-card" aria-labelledby={headingId}>
      <header className="aiops-card-head">
        <h2 id={headingId}>Par modèle</h2>
        <span className="muted">part des tokens</span>
      </header>
      <ul className="aiops-rows">
        {rows.map((m) => {
          const tokens = m.tokensIn + m.tokensOut;
          return (
            <li key={m.model} className="aiops-row">
              <span className="aiops-row-label">
                <BotIcon size={14} className="aiops-bot" />
                <span className="ds-mono">{m.model}</span>
                <span className="muted aiops-row-note">{plural(m.interactions, "intervention", "interventions")}</span>
              </span>
              <Meter value={tokens / total} label={`${pct.format(tokens / total)} des tokens`} />
              <span className="aiops-row-figure ds-mono" title={`${int.format(m.tokensIn)} en entrée · ${int.format(m.tokensOut)} en sortie`}>
                {compact.format(tokens)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ----------------------------------------------------------------- Recent -- */

const STATUS_FILTERS: readonly { id: StatusFilter; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "proposed", label: "À décider" },
  { id: "accepted", label: "Acceptées" },
  { id: "dismissed", label: "Écartées" },
];

function Recent({ ops }: { ops: AiOperations }) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const headingId = useId();
  const rows = filter === "all" ? ops.recent : ops.recent.filter((r) => r.status === filter);
  const count = (id: StatusFilter) => (id === "all" ? ops.recent.length : ops.recent.filter((r) => r.status === id).length);

  const columns: DataColumn<AiRecent>[] = [
    {
      id: "at",
      header: "Quand",
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <time dateTime={r.createdAt} title={stampFmt.format(new Date(r.createdAt))} className="aiops-when">
          {relativeTime(r.createdAt)}
        </time>
      ),
    },
    {
      id: "task",
      header: "Tâche",
      sortValue: (r) => r.taskTitle,
      render: (r) => (
        <span className="aiops-task">
          <Link to={`/tasks/${r.taskId}`}>{r.taskTitle}</Link>
          <span className="ds-mono muted">{r.productId}</span>
        </span>
      ),
    },
    { id: "action", header: "Intervention", sortValue: (r) => aiActionLabel(r.action), render: (r) => aiActionLabel(r.action) },
    {
      id: "model",
      header: "Rédigée par",
      sortValue: (r) => r.model,
      render: (r) => (
        <span className="aiops-author">
          <BotIcon size={14} className="aiops-bot" />
          <span className="ds-mono">{r.model}</span>
        </span>
      ),
    },
    {
      id: "actor",
      header: "Demandée par",
      sortValue: (r) => r.actor?.name ?? "",
      render: (r) => (r.actor ? r.actor.name : <span className="muted">Compte retiré</span>),
    },
    {
      id: "tokens",
      header: "Tokens",
      numeric: true,
      sortValue: (r) => r.tokensIn + r.tokensOut,
      render: (r) => (
        <span className="ds-mono" title={`${int.format(r.tokensIn)} en entrée · ${int.format(r.tokensOut)} en sortie`}>
          {int.format(r.tokensIn + r.tokensOut)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Décision",
      sortValue: (r) => r.status,
      render: (r) => <StatusBadge tone={AI_STATUS[r.status].tone}>{AI_STATUS[r.status].label}</StatusBadge>,
    },
  ];

  return (
    <section className="aiops-card aiops-recent" aria-labelledby={headingId}>
      <header className="aiops-card-head">
        <h2 id={headingId}>Dernières interventions</h2>
        <div className="product-filter" role="group" aria-label="Filtrer par décision">
          {STATUS_FILTERS.map((f) => (
            <button key={f.id} type="button" className="chip-btn" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label} <span className="aiops-chip-count">{count(f.id)}</span>
            </button>
          ))}
        </div>
      </header>
      <DataTable
        ariaLabel="Dernières interventions de l'assistant"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        stackable
        emptyLabel="Aucune intervention avec cette décision parmi les plus récentes."
      />
    </section>
  );
}
