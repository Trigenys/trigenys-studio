import { BrandLogo } from "../components/BrandLogo";
import type { ChannelCampaign, components, ContractObjective, EditorialReport, Me, MetricSnapshot, ObjectiveProgress, VerifiedMetrics } from "@trigenys/studio-contracts";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { usePreferredTimeZone } from "../api/me-preferences";
import { useCreateObjective, useEditorialReport, useProducts, useRefreshMetrics, useRollingReport, useSocialAccounts, useUpdateObjective, useUpdateProduct } from "../api/queries";
import { dateFmt } from "../components/dates";
import { AlertTriangleIcon, CalendarIcon, CheckCircleIcon, DocumentIcon, InboxIcon, MailIcon, SearchIcon } from "../components/icons";
import { BarChart, ColumnChart, DonutChart, Heatmap, NetworkLogo, ProductBadge } from "../components/ReportVisuals";
import { Empty, ErrorState, Loading } from "../components/States";
import { isAdmin } from "./BrandKits";

// Monthly editorial report (ADR 0010). Two regimes that never mix on screen:
// what Studio counted itself (tasks, articles, campaigns, objectives) and what
// a verified provider measured (SEO Monitor). When no provider is connected
// the page says so and shows no number at all: a figure that looks measured
// but is not would be worse than none.

const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const TYPE_LABELS: Record<string, string> = { article: "Articles", post: "Posts", newsletter: "Newsletters" };
const CHANNEL_LABELS: Record<string, string> = { linkedin: "LinkedIn", facebook: "Facebook", threads: "Threads", instagram: "Instagram", x: "X", newsletter: "Newsletter" };
const METRIC_LABELS: Record<ContractObjective["metric"], string> = {
  tasks_completed: "Tâches terminées",
  articles_published: "Articles publiés",
  deliveries_sent: "Publications envoyées",
};
const MEASURE_LABELS: Record<string, string> = { impressions: "Impressions", clicks: "Clics", sessions: "Sessions", ctr: "CTR" };

const ROLLING_DAYS = ["7", "30", "90"] as const;
const ROLLING_KPIS = [
  { key: "due", label: "Tâches échues", tone: "", Icon: CalendarIcon, sub: "Comptage interne" },
  { key: "done", label: "Tâches terminées", tone: " k-ok", Icon: CheckCircleIcon, sub: "Sur la période" },
  { key: "late", label: "En retard", tone: " k-bad", Icon: AlertTriangleIcon, sub: "Échéance dépassée" },
  { key: "articlesPublished", label: "Articles publiés", tone: " k-warn", Icon: DocumentIcon, sub: "Enregistrés dans Studio" },
  { key: "sent", label: "Diffusions envoyées", tone: " k-ok", Icon: MailIcon, sub: "Réseaux sociaux reliés" },
  { key: "failed", label: "Diffusions échouées", tone: " k-bad", Icon: AlertTriangleIcon, sub: "Sur la période" },
] as const;

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const monthDate = (key: string) => new Date(`${key}-01T00:00:00Z`);
const shiftMonth = (key: string, n: number) => {
  const d = monthDate(key);
  return monthKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};

const SHORT_MONTHS = ["Janv.", "Fév.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."] as const;

function MonthPicker({ month, onChange }: { month: string; onChange: (next: string) => void }) {
  const [open, setOpen] = useState(false);
  const selectedYear = Number(month.slice(0, 4));
  const [year, setYear] = useState(selectedYear);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setYear(selectedYear);
  }, [selectedYear]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const currentKey = monthKey(new Date());

  return (
    <div className="month-picker" ref={wrapRef} aria-label="Mois">
      <button type="button" className="btn btn-sm" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Mois précédent">
        ←
      </button>
      <button
        type="button"
        className="btn btn-sm month-trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <CalendarIcon size={15} />
        <span aria-live="polite" className="month-label">
          {monthFmt.format(monthDate(month))}
        </span>
      </button>
      <button type="button" className="btn btn-sm" onClick={() => onChange(shiftMonth(month, 1))} aria-label="Mois suivant">
        →
      </button>
      {open ? (
        <div className="month-popover" role="dialog" aria-label="Choisir un mois">
          <div className="month-pop-head">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setYear((y) => y - 1)} aria-label="Année précédente">
              ‹
            </button>
            <strong className="month-pop-year">{year}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setYear((y) => y + 1)} aria-label="Année suivante">
              ›
            </button>
          </div>
          <div className="month-pop-grid">
            {SHORT_MONTHS.map((label, idx) => {
              const key = `${year}-${String(idx + 1).padStart(2, "0")}`;
              return (
                <button
                  key={key}
                  type="button"
                  className="month-cell"
                  aria-pressed={key === month}
                  data-current={key === currentKey || undefined}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="month-pop-foot">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onChange(currentKey);
                setOpen(false);
              }}
            >
              Ce mois-ci
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReportingPage({ me }: { me: Me }) {
  const products = useProducts();
  const [productId, setProductId] = useState<string | null>(null);
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [params, setParams] = useSearchParams();
  const days = ROLLING_DAYS.find((d) => d === params.get("days")) ?? null;
  const report = useEditorialReport(month, productId, days === null);
  const rolling = useRollingReport(days, productId);
  const shown = days === null ? report : rolling;
  const admin = isAdmin(me);
  const selectDays = (next: string | null) =>
    setParams(
      (current) => {
        const p = new URLSearchParams(current);
        if (next) p.set("days", next);
        else p.delete("days");
        return p;
      },
      { replace: true },
    );

  return (
    <article aria-labelledby="report-title">
      <p>
        <Link to="/today" className="back">
          ← Ma journée
        </Link>
      </p>
      <div className="page-head">
        <h1 id="report-title" className="page-title">
          Rapport éditorial
        </h1>
        <div className="actions">
          <div className="seg" role="group" aria-label="Période">
            <button type="button" aria-pressed={days === null} onClick={() => selectDays(null)}>
              Par mois
            </button>
            {ROLLING_DAYS.map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => selectDays(d)}>
                {d} jours
              </button>
            ))}
          </div>
          {days === null ? <MonthPicker month={month} onChange={setMonth} /> : null}
        </div>
      </div>
      {products.data ? (
        <nav className="product-filter seg" aria-label="Produit">
          <button type="button" aria-pressed={productId === null} onClick={() => setProductId(null)}>
            Tous
          </button>
          {products.data.map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id === productId} onClick={() => setProductId(p.id)}>
              <ProductBadge id={p.id} name={p.name} size={18} />{p.name}
            </button>
          ))}
        </nav>
      ) : null}
      {shown.isPending ? <Loading label="Calcul du rapport…" /> : null}
      {shown.isError ? <ErrorState error={shown.error} retry={() => void shown.refetch()} /> : null}
      {days === null && report.data ? <Report report={report.data} admin={admin} productId={productId} /> : null}
      {days !== null && rolling.data ? <RollingView report={rolling.data} onMonthly={() => selectDays(null)} /> : null}
    </article>
  );
}

function tasksByProduct(tasks: EditorialReport["operational"]["tasks"]) {
  const out = new Map<string, Record<string, number>>();
  for (const t of tasks) {
    const a = out.get(t.productId) ?? { due: 0, done: 0, late: 0 };
    a.due += t.due; a.done += t.done; a.late += t.late;
    out.set(t.productId, a);
  }
  return out;
}

/** Last 7, 30 or 90 days: Studio's own counts only. Objectives, audience measures and weekly follow-up stay monthly. */
function RollingView({ report, onMonthly }: { report: components["schemas"]["RollingReport"]; onMonthly: () => void }) {
  const names = new Map(report.products.map((p) => [p.id, p.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const { tasks, campaigns, publishedArticles } = report.operational;
  const empty = tasks.length === 0 && campaigns.length === 0 && publishedArticles.length === 0;
  return (
    <div className="stack report-body">
      <p className="muted">
        {report.window.days} derniers jours, du {dateFmt.format(new Date(report.window.from))} au {dateFmt.format(new Date(report.window.to))}. Les objectifs contractuels restent mensuels.{" "}
        <button type="button" className="btn btn-sm" onClick={onMonthly}>
          Voir le rapport mensuel
        </button>
      </p>
      <div className="v3-kpi-grid v3-kpi-six">
        {ROLLING_KPIS.map(({ key, label, tone, Icon, sub }) => (
          <div className={`v3-kpi-card${tone}`} key={key} data-testid={`rolling-${key}`}>
            <span className="kpi-ico"><Icon size={16} /></span>
            <span className="v3-kpi-label">{label}</span>
            <strong className="v3-kpi-value">{report.totals[key]}</strong>
            <span className="v3-kpi-sub">{sub}</span>
          </div>
        ))}
      </div>
      {empty ? <Empty>Aucune activité enregistrée sur cette période.</Empty> : <ProductSummary operational={report.operational} nameOf={nameOf} taskAgg={tasksByProduct(tasks)} />}
    </div>
  );
}

/** One row per product: tasks, articles and sent posts Studio counted itself. */
function ProductSummary({ operational, nameOf, taskAgg }: { operational: EditorialReport["operational"]; nameOf: (id: string) => string; taskAgg: ReadonlyMap<string, Record<string, number>> }) {
  const { campaigns, publishedArticles } = operational;
  const ids = [...new Set([...taskAgg.keys(), ...campaigns.map((c) => c.productId), ...publishedArticles.map((a) => a.productId)])].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "fr"));
  if (ids.length === 0) return null;
  return (
    <section className="card" aria-labelledby="synthesis-title">
      <h2 id="synthesis-title">Synthèse opérationnelle par produit</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau de synthèse par produit">
        <table className="table" aria-label="Synthèse opérationnelle par produit">
          <thead>
            <tr>
              <th scope="col">Produit</th>
              <th scope="col">Échues</th>
              <th scope="col">Terminées</th>
              <th scope="col">En retard</th>
              <th scope="col">Articles publiés</th>
              <th scope="col">Diffusions envoyées</th>
            </tr>
          </thead>
          <tbody>
            {ids.map((id) => {
              const tasks = taskAgg.get(id);
              return (
                <tr key={id}>
                  <th scope="row">
                    <ProductBadge id={id} name={nameOf(id)} size={18} /> {nameOf(id)}
                  </th>
                  <td>{tasks?.due ?? 0}</td>
                  <td>{tasks?.done ?? 0}</td>
                  <td>{tasks?.late ?? 0}</td>
                  <td>{publishedArticles.filter((a) => a.productId === id).length}</td>
                  <td>{campaigns.filter((c) => c.productId === id).reduce((n, c) => n + c.sent, 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">Sources : tâches, articles et diffusions enregistrés dans Studio. Aucune mesure d'audience n'entre dans ce tableau.</p>
    </section>
  );
}

function Report({ report, admin, productId }: { report: EditorialReport; admin: boolean; productId: string | null }) {
  // Weeks are cut by the server in the organisation zone, so their labels use
  // that zone rather than the member's own preference.
  const { orgZone: zone, failed: zoneFailed } = usePreferredTimeZone();
  const names = new Map(report.products.map((p) => [p.id, p.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const totalDue = report.operational.tasks.reduce((s, r) => s + r.due, 0);
  const totalDone = report.operational.tasks.reduce((s, r) => s + r.done, 0);
  const totalLate = report.operational.tasks.reduce((s, r) => s + r.late, 0);
  const totalSent = report.operational.campaigns.reduce((s, c) => s + c.sent, 0);

  const taskAgg = tasksByProduct(report.operational.tasks);
  const taskRows = [...taskAgg].map(([id, values]) => ({ label: nameOf(id), icon: <ProductBadge id={id} name={nameOf(id)} size={18} />, values }));
  const netAgg = new Map<string, Record<string, number>>();
  for (const c of report.operational.campaigns) {
    const a = netAgg.get(c.channel) ?? { scheduled: 0, sent: 0, failed: 0 };
    a.scheduled += c.scheduled; a.sent += c.sent; a.failed += c.failed;
    netAgg.set(c.channel, a);
  }
  const netRows = [...netAgg].map(([ch, values]) => ({ label: CHANNEL_LABELS[ch] ?? ch, icon: <NetworkLogo channel={ch} size={18} />, values }));

  const typeRows = [...new Set(report.operational.tasks.map((t) => t.productId))].map((id) => ({
    label: nameOf(id),
    icon: <ProductBadge id={id} name={nameOf(id)} size={18} />,
    values: Object.fromEntries(report.operational.tasks.filter((t) => t.productId === id).map((t) => [t.type, t.due + t.done + t.late])),
  }));
  const typeCols = [...new Set(report.operational.tasks.map((t) => t.type))].map((k) => ({ key: k, label: TYPE_LABELS[k] ?? k }));
  const heatNets = [...new Set(report.operational.campaigns.map((c) => c.channel))];
  const heatRows = [...new Set(report.operational.campaigns.map((c) => c.productId))].map((id) => ({
    label: nameOf(id),
    icon: <ProductBadge id={id} name={nameOf(id)} size={18} />,
    values: Object.fromEntries(heatNets.map((ch) => [ch, report.operational.campaigns.filter((c) => c.productId === id && c.channel === ch).reduce((n, c) => n + c.scheduled + c.handedOff + c.sent + c.failed + c.cancelled, 0)])),
  }));
  const heatCols = heatNets.map((ch) => ({ key: ch, label: CHANNEL_LABELS[ch] ?? ch, icon: <NetworkLogo channel={ch} size={16} /> }));

  return (
    <div className="stack report-body">
      <div className="v3-kpi-grid">
        <div className="v3-kpi-card">
          <span className="kpi-ico"><CalendarIcon size={16} /></span>
          <span className="v3-kpi-label">Tâches échues</span>
          <strong className="v3-kpi-value">{totalDue}</strong>
          <span className="v3-kpi-sub">Comptage interne</span>
        </div>
        <div className="v3-kpi-card k-ok">
          <span className="kpi-ico"><CheckCircleIcon size={16} /></span>
          <span className="v3-kpi-label">Tâches terminées</span>
          <strong className="v3-kpi-value">{totalDone}</strong>
          <span className="v3-kpi-sub">Mois sélectionné</span>
        </div>
        <div className="v3-kpi-card k-bad">
          <span className="kpi-ico"><AlertTriangleIcon size={16} /></span>
          <span className="v3-kpi-label">En retard</span>
          <strong className="v3-kpi-value">{totalLate}</strong>
          <span className="v3-kpi-sub">Échéance dépassée</span>
        </div>
        <div className="v3-kpi-card k-warn">
          <span className="kpi-ico"><DocumentIcon size={16} /></span>
          <span className="v3-kpi-label">Articles publiés</span>
          <strong className="v3-kpi-value">{report.operational.publishedArticles.length}</strong>
          <span className="v3-kpi-sub">Enregistrés dans Studio</span>
        </div>
        <div className="v3-kpi-card k-ok">
          <span className="kpi-ico"><MailIcon size={16} /></span>
          <span className="v3-kpi-label">Diffusions envoyées</span>
          <strong className="v3-kpi-value">{totalSent}</strong>
          <span className="v3-kpi-sub">Réseaux sociaux reliés</span>
        </div>
      </div>
      <div className="chart-grid">
        <section className="card">
          <DonutChart
            title="Répartition des tâches"
            unit="part du total"
            slices={[
              { label: "Échues", value: totalDue, color: "var(--accent)" },
              { label: "Terminées", value: totalDone, color: "var(--success)" },
              { label: "En retard", value: totalLate, color: "var(--danger)" },
            ]}
          />
        </section>
        <section className="card">
          <ColumnChart
            title="Diffusions par réseau"
            unit="nombre de publications"
            series={[
              { key: "scheduled", label: "Planifiées", color: "var(--accent)" },
              { key: "sent", label: "Envoyées", color: "var(--success)" },
              { key: "failed", label: "Échouées", color: "var(--danger)" },
            ]}
            rows={netRows}
          />
        </section>
        <section className="card">
          <Heatmap title="Tâches : produits × types" unit="tâches" corner="Produit" cols={typeCols} rows={typeRows} />
        </section>
        <section className="card">
          <Heatmap title="Campagnes : produits × réseaux" unit="publications" corner="Produit" cols={heatCols} rows={heatRows} />
        </section>
        <section className="card chart-wide">
          <BarChart
            title="Tâches par produit"
            unit="nombre de tâches"
            series={[
              { key: "due", label: "Échues", color: "var(--accent)" },
              { key: "done", label: "Terminées", color: "var(--success)" },
              { key: "late", label: "En retard", color: "var(--danger)" },
            ]}
            rows={taskRows}
          />
        </section>
      </div>
      <ProductSummary operational={report.operational} nameOf={nameOf} taskAgg={taskAgg} />
      <section className="card" aria-labelledby="ops-title">
        <h2 id="ops-title">
          Comptages opérationnels <span className="chip">calculé depuis Studio</span>
        </h2>
        <p className="muted">
          Du {dateFmt.format(new Date(report.from))} au {dateFmt.format(new Date(report.to))} (UTC), généré le {dateFmt.format(new Date(report.generatedAt))}.
        </p>
        {report.operational.tasks.length === 0 ? (
          <Empty>Aucune tâche échue ni terminée ce mois-ci.</Empty>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau des tâches par produit et type">
          <table className="table" aria-label="Tâches par produit et type">
            <thead>
              <tr>
                <th scope="col">Produit</th>
                <th scope="col">Type</th>
                <th scope="col">Échues</th>
                <th scope="col">Terminées</th>
                <th scope="col">En retard</th>
              </tr>
            </thead>
            <tbody>
              {report.operational.tasks.map((t) => (
                <tr key={`${t.productId}-${t.type}`}>
                  <td><ProductBadge id={t.productId} name={nameOf(t.productId)} size={20} />{nameOf(t.productId)}</td>
                  <td>{TYPE_LABELS[t.type] ?? t.type}</td>
                  <td className={t.due ? "" : "num-zero"}>{t.due}</td>
                  <td className={t.done ? "" : "num-zero"}>{t.done}</td>
                  <td className={t.late ? "num-late" : "num-zero"}>{t.late}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="card stack" aria-labelledby="weekly-title">
        <div className="sec-head sec-head-flush">
          <h2 id="weekly-title">Suivi hebdomadaire des diffusions</h2>
          {report.weeklyEvidence ? (() => {
            const sum = report.weeklyEvidence.reduce((acc, w) => acc + w.sent.reduce((n, c) => n + c.count, 0), 0);
            return <span className="chip">{sum} {sum > 1 ? "envois" : "envoi"}</span>;
          })() : null}
        </div>
        <p className="muted sec-sub">Semaines du lundi au dimanche{zone ? `, heure de l’organisation (${zone})` : ""}. Les semaines à cheval sur deux mois sont affichées en entier.</p>
        {!report.weeklyEvidence ? <Empty>Relevé hebdomadaire indisponible sur cette version de l'API.</Empty> : !zone && !zoneFailed ? <Loading label="Chargement de votre fuseau horaire…" /> : (
          <>{zoneFailed ? <p className="muted sec-sub" role="note">Fuseau de l’organisation indisponible : dates affichées en UTC.</p> : null}
          <div className="week-grid">
            {report.weeklyEvidence.map((week) => {
              const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: zone ?? "UTC" });
              const total = week.sent.reduce((n, c) => n + c.count, 0);
              return <section className="week-tile" key={week.from} data-zero={total === 0 || undefined}>
                <h3>Du {fmt.format(new Date(week.from))} au {fmt.format(new Date(Date.parse(week.to) - 1))}</h3>
                <p className="week-total"><strong>{total}</strong> <span className="muted">{total > 1 ? "envois" : "envoi"}</span></p>
                {week.sent.length === 0 ? <p className="muted week-none">Aucun envoi</p> : <ul className="week-ch">{week.sent.map(({ channel, count }) => <li key={channel}><NetworkLogo channel={channel} size={18} />{CHANNEL_LABELS[channel] ?? channel}<strong>{count}</strong></li>)}</ul>}
              </section>;
            })}
          </div></>
        )}
        <p className="muted sec-sub sec-footnote" role="note">Seuls les envois enregistrés dans Studio avec un identifiant fournisseur sont comptés. Les diffusions externes, les événements et les responsabilités restent à rapprocher avant tout bilan contractuel.</p>
      </section>

      <div className="report-grid">
      <section className="card stack" aria-labelledby="objectives-title">
        <div className="sec-head sec-head-flush">
          <h2 id="objectives-title">Objectifs mensuels par produit</h2>
          {report.objectives.length > 0 ? <span className="chip">{report.objectives.length} actif{report.objectives.length > 1 ? "s" : ""}</span> : null}
        </div>
        <p className="muted sec-sub">Objectifs mensuels enregistrés par produit. Ils ne couvrent ni une obligation hebdomadaire commune à plusieurs produits ni les publications faites hors Studio.</p>
        <Objectives rows={report.objectives} nameOf={nameOf} admin={admin} />
        {admin && productId ? <div className="obj-new"><h3>Nouvel objectif</h3><NewObjective productId={productId} /></div> : null}
        {admin && !productId ? <p className="muted obj-hint">Choisissez un produit pour ajouter un objectif.</p> : null}
      </section>

      <section className="card stack" aria-labelledby="articles-title">
        <div className="sec-head sec-head-flush">
          <h2 id="articles-title">Articles publiés</h2>
          <span className="chip">{report.operational.publishedArticles.length} publié{report.operational.publishedArticles.length > 1 ? "s" : ""}</span>
        </div>
        <p className="muted sec-sub">Contenus éditoriaux passés à l'état publié sur le mois sélectionné.</p>
        {report.operational.publishedArticles.length === 0 ? (
          <div className="obj-empty"><span className="kpi-ico"><DocumentIcon size={16} /></span><p>Aucun article publié ce mois-ci.</p></div>
        ) : (
          <ul className="art-list" aria-label="Articles publiés">
            {report.operational.publishedArticles.map((a) => (
              <li key={a.taskId}>
                <ProductBadge id={a.productId} name={nameOf(a.productId)} size={28} />
                <div>
                <Link to={`/tasks/${a.taskId}`}>{a.title}</Link>
                <span className="muted art-sub">
                  {" "}
                  {nameOf(a.productId)} · publié le {dateFmt.format(new Date(a.publishedAt))}
                </span></div>
                {a.url ? (
                  <>
                    {" "}
                    <a href={a.url} target="_blank" rel="noreferrer noopener">
                      Voir
                    </a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card report-wide" aria-labelledby="campaigns-title">
        <h2 id="campaigns-title">Campagnes par produit et réseau</h2>
        <Campaigns rows={report.operational.campaigns} nameOf={nameOf} />
      </section>

      {report.products.some(p => p.id === "insight") ? <SocialInventory inventory={report.socialInventory} admin={admin} /> : null}

      <section className="card stack" aria-labelledby="seo-summary-title">
        <div className="sec-head sec-head-flush">
          <h2 id="seo-summary-title"><BrandLogo brand="google" size={22} />Visibilité Google — SEO Monitor</h2>
          {report.seoSummary ? (
            <span className="chip">Relevé du {dateFmt.format(new Date(report.seoSummary.checkedAt))}</span>
          ) : (
            <span className="chip">Source inactive</span>
          )}
        </div>
        <p className="muted sec-sub">Dernier relevé disponible, indépendant du mois sélectionné. Ces mesures concernent la recherche Web Google, pas les réseaux sociaux.</p>
        {!report.seoSummary ? (
          <div className="obj-empty">
            <span className="kpi-ico"><SearchIcon size={16} /></span>
            <p>Source SEO non connectée ou relevé indisponible.</p>
          </div>
        ) : <>
          <p className="actions"><span className="chip">Fenêtre : {dateFmt.format(new Date(report.seoSummary.window.currentStart))} — {dateFmt.format(new Date(report.seoSummary.window.currentEnd))}</span></p>
          {Date.now() - Date.parse(report.seoSummary.checkedAt) > 3 * 86400000 ? <p className="muted">Relevé ancien : vérifier la fraîcheur de la collecte.</p> : null}
          {report.seoSummary.products.map(p => <div className="kit-card" key={p.productId}>
            <h3 className="prod-h"><ProductBadge id={p.productId} name={nameOf(p.productId)} size={22} />{nameOf(p.productId)}</h3>
            {p.status === "available" && p.current && p.previous ? <>
              <dl className="stat-row">
                <div><dt>Impressions</dt><dd>{p.current.impressions}</dd></div>
                <div><dt>Clics</dt><dd>{p.current.clicks}</dd></div>
                <div><dt>CTR</dt><dd>{(p.current.ctr * 100).toFixed(2)} %</dd></div>
              </dl>
              <p className="muted">Fenêtre précédente ({dateFmt.format(new Date(report.seoSummary!.window.previousStart))} — {dateFmt.format(new Date(report.seoSummary!.window.previousEnd))}) : {p.previous.impressions} impressions, {p.previous.clicks} clics.</p>
            </> : <p className="muted">Données indisponibles pour ce produit.</p>}
          </div>)}
        </>}
      </section>
      </div>

      <section className="card" aria-labelledby="verified-title">
        <div className="sec-head">
          <div className="sec-title-group">
            <h2 id="verified-title">Mesures vérifiées</h2>
            <p className="muted sec-sub">Relevés externes certifiés par produit (Analytics et SEO Monitor).</p>
          </div>
          {admin ? <RefreshButton /> : null}
        </div>
        <div className="verified-grid">
          {report.verified.map((v) => (
            <Verified key={v.productId} section={v} product={report.products.find((p) => p.id === v.productId)!} admin={admin} />
          ))}
        </div>
      </section>
    </div>
  );
}

function SocialInventory({ inventory, admin }: { inventory: EditorialReport["socialInventory"]; admin: boolean }) {
  // Only a Studio mapping is established here, not current Buffer connectivity,
  // ownership of a shared account, or permission to send a publication.
  const mappings = useSocialAccounts("insight");
  const states: Record<string, string> = { scheduled: "Programmés", draft: "Brouillons", failed: "Échecs", sent: "Envoyés", uncertain: "À réconcilier", blocked: "Bloqués" };
  return <section className="card stack" aria-labelledby="social-inventory-title">
    <div className="sec-head sec-head-flush">
      <h2 id="social-inventory-title">Inventaire des diffusions Insight</h2>
      {admin ? <Link className="btn btn-sm" to="/social-accounts">Gérer les comptes sociaux</Link> : null}
    </div>
    <p className="muted sec-sub">Historique conservé dans Insight, tous mois confondus. Ni preuve de publication effective, ni bilan contractuel, ni confirmation de connexion actuelle à Buffer.</p>
    {!inventory ? (
      <div className="obj-empty">
        <span className="kpi-ico"><InboxIcon size={16} /></span>
        <p>Inventaire social indisponible.</p>
      </div>
    ) : <>
      <p>{inventory.total} enregistrements annoncés par Insight · consulté le {dateFmt.format(new Date(inventory.observedAt))}</p>
      {!inventory.complete ? <p className="muted">Inventaire partiel : ne pas utiliser ces compteurs comme bilan contractuel.</p> : null}
      {inventory.reconciliation ? <section className="kit-card stack" aria-label="Rapprochement des exports">
        <h3>Rapprochement des exports</h3>
        <dl className="stat-row stat-wrap">
          <div><dt>Articles sources concordants</dt><dd>{inventory.reconciliation.sourceMatched} / {inventory.total}</dd></div>
          <div><dt>Comptes associés</dt><dd>{inventory.reconciliation.mappingMatched} / {inventory.total}</dd></div>
          <div><dt>Exports liés à une tâche</dt><dd>{inventory.reconciliation.linkedExports}</dd></div>
          <div><dt>Statut distant envoyé observé</dt><dd>{inventory.reconciliation.observedSent}</dd></div>
          <div><dt>Identifiant distant existant (hors envoyés)</dt><dd>{inventory.reconciliation.existingRemote}</dd></div>
          <div><dt>État distant non confirmé</dt><dd>{inventory.reconciliation.unconfirmedRemote}</dd></div>
        </dl>
        {inventory.reconciliation.failedObservedSent > 0 ? <p role="status">Attention : {inventory.reconciliation.failedObservedSent} échec(s) local(aux) avec statut distant envoyé. Ne pas relancer.</p> : null}
        {inventory.reconciliation.identityConflicts > 0 ? <p role="status">Conflits d'identité : {inventory.reconciliation.identityConflicts}. À vérifier.</p> : null}
        <p className="note-callout">Relevé borné non transactionnel, en lecture seule. Aucun droit de relance ou de publication ; absence de preuve ne signifie pas absence de diffusion.</p>
      </section> : <p className="muted">Rapprochement détaillé indisponible.</p>}
      {mappings.isError ? <p role="status">Rapprochement Studio indisponible.</p> : null}
      {inventory.accounts.map(a => {
        const match = a.accountRef ? mappings.data?.find(m => m.provider === "buffer" && m.externalRef === a.accountRef && m.channel === a.channel) : undefined;
        const label = !a.accountRef ? "Référence absente" : mappings.isPending ? "Rapprochement en cours" : mappings.isError ? "Rapprochement indisponible" : match ? (match.active ? "Relié dans Studio" : "Inactif dans Studio") : "Non relié dans Studio";
        return <div className="kit-card" key={a.accountRef ?? "unmapped"}>
          <h3 className="prod-h"><NetworkLogo channel={a.channel} size={20} />{a.name} — {CHANNEL_LABELS[a.channel] ?? a.channel}</h3>
          <p><span className="chip">{label}</span></p>
          {admin && a.accountRef ? <p className="muted"><BrandLogo brand="buffer" size={14} />Référence Buffer historique : {a.accountRef}</p> : null}
          <p>{Object.entries(a.states).map(([state,count]) => <span className="chip" key={state}>{states[state] ?? state} : {count}</span>)}</p>
        </div>;
      })}
      {mappings.data?.length === 0 ? <p className="muted">Aucun compte Insight configuré dans Studio. Les exports existants restent gérés par Insight.</p> : null}
    </>}
  </section>;
}

function Objectives({ rows, nameOf, admin }: { rows: ObjectiveProgress[]; nameOf: (id: string) => string; admin: boolean }) {
  const update = useUpdateObjective();
  if (rows.length === 0) return <div className="obj-empty"><span className="kpi-ico"><CheckCircleIcon size={16} /></span><p>Aucun objectif actif pour ce périmètre.</p></div>;
  return (
    <ul className="obj-list" aria-label="Objectifs">
      {rows.map(({ objective: o, actual, ratio }) => {
        const pct = Math.round(ratio * 100);
        const state = pct >= 100 ? "done" : pct >= 50 ? "mid" : "low";
        return (
        <li key={o.id} className="obj-card">
          <div className="obj-head">
            <ProductBadge id={o.productId} name={nameOf(o.productId)} size={28} />
            <div>
              <strong>{METRIC_LABELS[o.metric]}</strong>
              <div className="muted obj-sub">
                {nameOf(o.productId)}
                {o.taskType ? <span className="chip">{TYPE_LABELS[o.taskType] ?? o.taskType}</span> : null}
                {o.channel ? <span className="chip"><BrandLogo brand={o.channel} size={14} />{CHANNEL_LABELS[o.channel] ?? o.channel}</span> : null}
              </div>
            </div>
          </div>
          <div className="obj-figure">
            <span className="obj-num" data-testid="objective-progress">
              {actual} / {o.target}
            </span>
            <span className="muted">{pct} %</span>
          </div>
          <div className={`obj-bar ${state}`} role="meter" aria-valuemin={0} aria-valuemax={o.target} aria-valuenow={Math.min(actual, o.target)} aria-label={`${METRIC_LABELS[o.metric]} : ${actual} sur ${o.target}`}>
            <span style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          {admin ? (
            <button type="button" className="btn btn-danger obj-off" disabled={update.isPending} onClick={() => update.mutate({ id: o.id, version: o.version, active: false })}>
              Désactiver
            </button>
          ) : null}
        </li>
        );
      })}
      {update.isError ? <ErrorState error={update.error} /> : null}
    </ul>
  );
}

function NewObjective({ productId }: { productId: string }) {
  const create = useCreateObjective(productId);
  const [metric, setMetric] = useState<ContractObjective["metric"]>("tasks_completed");
  const [target, setTarget] = useState("4");
  const [taskType, setTaskType] = useState("");
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState("");
  const id = useId();
  return (
    <form
      className="set-form obj-form"
      aria-label="Nouvel objectif"
      onSubmit={(e) => {
        e.preventDefault();
        setStatus("");
        create.mutate(
          {
            metric,
            target: Number(target),
            ...(metric === "tasks_completed" && taskType ? { taskType } : {}),
            ...(metric === "deliveries_sent" && channel ? { channel: channel as "linkedin" | "facebook" | "threads" | "instagram" | "x" } : {}),
          },
          {
            onSuccess: () => {
              setTarget("4");
              setStatus("Objectif ajouté.");
            },
          },
        );
      }}
    >
      <div className="set-field">
        <label htmlFor={`${id}-metric`}>Mesure</label>
        <select id={`${id}-metric`} value={metric} onChange={(e) => setMetric(e.target.value as ContractObjective["metric"])}>
          {Object.entries(METRIC_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {metric === "tasks_completed" ? (
        <div className="set-field">
          <label htmlFor={`${id}-type`}>Type (optionnel)</label>
          <select id={`${id}-type`} value={taskType} onChange={(e) => setTaskType(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {metric === "deliveries_sent" ? (
        <div className="set-field">
          <label htmlFor={`${id}-channel`}>
              {channel ? <BrandLogo brand={channel} size={16} /> : null}Réseau (optionnel)
            </label>
          <select id={`${id}-channel`} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Tous</option>
            <option value="linkedin">LinkedIn</option>
            <option value="facebook">Facebook</option>
            <option value="threads">Threads</option>
            <option value="instagram">Instagram</option>
            <option value="x">X</option>
          </select>
        </div>
      ) : null}
      <div className="set-field">
        <label htmlFor={`${id}-target`}>Cible mensuelle</label>
        <input
          id={`${id}-target`}
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          required
          value={target}
          aria-describedby={`${id}-target-hint`}
          onChange={(e) => setTarget(e.target.value)}
        />
        <p className="set-hint" id={`${id}-target-hint`}>
          Nombre à atteindre chaque mois, entre 1 et 100 000.
        </p>
      </div>
      <div className="set-actions">
        <button type="submit" className="btn btn-primary" disabled={create.isPending}>
          Ajouter l'objectif
        </button>
        <p className="set-status" role="status">
          {status}
        </p>
      </div>
      {create.isError ? <ErrorState error={create.error} /> : null}
    </form>
  );
}

function Campaigns({ rows, nameOf }: { rows: ChannelCampaign[]; nameOf: (id: string) => string }) {
  if (rows.length === 0) return <Empty>Aucune publication planifiée ni envoyée ce mois-ci.</Empty>;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau des campagnes">
    <table className="table" aria-label="Campagnes">
      <thead>
        <tr>
          <th scope="col">Produit</th>
          <th scope="col">Réseau</th>
          <th scope="col">Planifiées</th>
          <th scope="col">Transmises</th>
          <th scope="col">Envoyées</th>
          <th scope="col">Échouées</th>
          <th scope="col">Annulées</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={`${c.productId}-${c.channel}`}>
            <td><ProductBadge id={c.productId} name={nameOf(c.productId)} size={18} />{nameOf(c.productId)}</td>
            <td><NetworkLogo channel={c.channel} size={18} />{CHANNEL_LABELS[c.channel] ?? c.channel}</td>
            <td className={c.scheduled ? "" : "num-zero"}>{c.scheduled}</td>
            <td className={c.handedOff ? "" : "num-zero"}>{c.handedOff}</td>
            <td className={c.sent ? "num-ok" : "num-zero"}>{c.sent}</td>
            <td className={c.failed ? "num-late" : "num-zero"}>{c.failed}</td>
            <td className={c.cancelled ? "" : "num-zero"}>{c.cancelled}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

function Verified({ section, product, admin }: { section: VerifiedMetrics; product: EditorialReport["products"][number]; admin: boolean }) {
  return (
    <div className="kit-card" data-testid={`verified-${section.productId}`}>
      <h3 className="prod-h verified-head">
        <span className="verified-prod">
          <ProductBadge id={product.id} name={product.name} size={22} />
          {product.name}
        </span>
        {section.status === "connected" ? (
          <span className="chip verified-status ok">source {section.provider}</span>
        ) : (
          <span className="chip verified-status">non connecté</span>
        )}
      </h3>
      {section.status === "not_connected" ? (
        <div className="verified-empty">
          <p className="verified-empty-title">Aucune source vérifiée n'est connectée.</p>
          <details className="verified-tech">
            <summary>Configuration requise</summary>
            <p>{section.reason}</p>
          </details>
        </div>
      ) : section.snapshots.length === 0 ? (
        <Empty>Aucune mesure pour ce mois : rien n'a encore été relevé sur les contenus publiés.</Empty>
      ) : (
        <>
          <p>
            {Object.entries(section.totals).map(([k, v]) => (
              <span key={k} className="chip">
                {MEASURE_LABELS[k] ?? k} : {v}
              </span>
            ))}
          </p>
          <ul className="list" aria-label={`Mesures ${product.name}`}>
            {section.snapshots.map((s) => (
              <Snapshot key={`${s.targetKind}-${s.targetRef}`} snapshot={s} />
            ))}
          </ul>
        </>
      )}
      <SeoMonitorLink product={product} admin={admin} />
    </div>
  );
}

function Snapshot({ snapshot: s }: { snapshot: MetricSnapshot }) {
  return (
    <li>
      <a href={s.targetRef} target="_blank" rel="noreferrer noopener">
        {s.targetRef}
      </a>
      <span className="muted">
        {" "}
        · source {s.provider}, mesuré le {dateFmt.format(new Date(s.measuredAt))}
      </span>
      <div>
        {Object.entries(s.metrics).map(([k, v]) => (
          <span key={k} className="chip">
            {MEASURE_LABELS[k] ?? k} : {v}
          </span>
        ))}
      </div>
    </li>
  );
}

function SeoMonitorLink({ product, admin }: { product: EditorialReport["products"][number]; admin: boolean }) {
  const update = useUpdateProduct();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(product.seoMonitorUrl ?? "");
  if (editing) {
    return (
      <form
        className="form-row"
        aria-label={`SEO Monitor ${product.name}`}
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ id: product.id, seoMonitorUrl: url.trim() || null }, { onSuccess: () => setEditing(false) });
        }}
      >
        <label>
          Adresse SEO Monitor (https)
          <input type="url" pattern="https://.*" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://seo.trigenys.com/products/insight" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={update.isPending}>
          Enregistrer
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
          Annuler
        </button>
        {update.isError ? <ErrorState error={update.error} /> : null}
      </form>
    );
  }
  return (
    <p className="actions verified-foot">
      {product.seoMonitorUrl ? (
        <a className="btn" href={product.seoMonitorUrl} target="_blank" rel="noreferrer noopener">
          Ouvrir SEO Monitor
        </a>
      ) : (
        <span className="muted">Pas d'adresse SEO Monitor pour ce produit.</span>
      )}
      {admin ? (
        <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
          {product.seoMonitorUrl ? "Modifier l'adresse" : "Définir l'adresse"}
        </button>
      ) : null}
    </p>
  );
}

function RefreshButton() {
  const refresh = useRefreshMetrics();
  return (
    <div className="actions">
      <button type="button" className="btn" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
        Rafraîchir les mesures
      </button>
      {refresh.data ? (
        <span role="status" className="muted">
          {refresh.data.considered} cible(s) examinée(s), {refresh.data.written} relevé(s) écrit(s), {refresh.data.unchanged} inchangé(s)
          {refresh.data.errors.length ? `, ${refresh.data.errors.length} erreur(s)` : ""}.
        </span>
      ) : null}
      {refresh.isError ? <ErrorState error={refresh.error} /> : null}
    </div>
  );
}
