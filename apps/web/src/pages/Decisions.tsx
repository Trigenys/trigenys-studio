import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { type ApprovalQueueItem, useDecidedApprovals, usePendingApprovals } from "../api/approvals";
import { sinceLabel } from "../api/inbox";
import { useProducts } from "../api/queries";
import { EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, Tabs } from "../components/ui";

// Screen 21 « Décisions & approbations »: what waits on a decision, and what was decided.
// Both come from GET /approvals: pending = what the caller can decide (reviewer or admin),
// decided = decisions on every product the caller can read, newest first.

const DECISION = {
  approved: { label: "Approuvé", tone: "success" },
  rejected: { label: "Refusé", tone: "danger" },
} as const;

const dueFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

function dueBadge(dueAt: string | null) {
  if (!dueAt) return <StatusBadge tone="warn">À décider</StatusBadge>;
  const late = new Date(dueAt).getTime() < Date.now();
  return <StatusBadge tone={late ? "danger" : "warn"}>{late ? "En retard" : `Avant le ${dueFmt.format(new Date(dueAt))}`}</StatusBadge>;
}

export function DecisionsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "done" ? "done" : "pending";
  const pending = usePendingApprovals();
  const decided = useDecidedApprovals(tab === "done");
  const products = useProducts();
  const productName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? id;
  const decidedItems = useMemo(() => (decided.data?.pages ?? []).flat(), [decided.data]);

  const pendingPanel = pending.isPending ? (
    <SkeletonStack rows={4} label="Chargement des approbations" />
  ) : pending.isError ? (
    <ErrorState error={pending.error} retry={() => void pending.refetch()} />
  ) : pending.data.length === 0 ? (
    <EmptyState title="Aucune décision en attente" description="Les contenus qui attendent votre approbation apparaîtront ici." />
  ) : (
    <ul className="dec-list" aria-label="Décisions en attente">
      {pending.data.map((a) => (
        <li key={a.id} className="dec-card">
          <div className="dec-main">
            <span className="dec-meta">
              {productName(a.productId)} · soumis {sinceLabel(a.at)}
            </span>
            <strong className="dec-title">{a.taskTitle}</strong>
          </div>
          {dueBadge(a.dueAt)}
          <Link className="btn btn-primary btn-sm" to={`/tasks/${a.taskId}`}>
            Décider
          </Link>
        </li>
      ))}
    </ul>
  );

  const donePanel = decided.isPending ? (
    <SkeletonStack rows={4} label="Chargement des décisions" />
  ) : decided.isError ? (
    <ErrorState error={decided.error} retry={() => void decided.refetch()} />
  ) : decidedItems.length === 0 ? (
    <EmptyState title="Aucune décision actée" description="Les approbations et refus apparaîtront ici avec leur auteur." />
  ) : (
    <>
      <ul className="dec-list" aria-label="Décisions actées">
        {decidedItems.map((a) => (
          <DecidedCard key={a.id} item={a} productName={productName(a.productId)} />
        ))}
      </ul>
      {decided.hasNextPage ? (
        <button type="button" className="btn btn-sm dec-more" disabled={decided.isFetchingNextPage} onClick={() => void decided.fetchNextPage()}>
          {decided.isFetchingNextPage ? "Chargement…" : "Afficher les décisions plus anciennes"}
        </button>
      ) : null}
    </>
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
          { id: "pending", label: "En attente", badge: pending.data?.length || undefined, content: pendingPanel },
          { id: "done", label: "Décisions actées", content: donePanel },
        ]}
      />
    </section>
  );
}

function DecidedCard({ item, productName }: { item: ApprovalQueueItem; productName: string }) {
  const d = item.decision ? DECISION[item.decision] : null;
  return (
    <li className="dec-card">
      <div className="dec-main">
        <span className="dec-meta">
          {productName} · {item.decidedBy?.name ?? "Auteur inconnu"} · {sinceLabel(item.at)}
        </span>
        <strong className="dec-title">{item.taskTitle}</strong>
        {item.comment ? <span className="dec-detail">« {item.comment} »</span> : null}
      </div>
      {d ? <StatusBadge tone={d.tone}>{d.label}</StatusBadge> : <span />}
      <Link className="btn btn-sm" to={`/tasks/${item.taskId}`}>
        Ouvrir
      </Link>
    </li>
  );
}
