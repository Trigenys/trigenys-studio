import { useId, useRef, useState, type FormEvent } from "react";
import type { ApiError } from "../api/client";
import { useDirectoryMembers } from "../api/directory";
import { useProducts } from "../api/queries";
import {
  type NewRndDossier,
  type RndDossier,
  type RndDossierChanges,
  STAGE_LABEL,
  STAGE_ORDER,
  useCreateRndDossier,
  useUpdateRndDossier,
} from "../api/rnd";
import { Dialog } from "./ui";

// Limits of /rnd/dossiers.
const MAX_BUDGET = 1_000_000_000_000;
const MAX_BENCHMARKS = 50;

const saveProblem = (e: ApiError, editing: boolean) => {
  if (e.status === 409 && editing) return "Le dossier a changé entre-temps. Fermez puis rouvrez la fiche pour repartir de la version à jour.";
  if (e.status === 422) return "Le responsable doit être un administrateur global.";
  if (e.status === 403) return `Seule l'administration globale peut ${editing ? "modifier" : "ouvrir"} un dossier.`;
  if (e.status === 404) return "Le dossier ou l'un des produits choisis n'existe plus.";
  return e.message;
};

const row = (label = "", result = "") => ({ key: crypto.randomUUID(), label, result });

/** A stored dossier in the shape of a request body, keys in the same order (the database does not keep it). */
const fields = (d: RndDossier): NewRndDossier => ({
  title: d.title,
  summary: d.summary,
  stage: d.stage,
  scope: d.scope,
  budgetXaf: d.budgetXaf,
  benchmarks: d.benchmarks.map((b) => ({ label: b.label, result: b.result })),
  ownerId: d.ownerId,
  successCriterion: d.successCriterion,
  architectureDecision: d.architectureDecision && { reference: d.architectureDecision.reference, url: d.architectureDecision.url },
});

/** The order of the scope says nothing: the same products are no change. */
const comparable = (f: NewRndDossier, key: keyof NewRndDossier) => JSON.stringify(key === "scope" ? [...f.scope].sort() : f[key]);

/** Every field of a dossier: opens one, or changes the one given. */
export function RndDossierDialog({ dossier, onClose, onDone }: { dossier?: RndDossier; onClose: () => void; onDone: (saved: RndDossier) => void }) {
  const create = useCreateRndDossier();
  const update = useUpdateRndDossier(dossier?.id ?? "");
  const { error, isPending } = dossier ? update : create;
  const products = useProducts();
  const directory = useDirectoryMembers();
  const id = useId();
  // What was on screen when the dialog opened: only the fields changed from it are sent.
  const [read] = useState(dossier);
  const [title, setTitle] = useState(read?.title ?? "");
  const [summary, setSummary] = useState(read?.summary ?? "");
  const [stage, setStage] = useState<RndDossier["stage"]>(read?.stage ?? "exploration");
  const [scope, setScope] = useState<readonly string[]>(read?.scope ?? []);
  const [budget, setBudget] = useState(read?.budgetXaf?.toString() ?? "");
  const [rows, setRows] = useState(() => (read?.benchmarks ?? []).map((b) => row(b.label, b.result ?? "")));
  const [owner, setOwner] = useState(read?.ownerId ?? "");
  const [criterion, setCriterion] = useState(read?.successCriterion ?? "");
  const [reference, setReference] = useState(read?.architectureDecision?.reference ?? "");
  const [url, setUrl] = useState(read?.architectureDecision?.url ?? "");
  const [invalid, setInvalid] = useState("");
  // One key per content: a retry after a lost answer does not open a second dossier.
  const attempt = useRef({ sent: "", key: "" });

  const listed = products.data ?? [];
  // A product of the dossier stays selectable even when the list does not hold it.
  const unlisted = (read?.scope ?? []).filter((p) => !listed.some((l) => l.id === p));
  const choices = [...listed.map((p) => ({ id: p.id, name: p.name })), ...unlisted.map((p) => ({ id: p, name: p }))];

  const admins = (directory.data ?? []).filter((m) => m.grants.some((g) => g.role === "admin" && g.productId === null));
  const owners = admins.map((m) => ({ id: m.userId, name: m.name || m.email }));
  // The current owner stays selectable even when the list does not hold them.
  if (read?.ownerId && !owners.some((o) => o.id === read.ownerId)) owners.unshift({ id: read.ownerId, name: read.ownerName ?? read.ownerId });

  const digits = budget.replace(/\s/g, "");
  const amount = /^\d+$/.test(digits) ? Number(digits) : null;
  const budgetProblem =
    digits && amount === null
      ? "Le budget est un nombre entier de FCFA."
      : amount !== null && amount > MAX_BUDGET
        ? "Le budget ne peut pas dépasser 1 000 milliards de FCFA."
        : "";
  const link = url.trim();

  const next: NewRndDossier = {
    title: title.trim(),
    summary: summary.trim(),
    stage,
    scope: [...scope],
    budgetXaf: amount,
    // A line left empty is not a measure.
    benchmarks: rows.map((r) => ({ label: r.label.trim(), result: r.result.trim() || null })).filter((b) => b.label || b.result),
    ownerId: owner || null,
    successCriterion: criterion.trim() || null,
    architectureDecision: reference.trim() ? { reference: reference.trim(), url: link || null } : null,
  };
  const stored = read && fields(read);
  const touched = stored ? (Object.keys(next) as (keyof NewRndDossier)[]).filter((k) => comparable(next, k) !== comparable(stored, k)) : [];
  // An entry that cannot be sent counts as a change, so that submitting says what is wrong with it.
  const changed = touched.length > 0 || budgetProblem !== "" || (link !== "" && !reference.trim());

  const problem = () => {
    if (!next.title) return "Saisissez le titre.";
    if (!next.summary) return "Saisissez la synthèse.";
    if (!next.scope.length) return "Choisissez au moins un produit.";
    if (budgetProblem) return budgetProblem;
    if (next.benchmarks.some((b) => !b.label)) return "Chaque mesure qui a un résultat a besoin d'un intitulé.";
    if (link && !reference.trim()) return "Saisissez la référence de la décision.";
    if (link && !(link.startsWith("https://") && URL.canParse(link))) return "Le lien doit commencer par https://";
    return "";
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const found = problem();
    setInvalid(found);
    if (found) return;
    if (read) {
      const changes = { version: read.version, ...Object.fromEntries(touched.map((k) => [k, next[k]])) } as RndDossierChanges;
      update.mutate(changes, { onSuccess: onDone });
      return;
    }
    const sent = JSON.stringify(next);
    if (attempt.current.sent !== sent) attempt.current = { sent, key: crypto.randomUUID() };
    create.mutate({ body: next, key: attempt.current.key }, { onSuccess: onDone });
  };

  const setRow = (key: string, part: { label?: string; result?: string }) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...part } : r)));

  return (
    <Dialog open onClose={onClose} title={read ? "Modifier le dossier" : "Nouveau dossier"} className="rnd-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={`${id}title`}>Titre</label>
          <input id={`${id}title`} value={title} maxLength={300} required onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={`${id}summary`}>Synthèse</label>
          <textarea id={`${id}summary`} rows={3} value={summary} maxLength={4000} required onChange={(e) => setSummary(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={`${id}stage`}>Étape</label>
          <select id={`${id}stage`} value={stage} onChange={(e) => setStage(e.target.value as RndDossier["stage"])}>
            {STAGE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend>Produits concernés</legend>
          <div className="rnd-scope">
            {choices.map((p) => (
              <label key={p.id} className="check">
                <input
                  type="checkbox"
                  checked={scope.includes(p.id)}
                  onChange={(e) => setScope((all) => (e.target.checked ? [...all, p.id] : all.filter((x) => x !== p.id)))}
                />
                {p.name}
              </label>
            ))}
          </div>
          {products.isError ? (
            <p className="org-error" role="alert">
              La liste des produits est indisponible.
            </p>
          ) : null}
        </fieldset>
        <div className="stack">
          <label htmlFor={`${id}budget`}>Budget R&D (FCFA)</label>
          <input id={`${id}budget`} value={budget} inputMode="numeric" onChange={(e) => setBudget(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={`${id}owner`}>Responsable</label>
          <select id={`${id}owner`} value={owner} disabled={directory.isPending} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Non attribué</option>
            {owners.map((o) => (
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
          <label htmlFor={`${id}criterion`}>Critère de réussite</label>
          <textarea id={`${id}criterion`} rows={3} maxLength={1000} value={criterion} onChange={(e) => setCriterion(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={`${id}reference`}>Décision d'architecture (référence)</label>
          <input id={`${id}reference`} value={reference} maxLength={300} placeholder="ADR 0021" onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="stack">
          <label htmlFor={`${id}url`}>Lien de la décision (https)</label>
          <input id={`${id}url`} type="url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
        </div>
        <fieldset>
          <legend>Preuves & benchmarks</legend>
          {rows.map((r, i) => (
            <div key={r.key} className="stack rnd-bench">
              <input aria-label={`Mesure ${i + 1}`} placeholder="Mesure" maxLength={300} value={r.label} onChange={(e) => setRow(r.key, { label: e.target.value })} />
              <input aria-label={`Résultat ${i + 1}`} placeholder="Résultat" maxLength={300} value={r.result} onChange={(e) => setRow(r.key, { result: e.target.value })} />
              <button type="button" className="btn btn-sm" aria-label={`Retirer la mesure ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                Retirer
              </button>
            </div>
          ))}
          <div className="actions">
            <button type="button" className="btn btn-sm" disabled={rows.length >= MAX_BENCHMARKS} onClick={() => setRows((all) => [...all, row()])}>
              Ajouter une mesure
            </button>
          </div>
        </fieldset>
        {invalid || error ? (
          <p className="org-error" role="alert">
            {invalid || saveProblem(error!, !!read)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={isPending || (!!read && (!changed || error?.status === 409))}>
            {isPending ? "Enregistrement…" : read ? "Enregistrer" : "Créer le dossier"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
