import { Link } from "react-router";
import { COMPETITORS, OPPORTUNITIES, SIGNALS, SIGNAL_CITIES, TENDERS, formatXaf, type Signal } from "../api/demo";
import { DemoBadge, orMissing } from "../components/DemoKit";
import { TenderTable } from "../components/TenderTable";
import { DataTable, KeyValueList, Panel, StatusBadge, type BadgeTone, type DataColumn } from "../components/ui";

// Screen 09: signal map, competitors and tenders, on demonstration data. The reports tab stays on the real API.

const SIGNAL_STATUS: Record<Signal["status"], { label: string; tone: BadgeTone }> = {
  qualified: { label: "Qualifié", tone: "success" },
  to_qualify: { label: "À qualifier", tone: "warn" },
  watching: { label: "En veille", tone: "neutral" },
};
const SIGNAL_COLUMNS: readonly DataColumn<Signal>[] = [
  { id: "id", header: "Référence", sortValue: (s) => s.id, render: (s) => <span className="demo-mono">{s.id}</span> },
  { id: "title", header: "Signal", sortValue: (s) => s.title, render: (s) => <strong>{s.title}</strong> },
  { id: "city", header: "Ville", sortValue: (s) => s.city, render: (s) => s.city },
  { id: "sector", header: "Secteur", sortValue: (s) => s.sector, render: (s) => s.sector },
  { id: "amount", header: "Montant", numeric: true, sortValue: (s) => s.amountXaf ?? -1, render: (s) => orMissing(formatXaf(s.amountXaf)) },
  { id: "source", header: "Suivi par", render: (s) => s.source },
  { id: "status", header: "Statut", render: (s) => <StatusBadge tone={SIGNAL_STATUS[s.status].tone}>{SIGNAL_STATUS[s.status].label}</StatusBadge> },
];

const MAP = { west: 7.5, east: 18, north: 6, south: -6, scale: 36 };
const count = (city: string) => SIGNALS.filter((s) => s.city === city).length;
const signals = (n: number) => (n === 0 ? "aucun signal" : n === 1 ? "1 signal" : `${n} signaux`);

/** City positions at their real coordinates; no border is drawn, the figure only locates the signals. */
function SignalMap() {
  const width = (MAP.east - MAP.west) * MAP.scale;
  const height = (MAP.north - MAP.south) * MAP.scale;
  const equator = MAP.north * MAP.scale;
  return (
    <svg
      className="sig-map"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Signaux par ville : ${SIGNAL_CITIES.map((c) => `${c.name}, ${signals(count(c.name))}`).join(" ; ")}.`}
    >
      <line className="lat-grid" x1={0} x2={width} y1={equator} y2={equator} />
      <text className="sig-note" x={width - 6} y={equator - 6} textAnchor="end">
        Équateur
      </text>
      {SIGNAL_CITIES.map((c) => {
        const x = (c.lon - MAP.west) * MAP.scale;
        const y = (MAP.north - c.lat) * MAP.scale;
        const n = count(c.name);
        const above = c.name === "Douala" || c.name === "Libreville"; // clear of Yaoundé and of the equator line
        return (
          <g key={c.name}>
            <circle className={n ? "sig-dot" : "sig-dot-empty"} cx={x} cy={y} r={7} />
            <text className="sig-city" x={above ? x : x + 14} y={above ? y - 30 : y - 2} textAnchor={above ? "middle" : "start"}>
              {c.name}
            </text>
            <text className="sig-note" x={above ? x : x + 14} y={above ? y - 14 : y + 14} textAnchor={above ? "middle" : "start"}>
              {signals(n)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const Note = ({ children }: { children: string }) => (
  <p className="demo-tab-note">
    <DemoBadge /> {children}
  </p>
);

export function SignalsTab() {
  return (
    <>
      <Note>Signaux repérés en zone CEMAC, à qualifier avant d'entrer au pipeline.</Note>
      <div className="demo-stack">
        <Panel title="Cartographie des signaux" meta={signals(SIGNALS.length)}>
          <SignalMap />
        </Panel>
        <Panel title="Journal des signaux" flush>
          <DataTable ariaLabel="Journal des signaux" columns={SIGNAL_COLUMNS} rows={SIGNALS} rowKey={(s) => s.id} stackable />
        </Panel>
      </div>
    </>
  );
}

export function CompetitorsTab() {
  return (
    <>
      <Note>Positionnement des produits Trigenys face au marché et à la réglementation.</Note>
      <ul className="rnd-grid" aria-label="Fiches de veille concurrentielle">
        {COMPETITORS.map((c) => (
          <li key={c.id} className="rnd-card">
            <span className="rnd-card-head">
              <span>{c.sector}</span>
              <StatusBadge tone={c.tone}>{c.position}</StatusBadge>
            </span>
            <h2>{c.title}</h2>
            <KeyValueList items={c.facts} />
          </li>
        ))}
      </ul>
    </>
  );
}

export function TendersTab() {
  const open = OPPORTUNITIES.filter((o) => o.stage !== "active");
  return (
    <>
      <Note>Appels d'offres suivis et opportunités ouvertes, partagés avec le pipeline commercial.</Note>
      <div className="demo-stack">
        <Panel title="Appels d'offres" meta={TENDERS.length} flush>
          <TenderTable />
        </Panel>
        <Panel title="Opportunités ouvertes" meta={open.length}>
          <KeyValueList items={open.map((o) => ({ label: <Link to={`/crm/${o.id}`}>{o.account}</Link>, value: formatXaf(o.amountXaf) }))} />
          <p className="demo-foot">
            <Link to="/crm">Ouvrir le pipeline commercial</Link>
          </p>
        </Panel>
      </div>
    </>
  );
}
