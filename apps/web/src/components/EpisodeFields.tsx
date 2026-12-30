import type { EpisodeInput } from "../api/editorial-series";
import { EditorialDateInput } from "./EditorialDateInput";

export const emptyEpisode = (): EpisodeInput => ({ key: "", title: "", brief: "", prepareAt: "", reviewBy: "", publishAt: "" });

export const episodeDatesSet = (e: EpisodeInput) => Boolean(e.prepareAt && e.reviewBy && e.publishAt);

const DATES = [
  { key: "prepareAt", label: "Début de préparation" },
  { key: "reviewBy", label: "Relecture avant" },
  { key: "publishAt", label: "Publication cible" },
] as const;

/** The fields of one episode, shared by season creation and addition to a season. */
export function EpisodeFields({ idPrefix, value, zone, onChange }: {
  idPrefix: string; value: EpisodeInput; zone: string; onChange: (key: keyof EpisodeInput, value: string) => void;
}) {
  const id = (key: keyof EpisodeInput) => idPrefix + "-" + key;
  return <>
    <div className="stack">
      <label htmlFor={id("key")}>Clé stable</label>
      <input id={id("key")} value={value.key} onChange={e => onChange("key", e.target.value)} required maxLength={40} pattern="[a-z0-9][a-z0-9-]*" />
    </div>
    <div className="stack">
      <label htmlFor={id("title")}>Titre</label>
      <input id={id("title")} value={value.title} onChange={e => onChange("title", e.target.value)} required maxLength={200} />
    </div>
    <div className="stack">
      <label htmlFor={id("brief")}>Brief</label>
      <textarea id={id("brief")} rows={3} value={value.brief} onChange={e => onChange("brief", e.target.value)} required maxLength={19000} />
    </div>
    {DATES.map(f => <EditorialDateInput key={f.key} id={id(f.key)} label={f.label} zone={zone} onChange={v => onChange(f.key, v)} />)}
  </>;
}
