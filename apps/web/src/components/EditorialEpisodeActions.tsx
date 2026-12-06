import { useId, useState } from "react";
import { useEditorialEpisodeDecision, type EpisodeDecision, type SeasonDetail, type SeasonScope } from "../api/editorial-series";
import { EditorialDateInput } from "./EditorialDateInput";
import { ErrorState } from "./States";

type Episode = SeasonDetail["episodes"][number];
type Action = EpisodeDecision["kind"];

export function EditorialEpisodeActions({ scope, episode, version, zone, busy }: {
  scope: SeasonScope; episode: Episode; version: number; zone: string; busy: boolean;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [openedVersion, setOpenedVersion] = useState(version);
  const mutation = useEditorialEpisodeDecision(scope);
  const available: Action[] = episode.cancelledAt || episode.taskArchived ? [] :
    !episode.taskId && !episode.cmsRef ? ["reschedule", "cancel"] :
    scope.productId === "insight" && episode.taskId && !episode.cmsRef ? ["link"] : [];
  const labels: Record<Action, string> = { reschedule: "Replanifier", cancel: "Annuler l’épisode", link: "Rattacher un article CMS" };
  const stale = openedVersion !== version;
  if (!available.length) return null;
  const open = (next: Action) => {
    mutation.reset();
    setOpenedVersion(version);
    setAction(next);
  };
  return <div className="stack">
    <div className="actions">
      {available.map(a => <button key={a} type="button" className="btn" disabled={busy || mutation.isPending}
        aria-expanded={action === a} onClick={() => action === a ? setAction(null) : open(a)}>{labels[a]}</button>)}
    </div>
    {action && available.includes(action) ? <DecisionForm key={action + ":" + openedVersion} action={action}
      episode={episode} version={openedVersion} zone={zone} disabled={busy || mutation.isPending || stale}
      submit={command => mutation.mutate(command, { onSuccess: () => setAction(null) })} /> : null}
    {action && stale ? <div className="state state-error" role="alert">
      <p>La saison a changé. Vérifiez les nouvelles échéances avant de recommencer.</p>
      <button type="button" className="btn" disabled={mutation.isPending} onClick={() => open(action)}>Reprendre avec la version actuelle</button>
    </div> : null}
    {mutation.isError ? <ErrorState error={mutation.error} /> : null}
    {mutation.isSuccess ? <p role="status">Décision enregistrée. Aucune publication déclenchée.</p> : null}
  </div>;
}

function DecisionForm({ action, episode, version, zone, disabled, submit }: {
  action: Action; episode: Episode; version: number; zone: string; disabled: boolean; submit: (command: EpisodeDecision) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [article, setArticle] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [dates, setDates] = useState({ prepareAt: episode.prepareAt, reviewBy: episode.reviewBy, publishAt: episode.publishAt });
  const valid = reason.trim().length > 0 && (action !== "reschedule" || Object.values(dates).every(Boolean)) &&
    (action !== "link" || /^[1-9][0-9]{0,15}$/.test(article) && confirmed) &&
    (action !== "cancel" || confirmed);
  return <form className="stack" aria-label="Décision éditoriale" onSubmit={e => {
    e.preventDefault();
    if (disabled || !valid) return;
    const common = { version, reason: reason.trim() };
    if (action === "reschedule") submit({ kind: action, episodeKey: episode.key, body: { ...common, ...dates } });
    else if (action === "cancel") submit({ kind: action, episodeKey: episode.key, body: common });
    else submit({ kind: action, episodeKey: episode.key, body: { ...common, cmsArticleId: article } });
  }}>
    <fieldset className="stack series-episode-form" disabled={disabled}>
      <legend>{action === "reschedule" ? "Nouvelles échéances" : action === "cancel" ? "Confirmer l’annulation" : "Rattachement CMS"}</legend>
      {action === "reschedule" ? <>
        <p className="muted">Vérifiez les décalages UTC, notamment lors d’un changement d’heure. Le fuseau de saison est {zone}.</p>
        <EditorialDateInput id={id + "-prepare"} label="Début de préparation" initial={episode.prepareAt} zone={zone} onChange={v => setDates(d => ({ ...d, prepareAt: v }))} />
        <EditorialDateInput id={id + "-review"} label="Relecture avant" initial={episode.reviewBy} zone={zone} onChange={v => setDates(d => ({ ...d, reviewBy: v }))} />
        <EditorialDateInput id={id + "-publish"} label="Publication cible" initial={episode.publishAt} zone={zone} onChange={v => setDates(d => ({ ...d, publishAt: v }))} />
      </> : null}
      {action === "cancel" ? <p>Annulation définitive de cet épisode non engagé. Son historique est conservé.</p> : null}
      {action === "link" ? <>
        <p>Les imports FR et EN doivent exister dans Studio. Le rattachement ne vérifie pas la publication distante.</p>
        <label htmlFor={id + "-cms"}>Identifiant numérique de l’article Insight</label>
        <input id={id + "-cms"} value={article} onChange={e => setArticle(e.target.value)} inputMode="numeric" pattern="[1-9][0-9]{0,15}" maxLength={16} required />
        <LinkImports />
      </> : null}
      <label htmlFor={id + "-reason"}>Motif de la décision</label>
      <textarea id={id + "-reason"} value={reason} onChange={e => setReason(e.target.value)} required maxLength={2000} rows={3} />
      {action !== "reschedule" ? <label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />
        {action === "cancel" ? "Je confirme l’annulation de cet épisode." : "J’ai vérifié que les deux traductions correspondent à cet épisode."}
      </label> : null}
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={disabled || !valid}>Enregistrer la décision</button></div>
    </fieldset>
  </form>;
}

function LinkImports() {
  return <a href="/imports" target="_blank" rel="noopener noreferrer">Consulter les imports CMS (nouvel onglet)</a>;
}
