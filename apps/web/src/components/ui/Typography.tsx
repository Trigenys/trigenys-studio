import type { HTMLAttributes, ReactNode } from "react";

export function Eyebrow({ children, className = "", ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={`ds-eyebrow ${className}`.trim()} {...rest}>
      {children}
    </p>
  );
}

export function PageHeader({
  eyebrow,
  meta,
  title,
  lede,
  leading,
  actions,
}: {
  eyebrow?: ReactNode;
  /** Context line above the title: date, source path, data-state chips. */
  meta?: ReactNode;
  title: ReactNode;
  /** One sentence under the title: freshness, scope or source of truth. */
  lede?: ReactNode;
  /** Visual anchor before the title block (avatar, product mark). */
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head" data-rich={meta || lede || leading ? true : undefined}>
      {leading ? <div className="page-head-leading">{leading}</div> : null}
      <div className="page-head-text">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        {meta ? <div className="page-meta">{meta}</div> : null}
        <h1 className="page-title">{title}</h1>
        {lede ? <p className="page-lede">{lede}</p> : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}

export function SectionHeading({
  title,
  id,
  actions,
}: {
  title: ReactNode;
  id?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ds-section-heading">
      <h2 id={id}>{title}</h2>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}

export function MonoText({ children, className = "", ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={`ds-mono ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}

export function Kbd({ children, className = "", ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd className={`ds-kbd ${className}`.trim()} {...rest}>
      {children}
    </kbd>
  );
}
