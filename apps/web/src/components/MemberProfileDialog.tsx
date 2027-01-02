import { useId, useState, type FormEvent } from "react";
import type { ApiError } from "../api/client";
import { PRESENCES, useUpdateMember, type DirectoryMember, type MemberProfile, type Presence } from "../api/directory";
import { Dialog } from "./ui";

const profileProblem = (e: ApiError) =>
  e.status === 403
    ? "Seule l'administration globale peut modifier ce profil."
    : e.status === 404
      ? "Ce membre n'existe plus dans l'annuaire. Synchronisez puis réessayez."
      : e.message;

/** Opened by a global administrator, the only role that reaches the team screen. */
export function MemberProfileDialog({
  member,
  onClose,
  onDone,
}: {
  member: DirectoryMember;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const update = useUpdateMember();
  const ids = { title: useId(), city: useId(), presence: useId() };
  const [title, setTitle] = useState(member.title ?? "");
  const [city, setCity] = useState(member.city ?? "");
  const [presence, setPresence] = useState<Presence | "">(member.presence ?? "");

  // Only what differs is sent: an empty field clears the value.
  const next = { title: title.trim() || null, city: city.trim() || null, presence: presence || null };
  const body: MemberProfile = {};
  if (next.title !== member.title) body.title = next.title;
  if (next.city !== member.city) body.city = next.city;
  if (next.presence !== member.presence) body.presence = next.presence;
  const changed = Object.keys(body).length > 0;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!changed) return;
    update.mutate({ userId: member.userId, body }, { onSuccess: () => onDone(`Profil de ${member.name} enregistré.`) });
  };

  return (
    <Dialog open onClose={onClose} title={`Profil de ${member.name}`} className="team-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={ids.title}>Poste</label>
          <input id={ids.title} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={ids.city}>Ville</label>
          <input id={ids.city} value={city} maxLength={120} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={ids.presence}>Présence</label>
          <select id={ids.presence} value={presence} onChange={(e) => setPresence(e.target.value as Presence | "")}>
            <option value="">Non renseignée</option>
            {PRESENCES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        {update.isError ? (
          <p className="org-error" role="alert">
            {profileProblem(update.error)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!changed || update.isPending}>
            {update.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
