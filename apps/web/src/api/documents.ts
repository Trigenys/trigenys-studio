import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { API_URL, ApiError, api, unwrap } from "./client";

// Document library (screen 19). The server owns scope, versioning and
// deduplication: the client only sends files and reads what was kept.
export type LibraryDocument = components["schemas"]["Document"];
export type DocumentDetail = components["schemas"]["DocumentDetail"];
export type DocumentVersion = components["schemas"]["DocumentVersion"];
export type DocumentCategory = LibraryDocument["category"];
export type DocumentStatus = NonNullable<LibraryDocument["status"]>;
export type DocumentUpdate = components["schemas"]["UpdateDocument"];
export type DirectoryMember = components["schemas"]["DirectoryMember"];

export const DOCUMENT_CATEGORIES: Record<DocumentCategory, string> = {
  product_sheet: "Fiches produits",
  specification: "Spécifications",
  financial: "Finance",
  legal: "Juridique",
  other: "Autres",
};

export const DOCUMENT_STATUSES: Record<DocumentStatus, string> = {
  draft: "Brouillon",
  in_review: "En revue",
  approved: "Approuvé",
  obsolete: "Obsolète",
};

/** Longest reference the API accepts. */
export const MAX_REFERENCE = 60;
/** Largest file the API accepts, decoded. */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** The server returns at most this many documents per query. */
export const DOCUMENT_PAGE = 100;

// Extension first: browsers leave `type` empty for Markdown and vary on CSV.
const MIME_BY_EXTENSION = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  txt: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  markdown: "text/markdown",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;
type UploadMime = (typeof MIME_BY_EXTENSION)[keyof typeof MIME_BY_EXTENSION];
export const ACCEPTED_EXTENSIONS = Object.keys(MIME_BY_EXTENSION).map((e) => `.${e}`).join(",");

export function mimeOf(file: File): UploadMime | null {
  const ext = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  return Object.hasOwn(MIME_BY_EXTENSION, ext) ? MIME_BY_EXTENSION[ext as keyof typeof MIME_BY_EXTENSION] : null;
}

/** Short, human label for a stored MIME type. */
export function formatLabel(mime: string): string {
  const found = Object.entries(MIME_BY_EXTENSION).find(([, m]) => m === mime);
  return found ? found[0].toUpperCase().replace("JPEG", "JPG").replace("MARKDOWN", "MD") : "Fichier";
}

export type UploadFile = { filename: string; mime: UploadMime; base64: string };

export async function toUploadFile(file: File): Promise<UploadFile> {
  const mime = mimeOf(file);
  if (!mime) throw new Error("unsupported");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read"));
    reader.readAsDataURL(file);
  });
  return { filename: file.name, mime, base64: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}

export type DocumentFilters = { scope: "all" | "organisation" | { productId: string }; q: string; status: DocumentStatus | null };

export const documentKeys = {
  all: ["documents"] as const,
  list: (f: DocumentFilters) => ["documents", "list", typeof f.scope === "string" ? f.scope : f.scope.productId, f.q, f.status] as const,
  detail: (id: string) => ["documents", "detail", id] as const,
};

export function useDocuments(filters: DocumentFilters) {
  return useQuery<LibraryDocument[], ApiError>({
    queryKey: documentKeys.list(filters),
    queryFn: async () => {
      const query: { limit: number; q?: string; organisation?: "true"; productId?: string; status?: DocumentStatus } = { limit: DOCUMENT_PAGE };
      if (filters.status) query.status = filters.status;
      if (filters.q.length >= 2) query.q = filters.q;
      if (filters.scope === "organisation") query.organisation = "true";
      else if (typeof filters.scope === "object") query.productId = filters.scope.productId;
      return unwrap(await api.GET("/documents", { params: { query } }));
    },
    placeholderData: (previous) => previous,
  });
}

export function useDocument(id: string | null) {
  return useQuery<DocumentDetail, ApiError>({
    queryKey: documentKeys.detail(id ?? ""),
    enabled: id !== null,
    queryFn: async () => unwrap(await api.GET("/documents/{id}", { params: { path: { id: id! } } })),
  });
}

export type CreateDocument = {
  productId: string | null;
  title: string;
  category: DocumentCategory;
  status?: DocumentStatus;
  reference?: string;
  file: UploadFile;
};

/** `key` is kept by the form for one attempt, so a retried submit replays rather than duplicates. */
export function useCreateDocument() {
  const qc = useQueryClient();
  return useMutation<DocumentDetail, ApiError, { body: CreateDocument; key: string }>({
    mutationFn: async ({ body, key }) => unwrap(await api.POST("/documents", { body, headers: { "idempotency-key": key } })),
    onSuccess: (doc) => {
      qc.setQueryData(documentKeys.detail(doc.id), doc);
      void qc.invalidateQueries({ queryKey: [...documentKeys.all, "list"] });
    },
  });
}

/** Only the fields that changed are sent; `null` clears the status or the reference. */
export function useUpdateDocument(id: string) {
  const qc = useQueryClient();
  return useMutation<DocumentDetail, ApiError, DocumentUpdate>({
    mutationFn: async (body) => unwrap(await api.PATCH("/documents/{id}", { params: { path: { id } }, body })),
    onSuccess: (doc) => {
      qc.setQueryData(documentKeys.detail(doc.id), doc);
      void qc.invalidateQueries({ queryKey: [...documentKeys.all, "list"] });
    },
  });
}

/** `created` is false when the server kept the latest version because the content was identical. */
export function useAddDocumentVersion(id: string) {
  const qc = useQueryClient();
  return useMutation<{ doc: DocumentDetail; created: boolean }, ApiError, { file: UploadFile; key: string }>({
    mutationFn: async ({ file, key }) => {
      const result = await api.POST("/documents/{id}/versions", { params: { path: { id } }, body: { file }, headers: { "idempotency-key": key } });
      return { doc: unwrap(result), created: result.response.status === 201 };
    },
    onSuccess: ({ doc }) => {
      qc.setQueryData(documentKeys.detail(doc.id), doc);
      void qc.invalidateQueries({ queryKey: [...documentKeys.all, "list"] });
    },
  });
}

/** Fetches one version with the session cookie and hands it to the browser as a download. */
export async function downloadDocumentVersion(id: string, version: DocumentVersion): Promise<void> {
  const res = await fetch(`${API_URL}/documents/${encodeURIComponent(id)}/versions/${version.n}/content`, { credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, null);
  const url = URL.createObjectURL(await res.blob());
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = version.filename;
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    // Let the browser start the download before the URL goes away.
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

/** Names of uploaders; the member directory is readable by global administrators only. */
export function useDirectoryNames(enabled: boolean) {
  return useQuery<Map<string, string>, ApiError>({
    queryKey: ["directory-members", "names"],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async () => new Map(unwrap(await api.GET("/directory/members")).map((m) => [m.userId, m.name || m.email])),
  });
}
