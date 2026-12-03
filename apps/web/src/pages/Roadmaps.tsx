import type { Me, RoadmapSnapshot } from "@trigenys/studio-contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router";
import { api, unwrap } from "../api/client";
import { ErrorState, Loading } from "../components/States";
import { ProjectPlanning } from "../components/ProjectPlanning";
import { PortfolioPlanning } from "../components/PortfolioPlanning";
import { ReconciliationPanel } from "../components/ReconciliationPanel";
import { EmpiricalPlanning, isHistoricalPlanning } from "../components/EmpiricalPlanning";

const labels = { planned: "À traiter", prepared: "Préparé", partial: "Partiel" } as const;
function Roadmap({ roadmap }: { roadmap: RoadmapSnapshot }) {
  const [filter, setFilter] = useState("");
  const visible = roadmap.phases.filter(p => [p.title, ...p.tasks.map(t => t.title)].some(s => s.toLocaleLowerCase("fr").includes(filter.toLocaleLowerCase("fr"))));
  return <section className="stack">
    <h2>{roadmap.title}</h2>
    <p className="muted">Plan du {roadmap.asOf} · commit {roadmap.sourceCommit.slice(0, 8)}</p>
    <p role="status"><strong>{roadmap.syncStatus === "stale" ? "Dernier état connu — données non actualisées" : "Synchronisé avec GitHub"}</strong> · {new Date(roadmap.syncedAt).toLocaleString("fr-FR")}</p>
    <p>{roadmap.note}</p>
    {roadmap.projectName ? <p className="muted">Projet AppFactory : {roadmap.projectName}</p> : null}
    <p><a href={roadmap.sourceUrl} target="_blank" rel="noreferrer">Roadmap officielle GitHub</a></p>
    <label>Rechercher une phase, une tâche ou une issue <input value={filter} onChange={e => setFilter(e.target.value)} /></label>
    <p className="muted">Préparé = conception disponible, et non fonctionnalité validée.</p>
    {visible.length === 0 ? <p role="status">Aucun résultat.</p> : null}
    {visible.map(p => <details key={p.id} className="card" open={p.id === roadmap.currentPhase || p.id === roadmap.nextPhase || !!filter ? true : undefined}>
      <summary><strong>{p.id} — {p.title}</strong> · {p.tasks.filter(t => t.status === "prepared").length}/{p.tasks.length} préparés {p.id === roadmap.currentPhase ? " · Phase actuelle" : p.id === roadmap.nextPhase ? " · Prochaine étape" : ""}</summary>
      <ul className="stack">{p.tasks.map(t => <li key={t.id}>{t.title} — <strong>{labels[t.status]}</strong></li>)}</ul>
    </details>)}
    <EmpiricalPlanning key={roadmap.sourceCommit+":"+roadmap.empiricalPlanningState} roadmap={roadmap}/>
    {isHistoricalPlanning(roadmap)?<details className="card"><summary>Simulation PERT/Gantt historique — comparaison uniquement</summary><p>Ce scénario ne représente pas la prévision empirique du reste à faire.</p><ProjectPlanning key={roadmap.id+":"+roadmap.sourceCommit+":"+roadmap.planningState} roadmap={roadmap} /></details>:<ProjectPlanning key={roadmap.id+":"+roadmap.sourceCommit+":"+roadmap.planningState} roadmap={roadmap} />}
    <h3>Fenêtres prévisionnelles</h3>
    <ol className="stack">{roadmap.milestones.map(m => <li key={m.window}><strong>{m.window}</strong> — {m.goal}</li>)}</ol>
    <h3>Backlog GitHub</h3>
    <p>{roadmap.backlog.filter(i=>i.state==="open").length} ouvertes · {roadmap.backlog.filter(i=>i.state==="closed").length} fermées</p>
    <p className="muted">Phase et priorité issues de la configuration AppFactory et des métadonnées des issues. Fermée ne signifie pas validée ; ce ne sont pas les colonnes du tableau GitHub Projects.</p>
    {roadmap.backlog.length === 0 ? <p>Aucune issue.</p> : null}
    <ul className="stack">{roadmap.backlog.filter(i=>("#"+i.number+" "+i.title+" "+(i.phase??"")+" "+(i.priority??"")).toLocaleLowerCase("fr").includes(filter.toLocaleLowerCase("fr"))).map(i => <li key={i.number}><a href={i.url} target="_blank" rel="noreferrer">#{i.number} — {i.title}</a> · {i.state==="open"?"Ouverte":"Fermée"}{i.phase?" · "+i.phase:""}{i.priority?" · "+i.priority:""}</li>)}</ul>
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
    <ReconciliationPanel userId={me.userId}/>
    {roadmaps.isPending ? <Loading label="Chargement des roadmaps…" /> : null}
    {roadmaps.isError ? <ErrorState error={roadmaps.error} retry={() => void roadmaps.refetch()} /> : null}
    {roadmaps.data?.length === 0 ? <p role="status">Aucune roadmap disponible. Vérifiez la synchronisation et les autorisations GitHub.</p> : null}
    {current && roadmaps.data ? <>
      <nav className="product-filter" aria-label="Projets">{roadmaps.data.map(r => <button key={r.id} className="chip-btn" type="button" aria-pressed={current.id === r.id} onClick={() => setSelected(r.id)}>{r.title}</button>)}</nav>
      {roadmaps.data.some(isHistoricalPlanning)?<details className="card"><summary>Simulation du portefeuille — scénarios historiques</summary><p>Au moins un plan source est historique. Les résultats ne sont pas une prévision empirique du lancement conjoint.</p><PortfolioPlanning key={roadmaps.data.map(r=>r.id+":"+r.sourceCommit+":"+r.planningState).join("|")} roadmaps={roadmaps.data} /></details>:<PortfolioPlanning key={roadmaps.data.map(r=>r.id+":"+r.sourceCommit+":"+r.planningState).join("|")} roadmaps={roadmaps.data} />}
      <Roadmap key={current.id} roadmap={current} />
    </> : null}
  </article>;
}
