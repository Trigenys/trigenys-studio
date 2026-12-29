import { BrandLogo } from "./BrandLogo";
import type { ContentVersion } from "@trigenys/studio-contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useAddVersion, useVersions } from "../api/queries";
import { CHANNELS } from "../views";
import { ErrorState, Loading } from "./States";
import { dateFmt } from "./dates";
import { countWords, formatWords } from "./words";

// A new version never edits the previous one: content is append-only and
// each version is what an approval binds to.
type WorkingDraft = { body: string; channel: string; aiAssisted: boolean; baseVersionId: string | null };
const draftPrefix = "studio:working-draft:";
function readDraft(key: string): WorkingDraft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? "null");
    return d && typeof d.body === "string" && typeof d.channel === "string" && typeof d.aiAssisted === "boolean" &&
      (d.baseVersionId === null || typeof d.baseVersionId === "string") ? d : null;
  } catch { return null; }
}

export function VersionForm({ taskId, userId, lastVersionId, lastChannel, lastBody, visualMission = false }: { taskId: string; userId: string; lastVersionId: string | null; lastChannel: string | null; lastBody?: string; visualMission?: boolean }) {
  const qc = useQueryClient();
  const add = useAddVersion(taskId);
  const key = draftPrefix + userId + ":" + taskId;
  const fresh = (): WorkingDraft => ({ body: "", channel: lastChannel ?? (visualMission ? "blog" : CHANNELS[0]), aiAssisted: false, baseVersionId: lastVersionId });
  const [draft, setDraft] = useState<WorkingDraft>(() => readDraft(key) ?? fresh());
  const [storageError, setStorageError] = useState(false);
  const [saved, setSaved] = useState<ContentVersion | null>(null);
  const stale = Boolean(draft.body.trim()) && draft.baseVersionId !== lastVersionId;
  const conflict409 = add.isError && add.error.status === 409;
  const wordCount = countWords(draft.body);
  // About 200 words a minute for on-screen French prose.
  const readMinutes = wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / 200));

  const change = (next: WorkingDraft) => {
    setDraft(next);
    setSaved(null);
    try {
      if (next.body) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      setStorageError(false);
    } catch { setStorageError(true); }
  };

  const reloadOnConflict = () => {
    add.reset();
    void qc.invalidateQueries({ queryKey: keys.task(taskId) });
    void qc.invalidateQueries({ queryKey: keys.versions(taskId) });
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (stale) return;
    add.mutate(
      { channel: draft.channel, body: draft.body, aiAssisted: draft.aiAssisted, baseVersionId: draft.baseVersionId },
      {
        onSuccess: (v) => {
          change({ body: "", channel: v.channel, aiAssisted: false, baseVersionId: v.id });
          setSaved(v);
        },
      },
    );
  };

  return (
    <form className="stack ed-form" onSubmit={submit} aria-busy={add.isPending} aria-labelledby="version-form-title">
      <div className="ed-form-head">
        <h3 id="version-form-title">{visualMission ? "Nouveau compte rendu" : "Nouvelle version"}</h3>
        <p className="muted">Le brouillon de travail reste dans cet onglet, même après actualisation. Seul l’enregistrement crée une version officielle.</p>
      </div>
      {visualMission ? <p className="muted">Pour une revue de couvertures CMS, le canal blog est proposé par défaut comme référence documentaire. Enregistrer ce compte rendu ne publie aucun contenu.</p> : null}
      {conflict409 ? (
        <ErrorState
          error={add.error}
          retry={reloadOnConflict}
          retryLabel="Recharger la version actuelle"
        />
      ) : add.isError ? (
        <ErrorState error={add.error} />
      ) : null}
      {storageError ? <p role="alert">La sauvegarde locale est indisponible. Enregistrez votre version avant de quitter.</p> : null}
      {stale ? <div className="stack"><p role="alert">Une autre version a été enregistrée depuis le début de votre brouillon. Comparez les textes avant de poursuivre.</p><button type="button" className="btn" disabled={add.isPending} onClick={() => change({ ...draft, baseVersionId: lastVersionId })}>J’ai vérifié la version actuelle</button></div> : null}
      {lastBody || draft.body ? (
        <div className="actions">
          {lastBody ? <button type="button" className="btn btn-sm" disabled={add.isPending || draft.body.trim() !== ""} onClick={() => change({ ...draft, body: lastBody, baseVersionId: lastVersionId })}>Reprendre la version actuelle</button> : null}
          {draft.body ? <button type="button" className="btn btn-sm btn-ghost" disabled={add.isPending} onClick={() => { if (window.confirm("Abandonner ce brouillon local ?")) change(fresh()); }}>Abandonner le brouillon</button> : null}
        </div>
      ) : null}
      <label htmlFor="body" className="visually-hidden">Texte</label>
      <textarea id="body" name="body" className="ed-textarea" rows={10} value={draft.body} onChange={(e) => change({ ...draft, body: e.target.value, baseVersionId: draft.body ? draft.baseVersionId : lastVersionId })} disabled={add.isPending} maxLength={100000} placeholder={visualMission ? "Référence du contenu :\nVisuel proposé :\nSource et droits :\nTexte alternatif :\nBlocage éventuel :" : "Rédigez ou reprenez le texte de cette version…"} required />
      {draft.body && ["linkedin", "facebook", "threads", "x", "instagram"].includes(draft.channel) ? (
        <details className="card card-details"><summary>Aperçu du texte social — <BrandLogo brand={draft.channel} size={16} />{draft.channel}</summary><pre className="prose">{draft.body}</pre><p className="muted">Aperçu textuel uniquement : le rendu réel dépend du réseau et des médias.</p></details>
      ) : null}
      <div className="ed-toolbar" role="group" aria-label="Barre d'édition">
        <div className="ed-toolbar-tools">
          <label htmlFor="channel" className="visually-hidden">Canal</label>
          <BrandLogo brand={draft.channel} size={20} />
          <select id="channel" name="channel" value={draft.channel} disabled={add.isPending} onChange={(e) => change({ ...draft, channel: e.target.value })}>
            {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="check">
            <input type="checkbox" name="aiAssisted" checked={draft.aiAssisted} disabled={add.isPending} onChange={(e) => change({ ...draft, aiAssisted: e.target.checked })} /> Rédigée avec assistance
          </label>
          <a className="btn btn-sm btn-ghost" href="#assistant-title">Assistant</a>
        </div>
        <p className="ds-mono ed-count">
          {wordCount.toLocaleString("fr-FR")} {wordCount > 1 ? "mots" : "mot"} · {readMinutes} min de lecture
          <span className="ed-count-chars"> · {draft.body.length.toLocaleString("fr-FR")} caractères</span>
        </p>
        <span role="status" aria-live="polite" className="muted ed-save-state">
          {saved ? `Version ${saved.n} enregistrée.` : draft.body && !storageError ? "Brouillon conservé dans cet onglet." : ""}
        </span>
        <button type="submit" className="btn btn-primary" disabled={add.isPending || stale || draft.body.trim() === ""}>
          Enregistrer la version
        </button>
      </div>
    </form>
  );
}

export function VersionHistory({ taskId }: { taskId: string }) {
  const versions = useVersions(taskId);
  if (versions.isPending) return <Loading label="Chargement des versions…" />;
  if (versions.isError) return <ErrorState error={versions.error} retry={() => void versions.refetch()} />;
  if (versions.data.length === 0) return <p className="muted">Aucune version.</p>;
  return (
    <ol className="timeline" reversed>
      {[...versions.data].reverse().map((v) => (
        <li key={v.id}>
          <p className="muted">
            Version {v.n} · <BrandLogo brand={v.channel} size={14} />{v.channel}
            {v.aiAssisted ? " · assistée" : ""} · {dateFmt.format(new Date(v.createdAt))} · {formatWords(countWords(v.body))}
          </p>
          <pre className="prose">{v.body}</pre>
        </li>
      ))}
    </ol>
  );
}
