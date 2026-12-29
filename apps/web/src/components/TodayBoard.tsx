import { BrandLogo } from "./BrandLogo";
import type { Alert, Me, Task } from "@trigenys/studio-contracts";
import { useMemo } from "react";
import { Link } from "react-router";
import { useAlerts, useCalendar } from "../api/queries";
import { ErrorState, Loading } from "./States";
import { Avatar, Panel, StatusBadge } from "./ui";
import { NEXT_ACTION, isLate, sortTasks } from "../views";

// "Ma journée" board, after Stitch 02: agenda, personal priorities and
// pending approvals side by side, notifications on the right. Everything is
// derived from tasks, the publication calendar and alerts; nothing is stored.

const ACTIONABLE = new Set<Task["state"]>(["qualifying", "preparing", "reviewing", "visuals", "needs_fix", "rejected", "failed", "approved"]);
const PRIORITY: Record<number, { label: string; tone: "danger" | "warn" | "accent" }> = {
  3: { label: "Urgente", tone: "danger" },
  2: { label: "Haute", tone: "warn" },
  1: { label: "Prioritaire", tone: "accent" },
};
const DELIVERY_STATUS: Record<string, string> = {
  scheduled: "Programmée",
  publishing: "En cours",
  published: "Publiée",
  failed: "Échec",
  draft: "Brouillon",
};
const ALERT_RANK: Record<Alert["priority"], number> = { p1: 0, p2: 1, p3: 2 };

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export const isActionable = (t: Task) => ACTIONABLE.has(t.state);
export const canReview = (me: Me, t: Task) =>
  t.createdBy !== me.userId && me.grants.some((g) => (g.role === "admin" || g.role === "reviewer") && (g.productId === null || g.productId === t.productId));

function since(iso: string, now: Date) {
  const d = new Date(iso);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= start) return `Aujourd'hui · ${time(iso)}`;
  if (d >= new Date(start.getTime() - 24 * 3600_000)) return `Hier · ${time(iso)}`;
  return day(iso);
}

type AgendaItem = { key: string; at: string; title: string; taskId: string; kind: "delivery" | "due"; detail: string; channel?: string; status?: string };

function Agenda({ productId, productNames, now }: { productId: string | null; productNames: Map<string, string>; now: Date }) {
  const from = useMemo(() => new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(), [now]);
  const to = useMemo(() => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString(), [now]);
  const calendar = useCalendar(from, to, productId);

  const items = useMemo<AgendaItem[]>(() => {
    if (!calendar.data) return [];
    const deliveries: AgendaItem[] = calendar.data.deliveries
      .filter((d) => d.status !== "cancelled")
      .map((d) => ({
        key: `d-${d.id}`,
        at: d.scheduledAt,
        title: d.taskTitle,
        taskId: d.taskId,
        kind: "delivery",
        detail: `Publication · ${d.accountHandle} (${d.channel})`,
        channel: d.channel,
        status: d.status,
      }));
    const due: AgendaItem[] = calendar.data.dueTasks.map((t) => ({
      key: `t-${t.id}`,
      at: t.dueAt,
      title: t.title,
      taskId: t.id,
      kind: "due",
      detail: `Échéance · ${productNames.get(t.productId) ?? t.productId}`,
    }));
    return [...deliveries, ...due].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }, [calendar.data, productNames]);
  const nextKey = items.find((i) => new Date(i.at) >= now)?.key;

  return (
    <Panel title="Agenda du jour" meta={<span className="ds-mono">{time(now.toISOString())}</span>}>
      {calendar.isPending ? <Loading label="Chargement de l'agenda…" /> : null}
      {calendar.isError ? <ErrorState error={calendar.error} retry={() => void calendar.refetch()} /> : null}
      {calendar.data && items.length === 0 ? <p className="td-empty">Rien de planifié aujourd'hui.</p> : null}
      {items.length > 0 ? (
        <ol className="td-agenda" aria-label="Agenda du jour">
          {items.map((i) => (
            <li key={i.key} data-next={i.key === nextKey || undefined} data-past={new Date(i.at) < now || undefined}>
              <div className="td-agenda-head">
                <Link to={`/tasks/${i.taskId}`} className="td-link">
                  {i.title}
                </Link>
                <time className="ds-mono td-time" dateTime={i.at}>
                  {time(i.at)}
                </time>
              </div>
              <p className="td-sub">
                {i.channel ? <BrandLogo brand={i.channel} size={14} /> : null}
                {i.detail}
                {i.status ? ` · ${DELIVERY_STATUS[i.status] ?? i.status}` : null}
              </p>
              {i.key === nextKey ? <span className="visually-hidden">Prochain rendez-vous</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </Panel>
  );
}

function Priorities({ tasks, productNames, now, productId }: { tasks: Task[]; productNames: Map<string, string>; now: Date; productId: string | null }) {
  const top = tasks.slice(0, 5);
  return (
    <Panel
      title="Mes tâches prioritaires"
      meta={plural(tasks.length, "active", "actives")}
      action={
        tasks.length > top.length ? (
          <Link to={`/mine${productId ? `?product=${encodeURIComponent(productId)}` : ""}`} className="td-more">
            Tout voir
          </Link>
        ) : undefined
      }
      flush
    >
      {top.length === 0 ? (
        <p className="td-empty td-pad">Aucune action personnelle immédiate.</p>
      ) : (
        <ul className="td-rows" aria-label="Mes tâches prioritaires">
          {top.map((t) => {
            const late = isLate(t, now);
            const prio = PRIORITY[t.priority];
            return (
              <li key={t.id}>
                <span className="td-marker" data-tone={late ? "danger" : prio?.tone} aria-hidden="true" />
                <div className="td-row-text">
                  <Link to={`/tasks/${t.id}`} className="td-link">
                    {t.title}
                  </Link>
                  <p className="td-sub td-mono">
                    {productNames.get(t.productId) ?? t.productId} · {NEXT_ACTION[t.state]}
                  </p>
                </div>
                <div className="td-row-end">
                  {late ? <StatusBadge tone="danger">En retard</StatusBadge> : prio ? <StatusBadge tone={prio.tone}>{prio.label}</StatusBadge> : null}
                  {t.dueAt && !late ? <span className="ds-mono td-time">{day(t.dueAt)}</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Approvals({ me, tasks, productNames }: { me: Me; tasks: Task[]; productNames: Map<string, string> }) {
  return (
    <Panel title="Validations en attente" meta={<span className="ds-mono">{tasks.length}</span>} flush>
      {tasks.length === 0 ? (
        <p className="td-empty td-pad">Aucun contenu n'attend une validation.</p>
      ) : (
        <ul className="td-cards" aria-label="Validations en attente">
          {tasks.slice(0, 4).map((t) => {
            const product = productNames.get(t.productId) ?? t.productId;
            const reviewer = canReview(me, t);
            const own = t.createdBy === me.userId;
            return (
              <li key={t.id}>
                <Avatar name={product} size="sm" />
                <div className="td-row-text">
                  <span className="td-title">{t.title}</span>
                  <p className="td-sub td-mono">
                    {product}
                    {t.dueAt ? ` · échéance ${day(t.dueAt)}` : ""}
                    {own ? " · votre contenu" : ""}
                  </p>
                </div>
                <Link to={`/tasks/${t.id}`} className={reviewer ? "btn btn-primary btn-sm" : "btn btn-sm"}>
                  {reviewer ? "Relire" : "Voir"}
                  <span className="visually-hidden"> {t.title}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Notifications({ productId, productNames, now }: { productId: string | null; productNames: Map<string, string>; now: Date }) {
  const alerts = useAlerts(productId ? { productId } : {});
  const list = useMemo(
    () =>
      [...(alerts.data ?? [])]
        .filter((a) => a.state !== "resolved")
        .sort((a, b) => ALERT_RANK[a.priority] - ALERT_RANK[b.priority] || Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt)),
    [alerts.data],
  );
  const unread = list.some((a) => a.state === "open");
  return (
    <Panel
      title={
        <>
          Notifications
          {unread ? <span className="td-unread" aria-hidden="true" /> : null}
        </>
      }
      action={
        <Link to="/alerts" className="td-more">
          Tout voir
        </Link>
      }
      flush
    >
      {alerts.isPending ? <Loading label="Chargement des notifications…" /> : null}
      {alerts.isError ? <ErrorState error={alerts.error} retry={() => void alerts.refetch()} /> : null}
      {alerts.data && list.length === 0 ? <p className="td-empty td-pad">Aucune alerte active.</p> : null}
      {list.length > 0 ? (
        <ul className="td-notes" aria-label="Notifications">
          {list.slice(0, 5).map((a) => (
            <li key={a.id} data-state={a.state}>
              <span className="td-marker" data-tone={a.priority === "p1" ? "danger" : a.priority === "p2" ? "warn" : undefined} aria-hidden="true" />
              <div className="td-row-text">
                <Link to={`/tasks/${a.taskId}`} className="td-link">
                  {a.title}
                </Link>
                <p className="td-sub td-mono">
                  {productNames.get(a.productId) ?? a.productId} · {since(a.firstSeenAt, now)}
                  {a.state === "open" ? <span className="visually-hidden"> · non lue</span> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

export function TodayBoard({
  me,
  tasks,
  productId,
  productNames,
  now,
}: {
  me: Me;
  tasks: Task[];
  productId: string | null;
  productNames: Map<string, string>;
  now: Date;
}) {
  const priorities = useMemo(() => sortTasks(tasks.filter((t) => t.assigneeId === me.userId && isActionable(t)), now), [tasks, me.userId, now]);
  const approvals = useMemo(
    () =>
      tasks
        .filter((t) => t.state === "awaiting_approval")
        .sort((a, b) => Number(canReview(me, b)) - Number(canReview(me, a)) || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9")),
    [tasks, me],
  );

  return (
    <div className="td-board">
      <div className="td-col">
        <Agenda productId={productId} productNames={productNames} now={now} />
      </div>
      <div className="td-col">
        <Priorities tasks={priorities} productNames={productNames} now={now} productId={productId} />
        <Approvals me={me} tasks={approvals} productNames={productNames} />
      </div>
      <div className="td-col">
        <Notifications productId={productId} productNames={productNames} now={now} />
        <details className="td-help">
          <summary>Premiers pas dans Studio</summary>
          <p>
            1. Ouvrez une tâche assignée ou une entrée issue du CMS. 2. Vérifiez le brief, rédigez puis enregistrez la version et préparez les
            visuels. 3. Soumettez le contenu à validation. Après approbation, planifiez uniquement sur un compte autorisé.
          </p>
          <p className="td-sub">Ne recréez pas une publication déjà programmée ailleurs. Si une source est indisponible, contactez un administrateur.</p>
          <Link to="/imports">Consulter les entrées</Link>
        </details>
      </div>
    </div>
  );
}
