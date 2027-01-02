import type { Me } from "@trigenys/studio-contracts";
import { useDeferredValue, useMemo, useState } from "react";
import { Link, NavLink, Navigate, useParams, useSearchParams } from "react-router";
import { useAssigneeNames, useProducts, useTasks } from "../api/queries";
import { BriefPanel, StageStrip, inStage, stageById, type StageId } from "../components/ProductionQueue";
import { Empty, ErrorState, Loading } from "../components/States";
import { TaskList } from "../components/TaskList";
import { TodayBoard, canReview, isActionable } from "../components/TodayBoard";
import { Avatar, PageHeader } from "../components/ui";
import { ProductScope } from "../components/shell/ProductScope";
import { STATE_LABELS, VIEWS, isLate, isoWeek, searchTasks, sortTasks, viewById } from "../views";

const TITLES: Record<string, string> = {
  mine: "Mes tâches",
  review: "File de validation",
  scheduled: "Publications programmées",
  late: "Tâches en retard",
  library: "Bibliothèque de contenus",
};
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function DashboardPage({ me }: { me: Me }) {
  const { view: viewId } = useParams();
  const view = viewById(viewId);
  const [params, setParams] = useSearchParams();
  const productId = params.get("product");
  const query = params.get("q") ?? "";
  const libraryState = params.get("state");
  const libraryType = params.get("type");
  const librarySeries = params.get("series");
  const reviewerMe = params.get("reviewer") === "me";
  const stage = stageById(params.get("stage"));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const deferredQuery = useDeferredValue(query);

  const products = useProducts();
  const tasks = useTasks(productId);
  const now = useMemo(() => new Date(), [tasks.dataUpdatedAt]);

  const productNames = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.name])), [products.data]);
  const ctx = useMemo(() => ({ now, userId: me.userId }), [now, me.userId]);
  const counts = useMemo(
    () => Object.fromEntries(VIEWS.map((v) => [v.id, (tasks.data ?? []).filter((t) => v.matches(t, ctx)).length])),
    [tasks.data, ctx],
  );
  // The view (and library filters, search) first; the stage strip breaks that
  // set down and, when a stage is picked, narrows it further.
  const inView = useMemo(() => {
    if (!view || !tasks.data) return [];
    const scoped = tasks.data.filter(
      (t) =>
        view.matches(t, ctx) &&
        (view.id !== "library" || ((!libraryState || t.state === libraryState) && (!libraryType || t.type === libraryType) && (!librarySeries || t.seriesKey === librarySeries))) &&
        (view.id !== "review" || !reviewerMe || t.reviewerId === me.userId),
    );
    return searchTasks(scoped, deferredQuery);
  }, [view, tasks.data, ctx, deferredQuery, libraryState, libraryType, librarySeries, reviewerMe, me.userId]);
  const visible = useMemo(() => {
    const matches = view?.id !== "today" && stage ? inView.filter((t) => inStage(t, stage)) : inView;
    return view?.id === "library" ? [...matches].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) : sortTasks(matches, now);
  }, [view, inView, stage, now]);
  const listedProducts = useMemo(() => [...new Set((tasks.data ?? []).map((t) => t.productId))].sort(), [tasks.data]);
  const assigneeNames = useAssigneeNames(listedProducts);

  if (!view) return <Navigate to="/today" replace />;

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === "q" });
  };
  const keepParams = params.toString() ? `?${params.toString()}` : "";
  const writer = me.grants.some((g) => g.role === "admin" || g.role === "operator");
  const isToday = view.id === "today";
  const scoped = tasks.data ?? [];
  const priorities = scoped.filter((t) => t.assigneeId === me.userId && isActionable(t));
  const nextTask = sortTasks(priorities, now)[0];
  const reviewable = scoped.filter((t) => t.state === "awaiting_approval" && canReview(me, t)).length;
  const firstName = me.name.trim().split(/\s+/)[0] ?? me.name;
  const dateLabel = now.toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "short", year: "numeric" });
  const selected = visible.find((t) => t.id === selectedId) ?? visible[0];
  const lateCount = inView.filter((t) => isLate(t, now)).length;
  const approvalCount = inView.filter((t) => t.state === "awaiting_approval").length;
  const newTask = writer ? (
    <Link to={`/tasks/new${productId ? `?product=${productId}` : ""}`} className={isToday && (nextTask || tasks.isPending) ? "btn" : "btn btn-primary"}>
      Nouvelle tâche
    </Link>
  ) : null;

  return (
    <>
      {isToday ? (
        <PageHeader
          leading={<Avatar name={me.name} size="lg" />}
          meta={
            <>
              <span className="ds-mono td-date">{dateLabel}</span>
              <span className="v3-chip td-scope-chip">{productId ? (productNames.get(productId) ?? productId) : "Tous les produits"}</span>
            </>
          }
          title={
            <>
              <span className="visually-hidden">Ma journée — </span>
              Bonjour {firstName}
              {tasks.data ? (
                <span className="td-headline">
                  {" "}
                  — {priorities.length} {priorities.length > 1 ? "priorités" : "priorité"}, {reviewable} {reviewable > 1 ? "validations" : "validation"}
                </span>
              ) : null}
            </>
          }
          actions={
            <>
              <ProductScope className="product-scope-inline" />
              {newTask}
              {nextTask ? (
                <Link className="btn btn-primary" to={`/tasks/${nextTask.id}`} title={nextTask.title}>
                  Reprendre<span className="visually-hidden"> {nextTask.title}</span>
                </Link>
              ) : null}
            </>
          }
        />
      ) : (
        <PageHeader
          eyebrow="File de production"
          meta={<span className="ds-mono td-date">S{isoWeek(now)} · {dateLabel}</span>}
          title={TITLES[view.id] ?? view.label}
          lede={
            tasks.data
              ? `${plural(inView.length, "contenu", "contenus")} · ${lateCount} en retard · ${approvalCount} en approbation`
              : undefined
          }
          actions={
            <>
              <ProductScope className="product-scope-inline" />
              {newTask}
            </>
          }
        />
      )}

      {isToday && tasks.data ? <TodayBoard me={me} tasks={tasks.data} productId={productId} productNames={productNames} now={now} /> : null}
      {isToday ? <h2 className="td-queue-title">File de travail</h2> : null}
      <div className="toolbar">
      <nav className="views" aria-label="Vues">
        {VIEWS.map((v) => (
          <NavLink key={v.id} to={`/${v.id}${keepParams}`} className="view-link">
            {v.label}
            <span className="count" aria-label={`${counts[v.id] ?? 0} tâches`}>
              {tasks.data ? counts[v.id] : "–"}
            </span>
          </NavLink>
        ))}
      </nav>

      <div className="search">
        <label htmlFor="q">Rechercher une tâche</label>
        <input
          id="q"
          type="search"
          placeholder="Titre, brief, type…"
          value={query}
          onChange={(e) => setParam("q", e.target.value || null)}
        />
      </div>
      </div>

      {view.id === "review" && tasks.data ? (
        <section className="card stack" aria-label="Gouvernance des approbations">
          <div className="ds-section-heading">
            <h2>File de décisions & validations (règle des 4 yeux)</h2>
            <span className="chip">{counts.review ?? 0} en attente</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            Chaque version de contenu exige une approbation explicite par une personne distincte de son auteur avant toute planification sociale.
          </p>
          <label className="check">
            <input type="checkbox" checked={reviewerMe} onChange={(e) => setParam("reviewer", e.target.checked ? "me" : null)} /> Seulement celles qui me sont désignées
          </label>
        </section>
      ) : null}
      {view.id === "library" ? <section className="card stack" aria-label="Ressources du produit"><p>Retrouvez les contenus préparés dans Studio, y compris ceux déjà publiés. Les articles du CMS restent dans les entrées.</p><div className="actions"><Link className="btn" to={"/brand-kits" + (productId ? "?product=" + encodeURIComponent(productId) : "")}>Kits de marque</Link><Link className="btn" to="/imports">Inventaire du CMS</Link></div><div className="form-row"><label>État du contenu<select value={libraryState ?? ""} onChange={(e) => setParam("state", e.target.value || null)}><option value="">Tous les états</option>{Object.entries(STATE_LABELS).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</select></label><label>Type de contenu<select value={libraryType ?? ""} onChange={(e) => setParam("type", e.target.value || null)}><option value="">Tous les types</option>{[...new Set((tasks.data ?? []).map(t => t.type))].sort().map(type => <option key={type} value={type}>{type}</option>)}</select></label><label>Série<select value={librarySeries ?? ""} onChange={(e) => setParam("series", e.target.value || null)}><option value="">Toutes les séries</option>{[...new Set([...(tasks.data ?? []).flatMap(t => t.seriesKey ? [t.seriesKey] : []), ...(librarySeries ? [librarySeries] : [])])].sort().map(key => <option key={key} value={key}>{key}</option>)}</select></label></div></section> : null}
      {!isToday && tasks.data ? <StageStrip tasks={inView} stage={(stage?.id as StageId | undefined) ?? null} onStage={(id) => setParam("stage", id)} /> : null}

      <div className={isToday ? undefined : "pq-layout"}>
        <section aria-labelledby="view-title" aria-busy={tasks.isPending}>
          <h2 id="view-title" className="visually-hidden">
            {view.label}
            {!isToday && stage ? ` · ${stage.label}` : ""}
          </h2>
          {tasks.isPending ? <Loading label="Chargement des tâches…" /> : null}
          {tasks.isError ? <ErrorState error={tasks.error} retry={() => void tasks.refetch()} /> : null}
          {tasks.data && visible.length === 0 ? (
            <Empty>
              {deferredQuery
                ? `Aucune tâche ne correspond à « ${deferredQuery} ».`
                : !isToday && stage && inView.length > 0
                  ? `Aucun contenu à l'étape « ${stage.label} » dans cette vue.`
                  : view.empty}
            </Empty>
          ) : null}
          {tasks.data && visible.length > 0 ? (
            <TaskList
              tasks={visible}
              now={now}
              productNames={productNames}
              assigneeNames={assigneeNames}
              meId={me.userId}
              selectedId={isToday ? undefined : selected?.id}
              onSelect={isToday ? undefined : setSelectedId}
            />
          ) : null}
        </section>
        {!isToday && selected ? <BriefPanel task={selected} now={now} productNames={productNames} assigneeNames={assigneeNames} meId={me.userId} /> : null}
      </div>
    </>
  );
}
