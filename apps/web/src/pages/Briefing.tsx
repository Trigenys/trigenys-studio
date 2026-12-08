import type { Me } from "@trigenys/studio-contracts";
import { Link } from "react-router";
import { type CommandCenterData, useCommandCenter } from "../api/v3-queries";
import { useProducts } from "../api/queries";
import { dateFmt } from "../components/dates";
import { ActivityTimeline, EmptyState, ErrorState, PageHeader, SectionHeading, SkeletonStack, StatusBadge } from "../components/ui";
import { STATE_LABELS } from "../views";

type TaskState = CommandCenterData["upcoming"][number]["state"];

const stateLabel = (s: TaskState) => (STATE_LABELS as Record<string, string>)[s] ?? s;

function Kpi({ label, value, sub, to, tone }: { label: string; value: number; sub: string; to?: string; tone?: "danger" | "warn" }) {
  const body = (
    <>
      <span className="v3-kpi-label">{label}</span>
      <strong className="v3-kpi-value" data-tone={tone && value > 0 ? tone : undefined}>{value}</strong>
      <span className="v3-kpi-sub">{sub}</span>
    </>
  );
  return to ? (
    <Link className="v3-kpi-card v3-kpi-link" to={to}>{body}</Link>
  ) : (
    <div className="v3-kpi-card">{body}</div>
  );
}

export function BriefingPage({ me }: { me: Me }) {
  const cc = useCommandCenter();
  const products = useProducts();
  const productName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? id;

  if (cc.isPending) return <SkeletonStack rows={6} label="Chargement de la synthèse" />;
  if (cc.isError) return <ErrorState error={cc.error} retry={() => void cc.refetch()} />;
  const d = cc.data;
  const { p1 = 0, p2 = 0, p3 = 0 } = d.alerts.byPriority;
  const admin = me.grants.some((g) => g.role === "admin");

  return (
    <article aria-labelledby="briefing-title">
      <PageHeader title={<span id="briefing-title">Synthèse exécutive</span>} />
      <p className="muted v3-page-lede">
        {d.products} produit{d.products > 1 ? "s" : ""} lisible{d.products > 1 ? "s" : ""} · mis à jour {dateFmt.format(new Date(d.generatedAt))}
      </p>

      <section aria-label="Indicateurs clés">
        <div className="v3-kpi-grid">
          <Kpi label="Tâches ouvertes" value={d.tasks.open} sub="Tous produits lisibles" />
          <Kpi label="En retard" value={d.tasks.late} sub="Échéance dépassée" to="/late" tone="danger" />
          <Kpi label="À valider" value={d.tasks.awaitingApproval} sub="Règle des 4 yeux" to="/review" tone="warn" />
          <Kpi label="Qui me sont assignées" value={d.tasks.assignedToMe} sub="Ma file" to="/mine" />
          <Kpi label="Alertes actives" value={d.alerts.active} sub={`P1 ${p1} · P2 ${p2} · P3 ${p3}`} to="/alerts" tone={p1 > 0 ? "danger" : "warn"} />
          <Kpi label="Publications à 7 jours" value={d.publishing.scheduledNext7Days} sub={`${d.publishing.failed} en échec`} to="/scheduled" />
        </div>
      </section>

      <section aria-label="Prochaines échéances">
        <SectionHeading title="Prochaines échéances" />
        {d.upcoming.length === 0 ? (
          <EmptyState title="Aucune tâche ouverte" description="Rien n'est à produire pour le moment." />
        ) : (
          <ul className="v3-list">
            {d.upcoming.map((t) => (
              <li key={t.id} className="v3-list-row">
                <Link to={`/tasks/${t.id}`}>{t.title}</Link>
                <span className="muted">{productName(t.productId)}</span>
                <StatusBadge>{stateLabel(t.state)}</StatusBadge>
                <span className="muted">{t.dueAt ? dateFmt.format(new Date(t.dueAt)) : "Sans échéance"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Activité récente">
        <SectionHeading title="Activité récente" />
        {d.activity.length === 0 ? (
          <EmptyState title="Aucune activité" description="Les changements d'état apparaîtront ici." />
        ) : (
          <ActivityTimeline
            ariaLabel="Derniers changements d'état"
            events={d.activity.map((a, i) => ({
              id: `${a.taskId}-${a.at}-${i}`,
              title: <Link to={`/tasks/${a.taskId}`}>{a.taskTitle}</Link>,
              timestamp: a.at,
              timestampLabel: dateFmt.format(new Date(a.at)),
              actor: a.actor?.name,
              badge: `${stateLabel(a.fromState)} → ${stateLabel(a.toState)}`,
              detail: a.reason ?? undefined,
            }))}
          />
        )}
      </section>

      <section aria-label="Domaines non connectés">
        <SectionHeading title="Domaines non connectés" />
        <p className="muted">
          Cette synthèse ne couvre que les opérations éditoriales. Rien n'est affiché pour la veille, les roadmaps, le CRM,
          les flux financiers ou l'infrastructure tant que leur source n'alimente pas ce contrat{admin ? " (voir le registre des écarts API)" : ""}.
        </p>
      </section>
    </article>
  );
}
