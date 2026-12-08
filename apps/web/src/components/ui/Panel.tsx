import { useId, type ReactNode } from "react";
import { Link } from "react-router";

/**
 * Bordered work surface with a titled header (Stitch "card-elevated").
 * The panel is a landmark region named by its own heading.
 */
export function Panel({
  title,
  meta,
  action,
  flush = false,
  tone,
  level = 2,
  className = "",
  children,
}: {
  title: ReactNode;
  /** Short secondary fact shown at the end of the header (count, freshness). */
  meta?: ReactNode;
  /** A link or button aligned to the end of the header. */
  action?: ReactNode;
  /** Remove body padding, for row lists and tables that draw their own dividers. */
  flush?: boolean;
  tone?: "accent" | "danger";
  level?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section className={`v3-panel ${className}`.trim()} aria-labelledby={id} data-tone={tone}>
      <header className="v3-panel-head">
        <Heading id={id}>{title}</Heading>
        {meta != null ? <span className="v3-panel-meta">{meta}</span> : null}
        {action}
      </header>
      <div className="v3-panel-body" data-flush={flush || undefined}>
        {children}
      </div>
    </section>
  );
}

export type KeyValue = {
  label: ReactNode;
  /** null renders the honest "Non renseigné" placeholder. */
  value: ReactNode | null;
  tone?: "danger" | "warn" | "success";
  to?: string;
};

/** Label / value rows with tabular figures; a missing value is stated, never faked. */
export function KeyValueList({ items, label }: { items: readonly KeyValue[]; label?: string }) {
  return (
    <dl className="v3-kv" aria-label={label}>
      {items.map((it, i) => (
        <div key={i}>
          <dt>{it.to ? <Link to={it.to}>{it.label}</Link> : it.label}</dt>
          <dd data-tone={it.value == null ? "missing" : it.tone}>{it.value ?? "Non renseigné"}</dd>
        </div>
      ))}
    </dl>
  );
}
