import { useEffect, useId, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { INBOX_KINDS, inboxTotal, kindMeta, sinceLabel, useInbox } from "../../api/inbox";
import { AlertsIcon } from "../icons";

const PREVIEW = 6;
const badgeText = (n: number) => (n > 99 ? "99+" : String(n));

/** Until /inbox answers, the count falls back to the open alerts the shell already loads. */
function useInboxBadge(fallbackCount: number) {
  const inbox = useInbox();
  const count = inbox.isSuccess ? inboxTotal(inbox.data) : fallbackCount;
  const urgent = inbox.data?.items.some((i) => i.priority === "p1") ?? fallbackCount > 0;
  return { inbox, count, urgent };
}

function Badge({ count, urgent }: { count: number; urgent: boolean }) {
  if (count <= 0) return null;
  return (
    <>
      <span className="topbar-badge" data-calm={urgent ? undefined : ""} aria-hidden="true">
        {badgeText(count)}
      </span>
      <span className="visually-hidden"> : {count} en attente</span>
    </>
  );
}

/**
 * Phones have no topbar and no room for a peek: the header links straight to
 * the inbox, which is already laid out for small screens, with the same count.
 */
export function InboxLink({ fallbackCount }: { fallbackCount: number }) {
  const { count, urgent } = useInboxBadge(fallbackCount);
  return (
    <NavLink to="/inbox" className="topbar-icon-btn inbox-link">
      <AlertsIcon size={18} />
      <span className="visually-hidden">Boîte de réception</span>
      <Badge count={count} urgent={urgent} />
    </NavLink>
  );
}

/** The topbar bell: a peek at the inbox (screen 18) without leaving the page. */
export function InboxBell({ fallbackCount }: { fallbackCount: number }) {
  const { inbox, count, urgent } = useInboxBadge(fallbackCount);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { pathname, search } = useLocation();

  // Any navigation (an item picked, the full inbox opened) closes the peek.
  useEffect(() => setOpen(false), [pathname, search]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="inbox-bell" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="topbar-icon-btn"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        title="Boîte de réception"
        onClick={() => setOpen((v) => !v)}
      >
        <AlertsIcon size={16} />
        <span className="visually-hidden">Boîte de réception</span>
        <Badge count={count} urgent={urgent} />
      </button>

      {open ? (
        <div className="inbox-peek" id={panelId} role="dialog" aria-label="Aperçu de la boîte de réception">
          <div className="inbox-peek-head">
            <strong>Boîte de réception</strong>
            {inbox.isSuccess && count > 0 ? (
              <ul className="inbox-peek-counts" aria-label="Répartition">
                {INBOX_KINDS.filter((k) => (inbox.data.counts[k.kind] ?? 0) > 0).map((k) => (
                  <li key={k.kind}>
                    <Link to={`/inbox?kind=${k.kind}`}>
                      {k.label} <span className="inbox-count">{inbox.data.counts[k.kind]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {inbox.isPending ? <p className="inbox-peek-note">Chargement…</p> : null}
          {inbox.isError ? (
            <p className="inbox-peek-note">
              Boîte de réception indisponible pour l'instant. <Link to="/alerts">Voir les alertes ouvertes</Link>
            </p>
          ) : null}
          {inbox.isSuccess && inbox.data.items.length === 0 ? <p className="inbox-peek-note">Rien ne vous attend. Bonne journée.</p> : null}

          {inbox.isSuccess && inbox.data.items.length > 0 ? (
            <ul className="inbox-peek-list" aria-label="Les plus urgents">
              {inbox.data.items.slice(0, PREVIEW).map((item) => (
                <li key={item.id}>
                  <Link to={`/inbox?item=${encodeURIComponent(item.id)}`} className="inbox-peek-item" data-priority={item.priority}>
                    <span className="inbox-dot" aria-hidden="true" />
                    <span className="inbox-peek-text">
                      <span className="inbox-kind" data-kind={item.kind}>
                        {kindMeta(item.kind).one}
                      </span>
                      <span className="inbox-peek-title">{item.title}</span>
                    </span>
                    <time dateTime={item.at}>{sinceLabel(item.at)}</time>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}

          <Link className="inbox-peek-all" to="/inbox">
            Ouvrir la boîte de réception
            {inbox.isSuccess && count > PREVIEW ? ` (${count})` : ""}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
