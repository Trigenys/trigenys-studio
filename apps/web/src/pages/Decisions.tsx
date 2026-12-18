import type { Me } from "@trigenys/studio-contracts";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { useAuditEvents } from "../api/governance";
import { sinceLabel, useInbox } from "../api/inbox";
import { useProducts } from "../api/queries";
import { getPermissions } from "../components/shell/nav-config";
import { EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, Tabs } from "../components/ui";

// Screen 21 « Décisions & approbations »: what waits on a decision, and what was decided.
// Pending = the caller's approval items from the inbox; decided = approve/reject audit events
// (the audit log is admin-only, so other members only see the pending tab populated).

const DECISION = { "task.approve": { label: "Approuvé", tone: "success" }, "task.reject": { label: "Refusé", tone: "danger" } } as const;
type DecisionAction = keyof typeof DECISION;
const isDecision = (a: string): a is DecisionAction => a in DECISION;

export function DecisionsPage({ me }: { me: Me }) {
  const admin = getPermissions(me).roadmapAdmin;
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "done" ? "done" : "pending";
  const inbox = useInbox();
  const products = useProducts();
  const audit = useAuditEvents({ action: "task." }, admin);
  const productName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? id;

  const pending = useMemo(() => (inbox.data?.items ?? []).filter((i) => i.kind === "approval"), [inbox.data]);
  const decided = useMemo(() => (audit.data?.pages ?? []).flatMap((p) => p.items).filter((e) => e.outcome === "allowed" && isDecision(e.action)), [audit.data]);

  const pendingPanel = inbox.isPending ? (
    <SkeletonStack rows={4} label="Chargement des approbations" />
  ) : inbox.isError ? (
    <ErrorState error={inbox.error} retry={() => void inbox.refetch()} />
  ) : pending.length === 0 ? (
    <EmptyState title="Aucune décision en attente" description="Les contenus qui attendent votre approbation apparaîtront ici." />
  ) : (
    <ul className="dec-list" aria-label="Décisions en attente">
      {pending.map((i) => (
        <li key={i.id} className="dec-card">
          <div className="dec-main">
            <span className="dec-meta">
              {productName(i.productId)} · {sinceLabel(i.at)}
            </span>
            <strong className="dec-title">{i.title}</strong>
            <span className="dec-detail">{i.detail}</span>
          </div>
          <StatusBadge tone={i.priority === "p1" ? "danger" : "warn"}>{i.priority === "p1" ? "Urgent" : "À décider"}</StatusBadge>
          <Link className="btn btn-primary btn-sm" to={`/tasks/${i.taskId}`}>
            Décider
          </Link>
        </li>
      ))}
    </ul>
  );

  const donePanel = !admin ? (
    <EmptyState title="Historique réservé aux administrateurs" description="Le journal des décisions s'appuie sur le journal d'audit." />
  ) : audit.isPending ? (
    <SkeletonStack rows={4} label="Chargement des décisions" />
  ) : audit.isError ? (
    <ErrorState error={audit.error} retry={() => void audit.refetch()} />
  ) : decided.length === 0 ? (
    <EmptyState title="Aucune décision actée" description="Les approbations et refus apparaîtront ici avec leur auteur." />
  ) : (
    <ul className="dec-list" aria-label="Décisions actées">
      {decided.map((e) => {
        const d = DECISION[e.action as DecisionAction];
        return (
          <li key={e.id} className="dec-card">
            <div className="dec-main">
              <span className="dec-meta">
                {e.actor?.name ?? e.actor?.email ?? "Système"} · {sinceLabel(e.at)}
              </span>
              <strong className="dec-title">{typeof e.details?.title === "string" ? e.details.title : `Tâche ${e.resourceId?.slice(0, 8) ?? ""}`}</strong>
            </div>
            <StatusBadge tone={d.tone}>{d.label}</StatusBadge>
            {e.resourceId ? (
              <Link className="btn btn-sm" to={`/tasks/${e.resourceId}`}>
                Ouvrir
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="dec-page">
      <PageHeader
        eyebrow="Pilotage"
        title="Décisions & approbations"
        lede="Validations à rendre et décisions déjà prises. Une décision se prend sur la tâche, avec le contenu sous les yeux."
      />
      <Tabs
        ariaLabel="Décisions"
        activeId={tab}
        onChange={(id) => {
          const next = new URLSearchParams(params);
          next.set("tab", id);
          setParams(next, { replace: true });
        }}
        tabs={[
          { id: "pending", label: "En attente", badge: pending.length || undefined, content: pendingPanel },
          { id: "done", label: "Décisions actées", content: donePanel },
        ]}
      />
    </section>
  );
}
