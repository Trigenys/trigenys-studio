import type { Me, RoadmapSnapshot } from "@trigenys/studio-contracts";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useRoadmaps } from "../api/queries";
import { formatDay } from "../components/DemoKit";
import { getPermissions } from "../components/shell/nav-config";
import { type BadgeTone, EmptyState, ErrorState, KeyValueList, Panel, SkeletonStack, StatusBadge } from "../components/ui";

// Screen 04, tickets tab: the GitHub backlog of the synced roadmaps (GET /roadmaps, global administrators).

type Ticket = RoadmapSnapshot["backlog"][number] & { key: string; project: RoadmapSnapshot };

export const toTickets = (snapshots: readonly RoadmapSnapshot[]): Ticket[] =>
  snapshots.flatMap((project) => project.backlog.map((i) => ({ ...i, key: `${project.id}-${i.number}`, project })));

const GROUPS: readonly { state: Ticket["state"]; label: string; tone: BadgeTone }[] = [
  { state: "open", label: "Ouverts", tone: "accent" },
  { state: "closed", label: "Fermés", tone: "success" },
];
const KIND: Record<Ticket["kind"], string> = { epic: "Épique", story: "Story", issue: "Ticket" };
const priorityTone = (p: string | null): BadgeTone => (p === "P0" ? "danger" : p === "P1" ? "warn" : "neutral");

const FILTERS: readonly { id: string; label: string; test: (t: Ticket) => boolean }[] = [
  { id: "all", label: "Toutes", test: () => true },
  { id: "p0", label: "P0", test: (t) => t.priority === "P0" },
  { id: "p1", label: "P1", test: (t) => t.priority === "P1" },
];
const byProject = (a: Ticket, b: Ticket) => a.project.title.localeCompare(b.project.title) || b.number - a.number;
// A ticket without priority comes last.
const byPriority = (a: Ticket, b: Ticket) => (a.priority ?? "~").localeCompare(b.priority ?? "~", "en") || byProject(a, b);
const PAGE = 50;

function Board({ snapshots }: { snapshots: readonly RoadmapSnapshot[] }) {
  const [params, setParams] = useSearchParams();
  const [expanded, setExpanded] = useState<readonly Ticket["state"][]>([]);
  const detail = useRef<HTMLDivElement>(null);
  const all = toTickets(snapshots);
  if (all.length === 0) return <EmptyState title="Aucun ticket" description="Les tickets des roadmaps synchronisées apparaîtront ici." />;

  const project = snapshots.find((s) => s.id === params.get("project"));
  const scoped = project ? all.filter((t) => t.project.id === project.id) : all;
  const filter = FILTERS.find((f) => f.id === params.get("filter")) ?? FILTERS[0]!;
  const sort = params.get("sort") === "project" ? "project" : "priority";
  const visible = scoped.filter(filter.test).sort(sort === "project" ? byProject : byPriority);
  // The detail panel always shows a listed ticket, even when a filter hides the one of the URL.
  const selected = visible.find((t) => t.key === params.get("issue")) ?? visible.find((t) => t.state === "open") ?? visible[0];
  const closed = scoped.filter((t) => t.state === "closed").length;
  const stale = snapshots.filter((s) => s.syncStatus === "stale");
  const phase = selected?.project.phases.find((p) => p.id === selected.phase);
  const set = (key: string, value: string | null) =>
    setParams(
      (p) => {
        if (value) p.set(key, value);
        else p.delete(key);
        return p;
      },
      { replace: true },
    );
  // On a small screen the panel sits below the whole list: bring it into view.
  const open = (key: string) => {
    set("issue", key);
    if (window.matchMedia("(max-width: 900px)").matches) detail.current?.scrollIntoView({ block: "start" });
  };
  return (
    <>
      {stale.map((s) => (
        <p key={s.id} className="muted cc-note" role="status">
          {s.title} : données en retard, dernière synchronisation le {formatDay(s.syncedAt)}.
        </p>
      ))}
      <div className="demo-two" data-wide-first>
        <div className="eng-groups">
          <div className="eng-tools">
            <div className="product-filter pt-strata" role="group" aria-label="Filtrer les tickets">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className="chip-btn" aria-pressed={f.id === filter.id} onClick={() => set("filter", f.id === "all" ? null : f.id)}>
                  {f.label} ({scoped.filter(f.test).length})
                </button>
              ))}
            </div>
            <label className="ws-select">
              Projet
              <select value={project?.id ?? ""} onChange={(e) => set("project", e.target.value || null)}>
                <option value="">Tous les projets</option>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-select">
              Trier par
              <select value={sort} onChange={(e) => set("sort", e.target.value === "project" ? "project" : null)}>
                <option value="priority">Priorité</option>
                <option value="project">Projet</option>
              </select>
            </label>
            <label className="eng-cycle">
              <span>
                Avancement : {closed}/{scoped.length} tickets fermés
              </span>
              <progress max={scoped.length || 1} value={closed} />
            </label>
          </div>
          {visible.length === 0 ? <EmptyState title="Aucun ticket pour ce filtre" /> : null}
          {GROUPS.map((g) => {
            const tickets = visible.filter((t) => t.state === g.state);
            const shown = expanded.includes(g.state) ? tickets : tickets.slice(0, PAGE);
            return tickets.length === 0 ? null : (
              <section key={g.state} aria-label={g.label}>
                <h2 className="eng-group-head">
                  <StatusBadge tone={g.tone}>{g.label}</StatusBadge> <span className="muted">{tickets.length}</span>
                </h2>
                <ul className="eng-issues">
                  {shown.map((t) => (
                    <li key={t.key}>
                      <button type="button" className="eng-issue" aria-pressed={t.key === selected?.key} onClick={() => open(t.key)}>
                        <StatusBadge tone={priorityTone(t.priority)}>{t.priority ?? "Sans priorité"}</StatusBadge>
                        <span className="demo-mono">#{t.number}</span>
                        <span className="eng-issue-title">{t.title}</span>
                        <span className="muted">{t.project.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {shown.length < tickets.length ? (
                  <button type="button" className="btn btn-sm dec-more" onClick={() => setExpanded((e) => [...e, g.state])}>
                    Afficher les {tickets.length - shown.length} tickets restants
                  </button>
                ) : null}
              </section>
            );
          })}
        </div>
        {selected ? (
          <div className="demo-stack" ref={detail}>
            <Panel title={selected.title} meta={<span className="demo-mono">#{selected.number}</span>}>
              <KeyValueList
                label="Propriétés"
                items={[
                  { label: "Projet", value: selected.project.title },
                  { label: "Dépôt", value: selected.project.repository },
                  { label: "Phase", value: phase ? `${phase.id} · ${phase.title}` : selected.phase },
                  { label: "Type", value: KIND[selected.kind] },
                  { label: "État", value: selected.state === "open" ? "Ouvert" : "Fermé" },
                  { label: "Priorité", value: selected.priority },
                  {
                    label: "Source",
                    value: (
                      <a href={selected.url} target="_blank" rel="noreferrer">
                        Ouvrir sur GitHub
                      </a>
                    ),
                  },
                ]}
              />
            </Panel>
          </div>
        ) : null}
      </div>
    </>
  );
}

export function EngineeringTickets({ me }: { me: Me }) {
  const permitted = getPermissions(me).roadmapAdmin;
  const roadmaps = useRoadmaps(me.userId, permitted);
  // The console stays open to product members for the deliverables tab.
  if (!permitted)
    return (
      <EmptyState
        title="Tickets réservés aux administrateurs globaux"
        description="Les livrables de vos produits restent consultables."
        action={<Link to="/engineering?tab=deliverables">Voir les livrables</Link>}
      />
    );
  if (roadmaps.isPending) return <SkeletonStack rows={4} label="Chargement des tickets" />;
  if (!roadmaps.data) return <ErrorState error={roadmaps.error!} retry={() => void roadmaps.refetch()} />;
  return <Board snapshots={roadmaps.data} />;
}
