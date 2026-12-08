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
  title,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h1 className="page-title">{title}</h1>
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
