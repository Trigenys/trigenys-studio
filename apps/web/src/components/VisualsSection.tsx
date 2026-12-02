import type { VisualAsset } from "@trigenys/studio-contracts";
import { useState } from "react";
import { useBlobUrl, useDiscardVisual, useRenderVisual, useTaskVisuals, useVisualFormats } from "../api/queries";
import { ErrorState, Loading } from "./States";

// Visuals rendered server-side from the product's approved brand kit. Each
// render is content-addressed; discarding is logical. The server is the
// authority on frozen states and on the approval binding: a render or a
// discard after approval sends the task back, which the page reloads.

export function VisualsSection({ taskId, taskTitle, writer }: { taskId: string; taskTitle: string; writer: boolean }) {
  const visuals = useTaskVisuals(taskId);
  const formats = useVisualFormats();
  const render = useRenderVisual(taskId);
  const discard = useDiscardVisual(taskId);
  const [formatId, setFormatId] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [uploadFormatId, setUploadFormatId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [provenance, setProvenance] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadMessage, setUploadMessage] = useState("");
  const chosen = formatId || formats.data?.[0]?.id || "";
  const uploadChosen = uploadFormatId || formats.data?.[0]?.id || "";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    render.mutate({ formatId: chosen, subtitle: subtitle.trim(), brief: "" });
  };

  const upload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file || !uploadChosen || !alt.trim() || !provenance.trim() || uploading || render.isPending) return;
    if (file.size > 2 * 1024 * 1024) { setUploadError("Le PNG dépasse 2 Mio."); return; }
    const form = e.currentTarget;
    setUploadError(""); setUploadMessage(""); setUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for(let i=0;i<bytes.length;i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
      await render.mutateAsync({formatId:uploadChosen,title:alt.trim(),subtitle:"",brief:provenance.trim(),uploadPng:btoa(binary)});
      setFile(null); setAlt(""); setProvenance(""); form.reset();
      setUploadMessage("Visuel importé ou déjà présent. Aucune publication effectuée.");
    } catch { setUploadError("Import impossible. Vérifiez le format et les dimensions du PNG, puis réessayez."); }
    finally { setUploading(false); }
  };

  return (
    <div className="stack">
      {visuals.isPending ? <Loading label="Chargement des visuels…" /> : null}
      {visuals.isError ? <ErrorState error={visuals.error} retry={() => void visuals.refetch()} /> : null}
      {visuals.data && visuals.data.length === 0 ? <p className="muted">Aucun visuel rendu.</p> : null}
      {visuals.data && visuals.data.length > 0 ? (
        <ul className="visual-grid" aria-label="Visuels">
          {visuals.data.map((v) => (
            <VisualCard key={v.id} visual={v} writer={writer} discard={() => discard.mutate(v.id)} busy={discard.isPending} />
          ))}
        </ul>
      ) : null}
      {discard.isError ? <ErrorState error={discard.error} /> : null}
      {writer ? (
        <form className="stack" onSubmit={upload} aria-busy={uploading} aria-labelledby="upload-visual-title">
          <h3 id="upload-visual-title">Déposer un visuel externe</h3>
          <p className="muted">PNG RGB/RGBA statique, 2 Mio maximum, aux dimensions exactes du format choisi ci-dessous. Les visuels importés sont privés et soumis à validation ; aucun kit de marque n’est requis.</p>
          <label htmlFor="upload-format">Dimensions du fichier</label>
          <select id="upload-format" value={uploadChosen} onChange={e=>setUploadFormatId(e.target.value)} disabled={!formats.data || uploading}>
            {(formats.data ?? []).map(f=><option key={f.id} value={f.id}>{f.label} · {f.width}×{f.height}</option>)}
          </select>
          <label htmlFor="upload-file">Image PNG</label>
          <input id="upload-file" type="file" accept="image/png,.png" required disabled={uploading} onChange={e=>setFile(e.target.files?.[0] ?? null)} />
          <label htmlFor="upload-alt">Description accessible de l’image (alt)</label>
          <input id="upload-alt" value={alt} onChange={e=>setAlt(e.target.value)} maxLength={200} required disabled={uploading}/>
          <label htmlFor="upload-provenance">Source et droits d’utilisation</label>
          <textarea id="upload-provenance" value={provenance} onChange={e=>setProvenance(e.target.value)} maxLength={2000} rows={3} required disabled={uploading}/>
          {uploadError ? <p role="alert">{uploadError}</p> : null}
          {uploadMessage ? <p role="status">{uploadMessage}</p> : null}
          <div className="actions"><button type="submit" className="btn" disabled={!file || !uploadChosen || !alt.trim() || !provenance.trim() || uploading || render.isPending}>{uploading ? "Import…" : "Déposer le visuel"}</button></div>
        </form>
      ) : null}
      {writer ? (
        <form className="stack" onSubmit={submit} aria-busy={render.isPending} aria-labelledby="render-form-title">
          <h3 id="render-form-title">Rendre un visuel</h3>
          <p className="muted">Titre : {taskTitle}. Le logo et les couleurs viennent du kit de marque approuvé du produit.</p>
          {render.isError ? <ErrorState error={render.error} /> : null}
          {formats.isError ? <ErrorState error={formats.error} /> : null}
          <div className="form-row">
            <div className="stack">
              <label htmlFor="visual-format">Format</label>
              <select id="visual-format" value={chosen} onChange={(e) => setFormatId(e.target.value)} disabled={!formats.data}>
                {(formats.data ?? []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} · {f.width}×{f.height}
                  </option>
                ))}
              </select>
            </div>
            <div className="stack">
              <label htmlFor="visual-subtitle">Accroche (facultatif)</label>
              <input id="visual-subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={200} />
            </div>
          </div>
          <div className="actions">
            <button type="submit" className="btn" disabled={render.isPending || uploading || !chosen}>
              {render.isPending ? "Rendu…" : "Rendre le visuel"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function VisualCard({ visual, writer, discard, busy }: { visual: VisualAsset; writer: boolean; discard: () => void; busy: boolean }) {
  const blob = useBlobUrl(`/visuals/${visual.id}/file`);
  const name = `${visual.formatId} · variante ${visual.variant}`;
  return (
    <li className="visual-card">
      <figure>
        {blob.data ? (
          <img src={blob.data} alt={`${visual.title}${visual.subtitle ? `, ${visual.subtitle}` : ""}`} width={visual.width} height={visual.height} />
        ) : (
          <div className="visual-placeholder" style={{ aspectRatio: `${visual.width} / ${visual.height}` }} aria-hidden="true" />
        )}
        <figcaption className="muted">
          {name} · {visual.width}×{visual.height}
        </figcaption>
      </figure>
      {visual.renderer === "upload-png@1" ? <p className="muted">Visuel externe · {visual.brief}</p> : null}
      {writer ? (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={discard} aria-label={`Écarter ${name}`}>
          Écarter
        </button>
      ) : null}
    </li>
  );
}
