import type { Me, WatchAction, WatchItem, WatchReport } from "@trigenys/studio-contracts";
import { useState } from "react";
import { Navigate } from "react-router";
import { useSetWatchActionStatus, useWatchReport, useWatchReports } from "../api/queries";
import { COMPETITORS, SIGNALS, TENDERS } from "../api/demo";
import { UrlTabs } from "../components/DemoKit";
import { ErrorState, Loading } from "../components/States";
import { PageHeader } from "../components/ui";
import { isAdmin } from "./BrandKits";
import { CompetitorsTab, SignalsTab, TendersTab } from "./WatchDemo";

// Watch (veille) reports sent by an external agent, shown as structured data:
// counters, sections of items and priority actions tracked as tasks. Admins
// only: the reports carry personal data.

const KIND_LABELS: Record<WatchItem["kind"], string> = {
  job: "Emploi",
  prospect: "Prospect",
  funding: "Financement",
  event: "Événement",
  tender: "Marché public",
  partnership: "Partenariat",
  email_followup: "Suivi e-mail",
  other: "Autre",
};

// Report days are calendar dates (YYYY-MM-DD): format them in UTC so that
// no time zone shifts them by a day.
const dayFmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" });
const day = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const money = (a: NonNullable<WatchItem["amount"]>) =>
  `${a.qualifier ? `${a.qualifier} ` : ""}${new Intl.NumberFormat("fr-FR", { style: "currency", currency: a.currency, maximumFractionDigits: 0 }).format(a.value)}`;

export function WatchPage({ me }: { me: Me }) {
  const reports = useWatchReports(isAdmin(me));
  const [selected, setSelected] = useState<string | undefined>();
  const current = selected ?? reports.data?.[0]?.id;
  const report = useWatchReport(current);
  if (!isAdmin(me)) return <Navigate to="/today" replace />;

  const reportsView = (
    <>
      {reports.isPending ? <Loading label="Chargement des rapports…" /> : null}
      {reports.isError ? <ErrorState error={reports.error} retry={() => void reports.refetch()} /> : null}
      {reports.data && reports.data.length === 0 ? (
        <p className="state state-empty" role="status">
          Aucun rapport de veille reçu.
        </p>
      ) : null}
      {reports.data && reports.data.length > 0 ? (
        <nav className="product-filter" aria-label="Rapports">
          {reports.data.map((r) => (
            <button key={r.id} type="button" className="chip-btn" aria-pressed={r.id === current} onClick={() => setSelected(r.id)}>
              {day(r.reportDate)} · {r.title}
              {r.actionsOpen ? ` (${r.actionsOpen} à faire)` : ""}
            </button>
          ))}
        </nav>
      ) : null}
      {current && report.isPending ? <Loading label="Chargement du rapport…" /> : null}
      {report.isError ? <ErrorState error={report.error} retry={() => void report.refetch()} /> : null}
      {report.data ? <ReportView report={report.data} /> : null}
    </>
  );

  return (
    <article className="watch-page" aria-labelledby="watch-title">
      <PageHeader
        eyebrow="Pilotage"
        title="Veille"
        lede="Rapports de l'agent de veille : signaux, marchés, prospects et actions prioritaires suivies comme des tâches."
      />

      <UrlTabs
        ariaLabel="Vues de la veille"
        tabs={[
          { id: "reports", label: "Synthèses & Rapports", badge: reports.data?.length, content: reportsView },
          { id: "signals", label: "Signaux CEMAC", badge: SIGNALS.length, content: <SignalsTab /> },
          { id: "competitors", label: "Concurrence", badge: COMPETITORS.length, content: <CompetitorsTab /> },
          { id: "tenders", label: "Appels d'offres", badge: TENDERS.length, content: <TendersTab /> },
        ]}
      />
    </article>
  );
}

function ReportView({ report }: { report: WatchReport }) {
  return (
    <section className="stack watch-report" aria-labelledby="report-title">
      <h2 id="report-title">{report.title}</h2>
      <p className="muted">
        {report.periodStart && report.periodEnd ? `Période du ${day(report.periodStart)} au ${day(report.periodEnd)}` : `Rapport du ${day(report.reportDate)}`}
        {report.version > 1 ? ` · version ${report.version}` : ""}
      </p>
      {report.summary ? <p className="prose">{report.summary}</p> : null}
      {report.counters.length > 0 ? (
        <dl className="watch-counters">
          {report.counters.map((c) => (
            <div key={c.label} className="watch-counter">
              <dt>{c.label}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <h3 className="watch-h">Actions prioritaires <span className="chip">{report.actions.filter((a) => a.status !== "done").length} à faire</span></h3>
      {report.actions.length === 0 ? <p className="muted">Aucune action.</p> : null}
      {report.actions.length > 0 ? (
        <ul className="watch-list" aria-label="Actions prioritaires">
          {report.actions.map((a) => (
            <ActionRow key={a.id} action={a} />
          ))}
        </ul>
      ) : null}

      {report.sections.map((s, i) => (
        <section key={`${i}-${s.title}`} className="card stack" aria-label={s.title}>
          <h3 className="watch-h">
            <span className="watch-num">{String(i + 1).padStart(2, "0")}</span>
            {s.title}
            <span className="chip">{s.items.length}</span>
          </h3>
          {s.items.length === 0 ? <p className="muted">Rien à signaler.</p> : null}
          {s.items.length > 0 ? (
            <ul className="watch-list">
              {s.items.map((item, j) => (
                <ItemCard key={j} item={item} />
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </section>
  );
}

function ActionRow({ action }: { action: WatchAction }) {
  const set = useSetWatchActionStatus();
  const done = action.status === "done";
  return (
    <li className={`watch-item stack${done ? " is-done" : ""}`}>
      <p>
        <strong>{done ? <s>{action.title}</s> : action.title}</strong>
        {action.dueOn ? <span className="muted"> · avant le {day(action.dueOn)}</span> : null}
        <span className={`chip ${done ? "chip-ok" : "chip-todo"}`}>{done ? "fait" : "à faire"}</span>
      </p>
      {action.detail ? <p className="prose">{action.detail}</p> : null}
      <Links label={action.title} links={action.links} />
      {set.isError ? <ErrorState error={set.error} /> : null}
      <div className="actions">
        <button
          type="button"
          className={done ? "btn btn-ghost" : "btn btn-primary"}
          disabled={set.isPending}
          onClick={() => set.mutate({ id: action.id, status: done ? "open" : "done" })}
          aria-label={`${done ? "Rouvrir" : "Marquer comme fait"} : ${action.title}`}
        >
          {done ? "Rouvrir" : "Marquer comme fait"}
        </button>
      </div>
    </li>
  );
}

function ItemCard({ item }: { item: WatchItem }) {
  const facts = [
    KIND_LABELS[item.kind],
    item.organization,
    item.status,
    item.amount ? money(item.amount) : undefined,
    item.dueOn ? `échéance ${day(item.dueOn)}` : undefined,
    item.startsOn ? (item.endsOn && item.endsOn !== item.startsOn ? `du ${day(item.startsOn)} au ${day(item.endsOn)}` : `le ${day(item.startsOn)}`) : undefined,
    item.location,
  ].filter(Boolean);
  return (
    <li className="watch-item stack">
      <p>
        <strong>{item.title}</strong>
      </p>
      <p className="watch-facts">{facts.map((f, i) => <span className={i === 0 ? "chip chip-kind" : "chip"} key={i}>{f}</span>)}</p>
      {item.notes ? <p className="prose">{item.notes}</p> : null}
      <Links label={item.title} links={item.links} />
    </li>
  );
}

function Links({ label, links }: { label: string; links: { label: string; url: string }[] }) {
  if (links.length === 0) return null;
  return (
    <ul className="sources" aria-label={`Liens de ${label}`}>
      {links.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noreferrer">
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
