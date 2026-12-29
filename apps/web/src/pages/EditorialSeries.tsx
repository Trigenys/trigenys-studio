import type { Me } from "@trigenys/studio-contracts";
import { useState } from "react";
import { Link } from "react-router";
import { useProducts } from "../api/queries";
import { useCreateEditorialSeason, useEditorialSeason, useEditorialSeasons, useMaterializeEditorialSeason, usePrepareEditorialReview, type EpisodeInput, type SeasonDetail, type SeasonScope } from "../api/editorial-series";
import { EditorialDateInput } from "../components/EditorialDateInput";
import { EditorialEpisodeActions } from "../components/EditorialEpisodeActions";
import { Empty, ErrorState, Loading } from "../components/States";
import { PageHeader } from "../components/ui";
import { ProductBadge } from "../components/ReportVisuals";
import { canWrite } from "../views";
import { useMyPreferences } from "../api/me-preferences";

const identity = (e: SeasonScope) => e.seriesKey + ":" + e.season;
const same = (a: SeasonScope | null, b: SeasonScope) => a?.productId === b.productId && identity(a) === identity(b);
const emptyEpisode = (): EpisodeInput => ({ key: "", title: "", brief: "", prepareAt: "", reviewBy: "", publishAt: "" });

export function EditorialSeriesPage({ me }: { me: Me }) {
  const products = useProducts();
  const [picked, setPicked] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<SeasonScope | null>(null);
  const [creating, setCreating] = useState(false);
  const visible = (products.data ?? []).filter(p => me.grants.some(g =>
    ["admin", "operator", "reviewer"].includes(g.role) && (g.productId === null || g.productId === p.id)));
  const productId = visible.some(p => p.id === picked) ? picked : visible.find(p => p.id === "insight")?.id ?? visible[0]?.id ?? "";
  const list = useEditorialSeasons(productId, offset);
  const current = selected?.productId === productId ? selected : null;
  const detail = useEditorialSeason(current);
  const writable = !!productId && canWrite(me, productId);
  return (
    <article aria-labelledby="series-title" className="stack">
      <PageHeader
        eyebrow="Production éditoriale"
        title="Séries éditoriales"
        lede="Planifiez les épisodes. Les dates cibles ne sont pas des confirmations de publication."
        actions={writable ? <button className="btn btn-primary" type="button" onClick={() => setCreating(v => !v)}>{creating ? "Fermer le formulaire" : "Nouvelle saison"}</button> : null}
      />
      {products.isPending ? <Loading label="Chargement des produits…" /> : null}
      {products.isError ? <ErrorState error={products.error} retry={() => void products.refetch()} /> : null}
      {products.data && !productId ? <Empty>Aucun produit accessible.</Empty> : null}
      {productId ? <>
        <div className="series-bar"><ProductBadge id={productId} name={visible.find(p => p.id === productId)?.name ?? productId} size={28} /><label htmlFor="series-product">Produit</label>
        <select id="series-product" value={productId} onChange={e => { setPicked(e.target.value); setOffset(0); setSelected(null); setCreating(false); }}>
          {visible.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></div>
        {creating && writable ? <CreateSeason key={productId} productId={productId} onCreated={scope => { setCreating(false); setOffset(0); setSelected(scope); }} /> : null}
        <section aria-label="Saisons" className="stack">
          <h2>Saisons</h2>
          {list.isPending ? <Loading label="Chargement des saisons…" /> : null}
          {list.isError ? <ErrorState error={list.error} retry={() => void list.refetch()} /> : null}
          {list.data?.length === 0 ? <Empty>Aucune saison sur cette page.</Empty> : null}
          {list.data?.length ? <ul className="task-list">{list.data.map(s =>
            <li key={identity(s)} className="card stack season-card">
              <strong>{s.seriesTitle} — saison {s.season}</strong>
              <span className="muted">{s.seriesKey} · version {s.version}</span>
              <div className="actions"><button type="button" className="btn" aria-pressed={same(current, s)}
                onClick={() => setSelected({ productId: s.productId, seriesKey: s.seriesKey, season: s.season })}>Voir la saison {s.season} — {s.seriesTitle}</button></div>
            </li>)}</ul> : null}
          <div className="actions" aria-label="Pagination des saisons">
            <button type="button" className="btn" disabled={offset === 0 || list.isFetching} onClick={() => { setOffset(n => Math.max(0, n - 20)); setSelected(null); }}>Précédent</button>
            <span aria-live="polite">Page {offset / 20 + 1}</span>
            <button type="button" className="btn" disabled={list.data?.length !== 20 || list.isFetching || offset >= 100000} onClick={() => { setOffset(n => n + 20); setSelected(null); }}>Suivant</button>
          </div>
        </section>
        {current && detail.isPending ? <Loading label="Chargement des épisodes…" /> : null}
        {current && detail.isError ? <ErrorState error={detail.error} retry={() => void detail.refetch()} /> : null}
        {current && detail.data ? <SeasonView key={productId + ":" + identity(current)} scope={current} season={detail.data} writable={writable} /> : null}
      </> : null}
    </article>
  );
}

function SeasonView({ scope, season, writable }: { scope: SeasonScope; season: SeasonDetail; writable: boolean }) {
  const materialize = useMaterializeEditorialSeason(scope);
  const now = Date.now();
  const active = season.episodes.filter(e => !e.cancelledAt);
  const linked = active.filter(e => e.taskId && !e.taskArchived).length;
  const format = (value: string) => {
    try { return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: season.timeZone }).format(new Date(value)); }
    catch { return value; }
  };
  const cmsLinked = active.filter(e => Boolean(e.cmsRef)).length;
  return <section className="stack" aria-label="Détail de la saison">
    <h2>{season.seriesTitle} — saison {season.season}</h2>
    <p className="muted">Fuseau : {season.timeZone} · version {season.version}</p>
    <div className="v3-kpi-grid">
      <div className="v3-kpi-card">
        <span className="v3-kpi-label">Épisodes actifs</span>
        <strong className="v3-kpi-value">{active.length}</strong>
      </div>
      <div className="v3-kpi-card">
        <span className="v3-kpi-label">Tâches liées</span>
        <strong className="v3-kpi-value">{linked}</strong>
      </div>
      <div className="v3-kpi-card">
        <span className="v3-kpi-label">Rattachés CMS</span>
        <strong className="v3-kpi-value">{cmsLinked}</strong>
      </div>
      <div className="v3-kpi-card">
        <span className="v3-kpi-label">Annulés</span>
        <strong className="v3-kpi-value">{season.episodes.length - active.length}</strong>
      </div>
      <div className="v3-kpi-card">
        <span className="v3-kpi-label">Portée mesurée</span>
        <strong className="v3-kpi-value" data-missing="true">Non renseigné</strong>
        <span className="v3-kpi-sub">Aucune mesure reliée aux séries</span>
      </div>
    </div>
    <p>{linked} / {active.length} épisodes actifs avec tâche de production · {season.episodes.length - active.length} annulés</p>
    {active.length ? <progress aria-label="Épisodes actifs avec tâche de production" max={active.length} value={linked} /> : null}
    {writable ? <div className="actions">
      <button className="btn btn-primary" type="button" disabled={materialize.isPending} onClick={() => materialize.mutate()}>Générer les tâches éligibles</button>
    </div> : null}
    {materialize.isError ? <ErrorState error={materialize.error} /> : null}
    {materialize.data ? <p role="status">{materialize.data.createdTaskIds.length} tâche(s) créée(s). {materialize.data.expiredEpisodeKeys.length} épisode(s) expiré(s). Aucune publication déclenchée.</p> : null}
    <ol className="task-list" aria-label="Calendrier des épisodes">
      {season.episodes.map(e => {
        const status = e.cancelledAt ? "Annulé" : e.taskArchived ? "Tâche archivée — à réconcilier" :
          e.cmsRef ? "Article CMS rattaché — publication non vérifiée" : e.taskId ? "Tâche liée" :
          Date.parse(e.publishAt) <= now ? "Cible dépassée — à revoir" :
          Date.parse(e.prepareAt) <= now ? "Prêt pour la production" : "À venir";
        return <li className="card stack" key={e.key}>
          <h3>{e.position}. {e.title}</h3>
          <p><strong>{status}</strong></p>
          <p>Préparation : <time dateTime={e.prepareAt}>{format(e.prepareAt)}</time></p>
          <p>Relecture : <time dateTime={e.reviewBy}>{format(e.reviewBy)}</time></p>
          <p>Cible de publication : <time dateTime={e.publishAt}>{format(e.publishAt)}</time></p>
          {e.cancellationReason ? <p>Motif : {e.cancellationReason}</p> : null}
          {e.cmsRef ? <p className="muted">Référence CMS : {e.cmsRef}</p> : null}
          {e.taskId ? <Link to={"/tasks/" + encodeURIComponent(e.taskId)}>Ouvrir la tâche de production</Link> : null}
          {writable && scope.productId === "insight" && e.cmsRef && e.taskId && !e.taskArchived ? <PrepareReview scope={scope} episodeKey={e.key} /> : null}
          {writable ? <EditorialEpisodeActions scope={scope} episode={e} version={season.version} zone={season.timeZone} busy={materialize.isPending} /> : null}
        </li>;
      })}
    </ol>
  </section>;
}

function CreateSeason({ productId, onCreated }: { productId: string; onCreated: (scope: SeasonScope) => void }) {
  const create = useCreateEditorialSeason();
  const [episodes, setEpisodes] = useState([{ id: 1, data: emptyEpisode() }]);
  const [nextId, setNextId] = useState(2);
  const [title, setTitle] = useState("");
  const [seriesKey, setSeriesKey] = useState("");
  const [season, setSeason] = useState("1");
  // The zone starts from the member's preference until they type their own.
  const preferred = useMyPreferences();
  const [typedZone, setTimeZone] = useState<string | null>(null);
  const timeZone = typedZone ?? preferred.data?.timeZone ?? "";
  const fields: { key: keyof EpisodeInput; label: string; max: number }[] = [
    { key: "key", label: "Clé stable", max: 40 }, { key: "title", label: "Titre", max: 200 },
    { key: "brief", label: "Brief", max: 19000 },
  ];
  const dateFields = [{ key: "prepareAt", label: "Début de préparation" }, { key: "reviewBy", label: "Relecture avant" }, { key: "publishAt", label: "Publication cible" }] as const;
  const datesValid = episodes.every(x => dateFields.every(f => Boolean(x.data[f.key])));
  // Date offsets are prefilled once from the zone: wait for it rather than
  // prefilling UTC. If the preference cannot be read, the field stays empty
  // and required, so the author types the zone.
  if (typedZone === null && preferred.isPending) return <Loading label="Chargement de votre fuseau horaire…" />;
  return <form className="card stack" aria-label="Créer une saison" aria-busy={create.isPending} onSubmit={e => {
    e.preventDefault();
    if (!datesValid || create.isPending) return;
    const scope = { productId, seriesKey: seriesKey.trim(), season: Number(season) };
    create.mutate({ scope, body: { seriesTitle: title.trim(), timeZone: timeZone.trim(), episodes: episodes.map(x => x.data) } },
      { onSuccess: () => onCreated(scope) });
  }}>
    <h2>Créer une saison</h2>
    <label htmlFor="series-name">Titre de la série</label><input id="series-name" value={title} onChange={e => setTitle(e.target.value)} required maxLength={200} disabled={create.isPending} />
    <label htmlFor="series-key">Clé de la série</label><input id="series-key" value={seriesKey} onChange={e => setSeriesKey(e.target.value)} required maxLength={40} pattern="[a-z0-9][a-z0-9-]*" disabled={create.isPending} />
    <label htmlFor="series-season">Numéro de saison</label><input id="series-season" type="number" min={1} max={9999} value={season} onChange={e => setSeason(e.target.value)} required disabled={create.isPending} />
    <label htmlFor="series-zone">Fuseau d’affichage (IANA)</label><input id="series-zone" value={timeZone} onChange={e => setTimeZone(e.target.value)} required maxLength={100} disabled={create.isPending} />
    <p className="muted" id="series-date-help">Choisissez les dates et vérifiez le décalage UTC pour chaque échéance (+01:00 à Douala). Le fuseau de saison sert à l’affichage. Saisissez les épisodes dans l’ordre de publication.</p>
    {episodes.map((item, index) => <fieldset key={item.id} className="stack series-episode-form" disabled={create.isPending}>
      <legend>Épisode {index + 1}</legend>
      {fields.map(f => {
        const id = "episode-" + item.id + "-" + f.key;
        const change = (value: string) => setEpisodes(old => old.map(x => x.id === item.id ? { ...x, data: { ...x.data, [f.key]: value } } : x));
        return <div key={f.key} className="stack">
          <label htmlFor={id}>{f.label}</label>
          {f.key === "brief" ? <textarea id={id} rows={3} value={item.data[f.key]} onChange={e => change(e.target.value)} required maxLength={f.max} /> :
            <input id={id} value={item.data[f.key]} onChange={e => change(e.target.value)} required maxLength={f.max}
              pattern={f.key === "key" ? "[a-z0-9][a-z0-9-]*" : undefined}
              aria-describedby={f.key.endsWith("At") || f.key === "reviewBy" ? "series-date-help" : undefined} />}
        </div>;
      })}
      {dateFields.map(f => <EditorialDateInput key={f.key} id={"episode-" + item.id + "-" + f.key} label={f.label} zone={timeZone}
        onChange={value => setEpisodes(old => old.map(x => x.id === item.id ? { ...x, data: { ...x.data, [f.key]: value } } : x))} />)}
      <div className="actions"><button type="button" className="btn" disabled={episodes.length === 1} onClick={() => setEpisodes(old => old.filter(x => x.id !== item.id))}>Retirer l’épisode {index + 1}</button></div>
    </fieldset>)}
    {create.isError ? <ErrorState error={create.error} /> : null}
    <div className="actions">
      <button type="button" className="btn" disabled={episodes.length >= 100 || create.isPending} onClick={() => { setEpisodes(old => [...old, { id: nextId, data: emptyEpisode() }]); setNextId(n => n + 1); }}>Ajouter un épisode</button>
      <button type="submit" className="btn btn-primary" disabled={create.isPending || !datesValid}>Enregistrer la saison</button>
    </div>
  </form>;
}

function PrepareReview({ scope, episodeKey }: { scope: SeasonScope; episodeKey: string }) {
  const prepare = usePrepareEditorialReview(scope);
  return <div className="stack">
    <button className="btn" type="button" disabled={prepare.isPending} onClick={() => prepare.mutate(episodeKey)}>Préparer la relecture CMS FR/EN</button>
    {prepare.isError ? <ErrorState error={prepare.error} /> : null}
    {prepare.data ? <div role="status" className="stack">
      <p>Empreinte enregistrée dans la tâche. Vérifiez les deux traductions, illustrations et sources dans Insight avant l’approbation Studio.</p>
      <a href={prepare.data.reviewUrl} target="_blank" rel="noopener noreferrer">Ouvrir la révision dans Insight (nouvel onglet)</a>
    </div> : null}
  </div>;
}
