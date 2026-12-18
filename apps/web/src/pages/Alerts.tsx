import type { Alert, Me, NotificationPreference } from "@trigenys/studio-contracts";
import { useState } from "react";
import { AlertTriangleIcon, CheckCircleIcon, LockIcon, MailIcon, PencilIcon, ShieldIcon } from "../components/icons";
import { Link, useSearchParams } from "react-router";
import {
  useAcknowledgeAlert,
  useAlerts,
  useNotificationPreferences,
  useProducts,
  useReconcileAlerts,
  useUpdateNotificationPreferences,
  type AlertFilters,
} from "../api/queries";
import { ALERT_KINDS, EMAIL_LABELS, KIND_LABELS, PRIORITY_LABELS, STATE_LABELS, alertPath } from "../alerts";
import { dateFmt } from "../components/dates";
import { Empty, ErrorState, Loading } from "../components/States";
import { isAdmin } from "./BrandKits";

// Inbox of alerts (ADR 0011). Nothing is created here: the server derives
// every alert from the state of the tasks and deliveries, and resolves it
// when the condition is gone. The reader can only acknowledge an alert,
// follow it to the task that fixes it, and tune their own e-mails.

type StateFilter = NonNullable<AlertFilters["state"]>;

const STATES: { value: StateFilter; label: string }[] = [
  { value: "active", label: "En cours" },
  { value: "open", label: "À traiter" },
  { value: "acknowledged", label: "Vues" },
  { value: "resolved", label: "Résolues" },
];

const PRIORITIES: Alert["priority"][] = ["p1", "p2", "p3"];

const stateOf = (v: string | null): StateFilter => (STATES.some((s) => s.value === v) ? (v as StateFilter) : "active");
const priorityOf = (v: string | null): Alert["priority"] | undefined => (PRIORITIES.includes(v as Alert["priority"]) ? (v as Alert["priority"]) : undefined);

const KIND_ICONS = { task_blocked: LockIcon, content_fix: PencilIcon, approval_required: ShieldIcon, publication_failed: AlertTriangleIcon } as const;

const shortFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

// Segmented control: one group of exclusive buttons, same a11y contract as
// the former chips (role=group, aria-pressed).
function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; dot?: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="seg-group" role="group" aria-label={label}>
      <span className="seg-label" aria-hidden="true">
        {label}
      </span>
      <div className="seg">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.dot ? <span className={`seg-dot priority-${o.dot}`} aria-hidden="true" /> : null}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AlertsPage({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const state = stateOf(params.get("state"));
  const priority = priorityOf(params.get("priority"));
  const productId = params.get("product") ?? undefined;
  const filters: AlertFilters = { state, priority, productId };

  const alerts = useAlerts(filters);
  const products = useProducts();
  const acknowledge = useAcknowledgeAlert();
  const reconcile = useReconcileAlerts();
  const admin = isAdmin(me);

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = alerts.data?.find((a) => a.id === selectedId) ?? alerts.data?.[0];

  const productName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? id;

  return (
    <article aria-labelledby="alerts-title">
      <Link to="/today" className="back">
        ← Ma journée
      </Link>
      <div className="page-head">
        <h1 id="alerts-title" className="page-title">
          Alertes
        </h1>
        {admin ? (
          <div className="actions">
            <button type="button" className="btn" disabled={reconcile.isPending} onClick={() => reconcile.mutate()}>
              Vérifier maintenant
            </button>
          </div>
        ) : null}
      </div>
      <p className="muted">Chaque alerte renvoie à la tâche qui la corrige et disparaît d'elle-même quand la condition n'est plus remplie.</p>
      {reconcile.data ? (
        <p className="muted" role="status">
          Vérification faite : {reconcile.data.reconcile.opened} ouverte(s), {reconcile.data.reconcile.escalated} aggravée(s),{" "}
          {reconcile.data.reconcile.resolved} résolue(s), {reconcile.data.notify.sent} e-mail(s) envoyé(s).
        </p>
      ) : null}
      {reconcile.isError ? <ErrorState error={reconcile.error} /> : null}

      <div className="alerts-bar">
        <Segmented label="État" value={state} options={STATES} onChange={(v) => setParam("state", v === "active" ? undefined : v)} />
        <Segmented
          label="Priorité"
          value={priority ?? ""}
          options={[{ value: "", label: "Toutes" }, ...PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p], dot: p }))]}
          onChange={(v) => setParam("priority", v || undefined)}
        />
        {products.data && products.data.length > 1 ? (
          <Segmented
            label="Produit"
            value={productId ?? ""}
            options={[{ value: "", label: "Tous les produits" }, ...products.data.map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(v) => setParam("product", v || undefined)}
          />
        ) : null}
      </div>

      {alerts.isPending ? <Loading /> : null}
      {alerts.isError ? <ErrorState error={alerts.error} /> : null}
      {alerts.data && alerts.data.length === 0 ? <Empty>Rien à signaler.</Empty> : null}
      {alerts.data && alerts.data.length > 0 ? (
        <div className="inbox">
          <ul className="inbox-list" aria-label="Alertes">
            {alerts.data.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className={`inbox-row${a.state === "open" ? " unread" : ""}`}
                  aria-pressed={selected?.id === a.id}
                  onClick={() => setSelectedId(a.id)}
                >
                  <span className={`inbox-avatar priority-${a.priority}`} aria-hidden="true">
                    {(() => {
                      const KindIcon = KIND_ICONS[a.kind];
                      return <KindIcon size={18} />;
                    })()}
                  </span>
                  <span className="inbox-text">
                    <span className="inbox-title">{a.title}</span>
                    <span className="inbox-sub">
                      {productName(a.productId)} · {KIND_LABELS[a.kind]}
                    </span>
                  </span>
                  <span className="inbox-meta">
                    <span className={`chip chip-state priority-${a.priority}`}>{PRIORITY_LABELS[a.priority]}</span>
                    <time dateTime={a.firstSeenAt}>{shortFmt.format(new Date(a.firstSeenAt))}</time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {selected ? (
            <aside className="inbox-pane" aria-label="Détail de l'alerte">
              <div className="actions">
                <span className={`chip chip-state priority-${selected.priority}`}>{PRIORITY_LABELS[selected.priority]}</span>
                <span className="chip chip-icon">
                  {(() => {
                    const KindIcon = KIND_ICONS[selected.kind];
                    return <KindIcon size={14} />;
                  })()}
                  {KIND_LABELS[selected.kind]}
                </span>
                <span className={`chip chip-state state-${selected.state}`}>{STATE_LABELS[selected.state]}</span>
                {selected.emailStatus === "failed" ? <span className="chip chip-state state-failed chip-icon"><MailIcon size={14} />E-mail non remis</span> : null}
              </div>
              <h2>{selected.title}</h2>
              <p>{selected.detail}</p>
              <p className="muted">
                {productName(selected.productId)} · depuis le {dateFmt.format(new Date(selected.firstSeenAt))}
                {selected.acknowledgedAt ? ` · vue le ${dateFmt.format(new Date(selected.acknowledgedAt))}` : ""}
                {selected.resolvedAt ? ` · résolue le ${dateFmt.format(new Date(selected.resolvedAt))}` : ""}
              </p>
              <div className="actions">
                <Link to={alertPath(selected)} className="btn btn-primary">
                  Ouvrir la tâche →
                </Link>
                {selected.state === "open" ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={acknowledge.isPending && acknowledge.variables === selected.id}
                    onClick={() => acknowledge.mutate(selected.id)}
                  >
                    <CheckCircleIcon size={16} />
                    Acquitter
                  </button>
                ) : null}
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}
      {acknowledge.isError ? <ErrorState error={acknowledge.error} /> : null}

      <Preferences />
    </article>
  );
}

function Preferences() {
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const current = (kind: Alert["kind"]): NotificationPreference["email"] => prefs.data?.find((p) => p.kind === kind)?.email ?? "off";

  return (
    <details className="card card-details prefs">
      <summary>
        <MailIcon size={18} />
        <span>
          <strong>Mes notifications par e-mail</strong>
          <small>Les alertes restent visibles ici quoi qu'il arrive ; l'e-mail ne part que pour les types choisis.</small>
        </span>
      </summary>
      <div className="card-body">
        {prefs.isPending ? <Loading /> : null}
        {prefs.isError ? <ErrorState error={prefs.error} /> : null}
        {prefs.data ? (
          <ul className="prefs-list" aria-label="Préférences">
            {ALERT_KINDS.map((kind) => {
              const KindIcon = KIND_ICONS[kind];
              return (
                <li key={kind} className="prefs-row">
                  <span className="inbox-avatar" aria-hidden="true">
                    <KindIcon size={18} />
                  </span>
                  <span className="prefs-text">
                    <span className="prefs-name">{KIND_LABELS[kind]}</span>
                    <span className="muted">{prefs.data.find((p) => p.kind === kind)?.source === "user" ? "réglé par vous" : "par défaut"}</span>
                  </span>
                  <Segmented
                    label={KIND_LABELS[kind]}
                    value={current(kind)}
                    options={(["off", "immediate"] as const).map((v) => ({ value: v, label: EMAIL_LABELS[v] }))}
                    onChange={(v) => update.mutate({ preferences: [{ kind, email: v as NotificationPreference["email"] }] })}
                  />
                </li>
              );
            })}
          </ul>
        ) : null}
        {update.isError ? <ErrorState error={update.error} /> : null}
      </div>
    </details>
  );
}
