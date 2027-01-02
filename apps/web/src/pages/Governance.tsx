import { BrandLogo } from "../components/BrandLogo";
import type { Me } from "@trigenys/studio-contracts";
import { useId, useMemo } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { useDirectoryMembers } from "../api/directory";
import {
  ACTION_FAMILIES,
  CONNECTORS,
  auditCsv,
  useAuditEvents,
  useIntegrationsStatus,
  type AuditEvent,
  type AuditFilters,
  type IntegrationStatus,
  type Outcome,
} from "../api/governance";
import { RolesTab } from "../components/RolesTab";
import { SettingsNav } from "../components/SettingsNav";
import { getPermissions } from "../components/shell/nav-config";
import {
  DataTable,
  type DataColumn,
  ErrorState,
  PageHeader,
  SkeletonStack,
  StatusBadge,
  Tabs,
} from "../components/ui";

// Screen 15 « Audit & intégrations »: an investigator's view of the audit trail
// (structured, filterable, exportable) and an honest status of every connector.
// Roles and the trail are read-only: grants are edited on « Équipe & rôles ».

type TabId = "roles" | "audit" | "integrations";
const TABS: readonly TabId[] = ["roles", "audit", "integrations"];

const stampFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const OUTCOMES: readonly { id: Outcome | "all"; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "allowed", label: "Autorisés" },
  { id: "denied", label: "Refusés" },
];

export function GovernancePage({ me }: { me: Me }) {
  const permitted = getPermissions(me).roadmapAdmin;
  const [params, setParams] = useSearchParams();
  const integrations = useIntegrationsStatus(permitted);
  if (!permitted) return <Navigate to="/today" replace />;

  const rawTab = params.get("tab");
  const tab: TabId = TABS.includes(rawTab as TabId)
    ? (rawTab as TabId)
    : "audit";
  const toConfigure = (integrations.data ?? []).filter((i) => !i.ready).length;

  return (
    <article className="gov-page" aria-labelledby="gov-title">
      <SettingsNav me={me} />
      <PageHeader
        eyebrow="Réglages · Gouvernance"
        title={<span id="gov-title">Audit & intégrations</span>}
      />
      <p className="org-intro">
        Chaque action sensible de Studio est consignée, qu'elle ait été
        autorisée ou refusée. Le journal se consulte ici sans pouvoir être
        modifié. Les rôles se gèrent dans <Link to="/team">Équipe & rôles</Link>
        .
      </p>
      <Tabs
        ariaLabel="Vues de la gouvernance"
        activeId={tab}
        onChange={(id) => {
          const next = new URLSearchParams(params);
          next.set("tab", id);
          setParams(next, { replace: true });
        }}
        tabs={[
          { id: "roles", label: "Rôles & Permissions", content: <RolesTab /> },
          { id: "audit", label: "Journal d'audit", content: <AuditTab /> },
          {
            id: "integrations",
            label: "Intégrations",
            badge: toConfigure > 0 ? toConfigure : undefined,
            content: <IntegrationsTab query={integrations} />,
          },
        ]}
      />
    </article>
  );
}

/* ---------------------------------------------------------------- Audit -- */

const FILTER_KEYS = ["outcome", "action", "actor", "from", "to"] as const;

function AuditTab() {
  const [params, setParams] = useSearchParams();
  const members = useDirectoryMembers();
  const uid = useId();
  const filters: AuditFilters = {
    outcome: (["allowed", "denied"] as const).find(
      (o) => o === params.get("outcome"),
    ),
    action: params.get("action") ?? undefined,
    actorId: params.get("actor") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  };
  const badRange = !!filters.from && !!filters.to && filters.from > filters.to;
  const audit = useAuditEvents(filters, !badRange);
  const events = useMemo(
    () => audit.data?.pages.flatMap((p) => p.items) ?? [],
    [audit.data],
  );
  const denied = events.filter((e) => e.outcome === "denied").length;
  const filtered = FILTER_KEYS.some((k) => params.get(k));

  const set = (
    key: (typeof FILTER_KEYS)[number],
    value: string | undefined,
  ) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const reset = () => {
    const next = new URLSearchParams(params);
    for (const k of FILTER_KEYS) next.delete(k);
    setParams(next, { replace: true });
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(
      new Blob(["﻿" + auditCsv(events)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `journal-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const family =
    ACTION_FAMILIES.some((f) => f.prefix === filters.action) || !filters.action
      ? (filters.action ?? "")
      : "exact";

  const columns: DataColumn<AuditEvent>[] = [
    {
      id: "at",
      header: "Horodatage",
      render: (e) => (
        <time className="ds-mono gov-stamp" dateTime={e.at}>
          {stampFmt.format(new Date(e.at))}
        </time>
      ),
    },
    {
      id: "actor",
      header: "Acteur",
      render: (e) =>
        e.actor ? (
          <span className="gov-actor">
            <span>{e.actor.name ?? e.actor.email ?? e.actor.id}</span>
            {e.actor.email && e.actor.name ? (
              <span className="muted">{e.actor.email}</span>
            ) : null}
          </span>
        ) : (
          <span className="gov-system">Système</span>
        ),
    },
    {
      id: "action",
      header: "Action",
      render: (e) => (
        <button
          type="button"
          className="gov-action ds-mono"
          aria-label={`Filtrer sur l'action ${e.action}`}
          aria-pressed={filters.action === e.action}
          onClick={() =>
            set("action", filters.action === e.action ? undefined : e.action)
          }
        >
          {e.action}
        </button>
      ),
    },
    {
      id: "resource",
      header: "Ressource",
      render: (e) => (
        <span className="gov-resource">
          <span>{e.resourceType}</span>
          {e.resourceId ? (
            <span className="ds-mono muted">{e.resourceId}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "outcome",
      header: "Résultat",
      render: (e) => (
        <StatusBadge tone={e.outcome === "allowed" ? "success" : "danger"}>
          {e.outcome === "allowed" ? "Autorisé" : "Refusé"}
        </StatusBadge>
      ),
    },
    {
      id: "details",
      header: "Détails",
      render: (e) => <EventDetails event={e} />,
    },
  ];

  return (
    <section className="gov-audit" aria-label="Journal d'audit">
      <div
        className="gov-filters"
        role="search"
        aria-label="Filtrer le journal"
      >
        <div
          className="product-filter"
          role="group"
          aria-label="Filtrer par résultat"
        >
          {OUTCOMES.map((o) => (
            <button
              key={o.id}
              type="button"
              className="chip-btn"
              data-danger={o.id === "denied" ? "" : undefined}
              aria-pressed={(filters.outcome ?? "all") === o.id}
              onClick={() => set("outcome", o.id === "all" ? undefined : o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="gov-field">
          <label htmlFor={`${uid}-action`}>Action</label>
          <select
            className="ds-select"
            id={`${uid}-action`}
            value={family}
            onChange={(e) =>
              e.target.value !== "exact" &&
              set("action", e.target.value || undefined)
            }
          >
            <option value="">Toutes les actions</option>
            {ACTION_FAMILIES.map((f) => (
              <option key={f.prefix} value={f.prefix}>
                {f.label} ({f.prefix}*)
              </option>
            ))}
            {family === "exact" ? (
              <option value="exact">{filters.action}</option>
            ) : null}
          </select>
        </div>
        <div className="gov-field">
          <label htmlFor={`${uid}-actor`}>Acteur</label>
          <select
            className="ds-select"
            id={`${uid}-actor`}
            value={filters.actorId ?? ""}
            onChange={(e) => set("actor", e.target.value || undefined)}
          >
            <option value="">Tous les acteurs</option>
            {(members.data ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="gov-field">
          <label htmlFor={`${uid}-from`}>Du</label>
          <input
            className="ds-input"
            id={`${uid}-from`}
            type="date"
            value={filters.from ?? ""}
            max={filters.to}
            onChange={(e) => set("from", e.target.value || undefined)}
          />
        </div>
        <div className="gov-field">
          <label htmlFor={`${uid}-to`}>Au</label>
          <input
            className="ds-input"
            id={`${uid}-to`}
            type="date"
            value={filters.to ?? ""}
            min={filters.from}
            onChange={(e) => set("to", e.target.value || undefined)}
          />
        </div>
        {filtered ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm gov-reset"
            onClick={reset}
          >
            Réinitialiser
          </button>
        ) : null}
      </div>

      {badRange ? (
        <p className="org-error" role="alert">
          La date de fin précède la date de début : corrigez la période.
        </p>
      ) : null}

      {!badRange && audit.isPending ? (
        <SkeletonStack rows={6} label="Chargement du journal" />
      ) : null}
      {audit.isError ? (
        audit.error.status === 400 ? (
          <p className="org-error" role="alert">
            L'API a refusé ce filtre. Vérifiez l'action (un préfixe se termine
            par un point) et la période.
          </p>
        ) : (
          <ErrorState error={audit.error} retry={() => void audit.refetch()} />
        )
      ) : null}

      {audit.isSuccess ? (
        <>
          <div className="gov-summary-row">
            <p className="gov-summary" role="status">
              <strong>{events.length}</strong> événement
              {events.length > 1 ? "s" : ""} chargé
              {events.length > 1 ? "s" : ""}
              {denied > 0 ? (
                <>
                  {" · "}
                  <strong className="gov-denied">{denied}</strong> refusé
                  {denied > 1 ? "s" : ""}
                </>
              ) : null}
            </p>
            <span className="gov-readonly">Lecture seule</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={events.length === 0}
              onClick={exportCsv}
            >
              Exporter en CSV
            </button>
          </div>
          <DataTable
            ariaLabel="Événements du journal d'audit"
            columns={columns}
            rows={events}
            rowKey={(e) => e.id}
            stackable
            emptyLabel={
              filtered
                ? "Aucun événement ne correspond à ces filtres."
                : "Le journal est vide pour le moment."
            }
          />
          {audit.hasNextPage ? (
            <div className="gov-more">
              <button
                type="button"
                className="btn"
                disabled={audit.isFetchingNextPage}
                onClick={() => void audit.fetchNextPage()}
              >
                {audit.isFetchingNextPage
                  ? "Chargement…"
                  : "Charger les événements plus anciens"}
              </button>
            </div>
          ) : events.length > 0 ? (
            <p className="gov-more muted">
              Début du journal atteint pour ces filtres.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function EventDetails({ event }: { event: AuditEvent }) {
  const entries = Object.entries(event.details ?? {});
  if (entries.length === 0 && !event.requestId)
    return <span className="muted">—</span>;
  return (
    <details className="gov-details">
      <summary>Voir</summary>
      <dl>
        {entries.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="ds-mono">
              {typeof v === "string" ? v : JSON.stringify(v)}
            </dd>
          </div>
        ))}
        {event.requestId ? (
          <div>
            <dt>Requête</dt>
            <dd className="ds-mono">{event.requestId}</dd>
          </div>
        ) : null}
      </dl>
    </details>
  );
}

/* --------------------------------------------------------- Integrations -- */

const rank = (i: IntegrationStatus) =>
  !i.ready ? 0 : i.mode === "live" ? 1 : 2;

function IntegrationsTab({
  query,
}: {
  query: ReturnType<typeof useIntegrationsStatus>;
}) {
  if (query.isPending)
    return <SkeletonStack rows={4} label="Chargement des intégrations" />;
  if (query.isError)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const list = [...query.data].sort(
    (a, b) => rank(a) - rank(b) || a.kind.localeCompare(b.kind),
  );
  const live = list.filter((i) => i.mode === "live" && i.ready).length;
  const mock = list.filter((i) => i.mode === "mock").length;
  const broken = list.filter((i) => !i.ready).length;

  return (
    <section className="gov-integrations" aria-label="Intégrations">
      <dl className="gov-figures">
        <div>
          <dt>Réels et prêts</dt>
          <dd>{live}</dd>
        </div>
        <div>
          <dt>Simulés</dt>
          <dd>{mock}</dd>
        </div>
        <div data-alert={broken > 0 ? "" : undefined}>
          <dt>À configurer</dt>
          <dd>{broken}</dd>
        </div>
      </dl>
      <p className="muted gov-note">
        Un connecteur simulé répond sans contacter le service réel. Un
        connecteur réel « à configurer » n'a pas toute sa configuration : l'API
        en donne le nom, jamais la valeur.
      </p>
      <ul className="gov-connectors" aria-label="Connecteurs">
        {list.map((i) => {
          const meta = CONNECTORS[i.kind];
          return (
            <li
              key={i.kind}
              className="gov-connector"
              data-state={!i.ready ? "broken" : i.mode}
            >
              <div className="gov-connector-head">
                <h3>{meta?.brand ? <BrandLogo brand={meta.brand} size={18} /> : null}{meta?.label ?? i.kind}</h3>
                {!i.ready ? (
                  <StatusBadge tone="danger">À configurer</StatusBadge>
                ) : (
                  <StatusBadge tone={i.mode === "live" ? "success" : "neutral"}>
                    {i.mode === "live" ? "Réel" : "Simulé"}
                  </StatusBadge>
                )}
              </div>
              <span className="ds-mono muted">{i.kind}</span>
              {meta ? <p>{meta.role}</p> : null}
              {i.problem ? <p className="gov-problem">{i.problem}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
