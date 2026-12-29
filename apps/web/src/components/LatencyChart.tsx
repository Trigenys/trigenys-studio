import { useEffect, useRef, useState } from "react";

export type LatencyPoint = { at: string; ms: number };

const HEIGHT = 220;
const PAD = { top: 16, right: 56, bottom: 28, left: 44 };
const hour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Douala" });

/** Single-series latency line with a crosshair (pointer and keyboard) and a table view. */
export function LatencyChart({ label, points }: { label: string; points: readonly LatencyPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry?.contentRect.width ?? 0;
      if (next > 0) setWidth(next); // 0 while a parent tab is hidden
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const last = points.at(-1);
  if (!last) return <p className="muted">Aucune mesure sur la période.</p>;
  const top = Math.ceil(Math.max(...points.map((p) => p.ms)) / 50) * 50;
  const plotW = Math.max(width - PAD.left - PAD.right, 1);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * plotW : 0);
  const y = (ms: number) => PAD.top + plotH * (1 - ms / top);
  const ticks = Array.from({ length: top / 50 + 1 }, (_, i) => i * 50);
  const marks = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  const shown = active == null ? null : points[active]!;
  const text = (p: LatencyPoint) => `${hour.format(new Date(p.at))} : ${p.ms} ms`;

  return (
    <>
      <div
        ref={box}
        className="lat-chart"
        onPointerMove={(e) => {
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
          setActive(Math.min(points.length - 1, Math.max(0, Math.round((px / plotW) * (points.length - 1)))));
        }}
        onPointerLeave={() => setActive(null)}
      >
        <svg width={width} height={HEIGHT} role="img" aria-label={`${label}. Dernière mesure ${text(last)}.`}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="lat-grid" x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} />
              <text className="lat-tick" x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                {t}
              </text>
            </g>
          ))}
          {marks.map((i, n) => (
            <text key={i} className="lat-tick" x={x(i)} y={HEIGHT - 8} textAnchor={n === 0 ? "start" : "middle"}>
              {hour.format(new Date(points[i]!.at))}
            </text>
          ))}
          <polyline className="lat-line" points={points.map((p, i) => `${x(i)},${y(p.ms)}`).join(" ")} />
          <circle className="lat-dot" cx={x(points.length - 1)} cy={y(last.ms)} r={5} />
          <text className="lat-end" x={x(points.length - 1) + 10} y={y(last.ms)} dy="0.32em">
            {last.ms} ms
          </text>
          {shown && active != null ? (
            <>
              <line className="lat-cross" x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} />
              <circle className="lat-dot" cx={x(active)} cy={y(shown.ms)} r={5} />
            </>
          ) : null}
        </svg>
        <input
          type="range"
          className="visually-hidden"
          min={0}
          max={points.length - 1}
          value={active ?? points.length - 1}
          aria-label="Parcourir les mesures"
          aria-valuetext={text(shown ?? last)}
          onChange={(e) => setActive(Number(e.target.value))}
          onFocus={() => setActive((a) => a ?? points.length - 1)}
          onBlur={() => setActive(null)}
        />
        {shown && active != null ? (
          <div className="lat-tip" style={{ left: Math.min(Math.max(x(active), 48), width - 48) }}>
            <strong>{shown.ms} ms</strong> <span>{hour.format(new Date(shown.at))}</span>
          </div>
        ) : null}
      </div>
      <details className="lat-table">
        <summary>Voir les mesures</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Heure (WAT)</th>
              <th scope="col">Latence p99</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.at}>
                <td>{hour.format(new Date(p.at))}</td>
                <td>{p.ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
