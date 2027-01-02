import { useState } from "react";
import { ApiError } from "../api/client";
import { useAddEditorialEpisode, type EpisodeInput, type SeasonDetail, type SeasonScope } from "../api/editorial-series";
import { emptyEpisode, EpisodeFields, episodeDatesSet } from "./EpisodeFields";
import { ErrorState } from "./States";

const MAX_EPISODES = 100;

export function AddEditorialEpisode({ scope, season, busy, format }: {
  scope: SeasonScope; season: SeasonDetail; busy: boolean; format: (instant: string) => string;
}) {
  const add = useAddEditorialEpisode(scope);
  // Season version read when the form was opened: null while it is closed.
  const [openedVersion, setOpenedVersion] = useState<number | null>(null);
  const [episode, setEpisode] = useState<EpisodeInput>(emptyEpisode);
  const open = openedVersion !== null;
  const stale = open && openedVersion !== season.version;
  const last = season.episodes.at(-1);
  const keyTaken = add.error instanceof ApiError && add.error.problem?.title?.startsWith("Episode key already used");
  const close = () => { setOpenedVersion(null); setEpisode(emptyEpisode()); };
  const toggle = () => {
    add.reset();
    if (open) close();
    else setOpenedVersion(season.version);
  };

  return <div className="stack">
    {season.episodes.length < MAX_EPISODES ? <div className="actions">
      <button type="button" className="btn" aria-expanded={open} disabled={busy || add.isPending} onClick={toggle}>
        {open ? "Fermer l’ajout" : "Ajouter un épisode à la saison"}
      </button>
    </div> : <p className="muted">Cette saison atteint la limite de {MAX_EPISODES} épisodes.</p>}
    {open ? <form className="card stack" aria-label="Ajouter un épisode" aria-busy={add.isPending} onSubmit={e => {
      e.preventDefault();
      if (stale || busy || add.isPending || !episodeDatesSet(episode)) return;
      add.mutate({ ...episode, version: openedVersion }, { onSuccess: close });
    }}>
      {last ? <p className="muted">L’épisode s’ajoute à la fin : sa publication cible doit être postérieure à celle du dernier ({format(last.publishAt)}). Fuseau de saison : {season.timeZone}.</p> : null}
      <fieldset className="stack series-episode-form" disabled={add.isPending}>
        <legend>Nouvel épisode</legend>
        <EpisodeFields idPrefix="new-episode" value={episode} zone={season.timeZone}
          onChange={(key, value) => setEpisode(old => ({ ...old, [key]: value }))} />
      </fieldset>
      {stale ? <div className="state state-error" role="alert">
        <p>La saison a changé. Vérifiez les échéances avant d’enregistrer.</p>
        <button type="button" className="btn" onClick={() => { add.reset(); setOpenedVersion(season.version); }}>Reprendre avec la version actuelle</button>
      </div> : null}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={stale || busy || add.isPending || !episodeDatesSet(episode)}>Enregistrer l’épisode</button>
      </div>
    </form> : null}
    {keyTaken ? <p className="state state-error" role="alert">Cette clé désigne déjà un autre épisode de la saison : choisissez-en une autre.</p>
      : add.isError ? <ErrorState error={add.error} /> : null}
    {add.data ? <p role="status">{add.data.changed ? "Épisode ajouté. Aucune publication déclenchée." : "Cet épisode figurait déjà dans la saison : rien n’a changé."}</p> : null}
  </div>;
}
