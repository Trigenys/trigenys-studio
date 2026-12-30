import { useId, useState, type FormEvent } from "react";
import type { ApiError } from "../api/client";
import { useDirectoryMembers } from "../api/directory";
import { type RndDossier, type RndDossierChanges, useUpdateRndDossier } from "../api/rnd";
import { Dialog } from "./ui";

const saveProblem = (e: ApiError) =>
  e.status === 409
    ? "Le dossier a changé entre-temps. Fermez puis rouvrez la fiche pour repartir de la version à jour."
    : e.status === 422
      ? "Le responsable doit être un administrateur global."
      : e.status === 403
        ? "Seule l'administration globale peut modifier un dossier."
        : e.message;

/** The three statements of a dossier file: who is in charge, what success means, which decision applies. */
export function RndFileDialog({ dossier, onClose, onDone }: { dossier: RndDossier; onClose: () => void; onDone: (message: string) => void }) {
  const update = useUpdateRndDossier(dossier.id);
  const directory = useDirectoryMembers();
  const ids = { owner: useId(), criterion: useId(), reference: useId(), url: useId() };
  // What was on screen when the dialog opened: only the fields changed from it are sent.
  const [read] = useState(dossier);
  const [owner, setOwner] = useState(read.ownerId ?? "");
  const [criterion, setCriterion] = useState(read.successCriterion ?? "");
  const [reference, setReference] = useState(read.architectureDecision?.reference ?? "");
  const [url, setUrl] = useState(read.architectureDecision?.url ?? "");
  const [invalid, setInvalid] = useState("");

  const admins = (directory.data ?? []).filter((m) => m.grants.some((g) => g.role === "admin" && g.productId === null));
  const options = admins.map((m) => ({ id: m.userId, name: m.name || m.email }));
  // The current owner stays selectable even when the list does not hold them.
  if (read.ownerId && !options.some((o) => o.id === read.ownerId)) options.unshift({ id: read.ownerId, name: read.ownerName ?? read.ownerId });

  const next = {
    ownerId: owner || null,
    successCriterion: criterion.trim() || null,
    architectureDecision: reference.trim() ? { reference: reference.trim(), url: url.trim() || null } : null,
  };
  const changes: RndDossierChanges = { version: read.version };
  if (next.ownerId !== read.ownerId) changes.ownerId = next.ownerId;
  if (next.successCriterion !== read.successCriterion) changes.successCriterion = next.successCriterion;
  const sameDecision =
    next.architectureDecision?.reference === read.architectureDecision?.reference && next.architectureDecision?.url === read.architectureDecision?.url;
  if (!sameDecision) changes.architectureDecision = next.architectureDecision;
  const changed = Object.keys(changes).length > 1 || (url.trim() !== "" && !reference.trim());

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const link = url.trim();
    if (link && !reference.trim()) return setInvalid("Saisissez la référence de la décision.");
    if (link && !(link.startsWith("https://") && URL.canParse(link))) return setInvalid("Le lien doit commencer par https://");
    setInvalid("");
    update.mutate(changes, { onSuccess: () => onDone("Fiche enregistrée.") });
  };

  return (
    <Dialog open onClose={onClose} title="Modifier la fiche" className="team-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={ids.owner}>Responsable</label>
          <select id={ids.owner} value={owner} disabled={directory.isPending} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Non attribué</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          {directory.isError ? (
            <p className="org-error" role="alert">
              L'annuaire est indisponible : le responsable ne peut pas être changé pour le moment.
            </p>
          ) : null}
        </div>
        <div className="stack">
          <label htmlFor={ids.criterion}>Critère de réussite</label>
          <textarea id={ids.criterion} rows={3} maxLength={1000} value={criterion} onChange={(e) => setCriterion(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={ids.reference}>Décision d'architecture (référence)</label>
          <input id={ids.reference} value={reference} maxLength={300} placeholder="ADR 0021" onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={ids.url}>Lien de la décision (https)</label>
          <input id={ids.url} type="url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
        </div>
        {invalid || update.isError ? (
          <p className="org-error" role="alert">
            {invalid || saveProblem(update.error!)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!changed || update.isPending || update.error?.status === 409}>
            {update.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
