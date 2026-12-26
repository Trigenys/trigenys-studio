import type { Me } from "@trigenys/studio-contracts";
import { Link } from "react-router";
import { type CommandCenterData, useCommandCenter } from "../api/v3-queries";
import { DELIVERABLES, FINANCE, OPPORTUNITIES, formatXaf } from "../api/demo";
import { useProducts } from "../api/queries";
import { DemoBadge } from "../components/DemoKit";
import { getPermissions } from "../components/shell/nav-config";
import { dateFmt } from "../components/dates";
import { Avatar, EmptyState, ErrorState, KeyValueList, PageHeader, Panel, SkeletonStack, StatusBadge } from "../components/ui";
import { STATE_LABELS } from "../views";

type TaskState = CommandCenterData["upcoming"][number]["state"];

const stateLabel = (s: TaskState) => (STATE_LABELS as Record<string, string>)[s] ?? s;
const longDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "2-digit", month: "short", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

type Attention = { key: string; to: string; label: string; detail: string; tone: "danger" | "warn" };

function attentionItems(d: CommandCenterData): Attention[] {
  const { p1 = 0 } = d.alerts.byPriority;
  const items: Attention[] = [];
  if (d.tasks.late > 0)
    items.push({ key: "Retard", to: "/late", tone: "danger", label: plural(d.tasks.late, "tâche en retard", "tâches en retard"), detail: "Échéance dépassée" });
  if (p1 > 0) items.push({ key: "P1", to: "/alerts", tone: "danger", label: plural(p1, "alerte critique", "alertes critiques"), detail: "Priorité 1 non acquittée" });
  if (d.publishing.failed > 0)
    items.push({ key: "Publication", to: "/scheduled", tone: "danger", label: plural(d.publishing.failed, "publication en échec", "publications en échec"), detail: "À relancer ou replanifier" });
  if (d.tasks.awaitingApproval > 0)
    items.push({ key: "4 yeux", to: "/review", tone: "warn", label: plural(d.tasks.awaitingApproval, "validation en attente", "validations en attente"), detail: "Règle des quatre yeux" });
  return items;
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
  const generatedAt = new Date(d.generatedAt);
  const firstName = (me.name || "").trim().split(/\s+/)[0];
  const attention = attentionItems(d);
  const blocking = attention.filter((a) => a.tone === "danger").length;

  return (
    <article aria-labelledby="briefing-title">
      <PageHeader
        leading={<Avatar name={me.name || me.email} size="lg" />}
        meta={
          <>
            <span>
              {longDate.format(generatedAt)} · {timeFmt.format(generatedAt)}
            </span>
            <span className="v3-chip">{plural(d.products, "produit lisible", "produits lisibles")}</span>
          </>
        }
        title={<span id="briefing-title">Synthèse exécutive</span>}
        lede={`${firstName ? `${firstName}, voici` : "Voici"} l'état des opérations éditoriales sur votre périmètre.`}
        actions={
          d.tasks.awaitingApproval > 0 ? (
            <Link className="btn btn-primary" to="/review">
              Traiter {plural(d.tasks.awaitingApproval, "validation")}
            </Link>
          ) : null
        }
      />

      <div className="v3-split">
        <div className="v3-stack">
          <Panel title="Prochaines échéances" meta={plural(d.tasks.open, "ouverte")} flush action={<Link to="/mine">Ma file</Link>}>
            {d.upcoming.length === 0 ? (
              <EmptyState title="Aucune tâche ouverte" description="Rien n'est à produire pour le moment." />
            ) : (
              <ul className="v3-rows cc-due">
                {d.upcoming.map((t) => {
                  const due = t.dueAt ? new Date(t.dueAt) : null;
                  const late = due !== null && due < generatedAt;
                  return (
                    <li key={t.id}>
                      <span className="cc-due-date" data-late={late || undefined}>
                        {due ? dayFmt.format(due) : "—"}
                        <small>{due ? timeFmt.format(due) : "Sans échéance"}</small>
                      </span>
                      <span className="cc-due-main">
                        <Link to={`/tasks/${t.id}`}>{t.title}</Link>
                        <span className="muted">{productName(t.productId)}</span>
                      </span>
                      <StatusBadge tone={late ? "danger" : "neutral"}>{late ? "En retard" : stateLabel(t.state)}</StatusBadge>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Activité récente" meta="Changements d'état" flush>
            {d.activity.length === 0 ? (
              <EmptyState title="Aucune activité" description="Les changements d'état apparaîtront ici." />
            ) : (
              <ol className="v3-rows cc-activity" aria-label="Derniers changements d'état">
                {d.activity.map((a, i) => {
                  const at = new Date(a.at);
                  return (
                    <li key={`${a.taskId}-${a.at}-${i}`}>
                      <time className="cc-activity-time" dateTime={a.at} title={dateFmt.format(at)}>
                        {timeFmt.format(at)}
                        <small>{dayFmt.format(at)}</small>
                      </time>
                      <Avatar name={a.actor?.name ?? "Système"} size="sm" />
                      <span className="cc-activity-main">
                        <span>
                          <strong>{a.actor?.name ?? "Système"}</strong> a fait passer <Link to={`/tasks/${a.taskId}`}>{a.taskTitle}</Link>
                        </span>
                        <span className="cc-activity-meta">
                          <StatusBadge>
                            {stateLabel(a.fromState)} → {stateLabel(a.toState)}
                          </StatusBadge>
                          {a.reason ? <span className="muted">{a.reason}</span> : null}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </div>

        <aside className="v3-stack" aria-label="Indicateurs clés">
          <Panel
            title="Attention requise"
            meta={blocking > 0 ? <span data-tone="danger">{plural(blocking, "point bloquant", "points bloquants")}</span> : "Rien de bloquant"}
          >
            {attention.length === 0 ? (
              <p className="muted cc-calm">Aucun retard, aucune alerte critique, aucune publication en échec.</p>
            ) : (
              <ul className="cc-attention">
                {attention.map((a) => (
                  <li key={a.key} data-tone={a.tone}>
                    <Link to={a.to}>
                      <span className="cc-attention-key">{a.key}</span>
                      <strong>{a.label}</strong>
                      <span>{a.detail}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Opérations éditoriales" flush action={<Link to="/calendar">Calendrier</Link>}>
            <KeyValueList
              label="Indicateurs éditoriaux"
              items={[
                { label: "Tâches ouvertes", value: d.tasks.open },
                { label: "En retard", value: d.tasks.late, to: "/late", tone: d.tasks.late > 0 ? "danger" : undefined },
                { label: "À valider", value: d.tasks.awaitingApproval, to: "/review", tone: d.tasks.awaitingApproval > 0 ? "warn" : undefined },
                { label: "Qui me sont assignées", value: d.tasks.assignedToMe, to: "/mine" },
                { label: "Publications à 7 jours", value: d.publishing.scheduledNext7Days, to: "/scheduled" },
                { label: "Alertes actives", value: `${d.alerts.active} · P1 ${p1} · P2 ${p2} · P3 ${p3}`, to: "/alerts", tone: p1 > 0 ? "danger" : undefined },
              ]}
            />
          </Panel>

          {getPermissions(me).roadmapAdmin ? (
            <>
              <Panel title="Livrables à valider" flush action={<Link to="/engineering">Console</Link>}>
                <KeyValueList
                  label="Livrables en revue"
                  items={DELIVERABLES.filter((l) => l.status === "in_review").map((l) => ({
                    label: `${l.id} · ${l.title}`,
                    value: `${l.criteria.filter((c) => c.met).length}/${l.criteria.length} critères`,
                    to: `/deliverables/${l.id}`,
                    tone: "warn" as const,
                  }))}
                />
                <p className="cc-note">
                  <DemoBadge />
                </p>
              </Panel>
              <Panel title="Commerce & trésorerie" flush action={<Link to="/crm">Pipeline</Link>}>
                <KeyValueList
                  label="Indicateurs commerciaux"
                  items={[
                    { label: "Opportunités ouvertes", value: OPPORTUNITIES.length, to: "/crm" },
                    { label: "Pipeline commercial", value: formatXaf(FINANCE.pipelineXaf), to: "/finance" },
                    { label: "Encaissements du mois", value: formatXaf(FINANCE.revenueXaf) },
                    { label: "Dépenses du mois", value: formatXaf(FINANCE.expensesXaf) },
                  ]}
                />
                <p className="cc-note">
                  <DemoBadge />
                </p>
              </Panel>
            </>
          ) : null}

          <Panel title="Domaines non connectés" flush>
            <KeyValueList
              label="Sources hors synthèse"
              items={[
                { label: "Veille & intelligence", value: null },
                { label: "Roadmaps & ingénierie", value: null },
                { label: "Pipeline commercial", value: null },
                { label: "Flux financiers (XAF)", value: null },
                { label: "Infrastructure", value: null },
              ]}
            />
            <p className="muted cc-note">
              Cette synthèse ne couvre que les opérations éditoriales tant que ces sources n'alimentent pas son contrat
              {admin ? " (voir le registre des écarts API)" : ""}.
            </p>
          </Panel>
        </aside>
      </div>
    </article>
  );
}
