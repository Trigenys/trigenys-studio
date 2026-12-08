import { useEffect, useState, type ReactNode } from "react";
import type { ApiError } from "../api/client";

/** Four rising bars: the same signal as the brand mark, quiet enough for a card. */
export function Loading({ label = "Chargement…" }: { label?: string }) {
  return (
    <p className="state state-loading" role="status" aria-live="polite">
      <span className="signal" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {label}
    </p>
  );
}

/**
 * First paint while /me answers. It draws the silhouette of the shell the
 * visitor is about to see (rail, sidebar, page), so nothing jumps when the
 * session opens, with the brand mark at the centre.
 */
export function BootScreen({ label = "Ouverture de la session…" }: { label?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="boot" role="status" aria-live="polite" aria-busy="true">
      <div className="boot-rail" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
      <div className="boot-side" aria-hidden="true">
        {[62, 88, 74, 0, 80, 58, 70].map((w, i) => (w === 0 ? <hr key={i} /> : <span key={i} style={{ width: `${w}%`, animationDelay: `${i * 70}ms` }} />))}
      </div>
      <div className="boot-main">
        <div className="boot-ghost" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="boot-center">
          <div className="boot-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="40" height="40">
              <path d="M8 9h16v4h-6v10h-4V13H8z" fill="currentColor" />
            </svg>
          </div>
          <p className="boot-label">{label}</p>
          <span className="boot-bar" aria-hidden="true" />
          <p className="boot-slow" hidden={!slow}>
            La connexion est lente. Vos données sont en route.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="state state-empty" role="status">
      {children}
    </p>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state state-empty stack" role="status">
      <strong>{title}</strong>
      {description ? <span className="state-detail">{description}</span> : null}
      {action ? <div className="actions" style={{ justifyContent: "center", marginTop: 4 }}>{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  retry,
  retryLabel = "Réessayer",
}: {
  error: ApiError | Error;
  retry?: () => void;
  retryLabel?: string;
}) {
  const problem = "problem" in error ? error.problem : null;
  return (
    <div className="state state-error" role="alert">
      <p>
        <strong>{problem?.title ?? "Une erreur est survenue"}</strong>
        {problem?.detail ? <span className="state-detail">{problem.detail}</span> : null}
        {!problem && error.message ? <span className="state-detail">{error.message}</span> : null}
      </p>
      {retry ? (
        <button type="button" className="btn" onClick={retry}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
