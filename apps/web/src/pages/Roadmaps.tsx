import { BrandLogo } from "../components/BrandLogo";
import { DependenciesTab, WorkspaceTab } from "./RoadmapsDemo";
import type { Me, RoadmapSnapshot } from "@trigenys/studio-contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { api, unwrap } from "../api/client";
import { PRODUCT_TYPES, type PortfolioHealth, type ProductType, usePortfolio } from "../api/v3-queries";
import { ProductTypeSelect } from "../components/ProductTypeSelect";
import { EmpiricalPlanning, isHistoricalPlanning } from "../components/EmpiricalPlanning";
import { PortfolioPlanning } from "../components/PortfolioPlanning";
import { ProjectPlanning } from "../components/ProjectPlanning";
import { ReconciliationPanel } from "../components/ReconciliationPanel";
import { dateFmt } from "../components/dates";
import { type BadgeTone, EmptyState, ErrorState, KeyValueList, MonoText, PageHeader, Panel, SkeletonStack, StatusBadge, Tabs } from "../components/ui";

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
  at_risk: { label: "À risque", tone: "danger", hint: "Alerte P1 ou publication en échec" },
  watch: { label: "À surveiller", tone: "warn", hint: "Travail en retard" },
  ok: { label: "Sain", tone: "success", hint: "Aucun retard ni incident" },
};
const HEALTH_ORDER = ["at_risk", "watch", "ok"] as const;
const TABS = ["phases", "kanban", "planning", "backlog", "portfolio", "dependencies", "workspace"] as const;
type TabId = (typeof TABS)[number];

const norm = (s: string) => s.toLocaleLowerCase("fr");
const phaseCode = (id: string) => `PH-${id}`;
const shortDate = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

const countBy = (tasks: Phase["tasks"]) => ({
  prepared: tasks.filter((t) => t.status === "prepared").length,
  partial: tasks.filter((t) => t.status === "partial").length,
  planned: tasks.filter((t) => t.status === "planned").length,
});

function phaseRole(roadmap: RoadmapSnapshot, id: string) {
  if (id === roadmap.currentPhase) return "current" as const;
  if (id === roadmap.nextPhase) return "next" as const;
  return undefined;
}

function phaseStatus(roadmap: RoadmapSnapshot, p: Phase): { label: string; tone: BadgeTone } {
  const c = countBy(p.tasks);
  const role = phaseRole(roadmap, p.id);
  if (role === "current") return { label: "Phase actuelle", tone: "accent" };
  if (role === "next") return { label: "Prochaine étape", tone: "neutral" };
  if (p.tasks.length > 0 && c.prepared === p.tasks.length) return { label: "Préparée", tone: "success" };
  if (c.prepared + c.partial > 0) return { label: "Partiellement préparée", tone: "warn" };
  return { label: "À traiter", tone: "neutral" };
}

function SegmentBar({ tasks }: { tasks: Phase["tasks"] }) {
  const c = countBy(tasks);
  if (tasks.length === 0) return <span className="rm-bar" data-empty="true" aria-hidden="true" />;
  return (
    <span className="rm-bar" aria-hidden="true">
      {(["prepared", "partial", "planned"] as const).map((k) =>
        c[k] > 0 ? <span key={k} className="rm-bar-seg" data-status={k} style={{ flexGrow: c[k] }} /> : null,
      )}
    </span>
  );
}

function RoadmapHeader({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const stale = roadmap.syncStatus === "stale";
  const all = roadmap.phases.flatMap((p) => p.tasks);
  const prepared = all.filter((t) => t.status === "prepared").length;
  return (
    <PageHeader
      meta={
        <>
          <span>
            {roadmap.repository} → {roadmap.projectName ?? roadmap.title}
          </span>
          <span role="status" className="rm-sync">
            <StatusBadge tone={stale ? "warn" : "success"}>{stale ? "Dernier état connu — données non actualisées" : <><BrandLogo brand="github" size={14} />Synchronisé avec GitHub</>}</StatusBadge>
          </span>
          <span className="v3-chip"><BrandLogo brand="github" size={14} />GitHub · Lecture seule</span>
        </>
      }
      title={<span id="roadmaps-title">Roadmap d'exécution — {roadmap.title}</span>}
      lede={
        <>
          Synchronisée le {dateFmt.format(new Date(roadmap.syncedAt))} depuis le commit <MonoText>{roadmap.sourceCommit.slice(0, 8)}</MonoText>, plan
          du {roadmap.asOf}. Édition directe sur GitHub.
        </>
      }
      actions={
        <>
          {all.length > 0 ? (
            <p className="rm-progress">
              <span className="rm-progress-label">Tâches préparées</span>
              <span className="rm-progress-figure">
                <MonoText>
                  {prepared} / {all.length}
                </MonoText>
                <SegmentBar tasks={all} />
              </span>
            </p>
          ) : null}
          <a className="btn btn-primary" href={roadmap.sourceUrl} target="_blank" rel="noreferrer">
            <BrandLogo brand="github" size={16} />Roadmap officielle GitHub <span aria-hidden="true">↗</span>
          </a>
        </>
      }
    />
  );
}

function PhasesTab({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const [filter, setFilter] = useState("");
  const q = norm(filter);
  const visible = roadmap.phases.filter((p) => [p.title, phaseCode(p.id), ...p.tasks.map((t) => t.title)].some((s) => norm(s).includes(q)));
  const all = countBy(roadmap.phases.flatMap((p) => p.tasks));
  const titleOf = (id: string | null | undefined) => roadmap.phases.find((p) => p.id === id);
  const current = titleOf(roadmap.currentPhase);
  const next = titleOf(roadmap.nextPhase);
  return (
    <div className="v3-split">
      <div className="v3-stack rm-main">
        <div className="rm-toolbar">
          <label className="rm-search">
            Rechercher une phase ou une tâche
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <span className="v3-panel-meta">{plural(roadmap.phases.length, "phase")}</span>
        </div>
        {roadmap.phases.length === 0 ? <EmptyState title="Aucune phase publiée" description="La roadmap source ne décrit pas encore de phase." /> : null}
        {roadmap.phases.length > 0 && visible.length === 0 ? (
          <EmptyState title="Aucun résultat" description="Aucune phase ni tâche ne correspond à la recherche." />
        ) : null}
        {visible.length > 0 ? (
          <ol className="rm-phases" aria-label="Phases de la roadmap">
            {visible.map((p) => {
              const role = phaseRole(roadmap, p.id);
              const status = phaseStatus(roadmap, p);
              const c = countBy(p.tasks);
              return (
                <li key={p.id}>
                  <details className="rm-phase" data-role={role} open={role !== undefined || !!filter ? true : undefined}>
                    <summary>
                      <span className="rm-chevron" aria-hidden="true" />
                      <MonoText className="rm-phase-id">{phaseCode(p.id)}</MonoText>
                      <strong className="rm-phase-title">{p.title}</strong>
                      <SegmentBar tasks={p.tasks} />
                      <MonoText className="rm-phase-count" title={c.partial ? plural(c.partial, "tâche partielle", "tâches partielles") : undefined}>
                        {c.prepared} / {p.tasks.length}
                        <span className="visually-hidden"> préparées</span>
                      </MonoText>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </summary>
                    {p.tasks.length === 0 ? (
                      <p className="muted rm-phase-empty">Aucune tâche décrite pour cette phase.</p>
                    ) : (
                      <ul className="rm-tasks">
                        {p.tasks.map((t) => (
                          <li key={t.id} data-status={t.status}>
                            <MonoText className="rm-task-id">{t.id}</MonoText>
                            <span className="rm-task-title">{t.title}</span>
                            <StatusBadge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</StatusBadge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>

      <aside className="v3-stack" aria-label="Contexte de la roadmap">
        <Panel title="Avancement" flush meta={roadmap.asOf}>
          <KeyValueList
            label="Avancement de la roadmap"
            items={[
              { label: "Phase actuelle", value: current ? `${phaseCode(current.id)} · ${current.title}` : null },
              { label: "Prochaine étape", value: next ? `${phaseCode(next.id)} · ${next.title}` : null },
              { label: "Tâches préparées", value: all.prepared, tone: "success" },
              { label: "Partielles", value: all.partial, tone: all.partial > 0 ? "warn" : undefined },
              { label: "À traiter", value: all.planned },
            ]}
          />
          <p className="muted cc-note">Préparé = conception disponible, et non fonctionnalité validée.</p>
        </Panel>
        <Panel title="Fenêtres prévisionnelles">
          {roadmap.milestones.length === 0 ? (
            <p className="muted rm-flat">Aucune fenêtre publiée dans la roadmap.</p>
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
          <p className="muted rm-flat rm-small">Fenêtres indicatives issues de la roadmap, non des engagements datés.</p>
        </Panel>
        {roadmap.note ? (
          <Panel title="Note de la roadmap">
            <p className="rm-flat rm-small">{roadmap.note}</p>
          </Panel>
        ) : null}
      </aside>
    </div>
  );
}

// Same tasks as « Phases & jalons », regrouped by progress instead of by phase.
function KanbanTab({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const cards = roadmap.phases.flatMap((p) => p.tasks.map((t) => ({ ...t, phase: p.id })));
  if (cards.length === 0) return <EmptyState title="Aucune tâche dans cette roadmap" description="Les tâches des phases apparaîtront ici, classées par avancement." />;
  return (
    <div className="crm-board rm-kanban">
      {(["planned", "partial", "prepared"] as const).map((status) => {
        const col = cards.filter((c) => c.status === status);
        return (
          <section key={status} className="crm-col" aria-label={STATUS[status].label}>
            <header className="crm-col-head">
              <h2>{STATUS[status].label}</h2>
              <span className="crm-col-count">{col.length}</span>
            </header>
            <ul className="crm-cards">
              {col.map((c) => (
                <li key={`${c.phase}:${c.id}`} className="crm-card">
                  <span className="crm-card-meta">
                    {phaseCode(c.phase)} · {c.id}
                  </span>
                  <span>{c.title}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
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

const priorityRank = (p: string | null) => (p && /^P\d$/i.test(p) ? Number(p.slice(1)) : 9);
const priorityTone = (p: string | null): BadgeTone => {
  const r = priorityRank(p);
  return r <= 1 ? "danger" : r === 2 ? "warn" : "neutral";
};

function BacklogTab({ roadmap, userId }: { roadmap: RoadmapSnapshot; userId: string }) {
  const [state, setState] = useState<"all" | Issue["state"]>("open");
  const [filter, setFilter] = useState("");
  const open = roadmap.backlog.filter((i) => i.state === "open").length;
  const closed = roadmap.backlog.length - open;
  const q = norm(filter);
  const rows = roadmap.backlog
    .filter((i) => (state === "all" || i.state === state) && norm(`#${i.number} ${i.title} ${i.phase ?? ""} ${i.priority ?? ""}`).includes(q))
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.number - b.number);
  const groups = [
    ...roadmap.phases.map((p) => ({ id: p.id, label: `${phaseCode(p.id)} · ${p.title}`, role: phaseRole(roadmap, p.id), items: rows.filter((i) => i.phase === p.id) })),
    {
      id: "none",
      label: "Hors phase",
      role: undefined,
      items: rows.filter((i) => !i.phase || !roadmap.phases.some((p) => p.id === i.phase)),
    },
  ].filter((g) => g.items.length > 0);
  const choices = [
    ["open", `Ouvertes (${open})`],
    ["closed", `Fermées (${closed})`],
    ["all", `Toutes (${roadmap.backlog.length})`],
  ] as const;
  const kinds = (k: Issue["kind"]) => roadmap.backlog.filter((i) => i.kind === k && i.state === "open").length;
  return (
    <div className="v3-stack">
      <div className="v3-split">
        <div className="v3-stack rm-main">
          <div className="rm-toolbar">
            <div className="v3-segmented" role="group" aria-label="État des issues">
              {choices.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={state === id} onClick={() => setState(id)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="rm-search">
              Rechercher une issue
              <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
          </div>
          <Panel title={<><BrandLogo brand="github" size={18} />Backlog GitHub</>} meta={plural(rows.length, "issue")} flush>
            {groups.length === 0 ? (
              <p className="muted rm-empty-row">{roadmap.backlog.length === 0 ? "Aucune issue synchronisée." : "Aucune issue ne correspond aux filtres."}</p>
            ) : (
              groups.map((g) => (
                <section key={g.id} className="rm-group" aria-label={g.label}>
                  <h3 className="rm-group-head" data-role={g.role}>
                    <span className="rm-dot" aria-hidden="true" />
                    {g.label}
                    <span className="rm-group-count">{g.items.length}</span>
                  </h3>
                  <ul className="rm-issues">
                    {g.items.map((i) => (
                      <li key={i.number} data-state={i.state}>
                        <span className="rm-prio" data-tone={priorityTone(i.priority)}>
                          {i.priority ?? "—"}
                        </span>
                        <MonoText className="rm-issue-num">#{i.number}</MonoText>
                        <a className="rm-issue-title" href={i.url} target="_blank" rel="noreferrer">
                          {i.title}
                        </a>
                        <span className="v3-chip">{KIND[i.kind]}</span>
                        <StatusBadge tone={i.state === "open" ? "accent" : "neutral"}>{i.state === "open" ? "Ouverte" : "Fermée"}</StatusBadge>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </Panel>
        </div>
        <aside className="v3-stack" aria-label="Synthèse du backlog">
          <Panel title="Synthèse" flush meta={`${roadmap.repository}`}>
            <KeyValueList
              label="Synthèse du backlog"
              items={[
                { label: "Ouvertes", value: open },
                { label: "Fermées", value: closed },
                { label: "Epics ouverts", value: kinds("epic") },
                { label: "Stories ouvertes", value: kinds("story") },
                { label: "Sans priorité", value: roadmap.backlog.filter((i) => i.state === "open" && !i.priority).length },
                { label: "Hors phase", value: roadmap.backlog.filter((i) => i.state === "open" && !i.phase).length },
              ]}
            />
            <p className="muted cc-note">
              Phase et priorité issues de la configuration AppFactory et des métadonnées des issues. Fermée ne signifie pas validée ; ce ne sont pas
              les colonnes du tableau GitHub Projects.
            </p>
          </Panel>
        </aside>
      </div>
      <ReconciliationPanel userId={userId} />
    </div>
  );
}

function ProductCard({ p }: { p: PortfolioHealth }) {
  const h = HEALTH[p.health];
  return (
    <li className="rm-card" data-health={p.health}>
      <div className="rm-card-head">
        <h3>{p.name}</h3>
        <StatusBadge tone={h.tone} title={h.hint}>
          {h.label}
        </StatusBadge>
      </div>
      <div className="rm-card-type">
        <ProductTypeSelect product={p} />
      </div>
      <p className="rm-card-sub">
        {p.lastActivityAt ? `Activité ${shortDate.format(new Date(p.lastActivityAt))}` : "Aucune activité"} ·{" "}
        {plural(p.activeObjectives, "objectif actif", "objectifs actifs")}
      </p>
      <dl className="rm-card-stats">
        <div>
          <dt>Ouvertes</dt>
          <dd>{p.tasks.open}</dd>
        </div>
        <div>
          <dt>En retard</dt>
          <dd data-tone={p.tasks.late > 0 ? "danger" : undefined}>{p.tasks.late}</dd>
        </div>
        <div>
          <dt>À valider</dt>
          <dd>{p.tasks.awaitingApproval}</dd>
        </div>
        <div>
          <dt title="Publiées sur les 30 derniers jours">
            Publiées<span className="visually-hidden"> sur 30 jours</span>
          </dt>
          <dd>{p.tasks.publishedLast30Days}</dd>
        </div>
      </dl>
      <p className="rm-card-why">
        {p.alerts.p1 > 0
          ? `${p.alerts.active} alertes dont ${p.alerts.p1} P1`
          : p.alerts.active > 0
            ? plural(p.alerts.active, "alerte active", "alertes actives")
            : "Aucune alerte active"}
        {p.publishing.failed > 0 ? ` · ${plural(p.publishing.failed, "publication en échec", "publications en échec")}` : ""}
      </p>
      <div className="rm-card-foot">
        <span className="muted">{plural(p.publishing.scheduled, "publication planifiée", "publications planifiées")}</span>
        <Link to={`/today?product=${encodeURIComponent(p.id)}`} aria-label={`Ouvrir ${p.name}`}>
          Ouvrir <span aria-hidden="true">→</span>
        </Link>
      </div>
    </li>
  );
}

type TypeFilter = ProductType | "none" | "all";

function PortfolioTab({ roadmaps }: { roadmaps: RoadmapSnapshot[] }) {
  const health = usePortfolio();
  const [params, setParams] = useSearchParams();
  const rawType = params.get("type");
  const typeFilter: TypeFilter = rawType === "none" || PRODUCT_TYPES.some((t) => t.id === rawType) ? (rawType as TypeFilter) : "all";
  const healthFilter = HEALTH_ORDER.find((h) => h === params.get("health")) ?? "all";
  const setFilter = (key: "type" | "health", value: string) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };
  const setType = (t: TypeFilter) => setFilter("type", t);
  const all = health.data ?? [];
  const strata = [
    ...PRODUCT_TYPES.map((t) => ({ id: t.id as TypeFilter, label: t.label, n: all.filter((p) => p.type === t.id).length })),
    { id: "none" as TypeFilter, label: "Non classés", n: all.filter((p) => p.type === null).length },
  ].filter((s) => s.n > 0 || s.id === typeFilter);
  const ofType = typeFilter === "all" ? all : all.filter((p) => (typeFilter === "none" ? p.type === null : p.type === typeFilter));
  const visible = healthFilter === "all" ? ofType : ofType.filter((p) => p.health === healthFilter);
  const planningKey = roadmaps.map((r) => r.id + ":" + r.sourceCommit + ":" + r.planningState).join("|");
  const rank = (p: PortfolioHealth) => HEALTH_ORDER.indexOf(p.health);
  const ranked = [...visible].sort((a, b) => rank(a) - rank(b) || b.alerts.p1 - a.alerts.p1 || b.tasks.late - a.tasks.late);
  return (
    <div className="v3-stack">
      <section aria-labelledby="rm-health" className="v3-stack rm-portfolio">
        <div className="rm-section-head">
          <h2 id="rm-health">Santé opérationnelle des produits</h2>
          {health.data?.length ? (
            <p className="rm-health-sum">
              {HEALTH_ORDER.map((key) => {
                const n = health.data.filter((p) => p.health === key).length;
                return n > 0 ? (
                  <span key={key} className="rm-cat-head" data-health={key}>
                    <span className="rm-dot" aria-hidden="true" />
                    {n} {HEALTH[key].label.toLocaleLowerCase("fr")}
                  </span>
                ) : null;
              })}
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
        {all.length > 0 ? (
          <div className="product-filter pt-strata" role="group" aria-label="Santé">
            <button type="button" className="chip-btn" aria-pressed={healthFilter === "all"} onClick={() => setFilter("health", "all")}>
              Toutes ({ofType.length})
            </button>
            {HEALTH_ORDER.map((h) => (
              <button key={h} type="button" className="chip-btn" aria-pressed={healthFilter === h} onClick={() => setFilter("health", h)}>
                {HEALTH[h].label} ({ofType.filter((p) => p.health === h).length})
              </button>
            ))}
          </div>
        ) : null}
        {health.data?.length === 0 ? <EmptyState title="Aucun produit lisible" description="Votre périmètre ne contient aucun produit." /> : null}
        {all.length > 0 && visible.length === 0 ? <p className="muted">Aucun produit ne correspond à ces filtres.</p> : null}
        {ranked.length > 0 ? (
          <ul className="rm-cards" aria-label="Produits, du plus à risque au plus sain">
            {ranked.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </ul>
        ) : null}
        <p className="muted rm-flat rm-small">
          Calculé depuis les tâches, alertes et publications de Studio. Ce n'est pas un indicateur d'avancement des roadmaps.
        </p>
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
      {list.length > 1 ? (
        <nav className="v3-segmented rm-projects" aria-label="Projets">
          {list.map((r) => (
            <button key={r.id} type="button" aria-pressed={current?.id === r.id} onClick={() => set("project", r.id)}>
              {r.title}
            </button>
          ))}
        </nav>
      ) : null}
      {current ? null : <PageHeader title={<span id="roadmaps-title">Roadmaps</span>} />}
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
          <RoadmapHeader roadmap={current} />
          <Tabs
            ariaLabel="Vues de la roadmap"
            variant="segmented"
            activeId={tab}
            onChange={(id) => set("tab", id)}
            tabs={[
              { id: "phases", label: "Phases & jalons", badge: current.phases.length, content: <PhasesTab key={current.id} roadmap={current} /> },
              { id: "kanban", label: "Kanban", content: tab === "kanban" ? <KanbanTab roadmap={current} /> : null },
              { id: "planning", label: "Planification", content: <PlanningTab roadmap={current} /> },
              {
                id: "backlog",
                label: <><BrandLogo brand="github" size={16} />Backlog GitHub</>,
                badge: current.backlog.filter((i) => i.state === "open").length,
                content: <BacklogTab key={current.id} roadmap={current} userId={me.userId} />,
              },
              { id: "portfolio", label: "Portefeuille", content: <PortfolioTab roadmaps={list} /> },
              { id: "dependencies", label: "Dépendances", content: tab === "dependencies" ? <DependenciesTab /> : null },
              { id: "workspace", label: "Workspace produit", content: tab === "workspace" ? <WorkspaceTab /> : null },
            ]}
          />
        </>
      ) : null}
    </article>
  );
}
