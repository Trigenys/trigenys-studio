import { BrandLogo } from "../components/BrandLogo";
import type { CalendarDueTask, CalendarEntry, Me } from "@trigenys/studio-contracts";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCalendar, useProducts } from "../api/queries";
import { DELIVERY_LABELS } from "../components/PublicationSection";
import { ErrorState, Loading } from "../components/States";
import { ProductScope } from "../components/shell/ProductScope";
import { Avatar, PageHeader } from "../components/ui";
import { STATE_LABELS, isLate, isoWeek } from "../views";

// Editorial calendar (Stitch 08): a week board by default, a Monday–Sunday
// monthly grid (UX-P1-05) and the day-by-day month list. The product scope is
// the global one (?product=), shared with every Studio page.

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

const CHANNEL_LABELS: Record<string, string> = { linkedin: "LinkedIn", facebook: "Facebook", threads: "Threads", instagram: "Instagram", x: "X", newsletter: "Newsletter" };
const weekdayShort = new Intl.DateTimeFormat("fr-FR", { weekday: "short" });
const rangeFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" });
type Mode = "week" | "month" | "list";
const MODES: Array<{ id: Mode; label: string }> = [
  { id: "week", label: "Semaine" },
  { id: "month", label: "Mois" },
  { id: "list", label: "Liste" },
];

const startOfWeek = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** ISO-8601 week number (weeks start on Monday, week 1 holds the first Thursday). */
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function CalendarPage({ me }: { me: Me }) {
  const products = useProducts();
  const [params, setParams] = useSearchParams();
  const productId = params.get("product");
  // "me", "none", or a user id. The calendar route has no such filter: it applies here.
  const assignee = params.get("assignee") ?? "";
  const [mode, setMode] = useState<Mode>("week");
  const [cursor, setCursor] = useState(() => new Date());

  const week = startOfWeek(cursor);
  const month = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const from = (mode === "week" ? week : month).toISOString();
  const to = (mode === "week" ? addDays(week, 7) : new Date(month.getFullYear(), month.getMonth() + 1, 1)).toISOString();
  const calendar = useCalendar(from, to, productId);
  const shift = (n: number) =>
    setCursor(mode === "week" ? addDays(cursor, 7 * n) : new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const productNames = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.name])), [products.data]);

  const shown = useMemo(() => {
    if (!calendar.data) return null;
    const keep = (e: { assigneeId: string | null }) =>
      !assignee || (assignee === "none" ? !e.assigneeId : e.assigneeId === (assignee === "me" ? me.userId : assignee));
    return { deliveries: calendar.data.deliveries.filter(keep), dueTasks: calendar.data.dueTasks.filter(keep) };
  }, [calendar.data, assignee, me.userId]);
  const grouped = useMemo(() => (shown ? groupByDay(shown.deliveries, shown.dueTasks) : []), [shown]);
  // People who hold something in the period shown, me excepted: "Moi" covers it.
  const people = new Map(
    [...(calendar.data?.deliveries ?? []), ...(calendar.data?.dueTasks ?? [])]
      .filter((e) => e.assigneeId && e.assigneeId !== me.userId)
      .map((e) => [e.assigneeId!, e.assigneeName ?? "Personne hors équipe"]),
  );
  const pickAssignee = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set("assignee", value);
        else next.delete("assignee");
        return next;
      },
      { replace: true },
    );
  const period =
    mode === "week" ? `Semaine ${isoWeek(week)}` : capitalize(monthFmt.format(month));
  const range =
    mode === "week" ? `S${isoWeek(week)} · ${rangeFmt.format(week)} – ${rangeFmt.format(addDays(week, 6))} ${addDays(week, 6).getFullYear()}` : monthFmt.format(month);
  const unit = mode === "week" ? { prev: "Semaine précédente", next: "Semaine suivante" } : { prev: "Mois précédent", next: "Mois suivant" };

  return (
    <article aria-labelledby="calendar-title" className="cal-page">
      <PageHeader
        meta={
          <>
            <span className="ds-mono">{range}</span>
            {shown ? (
              <span className="v3-chip">
                {plural(shown.deliveries.length, "publication", "publications")} · {plural(shown.dueTasks.length, "échéance", "échéances")}
              </span>
            ) : null}
          </>
        }
        title={
          <span id="calendar-title">
            Calendrier éditorial <span aria-live="polite" className="cal-period">— {period}</span>
          </span>
        }
        actions={
          <>
            <ProductScope className="product-scope-inline" />
            <span className="cal-assignee">
              <label className="visually-hidden" htmlFor="cal-assignee">
                Responsable
              </label>
              <select id="cal-assignee" className="product-scope-select" value={assignee} onChange={(e) => pickAssignee(e.target.value)}>
                <option value="">Tous les responsables</option>
                <option value="me">Moi</option>
                <option value="none">Non assignée</option>
                {[...people].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
                {assignee && assignee !== "me" && assignee !== "none" && !people.has(assignee) ? <option value={assignee}>Responsable choisi (rien sur la période)</option> : null}
              </select>
            </span>
            <Link className="btn" to="/series">
              Séries éditoriales
            </Link>
            <div className="cal-nav" role="group" aria-label="Période">
              <button type="button" className="btn btn-sm" onClick={() => shift(-1)} aria-label={unit.prev}>
                ←
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setCursor(new Date())}>
                Aujourd'hui
              </button>
              <button type="button" className="btn btn-sm" onClick={() => shift(1)} aria-label={unit.next}>
                →
              </button>
            </div>
            <div className="v3-segmented" role="group" aria-label="Affichage du calendrier">
              {MODES.map((m) => (
                <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      {calendar.isPending ? <Loading label="Chargement du calendrier…" /> : null}
      {calendar.isError ? <ErrorState error={calendar.error} retry={() => void calendar.refetch()} /> : null}
      {calendar.data ? (
        mode === "week" ? (
          <WeekBoard days={grouped} week={week} productNames={productNames} />
        ) : mode === "month" ? (
          <MonthGrid month={month} days={grouped} />
        ) : (
          <Month days={grouped} />
        )
      ) : null}
    </article>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const whoLabel = (e: { assigneeId: string | null; assigneeName: string | null }) =>
  e.assigneeId ? (e.assigneeName ?? "Personne hors équipe") : "Non assignée";

type WeekItem = {
  key: string;
  at: string;
  taskId: string;
  title: string;
  head: string;
  channel?: string;
  status: string;
  productId: string;
  who: string;
  tone?: "success" | "warn" | "danger" | "accent";
};

const DELIVERY_TONE: Partial<Record<CalendarEntry["status"], WeekItem["tone"]>> = { sent: "success", handed_off: "success", failed: "danger", scheduled: "accent", sending: "accent" };
const STATE_TONE: Partial<Record<CalendarDueTask["state"], WeekItem["tone"]>> = { awaiting_approval: "warn", approved: "success", published: "success", needs_fix: "danger", rejected: "danger", failed: "danger" };

/**
 * Week board (Stitch 08): one column per day that holds something, plus today,
 * cards sorted by time. It stays an ordered list of days for assistive tech.
 */
function WeekBoard({ days, week, productNames }: { days: Day[]; week: Date; productNames: Map<string, string> }) {
  const now = new Date();
  const todayKey = dateKeyLocal(now);
  const byKey = new Map(days.map((d) => [d.key, d]));
  const shown = Array.from({ length: 7 }, (_, i) => addDays(week, i))
    .map((date) => ({ date, key: dateKeyLocal(date), day: byKey.get(dateKeyLocal(date)) }))
    .filter((d) => d.day || d.key === todayKey);

  if (shown.length === 0) {
    return (
      <p className="state state-empty" role="status">
        Rien de planifié cette semaine : aucune publication, aucune échéance.
      </p>
    );
  }
  return (
    <ol className="cal-week" aria-label="Jours">
      {shown.map(({ date, key, day }) => {
        const items: WeekItem[] = [
          ...(day?.deliveries ?? []).map((e) => ({
            key: `d-${e.id}`,
            at: e.scheduledAt,
            taskId: e.taskId,
            title: e.taskTitle,
            head: `${timeFmt.format(new Date(e.scheduledAt))} · ${CHANNEL_LABELS[e.channel] ?? e.channel}`,
            channel: e.channel,
            status: `${capitalize(DELIVERY_LABELS[e.status] ?? e.status)} · ${e.accountHandle}`,
            productId: e.productId,
            who: whoLabel(e),
            tone: DELIVERY_TONE[e.status],
          })),
          ...(day?.dueTasks ?? []).map((t) => ({
            key: `t-${t.id}`,
            at: t.dueAt,
            taskId: t.id,
            title: t.title,
            head: `${timeFmt.format(new Date(t.dueAt))} · Échéance`,
            status: isLate(t, now) ? `En retard · ${STATE_LABELS[t.state]}` : STATE_LABELS[t.state],
            productId: t.productId,
            who: whoLabel(t),
            tone: isLate(t, now) ? "danger" : STATE_TONE[t.state],
          })),
        ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
        const label = dayFmt.format(date);
        return (
          <li key={key} className="cal-day" data-today={key === todayKey || undefined} aria-current={key === todayKey ? "date" : undefined}>
            <h2 className="cal-day-head">
              <span aria-hidden="true">
                {capitalize(weekdayShort.format(date))} {String(date.getDate()).padStart(2, "0")}
              </span>
              <span className="visually-hidden">{label}</span>
              <span className="cal-day-count ds-mono" aria-hidden="true">
                {items.length}
              </span>
            </h2>
            {items.length === 0 ? (
              <p className="cal-day-empty">Rien de prévu.</p>
            ) : (
              <ul className="cal-cards" aria-label={`Programme du ${label}`}>
                {items.map((i) => {
                  const product = productNames.get(i.productId) ?? i.productId;
                  return (
                    <li key={i.key} className="cal-card" data-tone={i.tone}>
                      <span className="cal-card-head ds-mono">{i.channel ? <BrandLogo brand={i.channel} size={14} /> : null}{i.head}</span>
                      <Link to={`/tasks/${i.taskId}`} className="cal-card-title">
                        {i.title}
                      </Link>
                      <span className="cal-card-foot">
                        <Avatar name={product} size="sm" />
                        <span className="ds-mono">{i.status}</span>
                      </span>
                      <span className="cal-card-who muted">{i.who}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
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
                title={`${timeFmt.format(new Date(e.scheduledAt))} · ${e.taskTitle} (${e.channel}) · ${whoLabel(e)}`}
              >
                <BrandLogo brand={e.channel} size={14} />{timeFmt.format(new Date(e.scheduledAt))} {e.taskTitle}
              </Link>
            ))}
            {cell.dueTasks.map((t) => (
              <Link
                key={t.id}
                to={`/tasks/${t.id}`}
                className="v3-cal-pill"
                data-kind="due"
                title={`Échéance · ${t.title} (${STATE_LABELS[t.state]}) · ${whoLabel(t)}`}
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
                    · {e.productId} · <BrandLogo brand={e.channel} size={14} />{e.accountHandle} ({e.channel}) · {whoLabel(e)}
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
                  <span className="muted">
                    {" "}
                    · {t.productId} · {whoLabel(t)}
                  </span>{" "}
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
