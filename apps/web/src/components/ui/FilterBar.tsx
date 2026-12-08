import type { ReactNode } from "react";

export function FilterBar({
  children,
  actions,
  ariaLabel = "Filtres",
  className,
}: {
  children: ReactNode;
  actions?: ReactNode;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={className ? `ds-filter-bar ${className}` : "ds-filter-bar"} role="region" aria-label={ariaLabel}>
      <div className="actions">{children}</div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}
