import type { Task } from "@trigenys/studio-contracts";
import { useSeriesOptions } from "../api/editorial-series";
import { ApiError } from "../api/client";
import { useProductPeople } from "../api/queries";

type Classification = Pick<Task, "seriesKey" | "language" | "reviewerId">;

export function readClassification(f: FormData): Classification {
  const value = (name: string) => String(f.get(name) ?? "").trim() || null;
  return { seriesKey: value("seriesKey"), language: value("language"), reviewerId: value("reviewerId") };
}

const MESSAGES: Record<string, string> = {
  "Unknown editorial series": "Cette série n'existe pas sur ce produit.",
  "Reviewer cannot review this product": "Cette personne n'a pas le rôle pour relire ce produit.",
  "Task belongs to an episode of another series": "Cette tâche appartient à un épisode d'une autre série : la série ne peut pas être changée.",
};

// The API names these refusals in English; the form keeps what was typed.
export function taskError(error: ApiError): Error {
  const message = MESSAGES[error.problem?.title ?? ""];
  return message ? new Error(message) : error;
}

// Series, language and designated reviewer of a task. The current value stays
// listed even when the lists are still loading or no longer contain it, so that
// saving something else never clears it.
export function TaskClassificationFields({ productId, current, idPrefix }: { productId: string; current?: Classification; idPrefix: string }) {
  const series = useSeriesOptions(productId);
  const people = useProductPeople(productId);
  const seriesKey = current?.seriesKey ?? null;
  const reviewerId = current?.reviewerId ?? null;
  const reviewers = (people.data ?? []).filter((p) => p.roles.includes("admin") || p.roles.includes("reviewer"));

  return (
    <>
      <div className="form-row">
        <div className="stack">
          <label htmlFor={`${idPrefix}-series`}>Série</label>
          <select id={`${idPrefix}-series`} name="seriesKey" defaultValue={seriesKey ?? ""}>
            <option value="">Aucune</option>
            {seriesKey ? <option value={seriesKey}>{series.data?.find((s) => s.key === seriesKey)?.title ?? seriesKey}</option> : null}
            {(series.data ?? [])
              .filter((s) => s.key !== seriesKey)
              .map((s) => (
                <option key={s.key} value={s.key}>
                  {s.title}
                </option>
              ))}
          </select>
        </div>
        <div className="stack">
          <label htmlFor={`${idPrefix}-language`}>Langue</label>
          <input
            id={`${idPrefix}-language`}
            name="language"
            defaultValue={current?.language ?? ""}
            pattern="[a-z]{2,3}(-[A-Z]{2})?"
            placeholder="fr, en, fr-CM"
            title="Code de langue : fr, en ou fr-CM"
          />
        </div>
      </div>
      <label htmlFor={`${idPrefix}-reviewer`}>Relecteur</label>
      <select id={`${idPrefix}-reviewer`} name="reviewerId" defaultValue={reviewerId ?? ""}>
        <option value="">Non désigné</option>
        {reviewerId ? <option value={reviewerId}>{people.data?.find((p) => p.id === reviewerId)?.name ?? "Relecteur actuel"}</option> : null}
        {reviewers
          .filter((p) => p.id !== reviewerId)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </>
  );
}
