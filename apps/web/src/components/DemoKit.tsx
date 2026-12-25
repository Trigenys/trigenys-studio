import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { StatusBadge, Tabs, type TabItem } from "./ui";

// Shared pieces of the screens that still run on demonstration data (src/api/demo.ts).

/** Mandatory marker of the honest-telemetry contract: these figures are not live. */
export const DemoBadge = () => <StatusBadge tone="warn">Données de démonstration</StatusBadge>;

/** A missing value is stated, never faked. */
export const orMissing = (value: ReactNode | null | undefined) => value ?? <span className="demo-missing">Non renseigné</span>;

const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
export const formatDay = (iso: string | null) => (iso ? day.format(new Date(iso)) : null);

export type Kpi = { label: string; value: ReactNode | null; sub?: ReactNode };

export function KpiGrid({ items, label }: { items: readonly Kpi[]; label: string }) {
  return (
    <dl className="v3-kpi-grid demo-kpis" aria-label={label}>
      {items.map((k) => (
        <div key={k.label} className="v3-kpi-card">
          <dt className="v3-kpi-label">{k.label}</dt>
          <dd className="v3-kpi-value" data-missing={k.value == null || undefined}>
            {k.value ?? "Non renseigné"}
          </dd>
          {k.sub ? <dd className="v3-kpi-sub">{k.sub}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** Tabs whose active id lives in `?tab=`, so a view can be linked and reloaded. */
export function UrlTabs({ ariaLabel, tabs }: { ariaLabel: string; tabs: readonly TabItem[] }) {
  const [params, setParams] = useSearchParams();
  const active = tabs.find((t) => t.id === params.get("tab"))?.id ?? tabs[0]!.id;
  return (
    <Tabs
      ariaLabel={ariaLabel}
      tabs={tabs}
      activeId={active}
      onChange={(id) =>
        setParams(
          (p) => {
            if (id === tabs[0]!.id) p.delete("tab");
            else p.set("tab", id);
            return p;
          },
          { replace: true },
        )
      }
    />
  );
}
