import type { Me, RoadmapSnapshot } from "@trigenys/studio-contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router";
import { api, unwrap } from "../api/client";
import { ErrorState, Loading } from "../components/States";

const labels = { planned: "À traiter", prepared: "Préparé", partial: "Partiel" } as const;
function Roadmap({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const [filter, setFilter] = useState("");
  const visible = roadmap.phases.filter(p => [p.title, ...p.tasks.map(t => t.title)].some(s => s.toLocaleLowerCase("fr").includes(filter.toLocaleLowerCase("fr"))));
  return <section className="stack">
    <h2>{roadmap.title}</h2>
    <p className="muted">Instantané du {roadmap.asOf} · commit {roadmap.sourceCommit.slice(0, 8)} · synchronisation manuelle</p>
    <p>{roadmap.note}</p>
    <p><a href={roadmap.sourceUrl} target="_blank" rel="noreferrer">Roadmap officielle GitHub</a></p>
    <label>Rechercher une phase ou une tâche <input value={filter} onChange={e => setFilter(e.target.value)} /></label>
    <p className="muted">Préparé = conception disponible, et non fonctionnalité validée.</p>
    {visible.length === 0 ? <p role="status">Aucun résultat.</p> : null}
    {visible.map(p => <details key={p.id} className="card" open={p.id === roadmap.currentPhase || p.id === roadmap.nextPhase || !!filter ? true : undefined}>
      <summary><strong>{p.id} — {p.title}</strong> · {p.tasks.filter(t => t.status === "prepared").length}/{p.tasks.length} préparés {p.id === roadmap.currentPhase ? " · Phase actuelle" : p.id === roadmap.nextPhase ? " · Prochaine étape" : ""}</summary>
      <ul className="stack">{p.tasks.map(t => <li key={t.id}>{t.title} — <strong>{labels[t.status]}</strong></li>)}</ul>
    </details>)}
    <h3>Fenêtres prévisionnelles</h3>
    <ol className="stack">{roadmap.milestones.map(m => <li key={m.window}><strong>{m.window}</strong> — {m.goal}</li>)}</ol>
    <h3>Epics officiels</h3>
    <ul>{roadmap.epics.map(ep => <li key={ep.id}><a href={ep.url} target="_blank" rel="noreferrer">{ep.id} — {ep.title}</a></li>)}</ul>
  </section>;
}
export function RoadmapsPage({ me }: { me: Me }) {
  const permitted = me.grants.some(g => g.role === "admin" && g.productId === null);
  const roadmaps = useQuery({ queryKey: ["roadmaps", me.userId], queryFn: async () => unwrap(await api.GET("/roadmaps")), enabled: permitted });
  const [selected, setSelected] = useState<string>();
  if (!permitted) return <Navigate to="/today" replace />;
  const current = roadmaps.data?.find(r => r.id === selected) ?? roadmaps.data?.[0];
  return <article className="stack" aria-labelledby="roadmaps-title">
    <h1 id="roadmaps-title" className="page-title">Roadmaps</h1>
    {roadmaps.isPending ? <Loading label="Chargement des roadmaps…" /> : null}
    {roadmaps.isError ? <ErrorState error={roadmaps.error} retry={() => void roadmaps.refetch()} /> : null}
    {roadmaps.data?.length === 0 ? <p role="status">Aucune roadmap disponible.</p> : null}
    {current && roadmaps.data ? <>
      <nav className="product-filter" aria-label="Projets">{roadmaps.data.map(r => <button key={r.id} className="chip-btn" type="button" aria-pressed={current.id === r.id} onClick={() => setSelected(r.id)}>{r.title}</button>)}</nav>
      <Roadmap key={current.id} roadmap={current} />
    </> : null}
  </article>;
}
