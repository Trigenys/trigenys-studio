import { BrandLogo } from "./BrandLogo";
import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "../api/client";
import { ErrorState, Loading } from "./States";

const states = {
  disabled: "Audit non activé", unavailable: "Rapport indisponible", available: "Rapport disponible",
  stale: "Dernier rapport connu — non actualisé", denied: "Accès au rapport refusé",
  invalid: "Rapport invalide ou trop ancien", missing: "Aucun rapport récupérable",
  "actions-permission-missing": "Permission GitHub Actions manquante",
} as const;
const reasons: Record<string,string> = {
  ACCEPTANCE_AUTHORITY_NOT_VERIFIED:"Recette indépendante non vérifiée",
  CI_AND_DEPLOYMENT_PROOFS_NOT_COLLECTED:"Preuves CI et déploiement manquantes",
  APPLY_DISABLED:"Écriture automatique désactivée",
  EVIDENCE_INCOMPLETE:"Preuves incomplètes",
  ISSUE_NO_LONGER_OPEN:"Issue modifiée depuis le relevé",
  NO_UNCHECKED_TASKS_NOT_ACCEPTANCE:"Checklist cochée, recette non établie",
  ADVISORY_LINKS_ONLY:"Références indicatives uniquement",
  PR_REFERENCE_LIMIT:"Limite de références atteinte",
  EVIDENCE_READ_FAILED:"Lecture des preuves échouée",
};
export function ReconciliationPanel({ userId }: {userId:string}) {
  const query=useQuery({queryKey:["roadmaps-reconciliation",userId],queryFn:async()=>unwrap(await api.GET("/roadmaps/reconciliation"))});
  const data=query.data, report=data?.report;
  const root="https://github.com/Trigenys/trigenys-seo-monitor";
  return <section className="card stack" aria-labelledby="reconciliation-heading">
    <h2 id="reconciliation-heading">Réconciliation du backlog — SEO Monitor</h2>
    <p className="muted">Audit en lecture seule. Une issue candidate n'est ni validée ni automatiquement clôturée. Périmètre pilote uniquement.</p>
    {query.isPending?<Loading label="Chargement du rapport d'audit…"/>:null}
    {query.isError?<ErrorState error={query.error} retry={()=>void query.refetch()}/>:null}
    {data?<p role="status">{states[data.state]}</p>:null}
    {report?<><p>Rapport du {new Date(report.finishedAt).toLocaleString("fr-FR")} · <a href={root+"/actions/runs/"+report.runId} target="_blank" rel="noreferrer"><BrandLogo brand="github" size={16} />Exécution GitHub</a></p>
      <p>{report.issues} issues analysées · {report.mergedPullRequests} PR fusionnées · {report.candidateCount} candidates</p>
      {report.incomplete?<p role="status">Analyse partielle : des preuves ou des candidates peuvent manquer.</p>:null}
      {report.candidates.length===0?<p>Aucune candidate dans ce relevé ; ce résultat ne prouve pas la complétude du backlog.</p>:null}
      <ul className="stack">{report.candidates.map(c=><li key={c.issue}>
        <a href={root+"/issues/"+c.issue} target="_blank" rel="noreferrer">Issue #{c.issue}</a> · {c.uncheckedTasks} cases non cochées · À vérifier
        <p>PR référencées : {c.pullRequests.map(n=><span key={n}><a href={root+"/pull/"+n} target="_blank" rel="noreferrer">#{n}</a>{" "}</span>)}</p>
        <p>{c.reasons.length?c.reasons.map(reason=>reasons[reason]??"Preuve à vérifier").join(" · "):"Preuves détaillées non collectées."}</p>
      </li>)}</ul>
    </>:null}
  </section>;
}
