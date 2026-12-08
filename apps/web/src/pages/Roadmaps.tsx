import type { Me, RoadmapSnapshot } from "@trigenys/studio-contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { api, unwrap } from "../api/client";
import { useUpdateProduct } from "../api/queries";
import { PRODUCT_TYPES, type PortfolioHealth, type ProductType, UNCLASSIFIED, usePortfolio } from "../api/v3-queries";
import { EmpiricalPlanning, isHistoricalPlanning } from "../components/EmpiricalPlanning";
import { PortfolioPlanning } from "../components/PortfolioPlanning";
import { ProjectPlanning } from "../components/ProjectPlanning";
import { ReconciliationPanel } from "../components/ReconciliationPanel";
import { dateFmt } from "../components/dates";
import { type BadgeTone, DataTable, type DataColumn, EmptyState, ErrorState, MonoText, PageHeader, SkeletonStack, StatusBadge, Tabs } from "../components/ui";

type Phase = RoadmapSnapshot["phases"][number];
type TaskStatus = Phase["tasks"][number]["status"];
type Issue = RoadmapSnapshot["backlog"][number];

const STATUS: Record<TaskStatus, { label: string; tone: BadgeTone }> = {
  prepared: { label: "Préparé", tone: "success" },
  partial: { label: "Partiel", tone: "warn" },
  planned: { label: "À traiter", tone: "neutral" },
};
const KIND: Record<Issue["kind"], string> = { epic: "Epic", story: "Story", issue: "Issue" };
const HEALTH: Record<PortfolioHealth["health"], { label: string; tone: BadgeTone; hint: string }> = {
  ok: { label: "Sain", tone: "success", hint: "Aucun retard ni incident" },
  watch: { label: "À surveiller", tone: "warn", hint: "Travail en retard" },
  at_risk: { label: "À risque", tone: "danger", hint: "Alerte P1 ou publication en échec" },
};
const TABS = ["phases", "planning", "backlog", "portfolio"] as const;
type TabId = (typeof TABS)[number];

const norm = (s: string) => s.toLocaleLowerCase("fr");
const countBy = (p: Phase) => ({
  prepared: p.tasks.filter((t) => t.status === "prepared").length,
  partial: p.tasks.filter((t) => t.status === "partial").length,
  planned: p.tasks.filter((t) => t.status === "planned").length,
});

function SegmentBar({ phase }: { phase: Phase }) {
  const c = countBy(phase);
  const total = phase.tasks.length;
  if (total === 0) return <span className="rm-bar" data-empty="true" aria-hidden="true" />;
  return (
    <span className="rm-bar" aria-hidden="true">
      {(["prepared", "partial", "planned"] as const).map((k) =>
        c[k] > 0 ? <span key={k} className="rm-bar-seg" data-status={k} style={{ flexGrow: c[k] }} /> : null,
      )}
    </span>
  );
}

function phaseRole(roadmap: RoadmapSnapshot, id: string) {
  if (id === roadmap.currentPhase) return "current" as const;
  if (id === roadmap.nextPhase) return "next" as const;
  return undefined;
}

function PhaseTrack({ roadmap }: { roadmap: RoadmapSnapshot }) {
  return (
    <ol className="rm-track" aria-label="Progression des phases">
      {roadmap.phases.map((p) => {
        const c = countBy(p);
        const role = phaseRole(roadmap, p.id);
        return (
          <li key={p.id} className="rm-track-step" data-role={role} style={{ flexGrow: Math.max(p.tasks.length, 1) }}>
            <span className="rm-track-head">
              <MonoText>{p.id}</MonoText>
              {role === "current" ? <StatusBadge tone="accent">Phase actuelle</StatusBadge> : null}
              {role === "next" ? <StatusBadge>Prochaine étape</StatusBadge> : null}
            </span>
            <span className="rm-track-title">{p.title}</span>
            <SegmentBar phase={p} />
            <span className="rm-track-count">
              {c.prepared}/{p.tasks.length} préparés{c.partial ? ` · ${c.partial} partiel${c.partial > 1 ? "s" : ""}` : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Masthead({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const stale = roadmap.syncStatus === "stale";
  return (
    <section className="rm-masthead" aria-labelledby="rm-project-title">
      <div className="rm-masthead-top">
        <div className="rm-masthead-id">
          <h2 id="rm-project-title">{roadmap.title}</h2>
          <p role="status" className="rm-sync">
            <StatusBadge tone={stale ? "warn" : "success"}>
              {stale ? "Dernier état connu — données non actualisées" : "Synchronisé avec GitHub"}
            </StatusBadge>
            <span className="muted">{dateFmt.format(new Date(roadmap.syncedAt))}</span>
          </p>
        </div>
        <a className="btn btn-sm" href={roadmap.sourceUrl} target="_blank" rel="noreferrer">
          Roadmap officielle GitHub
        </a>
      </div>
      {roadmap.note ? <p className="rm-note">{roadmap.note}</p> : null}
      <dl className="rm-meta">
        <div>
          <dt>Plan du</dt>
          <dd>{roadmap.asOf}</dd>
        </div>
        <div>
          <dt>Commit</dt>
          <dd>
            <MonoText>{roadmap.sourceCommit.slice(0, 8)}</MonoText>
          </dd>
        </div>
        <div>
          <dt>Dépôt</dt>
          <dd>
            <MonoText>{roadmap.repository}</MonoText>
          </dd>
        </div>
        {roadmap.projectName ? (
          <div>
            <dt>Projet AppFactory</dt>
            <dd>{roadmap.projectName}</dd>
          </div>
        ) : null}
      </dl>
      {roadmap.phases.length > 0 ? <PhaseTrack roadmap={roadmap} /> : null}
    </section>
  );
}

function PhasesTab({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const [filter, setFilter] = useState("");
  const q = norm(filter);
  const visible = roadmap.phases.filter((p) => [p.title, ...p.tasks.map((t) => t.title)].some((s) => norm(s).includes(q)));
  return (
    <div className="rm-split">
      <div className="stack">
        <label className="rm-search">
          Rechercher une phase ou une tâche
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
        <p className="muted">Préparé = conception disponible, et non fonctionnalité validée.</p>
        {visible.length === 0 ? <EmptyState title="Aucun résultat" description="Aucune phase ni tâche ne correspond à la recherche." /> : null}
        <div className="rm-phases">
          {visible.map((p) => {
            const role = phaseRole(roadmap, p.id);
            const c = countBy(p);
            return (
              <details key={p.id} className="rm-phase" data-role={role} open={role !== undefined || !!filter ? true : undefined}>
                <summary>
                  <MonoText className="rm-phase-id">{p.id}</MonoText>
                  <strong className="rm-phase-title">{p.title}</strong>
                  {role === "current" ? <StatusBadge tone="accent">Phase actuelle</StatusBadge> : null}
                  {role === "next" ? <StatusBadge>Prochaine étape</StatusBadge> : null}
                  <span className="rm-phase-count">
                    {c.prepared}/{p.tasks.length} préparés
                  </span>
                  <SegmentBar phase={p} />
                </summary>
                {p.tasks.length === 0 ? (
                  <p className="muted rm-phase-empty">Aucune tâche décrite pour cette phase.</p>
                ) : (
                  <ul className="rm-tasks">
                    {p.tasks.map((t) => (
                      <li key={t.id}>
                        <span>{t.title}</span>
                        <StatusBadge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</StatusBadge>
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            );
          })}
        </div>
      </div>
      <aside className="rm-aside" aria-labelledby="rm-windows">
        <h3 id="rm-windows">Fenêtres prévisionnelles</h3>
        {roadmap.milestones.length === 0 ? (
          <p className="muted">Aucune fenêtre publiée dans la roadmap.</p>
        ) : (
          <ol className="rm-windows">
            {roadmap.milestones.map((m) => (
              <li key={m.window}>
                <strong>{m.window}</strong>
                <span>{m.goal}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="muted">Fenêtres indicatives issues de la roadmap, non des engagements datés.</p>
      </aside>
    </div>
  );
}

function PlanningTab({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const project = <ProjectPlanning key={roadmap.id + ":" + roadmap.sourceCommit + ":" + roadmap.planningState} roadmap={roadmap} />;
  return (
    <div className="stack">
      <EmpiricalPlanning key={roadmap.sourceCommit + ":" + roadmap.empiricalPlanningState} roadmap={roadmap} />
      {isHistoricalPlanning(roadmap) ? (
        <details className="card">
          <summary>Simulation PERT/Gantt historique — comparaison uniquement</summary>
          <p>Ce scénario ne représente pas la prévision empirique du reste à faire.</p>
          {project}
        </details>
      ) : (
        project
      )}
    </div>
  );
}

const issueColumns: DataColumn<Issue>[] = [
  {
    id: "issue",
    header: "Issue",
    sortValue: (i) => i.number,
    render: (i) => (
      <a href={i.url} target="_blank" rel="noreferrer">
        #{i.number} — {i.title}
      </a>
    ),
  },
  { id: "kind", header: "Type", sortValue: (i) => i.kind, render: (i) => KIND[i.kind] },
  { id: "phase", header: "Phase", sortValue: (i) => i.phase ?? "", render: (i) => (i.phase ? <MonoText>{i.phase}</MonoText> : <span className="muted">—</span>) },
  { id: "priority", header: "Priorité", sortValue: (i) => i.priority ?? "~", render: (i) => i.priority ?? <span className="muted">—</span> },
  {
    id: "state",
    header: "État",
    sortValue: (i) => i.state,
    render: (i) => <StatusBadge tone={i.state === "open" ? "accent" : "neutral"}>{i.state === "open" ? "Ouverte" : "Fermée"}</StatusBadge>,
  },
];

function BacklogTab({ roadmap, userId }: { roadmap: RoadmapSnapshot; userId: string }) {
  const [state, setState] = useState<"all" | Issue["state"]>("open");
  const [filter, setFilter] = useState("");
  const open = roadmap.backlog.filter((i) => i.state === "open").length;
  const closed = roadmap.backlog.length - open;
  const q = norm(filter);
  const rows = roadmap.backlog.filter(
    (i) => (state === "all" || i.state === state) && norm(`#${i.number} ${i.title} ${i.phase ?? ""} ${i.priority ?? ""}`).includes(q),
  );
  const choices = [
    ["open", `Ouvertes (${open})`],
    ["closed", `Fermées (${closed})`],
    ["all", `Toutes (${roadmap.backlog.length})`],
  ] as const;
  return (
    <div className="stack">
      <div className="rm-toolbar">
        <div className="product-filter" role="group" aria-label="État des issues">
          {choices.map(([id, label]) => (
            <button key={id} type="button" className="chip-btn" aria-pressed={state === id} onClick={() => setState(id)}>
              {label}
            </button>
          ))}
        </div>
        <label className="rm-search">
          Rechercher une issue
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
      </div>
      <DataTable
        ariaLabel="Backlog GitHub"
        columns={issueColumns}
        rows={rows}
        rowKey={(i) => String(i.number)}
        stackable
        emptyLabel={roadmap.backlog.length === 0 ? "Aucune issue synchronisée." : "Aucune issue ne correspond aux filtres."}
      />
      <p className="muted">
        Phase et priorité issues de la configuration AppFactory et des métadonnées des issues. Fermée ne signifie pas validée ; ce ne sont pas les
        colonnes du tableau GitHub Projects.
      </p>
      <ReconciliationPanel userId={userId} />
    </div>
  );
}

/** Inline classification: global admins (the only readers of this page) hold product.manage. */
function ProductTypeSelect({ product }: { product: PortfolioHealth }) {
  const update = useUpdateProduct();
  const { isSuccess, reset } = update;
  // Once the refetched portfolio carries the new type, the server value takes over again.
  useEffect(() => {
    if (isSuccess) reset();
  }, [product.type]);
  // Hold the chosen value until the portfolio refetch confirms it, so the select never flickers back.
  const shown = update.isPending ? update.variables.type : update.isSuccess ? update.data.type : product.type;
  const value = shown ?? "";
  return (
    <span className="pt-cell">
      <select
        className="ds-select pt-select"
        aria-label={`Typologie de ${product.name}`}
        data-unset={value === "" || undefined}
        value={value}
        disabled={update.isPending}
        onChange={(e) => update.mutate({ id: product.id, type: (e.target.value || null) as ProductType | null })}
      >
        <option value="">{UNCLASSIFIED}</option>
        {PRODUCT_TYPES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.short}
          </option>
        ))}
      </select>
      {update.isError ? (
        <span role="alert" className="pt-error">
          Non enregistré : {update.error.message}
        </span>
      ) : null}
    </span>
  );
}

const HEALTH_RANK = (p: PortfolioHealth) => ({ at_risk: 0, watch: 1, ok: 2 })[p.health];
const TYPE_ORDER = (t: ProductType | null) => (t === null ? PRODUCT_TYPES.length : PRODUCT_TYPES.findIndex((x) => x.id === t));

const healthColumns: DataColumn<PortfolioHealth>[] = [
  { id: "name", header: "Produit", sortValue: (p) => p.name, render: (p) => <strong>{p.name}</strong> },
  { id: "type", header: "Typologie", sortValue: (p) => TYPE_ORDER(p.type), render: (p) => <ProductTypeSelect product={p} /> },
  {
    id: "health",
    header: "Santé",
    sortValue: (p) => HEALTH_RANK(p),
    render: (p) => (
      <StatusBadge tone={HEALTH[p.health].tone} title={HEALTH[p.health].hint}>
        {HEALTH[p.health].label}
      </StatusBadge>
    ),
  },
  { id: "open", header: "Ouvertes", numeric: true, sortValue: (p) => p.tasks.open, render: (p) => p.tasks.open },
  { id: "late", header: "En retard", numeric: true, sortValue: (p) => p.tasks.late, render: (p) => <span data-alert={p.tasks.late > 0 || undefined}>{p.tasks.late}</span> },
  { id: "approval", header: "À valider", numeric: true, sortValue: (p) => p.tasks.awaitingApproval, render: (p) => p.tasks.awaitingApproval },
  { id: "published", header: "Publiées 30 j", numeric: true, sortValue: (p) => p.tasks.publishedLast30Days, render: (p) => p.tasks.publishedLast30Days },
  {
    id: "alerts",
    header: "Alertes",
    numeric: true,
    sortValue: (p) => p.alerts.p1 * 100 + p.alerts.active,
    render: (p) => (p.alerts.p1 > 0 ? `${p.alerts.active} dont ${p.alerts.p1} P1` : p.alerts.active),
  },
  {
    id: "activity",
    header: "Dernière activité",
    sortValue: (p) => p.lastActivityAt ?? "",
    render: (p) => (p.lastActivityAt ? dateFmt.format(new Date(p.lastActivityAt)) : <span className="muted">Aucune</span>),
  },
];

type TypeFilter = ProductType | "none" | "all";

function PortfolioTab({ roadmaps }: { roadmaps: RoadmapSnapshot[] }) {
  const health = usePortfolio();
  const [params, setParams] = useSearchParams();
  const rawType = params.get("type");
  const typeFilter: TypeFilter = rawType === "none" || PRODUCT_TYPES.some((t) => t.id === rawType) ? (rawType as TypeFilter) : "all";
  const setType = (t: TypeFilter) => {
    const next = new URLSearchParams(params);
    if (t === "all") next.delete("type");
    else next.set("type", t);
    setParams(next, { replace: true });
  };
  const all = health.data ?? [];
  const strata = [
    ...PRODUCT_TYPES.map((t) => ({ id: t.id as TypeFilter, label: t.label, n: all.filter((p) => p.type === t.id).length })),
    { id: "none" as TypeFilter, label: "Non classés", n: all.filter((p) => p.type === null).length },
  ].filter((s) => s.n > 0 || s.id === typeFilter);
  const visible = typeFilter === "all" ? all : all.filter((p) => (typeFilter === "none" ? p.type === null : p.type === typeFilter));
  const planningKey = roadmaps.map((r) => r.id + ":" + r.sourceCommit + ":" + r.planningState).join("|");
  const counts = health.data
    ? (["at_risk", "watch", "ok"] as const).map((h) => [h, health.data.filter((p) => p.health === h).length] as const)
    : [];
  return (
    <div className="stack">
      <section aria-labelledby="rm-health" className="stack">
        <div className="rm-section-head">
          <h3 id="rm-health">Santé opérationnelle des produits</h3>
          {counts.length ? (
            <p className="rm-health-sum">
              {counts.map(([h, n]) => (
                <StatusBadge key={h} tone={HEALTH[h].tone}>
                  {n} {HEALTH[h].label.toLocaleLowerCase("fr")}
                </StatusBadge>
              ))}
            </p>
          ) : null}
        </div>
        {health.isPending ? <SkeletonStack rows={3} label="Chargement du portefeuille" /> : null}
        {health.isError ? <ErrorState error={health.error} retry={() => void health.refetch()} /> : null}
        {health.data && all.length > 0 ? (
          <div className="product-filter pt-strata" role="group" aria-label="Typologie">
            <button type="button" className="chip-btn" aria-pressed={typeFilter === "all"} onClick={() => setType("all")}>
              Tous ({all.length})
            </button>
            {strata.map((s) => (
              <button key={s.id} type="button" className="chip-btn" aria-pressed={typeFilter === s.id} onClick={() => setType(s.id)}>
                {s.label} ({s.n})
              </button>
            ))}
          </div>
        ) : null}
        {health.data ? (
          <DataTable
            ariaLabel="Santé des produits"
            columns={healthColumns}
            rows={[...visible].sort((a, b) => HEALTH_RANK(a) - HEALTH_RANK(b))}
            rowKey={(p) => p.id}
            stackable
            emptyLabel={all.length === 0 ? "Aucun produit lisible." : "Aucun produit dans cette typologie."}
          />
        ) : null}
        <p className="muted">Calculé depuis les tâches, alertes et publications de Studio. Ce n'est pas un indicateur d'avancement des roadmaps.</p>
      </section>
      {roadmaps.some(isHistoricalPlanning) ? (
        <details className="card">
          <summary>Simulation du portefeuille — scénarios historiques</summary>
          <p>Au moins un plan source est historique. Les résultats ne sont pas une prévision empirique du lancement conjoint.</p>
          <PortfolioPlanning key={planningKey} roadmaps={roadmaps} />
        </details>
      ) : (
        <PortfolioPlanning key={planningKey} roadmaps={roadmaps} />
      )}
    </div>
  );
}

export function RoadmapsPage({ me }: { me: Me }) {
  const permitted = me.grants.some((g) => g.role === "admin" && g.productId === null);
  const roadmaps = useQuery({
    queryKey: ["roadmaps", me.userId],
    queryFn: async () => unwrap(await api.GET("/roadmaps")),
    enabled: permitted,
  });
  const [params, setParams] = useSearchParams();
  if (!permitted) return <Navigate to="/today" replace />;

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const rawTab = params.get("tab");
  const tab: TabId = TABS.includes(rawTab as TabId) ? (rawTab as TabId) : "phases";
  const list = roadmaps.data ?? [];
  const current = list.find((r) => r.id === params.get("project")) ?? list[0];

  return (
    <article className="rm-page" aria-labelledby="roadmaps-title">
      <PageHeader
        title={<span id="roadmaps-title">Roadmaps</span>}
        actions={
          list.length > 1 ? (
            <nav className="product-filter" aria-label="Projets">
              {list.map((r) => (
                <button key={r.id} className="chip-btn" type="button" aria-pressed={current?.id === r.id} onClick={() => set("project", r.id)}>
                  {r.title}
                </button>
              ))}
            </nav>
          ) : null
        }
      />
      {roadmaps.isPending ? <SkeletonStack rows={5} label="Chargement des roadmaps" /> : null}
      {roadmaps.isError ? <ErrorState error={roadmaps.error} retry={() => void roadmaps.refetch()} /> : null}
      {roadmaps.data?.length === 0 ? (
        <>
          <EmptyState title="Aucune roadmap disponible" description="Vérifiez la synchronisation et les autorisations GitHub." />
          <ReconciliationPanel userId={me.userId} />
        </>
      ) : null}
      {current ? (
        <>
          <Masthead roadmap={current} />
          <Tabs
            ariaLabel="Vues de la roadmap"
            activeId={tab}
            onChange={(id) => set("tab", id)}
            tabs={[
              { id: "phases", label: "Phases & jalons", badge: current.phases.length, content: <PhasesTab key={current.id} roadmap={current} /> },
              { id: "planning", label: "Planification", content: <PlanningTab roadmap={current} /> },
              {
                id: "backlog",
                label: "Backlog GitHub",
                badge: current.backlog.filter((i) => i.state === "open").length,
                content: <BacklogTab key={current.id} roadmap={current} userId={me.userId} />,
              },
              { id: "portfolio", label: "Portefeuille", content: <PortfolioTab roadmaps={list} /> },
            ]}
          />
        </>
      ) : null}
    </article>
  );
}
