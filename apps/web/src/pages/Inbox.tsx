import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { INBOX_KINDS, type InboxItem, type InboxKind, PRIORITY_LABEL, inboxTotal, kindMeta, sinceLabel, useInbox, useMarkAllInboxRead, useMarkInboxRead } from "../api/inbox";
import { useProducts } from "../api/queries";
import { EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, type BadgeTone } from "../components/ui";

// Screen 18 « Boîte de réception »: one list of what waits on the caller, and the
// selected item beside it with the one action that clears it. « Lu » is a personal
// marker kept by the Worker; an item still leaves only when its cause is handled.

const PRIORITY_TONE: Record<InboxItem["priority"], BadgeTone> = {
  p1: "danger",
  p2: "warn",
  p3: "neutral",
};

const WHY: Record<InboxKind, string> = {
  approval: "Vous faites partie des approbateurs de ce produit. L'élément quitte la boîte dès que la décision est prise.",
  alert: "Une alerte ouverte sur une tâche que vous suivez. Elle quitte la boîte une fois prise en charge ou résolue.",
  assignment: "Cette tâche vous est assignée et n'est pas terminée. Elle quitte la boîte quand elle est close.",
  comment: "Quelqu'un a commenté une tâche que vous suivez, ces 14 derniers jours.",
};

const fullStamp = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "full",
  timeStyle: "short",
});

export function InboxPage() {
  const [params, setParams] = useSearchParams();
  const inbox = useInbox();
  const markRead = useMarkInboxRead();
  const markAll = useMarkAllInboxRead();
  const products = useProducts();
  const listRef = useRef<HTMLUListElement>(null);

  const kindParam = params.get("kind");
  const kind = INBOX_KINDS.some((k) => k.kind === kindParam) ? (kindParam as InboxKind) : null;
  const items = useMemo(() => (inbox.data?.items ?? []).filter((i) => !kind || i.kind === kind), [inbox.data, kind]);
  const unread = items.filter((i) => !i.read).length;
  const selectedId = params.get("item");
  // An item handled elsewhere leaves on the next refetch: the selection then simply clears.
  const selected = items.find((i) => i.id === selectedId) ?? null;
  // Opening an item reads it, whether from the list, the bell or a link. Once per
  // selection: a failed write is reported, not retried in a loop.
  const { mutate: read } = markRead;
  const openedUnread = selected && !selected.read ? selected.id : null;
  const attempted = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) attempted.current = null;
    if (!openedUnread || attempted.current === openedUnread) return;
    attempted.current = openedUnread;
    read(openedUnread);
  }, [selectedId, openedUnread, read]);
  const productName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? id;
  const total = inboxTotal(inbox.data);
  const urgent = (inbox.data?.items ?? []).filter((i) => i.priority === "p1").length;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>(".inbox-item") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to = buttons[Math.min(buttons.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!to) return;
    e.preventDefault();
    to.focus();
    to.click();
  };

  return (
    <section className="inbox-page">
      <PageHeader
        eyebrow="Réception"
        title="Boîte de réception"
        actions={
          <button type="button" className="btn btn-sm" onClick={() => void inbox.refetch()} disabled={inbox.isFetching}>
            {inbox.isFetching && !inbox.isPending ? "Actualisation…" : "Actualiser"}
          </button>
        }
      />
      <p className="org-intro">
        Ce qui attend une action de votre part : approbations, alertes, tâches assignées et commentaires récents. Un élément disparaît dès que sa cause est
        traitée ; « lu » n'est qu'un repère personnel.
      </p>

      {inbox.isPending ? <SkeletonStack rows={6} label="Chargement de la boîte de réception" /> : null}
      {inbox.isError ? <ErrorState error={inbox.error} retry={() => void inbox.refetch()} /> : null}

      {inbox.isSuccess ? (
        <>
          <div className="inbox-toolbar">
            <div className="product-filter" role="group" aria-label="Filtrer par type">
              <button type="button" className="chip-btn" aria-pressed={!kind} onClick={() => update({ kind: null, item: null })}>
                Tout <span className="inbox-count">{total}</span>
              </button>
              {INBOX_KINDS.map((k) => (
                <button key={k.kind} type="button" className="chip-btn" aria-pressed={kind === k.kind} onClick={() => update({ kind: k.kind, item: null })}>
                  {k.label} <span className="inbox-count">{inbox.data.counts[k.kind] ?? 0}</span>
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-sm" disabled={unread === 0 || markAll.isPending} onClick={() => markAll.mutate(kind)}>
              Tout marquer comme lu{unread > 0 ? ` (${unread})` : ""}
            </button>
            <p className="inbox-summary" role="status">
              {total === 0 ? (
                "Rien en attente"
              ) : (
                <>
                  <strong>{total}</strong> en attente
                  {urgent > 0 ? (
                    <>
                      {" · "}
                      <strong className="inbox-urgent">{urgent}</strong> urgent
                      {urgent > 1 ? "s" : ""}
                    </>
                  ) : null}
                </>
              )}
            </p>
          </div>

          {markAll.isError ? <ErrorState error={markAll.error} /> : markRead.isError ? <ErrorState error={markRead.error} /> : null}

          {items.length === 0 ? (
            <EmptyState
              title={kind ? `Aucun élément « ${kindMeta(kind).label.toLowerCase()} »` : "Rien ne vous attend"}
              description="Les nouvelles demandes apparaîtront ici dès qu'elles vous concernent."
            />
          ) : (
            <div className="inbox-split" data-has-selection={selected ? "" : undefined}>
              <ul className="inbox-list" aria-label="Éléments en attente" ref={listRef} onKeyDown={onListKey}>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="inbox-item"
                      data-priority={item.priority}
                      data-unread={item.read ? undefined : ""}
                      aria-current={item.id === selected?.id ? "true" : undefined}
                      onClick={() => update({ item: item.id })}
                    >
                      <span className="inbox-dot" aria-hidden="true" />
                      <span className="inbox-item-main">
                        <span className="inbox-item-meta">
                          <span className="inbox-kind" data-kind={item.kind}>
                            {kindMeta(item.kind).one}
                          </span>
                          <span>{productName(item.productId)}</span>
                        </span>
                        <span className="inbox-item-title">{item.title}</span>
                        <span className="inbox-item-detail">{item.detail}</span>
                      </span>
                      <time className="inbox-item-time" dateTime={item.at}>
                        {sinceLabel(item.at)}
                      </time>
                      {item.priority === "p1" ? <span className="visually-hidden">, urgent</span> : null}
                      {item.read ? null : <span className="visually-hidden">, non lu</span>}
                    </button>
                  </li>
                ))}
              </ul>

              <div className="inbox-detail" aria-live="polite">
                {selected ? (
                  <InboxDetail item={selected} productName={productName(selected.productId)} onBack={() => update({ item: null })} />
                ) : (
                  <p className="inbox-detail-hint">Sélectionnez un élément pour voir le détail et l'action qui le traite. Flèches ↑ ↓ pour parcourir.</p>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

function InboxDetail({ item, productName, onBack }: { item: InboxItem; productName: string; onBack: () => void }) {
  const meta = kindMeta(item.kind);
  const ref = useRef<HTMLElement>(null);
  // On a phone the detail replaces the list below the toolbar: bring it to the top.
  useEffect(() => {
    if (window.matchMedia("(max-width: 960px)").matches) ref.current?.scrollIntoView({ block: "start" });
  }, [item.id]);
  return (
    <article className="inbox-card" aria-labelledby="inbox-detail-title" ref={ref}>
      <button type="button" className="btn btn-ghost btn-sm inbox-back" onClick={onBack}>
        ← Retour à la liste
      </button>
      <div className="inbox-card-head">
        <span className="inbox-kind" data-kind={item.kind}>
          {meta.one}
        </span>
        <StatusBadge tone={PRIORITY_TONE[item.priority]}>{PRIORITY_LABEL[item.priority]}</StatusBadge>
      </div>
      <h2 id="inbox-detail-title">{item.title}</h2>
      <dl className="inbox-facts">
        <div>
          <dt>Produit</dt>
          <dd>{productName}</dd>
        </div>
        <div>
          <dt>Depuis</dt>
          <dd>
            <time dateTime={item.at}>{fullStamp.format(new Date(item.at))}</time>
          </dd>
        </div>
      </dl>
      <p className="inbox-card-detail">{item.detail}</p>
      <p className="inbox-why">{WHY[item.kind]}</p>
      <div className="inbox-actions">
        <Link className="btn btn-primary" to={`/tasks/${item.taskId}`}>
          {meta.verb}
        </Link>
        {item.kind === "alert" ? (
          <Link className="btn" to="/alerts">
            Voir toutes les alertes
          </Link>
        ) : null}
      </div>
    </article>
  );
}
