import { Link, useSearchParams } from "react-router";
import { ADRS, DEPENDENCIES, ENG_ISSUES, OPPORTUNITIES, SHARED_SERVICES, type DependencyState, type ProductDependencies } from "../api/demo";
import { DemoBadge, KpiGrid } from "../components/DemoKit";
import { DataTable, KeyValueList, Panel, StatusBadge, type BadgeTone, type DataColumn } from "../components/ui";

// Screen 03: product to shared-service dependencies and the product workspace, on demonstration data.

const STATE: Record<DependencyState, { label: string; tone: BadgeTone }> = {
  active: { label: "Actif", tone: "success" },
  planned: { label: "Prévu", tone: "neutral" },
  blocking: { label: "Bloquant", tone: "danger" },
};
const RANK: Record<DependencyState, number> = { blocking: 0, planned: 1, active: 2 };

const COLUMNS: readonly DataColumn<ProductDependencies>[] = [
  { id: "product", header: "Produit", sortValue: (d) => d.product, render: (d) => <strong>{d.product}</strong> },
  ...SHARED_SERVICES.map(
    (service): DataColumn<ProductDependencies> => ({
      id: service,
      header: service,
      sortValue: (d) => {
        const state = d.services[service];
        return state ? RANK[state] : 3;
      },
      render: (d) => {
        const state = d.services[service];
        return state ? (
          <StatusBadge tone={STATE[state].tone}>{STATE[state].label}</StatusBadge>
        ) : (
          <>
            <span aria-hidden="true">—</span>
            <span className="visually-hidden">Aucune dépendance</span>
          </>
        );
      },
    }),
  ),
];

const links = DEPENDENCIES.flatMap((d) =>
  SHARED_SERVICES.flatMap((service) => {
    const state = d.services[service];
    return state ? [{ product: d.product, service, state }] : [];
  }),
);

export function DependenciesTab() {
  const of = (state: DependencyState) => links.filter((l) => l.state === state);
  return (
    <>
      <p className="demo-tab-note">
        <DemoBadge /> Services mutualisés dont dépend chaque produit.
      </p>
      <div className="demo-stack">
        <KpiGrid
          label="Dépendances par état"
          items={[
            { label: "Bloquantes", value: of("blocking").length, sub: of("blocking").map((l) => `${l.product} → ${l.service}`).join(", ") || "Aucune" },
            { label: "Actives", value: of("active").length },
            { label: "Prévues", value: of("planned").length },
          ]}
        />
        <Panel title="Produits ↔ services mutualisés" meta={`${DEPENDENCIES.length} produits · ${SHARED_SERVICES.length} services`} flush>
          <DataTable ariaLabel="Dépendances entre produits et services" columns={COLUMNS} rows={DEPENDENCIES} rowKey={(d) => d.product} stackable />
        </Panel>
      </div>
    </>
  );
}

export function WorkspaceTab() {
  const [params, setParams] = useSearchParams();
  const current = DEPENDENCIES.find((d) => d.product === params.get("workspace")) ?? DEPENDENCIES[0]!;
  const product = current.product;
  const issues = ENG_ISSUES.filter((i) => i.product === product);
  const open = issues.filter((i) => i.state !== "done");
  const adrs = ADRS.filter((a) => a.product === product);
  const people = [...new Set(issues.flatMap((i) => (i.owner ? [i.owner.name] : [])))];
  const risks = OPPORTUNITIES.filter((o) => o.product === product).flatMap((o) => o.risks);
  const pending = links.filter((l) => l.product === product && l.state !== "active");
  return (
    <>
      <div className="demo-tab-note">
        <DemoBadge />
        <label className="ws-select">
          Produit
          <select
            value={product}
            onChange={(e) => {
              const value = e.target.value;
              setParams(
                (p) => {
                  p.set("workspace", value);
                  return p;
                },
                { replace: true },
              );
            }}
          >
            {DEPENDENCIES.map((d) => (
              <option key={d.product}>{d.product}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="ws-grid" role="group" aria-label={`Workspace ${product}`}>
        <Panel title="Projets & roadmap" meta={`${open.length} en cours`}>
          {issues.length ? (
            <KeyValueList items={issues.map((i) => ({ label: <Link to={`/engineering?issue=${i.id}`}>{i.title}</Link>, value: i.state === "done" ? "Terminé" : i.priority }))} />
          ) : (
            <p className="muted">Aucun ticket rattaché.</p>
          )}
        </Panel>
        <Panel title="Documents & ADR" meta={adrs.length}>
          {adrs.length ? (
            <ul className="demo-list">
              {adrs.map((a) => (
                <li key={a.id}>
                  <Link to="/engineering?tab=adr">{a.id}</Link> · {a.title}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucune décision rattachée.</p>
          )}
        </Panel>
        <Panel title="Équipe responsable">
          <KeyValueList items={[{ label: "Responsables des tickets", value: people.join(", ") || null }]} />
        </Panel>
        <Panel title="Risques & dépendances" meta={risks.length + pending.length}>
          {risks.length + pending.length ? (
            <ul className="demo-list">
              {pending.map((l) => (
                <li key={l.service}>
                  {l.service} : dépendance {l.state === "blocking" ? "bloquante" : "prévue"}
                </li>
              ))}
              {risks.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucun risque identifié.</p>
          )}
        </Panel>
        <Panel title="Objectifs & indicateurs">
          <KeyValueList
            items={[
              { label: "Objectifs", value: null },
              { label: "Indicateurs", value: null },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
