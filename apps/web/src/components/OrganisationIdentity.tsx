import { useId, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { type Organisation, type OrganisationUpdate, useOrganisation, useUpdateOrganisation } from "../api/organisation";
import { dayFmt } from "./dates";
import { Dialog, ErrorState, KeyValueList, Panel, SkeletonStack } from "./ui";

// The legal identity card of screen 23: read by the whole page, edited by a
// global administrator with the version read when the dialog opened.

const FIELDS = [
  { key: "legalName", label: "Raison sociale", max: 200 },
  { key: "tradeName", label: "Nom commercial", max: 200 },
  { key: "legalForm", label: "Forme juridique", max: 60 },
  { key: "registrationNumber", label: "Registre du commerce", max: 80 },
  { key: "taxId", label: "Identifiant fiscal", max: 80 },
  { key: "address", label: "Adresse", max: 500 },
  { key: "city", label: "Ville", max: 120 },
  { key: "country", label: "Pays (code à deux lettres)", max: 2 },
  { key: "contactEmail", label: "E-mail de contact", max: 254 },
  { key: "contactPhone", label: "Téléphone de contact", max: 40 },
] as const;

type Field = (typeof FIELDS)[number]["key"];
type Values = Record<Field, string>;

const valuesOf = (o: Organisation) => Object.fromEntries(FIELDS.map((f) => [f.key, o[f.key] ?? ""])) as Values;

/** Only what the reader changed: an emptied field is cleared with null, never "". */
function changesFrom(base: Organisation, values: Values) {
  const changes: Partial<Record<Field, string | null>> = {};
  for (const { key } of FIELDS) {
    const next = values[key].trim() || null;
    if (next !== base[key]) changes[key] = next;
  }
  return changes;
}

const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

const saveProblem = (e: Error) => {
  const status = e instanceof ApiError ? e.status : 0;
  if (status === 409) return "La fiche a changé entre-temps. Rechargez-la : vos saisies sont conservées.";
  if (status === 403) return "Seule l'administration globale peut modifier l'identité légale.";
  if (status === 400) return "Une valeur est refusée. Vérifiez le pays et l'adresse e-mail.";
  return "La fiche n'a pas pu être enregistrée. Réessayez.";
};

function IdentityDialog({
  organisation,
  reload,
  onClose,
  onSaved,
}: {
  organisation: Organisation;
  reload: () => Promise<Organisation | undefined>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const update = useUpdateOrganisation();
  const id = useId();
  // Frozen at opening: a background refetch must not move the edit base.
  const [base, setBase] = useState(organisation);
  const [values, setValues] = useState(() => valuesOf(organisation));
  const changes = changesFrom(base, values);
  const changed = Object.keys(changes).length > 0;
  const countryInvalid = values.country.trim() !== "" && !/^[A-Z]{2}$/.test(values.country.trim());
  const conflict = update.error instanceof ApiError && update.error.status === 409;

  const rebase = async () => {
    const fresh = await reload();
    if (!fresh) return;
    // Keep what the reader typed; take every untouched field from the server.
    const typed = Object.fromEntries(Object.keys(changes).map((k) => [k, values[k as Field]]));
    setValues({ ...valuesOf(fresh), ...typed });
    setBase(fresh);
    update.reset();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!changed || countryInvalid) return;
    update.mutate({ ...changes, version: base.version } as OrganisationUpdate, { onSuccess: onSaved });
  };

  return (
    <Dialog open onClose={onClose} title="Identité légale" className="org-dialog org-identity-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        {FIELDS.map((f) => {
          const inputId = `${id}-${f.key}`;
          const set = (value: string) => setValues((v) => ({ ...v, [f.key]: f.key === "country" ? value.toUpperCase() : value }));
          const invalid = f.key === "country" && countryInvalid;
          return (
            <div key={f.key} className="stack">
              <label htmlFor={inputId}>{f.label}</label>
              {f.key === "address" ? (
                <textarea id={inputId} rows={2} maxLength={f.max} value={values[f.key]} onChange={(e) => set(e.target.value)} />
              ) : (
                <input
                  id={inputId}
                  type={f.key === "contactEmail" ? "email" : "text"}
                  maxLength={f.max}
                  autoComplete="off"
                  value={values[f.key]}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${inputId}-hint` : undefined}
                  onChange={(e) => set(e.target.value)}
                />
              )}
              {invalid ? (
                <p id={`${inputId}-hint`} className="org-error">
                  Deux lettres attendues, par exemple CM.
                </p>
              ) : null}
            </div>
          );
        })}
        {update.isError ? (
          <div className="org-problem" role="alert">
            <p className="org-error">{saveProblem(update.error)}</p>
            {conflict ? (
              <button type="button" className="btn" onClick={() => void rebase()}>
                Recharger la fiche
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!changed || countryInvalid || update.isPending}>
            {update.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function OrganisationIdentity() {
  const organisation = useOrganisation();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const data = organisation.data;

  return (
    <Panel
      title="Identité légale"
      className="org-identity"
      meta={data ? (data.updatedAt ? `Mise à jour le ${dayFmt.format(new Date(data.updatedAt))}` : "Jamais renseignée") : null}
      action={
        data ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSaved(false);
              setEditing(true);
            }}
          >
            Modifier
          </button>
        ) : null
      }
    >
      {organisation.isPending ? <SkeletonStack rows={3} label="Chargement de l'identité légale" /> : null}
      {organisation.isError ? <ErrorState error={organisation.error} retry={() => void organisation.refetch()} /> : null}
      {saved ? (
        <p className="org-notice" role="status">
          Fiche enregistrée.
        </p>
      ) : null}
      {data ? (
        <KeyValueList
          label="Identité légale"
          items={FIELDS.map((f) => ({
            label: f.key === "country" ? "Pays" : f.label,
            value: f.key === "country" && data.country ? countryName(data.country) : data[f.key],
          }))}
        />
      ) : null}
      {editing && data ? (
        <IdentityDialog
          organisation={data}
          reload={async () => (await organisation.refetch()).data}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSaved(true);
          }}
        />
      ) : null}
    </Panel>
  );
}
