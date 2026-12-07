import { memo } from "react";
import { ChevronRightIcon } from "../icons";
import { resolveRouteContext } from "./nav-config";

// Memoized on primitive `pathname` so ?product= and ?q= updates never re-render
// the breadcrumb. Uses spans inside <nav> (no <ul>/<ol>) to keep page list queries pure.
export const Breadcrumb = memo(function Breadcrumb({ pathname }: { pathname: string }) {
  const { domainLabel, pageLabel } = resolveRouteContext(pathname);
  return (
    <nav className="breadcrumb" aria-label="Fil d'Ariane">
      <span className="breadcrumb-domain">{domainLabel}</span>
      <span className="breadcrumb-sep" aria-hidden="true">
        <ChevronRightIcon />
      </span>
      <span className="breadcrumb-current" aria-current="page">
        {pageLabel}
      </span>
    </nav>
  );
});
