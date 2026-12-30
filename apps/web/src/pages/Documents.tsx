import type { Me } from "@trigenys/studio-contracts";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import type { ApiError } from "../api/client";
import {
  ACCEPTED_EXTENSIONS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_PAGE,
  DOCUMENT_STATUSES,
  MAX_DOCUMENT_BYTES,
  MAX_REFERENCE,
  downloadDocumentVersion,
  formatLabel,
  mimeOf,
  toUploadFile,
  useAddDocumentVersion,
  useCreateDocument,
  useDirectoryNames,
  useDocument,
  useDocuments,
  useUpdateDocument,
  type DocumentCategory,
  type DocumentDetail,
  type DocumentFilters,
  type DocumentStatus,
  type DocumentUpdate,
  type DocumentVersion,
  type LibraryDocument,
} from "../api/documents";
import { useProducts } from "../api/queries";
import { Empty, EmptyState, ErrorState, Loading } from "../components/States";
import { DataTable, Dialog, Drawer, FilterBar, StatusBadge, Tabs, type BadgeTone, type DataColumn } from "../components/ui";

// Screen 19: the organisation's reference documents, versioned by the API.
// Organisation documents (productId null) are written by global admins only;
// product documents by admins and operators of that product.

const CATEGORY_IDS = Object.keys(DOCUMENT_CATEGORIES) as DocumentCategory[];
const isCategory = (v: string | null): v is DocumentCategory => v !== null && v in DOCUMENT_CATEGORIES;
const STATUS_IDS = Object.keys(DOCUMENT_STATUSES) as DocumentStatus[];
const isStatus = (v: string | null): v is DocumentStatus => v !== null && Object.hasOwn(DOCUMENT_STATUSES, v);
const STATUS_TONES: Record<DocumentStatus, BadgeTone> = { draft: "neutral", in_review: "warn", approved: "success", obsolete: "danger" };

/** A status the organisation never stated is said so, not guessed. */
function DocumentStatusBadge({ status }: { status: DocumentStatus | null }) {
  if (status === null) return <span className="muted doc-unstated">Non précisé</span>;
  return <StatusBadge tone={STATUS_TONES[status]}>{DOCUMENT_STATUSES[status]}</StatusBadge>;
}

const bytesFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${bytesFormat.format(n / 1024)} Ko`;
  return `${bytesFormat.format(n / (1024 * 1024))} Mo`;
}
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return settled;
}

function writeScopeOf(me: Me) {
  const globalAdmin = me.grants.some((g) => g.role === "admin" && g.productId === null);
  const globalWriter = me.grants.some((g) => (g.role === "admin" || g.role === "operator") && g.productId === null);
  const productWriter = new Set(me.grants.filter((g) => (g.role === "admin" || g.role === "operator") && g.productId !== null).map((g) => g.productId!));
  const canWrite = (productId: string | null) => (productId === null ? globalAdmin : globalWriter || productWriter.has(productId));
  return { globalAdmin, canWrite };
}

function useAuthorName(me: Me, enabled: boolean) {
  const names = useDirectoryNames(enabled);
  return (userId: string | null) => {
    if (userId === null) return "Compte supprimé";
    if (userId === me.userId) return "Vous";
    return names.data?.get(userId) ?? "Un membre de l’équipe";
  };
}

function problemMessage(error: ApiError, action: "create" | "version" | "download" | "update"): string {
  switch (error.status) {
    case 401:
      return "Votre session a expiré. Reconnectez-vous puis recommencez.";
    case 403:
      if (action === "update") return "Vous ne pouvez pas modifier ce document.";
      return action === "download" ? "Vous n’avez plus accès à ce document." : "Vous ne pouvez pas déposer de document dans ce périmètre.";
    case 404:
      return action === "create" ? "Ce produit n’existe plus. Choisissez un autre périmètre." : "Ce document ou cette version n’existe plus.";
    case 409:
      return "Cette référence désigne déjà un autre document. Choisissez-en une autre.";
    case 413:
      return "Le fichier dépasse 5 Mo, la taille maximale acceptée.";
    case 422:
      return "Le fichier est vide ou ne correspond pas à son format. Vérifiez qu’il s’ouvre correctement.";
    default:
      return `Opération impossible (${error.message}). Réessayez dans un instant.`;
  }
}

/** Client-side guard mirroring the API: format and size, before any upload. */
function fileProblem(file: File | null): string | null {
  if (!file) return null;
  if (!mimeOf(file)) return "Format non accepté. Formats acceptés : PDF, PNG, JPG, texte, CSV, Markdown, DOCX, XLSX.";
  if (file.size === 0) return "Ce fichier est vide.";
  if (file.size > MAX_DOCUMENT_BYTES) return `Ce fichier pèse ${formatBytes(file.size)} : la limite est de 5 Mo.`;
  return null;
}

export function DocumentsPage({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const products = useProducts();
  const productNames = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.name])), [products.data]);
  const { globalAdmin, canWrite } = writeScopeOf(me);
  const authorName = useAuthorName(me, globalAdmin);

  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const scopeParam = params.get("scope");
  const scope: DocumentFilters["scope"] = scopeParam === "organisation" ? "organisation" : scopeParam ? { productId: scopeParam } : "all";
  const category = isCategory(params.get("category")) ? (params.get("category") as DocumentCategory) : "all";
  const status = isStatus(params.get("status")) ? (params.get("status") as DocumentStatus) : null;
  const openId = params.get("doc");

  const docs = useDocuments({ scope, q: q.length >= 2 ? q : "", status });
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: key !== "doc" },
    );
  const docHref = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("doc", id);
    return `?${next.toString()}`;
  };

  const all = docs.data ?? [];
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of all) c.set(d.category, (c.get(d.category) ?? 0) + 1);
    return c;
  }, [all]);
  const visible = category === "all" ? all : all.filter((d) => d.category === category);
  const writableTargets = globalAdmin || (products.data ?? []).some((p) => canWrite(p.id));

  const scopeLabel = (productId: string | null) => (productId === null ? "Organisation" : (productNames.get(productId) ?? "Produit"));
  const columns: DataColumn<LibraryDocument>[] = [
    {
      id: "title",
      header: "Document",
      sortValue: (d) => d.title,
      render: (d) => (
        <div className="doc-cell">
          <Link className="doc-title-link" to={docHref(d.id)}>{d.title}</Link>
          {d.reference !== null ? <span className="doc-reference">{d.reference}</span> : null}
          <span className="doc-file">
            <span className="doc-format">{formatLabel(d.latest.mime)}</span>
            <span className="doc-filename">{d.latest.filename}</span>
            <span>{formatBytes(d.latest.bytes)}</span>
          </span>
        </div>
      ),
    },
    {
      id: "scope",
      header: "Périmètre",
      sortValue: (d) => scopeLabel(d.productId),
      render: (d) => (d.productId === null ? <StatusBadge tone="accent">Organisation</StatusBadge> : scopeLabel(d.productId)),
    },
    { id: "status", header: "Statut", sortValue: (d) => (d.status === null ? "" : DOCUMENT_STATUSES[d.status]), render: (d) => <DocumentStatusBadge status={d.status} /> },
    { id: "category", header: "Catégorie", sortValue: (d) => DOCUMENT_CATEGORIES[d.category], render: (d) => DOCUMENT_CATEGORIES[d.category] },
    { id: "version", header: "Version", numeric: true, sortValue: (d) => d.latest.n, render: (d) => <span className="doc-version">v{d.latest.n}</span> },
    { id: "updated", header: "Mis à jour", sortValue: (d) => d.updatedAt, render: (d) => <time dateTime={d.updatedAt}>{formatDate(d.updatedAt)}</time> },
    { id: "author", header: "Déposé par", render: (d) => authorName(d.latest.uploadedBy) },
  ];

  const filtered = q.length >= 2 || scope !== "all" || status !== null;
  const table = (
    <DataTable
      ariaLabel="Documents"
      columns={columns}
      rows={visible}
      rowKey={(d) => d.id}
      stackable
      emptyLabel={
        filtered || category !== "all" ? (
          "Aucun document ne correspond à ces filtres."
        ) : (
          <EmptyState
            title="La bibliothèque est vide"
            description={writableTargets ? "Déposez une fiche produit, une spécification ou une pièce contractuelle : chaque dépôt est versionné." : "Aucun document n’a encore été déposé dans votre périmètre."}
          />
        )
      }
    />
  );

  return (
    <>
      <div className="page-head">
        <div className="stack" style={{ gap: 4 }}>
          <p className="eyebrow" style={{ margin: 0 }}>Savoirs</p>
          <h1 className="page-title">Bibliothèque documentaire</h1>
          <p className="muted" style={{ margin: 0 }}>Les documents de référence de l’organisation et de vos produits, versionnés à chaque dépôt.</p>
        </div>
        {writableTargets ? (
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            Ajouter un document
          </button>
        ) : null}
      </div>

      {notice ? <p className="doc-notice" role="status">{notice}</p> : null}

      <FilterBar ariaLabel="Filtrer les documents" className="doc-filters">
        <div className="stack doc-search">
          <label htmlFor="doc-q">Rechercher</label>
          <input id="doc-q" type="search" placeholder="Titre, référence ou nom de fichier" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} />
        </div>
        <div className="stack">
          <label htmlFor="doc-scope">Périmètre</label>
          <select id="doc-scope" value={scope === "all" ? "" : scope === "organisation" ? "organisation" : scope.productId} onChange={(e) => setParam("scope", e.target.value || null)}>
            <option value="">Tout mon périmètre</option>
            <option value="organisation">Organisation</option>
            {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="stack">
          <label htmlFor="doc-status">Statut</label>
          <select id="doc-status" value={status ?? ""} onChange={(e) => setParam("status", e.target.value || null)}>
            <option value="">Tous les statuts</option>
            {STATUS_IDS.map((s) => <option key={s} value={s}>{DOCUMENT_STATUSES[s]}</option>)}
          </select>
        </div>
      </FilterBar>
      {search.trim().length === 1 ? <p className="doc-hint">Saisissez au moins 2 caractères pour lancer la recherche.</p> : null}

      {docs.isPending ? <Loading label="Chargement des documents…" /> : null}
      {docs.isError ? <ErrorState error={docs.error} retry={() => void docs.refetch()} /> : null}
      {docs.data ? (
        <>
          <Tabs
            ariaLabel="Catégories de documents"
            activeId={category}
            onChange={(id) => setParam("category", id === "all" ? null : id)}
            tabs={[
              { id: "all", label: "Tous", badge: all.length, content: category === "all" ? table : null },
              ...CATEGORY_IDS.map((c) => ({ id: c, label: DOCUMENT_CATEGORIES[c], badge: counts.get(c) ?? 0, content: category === c ? table : null })),
            ]}
          />
          {all.length >= DOCUMENT_PAGE ? (
            <p className="doc-hint">Les {DOCUMENT_PAGE} documents les plus récents sont affichés. Affinez la recherche ou le périmètre pour retrouver les autres.</p>
          ) : null}
        </>
      ) : null}

      <Drawer open={openId !== null} onClose={() => setParam("doc", null)} title="Document" className="doc-drawer">
        {openId ? <DocumentPanel id={openId} canWrite={canWrite} scopeLabel={scopeLabel} authorName={authorName} /> : null}
      </Drawer>

      {creating ? (
        <CreateDocumentDialog
          globalAdmin={globalAdmin}
          canWrite={canWrite}
          products={(products.data ?? []).map((p) => ({ id: p.id, name: p.name }))}
          defaultScope={typeof scope === "object" ? scope.productId : scope === "organisation" ? null : undefined}
          onClose={() => setCreating(false)}
          onCreated={(doc) => {
            setCreating(false);
            setNotice(`« ${doc.title} » ajouté à la bibliothèque (version 1).`);
            setParam("doc", doc.id);
          }}
        />
      ) : null}
    </>
  );
}

function DownloadButton({ docId, version, label }: { docId: string; version: DocumentVersion; label: string }) {
  const [state, setState] = useState<"idle" | "busy" | { error: string }>("idle");
  return (
    <span className="doc-download">
      <button
        type="button"
        className="btn btn-sm"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            await downloadDocumentVersion(docId, version);
            setState("idle");
          } catch (e) {
            setState({ error: problemMessage(e as ApiError, "download") });
          }
        }}
      >
        {state === "busy" ? "Téléchargement…" : label}
      </button>
      {typeof state === "object" ? <span className="doc-error" role="alert">{state.error}</span> : null}
    </span>
  );
}

function DocumentPanel({
  id,
  canWrite,
  scopeLabel,
  authorName,
}: {
  id: string;
  canWrite: (productId: string | null) => boolean;
  scopeLabel: (productId: string | null) => string;
  authorName: (userId: string | null) => string;
}) {
  const doc = useDocument(id);
  if (doc.isPending) return <Loading label="Chargement du document…" />;
  if (doc.isError) return doc.error.status === 404 ? <Empty>Ce document n’existe plus ou n’est pas dans votre périmètre.</Empty> : <ErrorState error={doc.error} retry={() => void doc.refetch()} />;
  const d = doc.data;
  const history = [...d.versions].sort((a, b) => b.n - a.n);
  return (
    <div className="doc-panel">
      <div className="stack" style={{ gap: 4 }}>
        <h3 className="doc-panel-title">{d.title}</h3>
        <p className="muted" style={{ margin: 0 }}>
          {scopeLabel(d.productId)} · {DOCUMENT_CATEGORIES[d.category]}
        </p>
      </div>

      <DocumentRecord key={d.id} doc={d} editable={canWrite(d.productId)} />

      <section className="doc-current" aria-labelledby={`doc-current-${d.id}`}>
        <h4 id={`doc-current-${d.id}`} className="doc-section-title">Version en cours · v{d.latest.n}</h4>
        <p className="doc-file">
          <span className="doc-format">{formatLabel(d.latest.mime)}</span>
          <span className="doc-filename">{d.latest.filename}</span>
          <span>{formatBytes(d.latest.bytes)}</span>
        </p>
        <p className="muted doc-meta">
          Déposée par {authorName(d.latest.uploadedBy)} le <time dateTime={d.latest.createdAt}>{formatDate(d.latest.createdAt)}</time>
        </p>
        <p className="muted doc-meta" title={d.latest.sha256}>
          Empreinte SHA-256 <code>{d.latest.sha256.slice(0, 12)}…</code>
        </p>
        <DownloadButton docId={d.id} version={d.latest} label="Télécharger" />
      </section>

      {canWrite(d.productId) ? <NewVersionForm doc={d} /> : null}

      <section aria-labelledby={`doc-history-${d.id}`}>
        <h4 id={`doc-history-${d.id}`} className="doc-section-title">Historique · {d.versions.length} version{d.versions.length > 1 ? "s" : ""}</h4>
        <ol className="doc-history">
          {history.map((v) => (
            <li key={v.n} aria-current={v.n === d.latest.n ? "true" : undefined}>
              <span className="doc-version">v{v.n}</span>
              <span className="doc-history-body">
                <span className="doc-filename">{v.filename}</span>
                <span className="muted">
                  {formatBytes(v.bytes)} · {authorName(v.uploadedBy)} · <time dateTime={v.createdAt}>{formatDate(v.createdAt)}</time>
                </span>
              </span>
              <DownloadButton docId={d.id} version={v} label={`Télécharger v${v.n}`} />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function DocumentRecord({ doc, editable }: { doc: DocumentDetail; editable: boolean }) {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <section className="doc-record" aria-label="Fiche du document">
      {editing ? (
        <DocumentRecordForm
          doc={doc}
          onClose={(done) => {
            setEditing(false);
            setSaved(done);
          }}
        />
      ) : (
        <>
          <dl className="doc-record-facts">
            <div>
              <dt>Statut</dt>
              <dd><DocumentStatusBadge status={doc.status} /></dd>
            </div>
            <div>
              <dt>Référence</dt>
              <dd>{doc.reference === null ? <span className="muted">Non précisé</span> : <span className="doc-reference">{doc.reference}</span>}</dd>
            </div>
          </dl>
          {editable ? (
            <div className="actions">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSaved(false);
                  setEditing(true);
                }}
              >
                Modifier la fiche
              </button>
            </div>
          ) : null}
        </>
      )}
      <p className="doc-status" role="status">{saved ? "Fiche enregistrée." : null}</p>
    </section>
  );
}

function DocumentRecordForm({ doc, onClose }: { doc: DocumentDetail; onClose: (saved: boolean) => void }) {
  const update = useUpdateDocument(doc.id);
  const ids = { title: useId(), category: useId(), status: useId(), reference: useId(), referenceError: useId() };
  const [title, setTitle] = useState(doc.title);
  const [category, setCategory] = useState<DocumentCategory>(doc.category);
  const [status, setStatus] = useState<DocumentStatus | "">(doc.status ?? "");
  const [reference, setReference] = useState(doc.reference ?? "");

  const changes: DocumentUpdate = {};
  if (title.trim() !== doc.title) changes.title = title.trim();
  if (category !== doc.category) changes.category = category;
  if ((status || null) !== doc.status) changes.status = status || null;
  if ((reference.trim() || null) !== doc.reference) changes.reference = reference.trim() || null;
  const ready = title.trim().length > 0 && Object.keys(changes).length > 0;
  const taken = update.error?.status === 409;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    update.mutate(changes, { onSuccess: () => onClose(true) });
  };

  return (
    <form className="doc-form" onSubmit={onSubmit} noValidate>
      <div className="stack">
        <label htmlFor={ids.title}>Titre</label>
        <input id={ids.title} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="form-row">
        <div className="stack">
          <label htmlFor={ids.category}>Catégorie</label>
          <select id={ids.category} value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)}>
            {CATEGORY_IDS.map((c) => <option key={c} value={c}>{DOCUMENT_CATEGORIES[c]}</option>)}
          </select>
        </div>
        <div className="stack">
          <label htmlFor={ids.status}>Statut</label>
          <select id={ids.status} value={status} onChange={(e) => setStatus(e.target.value as DocumentStatus | "")}>
            <option value="">Non précisé</option>
            {STATUS_IDS.map((s) => <option key={s} value={s}>{DOCUMENT_STATUSES[s]}</option>)}
          </select>
        </div>
      </div>
      <div className="stack">
        <label htmlFor={ids.reference}>Référence</label>
        <input
          id={ids.reference}
          value={reference}
          maxLength={MAX_REFERENCE}
          aria-invalid={taken ? true : undefined}
          aria-describedby={taken ? ids.referenceError : undefined}
          onChange={(e) => {
            setReference(e.target.value);
            update.reset();
          }}
        />
        {taken ? <p id={ids.referenceError} className="doc-error" role="alert">{problemMessage(update.error!, "update")}</p> : null}
      </div>
      {update.isError && !taken ? <p className="doc-error" role="alert">{problemMessage(update.error, "update")}</p> : null}
      <div className="actions doc-form-actions">
        <button type="button" className="btn btn-sm" onClick={() => onClose(false)}>Annuler</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || update.isPending}>
          {update.isPending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}

function NewVersionForm({ doc }: { doc: DocumentDetail }) {
  const add = useAddDocumentVersion(doc.id);
  const inputId = useId();
  const errorId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [result, setResult] = useState<string | null>(null);
  const problem = fileProblem(file);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file || problem) return;
    setResult(null);
    const form = e.currentTarget;
    add.mutate(
      { file: await toUploadFile(file), key },
      {
        onSuccess: ({ doc: next, created }) => {
          setResult(created ? `Version ${next.latest.n} ajoutée.` : `Contenu identique à la version ${next.latest.n} : aucune nouvelle version n’a été créée.`);
          setFile(null);
          setKey(crypto.randomUUID());
          form.reset();
        },
      },
    );
  };

  return (
    <section className="doc-upload" aria-labelledby={`${inputId}-title`}>
      <h4 id={`${inputId}-title`} className="doc-section-title">Déposer une nouvelle version</h4>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <label htmlFor={inputId}>Fichier (5 Mo maximum)</label>
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? errorId : undefined}
          disabled={add.isPending}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setKey(crypto.randomUUID());
            setResult(null);
            add.reset();
          }}
        />
        {problem ? <p id={errorId} className="doc-error">{problem}</p> : null}
        <div className="actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={!file || !!problem || add.isPending}>
            {add.isPending ? "Envoi…" : "Déposer la version"}
          </button>
        </div>
        <p className="doc-status" role="status">{result}</p>
        {add.isError ? <p className="doc-error" role="alert">{problemMessage(add.error, "version")}</p> : null}
      </form>
    </section>
  );
}

function CreateDocumentDialog({
  globalAdmin,
  canWrite,
  products,
  defaultScope,
  onClose,
  onCreated,
}: {
  globalAdmin: boolean;
  canWrite: (productId: string | null) => boolean;
  products: { id: string; name: string }[];
  defaultScope: string | null | undefined;
  onClose: () => void;
  onCreated: (doc: DocumentDetail) => void;
}) {
  const create = useCreateDocument();
  const ids = { scope: useId(), title: useId(), category: useId(), status: useId(), reference: useId(), file: useId(), fileError: useId() };
  const targets = [...(globalAdmin ? [{ id: "", name: "Organisation (tous les produits)" }] : []), ...products.filter((p) => canWrite(p.id))];
  const initialScope = defaultScope === null ? (globalAdmin ? "" : targets[0]?.id) : defaultScope && canWrite(defaultScope) ? defaultScope : targets[0]?.id;
  const [scope, setScope] = useState(initialScope ?? "");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("other");
  const [status, setStatus] = useState<DocumentStatus | "">("");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  // One key per distinct payload: a retried submit replays, an edited form is a new request.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const edited = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setKey(crypto.randomUUID());
    create.reset();
  };
  const problem = fileProblem(file);
  const ready = !!file && !problem && title.trim().length > 0 && targets.some((t) => t.id === scope);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !file) return;
    create.mutate(
      {
        body: {
          productId: scope === "" ? null : scope,
          title: title.trim(),
          category,
          ...(status ? { status } : {}),
          ...(reference.trim() ? { reference: reference.trim() } : {}),
          file: await toUploadFile(file),
        },
        key,
      },
      { onSuccess: onCreated },
    );
  };

  return (
    <Dialog open onClose={onClose} title="Ajouter un document" className="doc-dialog">
      <form className="doc-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={ids.file}>Fichier</label>
          <input
            id={ids.file}
            type="file"
            accept={ACCEPTED_EXTENSIONS}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? ids.fileError : `${ids.file}-hint`}
            onChange={(e) => {
              const next = e.target.files?.[0] ?? null;
              edited(setFile)(next);
              if (next && !title.trim()) setTitle(next.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
            }}
          />
          {problem ? (
            <p id={ids.fileError} className="doc-error">{problem}</p>
          ) : (
            <p id={`${ids.file}-hint`} className="doc-hint">PDF, PNG, JPG, texte, CSV, Markdown, DOCX ou XLSX · 5 Mo maximum.</p>
          )}
        </div>
        <div className="stack">
          <label htmlFor={ids.title}>Titre</label>
          <input id={ids.title} value={title} maxLength={200} onChange={(e) => edited(setTitle)(e.target.value)} />
        </div>
        <div className="form-row">
          <div className="stack">
            <label htmlFor={ids.scope}>Périmètre</label>
            <select id={ids.scope} value={scope} onChange={(e) => edited(setScope)(e.target.value)}>
              {targets.map((t) => <option key={t.id || "organisation"} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="stack">
            <label htmlFor={ids.category}>Catégorie</label>
            <select id={ids.category} value={category} onChange={(e) => edited(setCategory)(e.target.value as DocumentCategory)}>
              {CATEGORY_IDS.map((c) => <option key={c} value={c}>{DOCUMENT_CATEGORIES[c]}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="stack">
            <label htmlFor={ids.status}>Statut (facultatif)</label>
            <select id={ids.status} value={status} onChange={(e) => edited(setStatus)(e.target.value as DocumentStatus | "")}>
              <option value="">Non précisé</option>
              {STATUS_IDS.map((s) => <option key={s} value={s}>{DOCUMENT_STATUSES[s]}</option>)}
            </select>
          </div>
          <div className="stack">
            <label htmlFor={ids.reference}>Référence (facultative)</label>
            <input id={ids.reference} value={reference} maxLength={MAX_REFERENCE} aria-invalid={create.error?.status === 409 ? true : undefined} onChange={(e) => edited(setReference)(e.target.value)} />
          </div>
        </div>
        {!globalAdmin ? <p className="doc-hint">Les documents d’organisation sont déposés par l’administration.</p> : null}
        {create.isError ? <p className="doc-error" role="alert">{problemMessage(create.error, "create")}</p> : null}
        <div className="actions doc-form-actions">
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={!ready || create.isPending}>
            {create.isPending ? "Envoi…" : "Ajouter"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
