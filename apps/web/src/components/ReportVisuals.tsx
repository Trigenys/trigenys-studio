import type { ReactNode } from "react";

// Zero-dependency visuals for /reports: brand tiles for social networks and
// products, and small SVG bar charts. Colors come from CSS tokens so dark mode
// follows; every chart carries a text alternative (aria-label + legend values).

const NETWORKS: Record<string, { bg: string; glyph: ReactNode }> = {
  linkedin: {
    bg: "#0a66c2",
    glyph: (
      <text x="12" y="16.5" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">
        in
      </text>
    ),
  },
  facebook: {
    bg: "#1877f2",
    glyph: (
      <text x="13" y="19" textAnchor="middle" fontSize="17" fontWeight="700" fill="#fff">
        f
      </text>
    ),
  },
  instagram: {
    bg: "linear-gradient(135deg,#f58529,#dd2a7b 55%,#8134af)",
    glyph: (
      <g fill="none" stroke="#fff" strokeWidth="1.8">
        <rect x="5.5" y="5.5" width="13" height="13" rx="4" />
        <circle cx="12" cy="12" r="3.1" />
        <circle cx="16" cy="8" r=".6" fill="#fff" />
      </g>
    ),
  },
  x: { bg: "#111", glyph: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="#fff" strokeWidth="2" strokeLinecap="round" /> },
  threads: {
    bg: "#111",
    glyph: (
      <text x="12" y="17" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
        @
      </text>
    ),
  },
  newsletter: {
    bg: "#c2410c",
    glyph: (
      <g fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <rect x="5" y="7" width="14" height="10" rx="2" />
        <path d="M5.5 8.5l6.5 5 6.5-5" />
      </g>
    ),
  },
};

export function NetworkLogo({ channel, size = 22 }: { channel: string; size?: number }) {
  const n = NETWORKS[channel];
  return (
    <span className="net-logo" style={{ width: size, height: size, background: n?.bg ?? "var(--muted)" }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size} height={size} focusable="false">
        {n?.glyph}
      </svg>
    </span>
  );
}

// Stable per-product hue from its id: the same product keeps its color everywhere.
// Real logos for the house products (public/brand-logos/<id>.<ext>); any other product keeps the generated initial.
const PRODUCT_LOGOS: Record<string, string> = { insight: "insight.svg", precis: "precis.png", atelier: "atelier.svg" };

export function ProductBadge({ name, id, size = 22 }: { name: string; id: string; size?: number }) {
  const logo = PRODUCT_LOGOS[id];
  if (logo) return <img className="net-logo" src={`/brand-logos/${logo}`} alt="" width={size} height={size} style={{ objectFit: "contain", background: "transparent" }} aria-hidden="true" />;
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="net-logo" style={{ width: size, height: size, background: `hsl(${h} 55% 38%)`, fontSize: size * 0.5 }} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export type BarSeries = { key: string; label: string; color: string };
export type BarRow = { label: string; icon?: ReactNode; values: Record<string, number> };

// One stacked horizontal bar per row on a shared linear scale from zero (counts, one axis).
export function BarChart({ title, unit, series, rows }: { title: string; unit: string; series: BarSeries[]; rows: BarRow[] }) {
  const total = (r: BarRow) => series.reduce((n, s) => n + (r.values[s.key] ?? 0), 0);
  const max = Math.max(1, ...rows.map(total));
  const summary =
    `${title}. ` + rows.map((r) => `${r.label} : ${series.map((s) => `${r.values[s.key] ?? 0} ${s.label.toLowerCase()}`).join(", ")}`).join(" ; ");
  return (
    <figure className="bar-chart" role="img" aria-label={summary}>
      <figcaption>
        <strong>{title}</strong>
        <span className="muted"> · {unit}</span>
      </figcaption>
      <ul className="bar-legend" aria-hidden="true">
        {series.map((s) => (
          <li key={s.key}>
            <i style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div className="bar-rows" aria-hidden="true">
        {rows.map((r) => (
          <div className="bar-row" key={r.label}>
            <span className="bar-label">
              {r.icon}
              {r.label}
            </span>
            <div className="bar-track">
              <div className="bar-stack" style={{ width: `${(total(r) / max) * 100}%` }}>
                {series.map((s) => {
                  const v = r.values[s.key] ?? 0;
                  return v > 0 ? (
                    <span key={s.key} className="bar-seg" style={{ flexGrow: v, background: s.color }} title={`${r.label} — ${s.label} : ${v}`}>
                      {v}
                    </span>
                  ) : null;
                })}
              </div>
            </div>
            <span className="bar-total">{total(r)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

// Vertical grouped columns, one group per category, shared linear scale from zero.
export function ColumnChart({ title, unit, series, rows }: { title: string; unit: string; series: BarSeries[]; rows: BarRow[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r.values[s.key] ?? 0)));
  const summary =
    `${title}. ` + rows.map((r) => `${r.label} : ${series.map((s) => `${r.values[s.key] ?? 0} ${s.label.toLowerCase()}`).join(", ")}`).join(" ; ");
  return (
    <figure className="bar-chart" role="img" aria-label={summary}>
      <figcaption>
        <strong>{title}</strong>
        <span className="muted"> · {unit}</span>
      </figcaption>
      <ul className="bar-legend" aria-hidden="true">
        {series.map((s) => (
          <li key={s.key}>
            <i style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div className="col-chart" aria-hidden="true">
        {rows.map((r) => (
          <div className="col-group" key={r.label}>
            <div className="col-bars">
              {series.map((s) => {
                const v = r.values[s.key] ?? 0;
                return (
                  <div className="col-bar" key={s.key} title={`${r.label} — ${s.label} : ${v}`}>
                    <span className="col-val">{v}</span>
                    <span className="col-fill" style={{ height: `${(v / max) * 100}%`, background: s.color }} />
                  </div>
                );
              })}
            </div>
            <span className="col-label">
              {r.icon}
              {r.label}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export type Slice = { label: string; value: number; color: string };

// Donut of shares; the centre shows the total. Slices with 0 are skipped.
export function DonutChart({ title, unit, slices }: { title: string; unit: string; slices: Slice[] }) {
  const total = slices.reduce((n, s) => n + s.value, 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const summary = `${title}. ${slices.map((s) => `${s.value} ${s.label.toLowerCase()}`).join(", ")}`;
  return (
    <figure className="bar-chart" role="img" aria-label={summary}>
      <figcaption>
        <strong>{title}</strong>
        <span className="muted"> · {unit}</span>
      </figcaption>
      <div className="donut-wrap" aria-hidden="true">
        <svg viewBox="0 0 120 120" width="160" height="160">
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="16" />
          {total > 0
            ? slices.map((s) => {
                if (s.value === 0) return null;
                const len = (s.value / total) * c;
                const dash = s.value === total ? c : Math.max(len - 2, 0.5);
                const el = (
                  <circle
                    key={s.label}
                    cx="60"
                    cy="60"
                    r={r}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="16"
                    strokeDasharray={`${dash} ${c}`}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 60 60)"
                  />
                );
                offset += len;
                return el;
              })
            : null}
          <text x="60" y="59" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--text)">
            {total}
          </text>
          <text x="60" y="74" textAnchor="middle" fontSize="10.5" fontWeight="500" fill="var(--muted)">
            {total > 1 ? "tâches" : "tâche"}
          </text>
        </svg>
        <ul className="donut-legend">
          {slices.map((s) => {
            const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
            return (
              <li key={s.label} data-zero={s.value === 0 || undefined}>
                <i style={{ background: s.color }} />
                <span className="donut-name">{s.label}</span>
                <strong className="donut-val">{s.value}</strong>
                <span className="donut-pct">{pct} %</span>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

// Heatmap (matrix): rows x columns, one sequential hue, intensity = value / max. A real table, so it reads without color.
export function Heatmap({
  title,
  unit,
  corner,
  cols,
  rows,
}: {
  title: string;
  unit: string;
  corner: string;
  cols: { key: string; label: string; icon?: ReactNode }[];
  rows: { label: string; icon?: ReactNode; values: Record<string, number> }[];
}) {
  const max = Math.max(1, ...rows.flatMap((r) => cols.map((c) => r.values[c.key] ?? 0)));
  return (
    <figure className="bar-chart">
      <figcaption>
        <strong>{title}</strong>
        <span className="muted"> · {unit}</span>
      </figcaption>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={title}>
        <table className="heatmap" aria-label={`Carte de chaleur : ${title}`}>
          <thead>
            <tr>
              <th scope="col">{corner}</th>
              {cols.map((c) => (
                <th scope="col" key={c.key}>
                  {c.icon}
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">
                  {r.icon}
                  {r.label}
                </th>
                {cols.map((c) => {
                  const v = r.values[c.key] ?? 0;
                  const k = v / max;
                  return (
                    <td
                      key={c.key}
                      className={k > 0.5 ? "hot" : undefined}
                      style={{ background: v > 0 ? `color-mix(in srgb, var(--accent) ${Math.round(12 + k * 73)}%, transparent)` : undefined }}
                    >
                      {v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
