import type { ReactNode } from "react";

export function FilterBar({
  children,
  actions,
  ariaLabel = "Filtres",
}: {
  children: ReactNode;
  actions?: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <div className="ds-filter-bar" role="region" aria-label={ariaLabel}>
      <div className="actions">{children}</div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}
