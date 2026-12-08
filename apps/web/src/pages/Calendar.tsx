import type { CalendarDueTask, CalendarEntry, Me } from "@trigenys/studio-contracts";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCalendar, useProducts } from "../api/queries";
import { DELIVERY_LABELS } from "../components/PublicationSection";
import { ErrorState, Loading } from "../components/States";
import { STATE_LABELS } from "../views";

// Editorial calendar (Screen 08): supports both the accessible day-by-day list
// (default, preserving screen-reader and phone ergonomics) and a 7-column
// Monday–Sunday monthly grid (UX-P1-05).

const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const DOW_LABELS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"] as const;

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const dateKeyLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type Day = { key: string; date: Date; deliveries: CalendarEntry[]; dueTasks: CalendarDueTask[] };

function groupByDay(deliveries: CalendarEntry[], dueTasks: CalendarDueTask[]): Day[] {
  const days = new Map<string, Day>();
  const dayOf = (iso: string) => {
    const key = dayKey(iso);
    let day = days.get(key);
    if (!day) {
      const d = new Date(iso);
      day = { key, date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), deliveries: [], dueTasks: [] };
      days.set(key, day);
    }
    return day;
  };
  for (const e of deliveries) dayOf(e.scheduledAt).deliveries.push(e);
  for (const t of dueTasks) dayOf(t.dueAt).dueTasks.push(t);
  return [...days.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function buildMonthGrid(monthStart: Date, days: Day[]) {
  const byKey = new Map(days.map((d) => [d.key, d]));
  const year = monthStart.getFullYear();
  const m = monthStart.getMonth();
  const firstDow = (new Date(year, m, 1).getDay() + 6) % 7; // Monday = 0 .. Sunday = 6
  const start = new Date(year, m, 1 - firstDow);
  const todayKey = dateKeyLocal(new Date());

  const cells: Array<{
    key: string;
    dayNum: number;
    outside: boolean;
    today: boolean;
    deliveries: CalendarEntry[];
    dueTasks: CalendarDueTask[];
  }> = [];

  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (i >= 35 && d.getMonth() !== m && cells[34]?.outside) break;
    const key = dateKeyLocal(d);
    const entry = byKey.get(key);
    cells.push({
      key,
      dayNum: d.getDate(),
      outside: d.getMonth() !== m,
      today: key === todayKey,
      deliveries: entry?.deliveries ?? [],
      dueTasks: entry?.dueTasks ?? [],
    });
  }
  if (cells.length > 35 && cells.slice(35).every((c) => c.outside)) {
    return cells.slice(0, 35);
  }
  return cells;
}

export function CalendarPage({ me: _me }: { me: Me }) {
  const products = useProducts();
  const [params, setParams] = useSearchParams();
  const productId = params.get("product");
  const [mode, setMode] = useState<"list" | "grid">("list");
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const setProductId = (nextProduct: string | null) => {
    const next = new URLSearchParams(params);
    if (nextProduct) next.set("product", nextProduct);
    else next.delete("product");
    setParams(next, { replace: true });
  };

  const from = month.toISOString();
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString();
  const calendar = useCalendar(from, to, productId);
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const title = monthFmt.format(month);

  const grouped = useMemo(
    () => (calendar.data ? groupByDay(calendar.data.deliveries, calendar.data.dueTasks) : []),
    [calendar.data],
  );

  return (
    <article aria-labelledby="calendar-title">
      <p>
        <Link to="/today" className="back">
          ← Ma journée
        </Link>
      </p>
      <div className="page-head">
        <h1 id="calendar-title" className="page-title">
          Calendrier
        </h1>
        <div className="actions" aria-label="Mois">
          <button type="button" className="btn" onClick={() => shift(-1)} aria-label="Mois précédent">
            ←
          </button>
          <strong aria-live="polite" className="month-label">
            {title}
          </strong>
          <button type="button" className="btn" onClick={() => shift(1)} aria-label="Mois suivant">
            →
          </button>
        </div>
      </div>

      <div className="actions" style={{ marginBottom: 14, justifyContent: "space-between" }}>
        <Link className="btn" to="/series">
          Séries éditoriales
        </Link>
        <div className="actions" role="group" aria-label="Affichage du calendrier">
          <button type="button" className="chip-btn" aria-pressed={mode === "list"} onClick={() => setMode("list")}>
            Liste par jour
          </button>
          <button type="button" className="chip-btn" aria-pressed={mode === "grid"} onClick={() => setMode("grid")}>
            Grille 7 jours (Lun–Dim)
          </button>
        </div>
      </div>

      {products.data ? (
        <nav className="product-filter" aria-label="Produit">
          <button type="button" className="chip-btn" aria-pressed={productId === null} onClick={() => setProductId(null)}>
            Tous
          </button>
          {products.data.map((p) => (
            <button key={p.id} type="button" className="chip-btn" aria-pressed={p.id === productId} onClick={() => setProductId(p.id)}>
              {p.name}
            </button>
          ))}
        </nav>
      ) : null}

      {calendar.data ? (
        <div className="v3-kpi-grid">
          <div className="v3-kpi-card">
            <span className="v3-kpi-label">Publications du mois</span>
            <strong className="v3-kpi-value">{calendar.data.deliveries.length}</strong>
          </div>
          <div className="v3-kpi-card">
            <span className="v3-kpi-label">Échéances éditoriales</span>
            <strong className="v3-kpi-value">{calendar.data.dueTasks.length}</strong>
          </div>
          <div className="v3-kpi-card">
            <span className="v3-kpi-label">Jours actifs</span>
            <strong className="v3-kpi-value">{grouped.length}</strong>
          </div>
        </div>
      ) : null}

      {calendar.isPending ? <Loading label="Chargement du calendrier…" /> : null}
      {calendar.isError ? <ErrorState error={calendar.error} retry={() => void calendar.refetch()} /> : null}
      {calendar.data ? (
        mode === "grid" ? (
          <MonthGrid month={month} days={grouped} />
        ) : (
          <Month days={grouped} />
        )
      ) : null}
    </article>
  );
}

function MonthGrid({ month, days }: { month: Date; days: Day[] }) {
  const cells = useMemo(() => buildMonthGrid(month, days), [month, days]);
  return (
    <div className="v3-cal-grid-wrap" role="region" aria-label="Grille mensuelle 7 jours" tabIndex={0}>
      <div className="v3-cal-grid">
        {DOW_LABELS.map((d) => (
          <div key={d} className="v3-cal-dow">
            {d}
          </div>
        ))}
        {cells.map((cell) => (
          <div
            key={cell.key}
            className="v3-cal-cell"
            data-outside={cell.outside || undefined}
            data-today={cell.today || undefined}
          >
            <span className="v3-cal-daynum">{cell.dayNum}</span>
            {cell.deliveries.map((e) => (
              <Link
                key={e.id}
                to={`/tasks/${e.taskId}`}
                className="v3-cal-pill"
                data-status={e.status}
                title={`${timeFmt.format(new Date(e.scheduledAt))} · ${e.taskTitle} (${e.channel})`}
              >
                {timeFmt.format(new Date(e.scheduledAt))} {e.taskTitle}
              </Link>
            ))}
            {cell.dueTasks.map((t) => (
              <Link
                key={t.id}
                to={`/tasks/${t.id}`}
                className="v3-cal-pill"
                data-kind="due"
                title={`Échéance · ${t.title} (${STATE_LABELS[t.state]})`}
              >
                Éch. {t.title}
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Month({ days }: { days: Day[] }) {
  if (days.length === 0) {
    return (
      <p className="state state-empty" role="status">
        Rien de planifié ce mois-ci : aucune publication, aucune échéance.
      </p>
    );
  }
  return (
    <ol className="calendar" aria-label="Jours">
      {days.map((day) => (
        <li key={day.key} className="calendar-day">
          <h2>{dayFmt.format(day.date)}</h2>
          {day.deliveries.length > 0 ? (
            <ul className="calendar-entries" aria-label={`Publications du ${dayFmt.format(day.date)}`}>
              {day.deliveries.map((e) => (
                <li key={e.id} className="calendar-entry" data-status={e.status}>
                  <time dateTime={e.scheduledAt}>{timeFmt.format(new Date(e.scheduledAt))}</time>{" "}
                  <Link to={`/tasks/${e.taskId}`}>{e.taskTitle}</Link>
                  <span className="muted">
                    {" "}
                    · {e.productId} · {e.accountHandle} ({e.channel})
                  </span>{" "}
                  <span className={`chip delivery-${e.status}`}>{DELIVERY_LABELS[e.status]}</span>
                  {e.lastError ? <span className="state-error-text"> : {e.lastError}</span> : null}
                  {e.permalink ? (
                    <>
                      {" "}
                      <a href={e.permalink} target="_blank" rel="noreferrer noopener">
                        Voir
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {day.dueTasks.length > 0 ? (
            <ul className="calendar-entries" aria-label={`Échéances du ${dayFmt.format(day.date)}`}>
              {day.dueTasks.map((t) => (
                <li key={t.id} className="calendar-entry calendar-due">
                  <span className="muted">Échéance</span> <Link to={`/tasks/${t.id}`}>{t.title}</Link>
                  <span className="muted"> · {t.productId}</span>{" "}
                  <span className={`chip chip-state state-${t.state}`}>{STATE_LABELS[t.state]}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
