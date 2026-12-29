import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audited } from "../auth/audit.ts";
import { authorize } from "../auth/middleware.ts";
import { decide, readableProducts } from "../auth/rbac.ts";
import type { Db } from "../db/client.ts";
import { DOCUMENT_CATEGORIES, DOCUMENT_STATUSES, document, documentVersion, product } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { idempotent } from "../idempotency.ts";
import { ProblemError } from "../problem.ts";
import { fromBase64, sha256Bytes } from "../visuals/canonical.ts";
import { idempotencyHeader, jsonBody, problemResponse, security } from "./tasks.ts";

// Temporary local implementation of the document library (GAP-09) on the
// MediaStore port. Trigenys Storage is the intended home once qualified; the
// API contract below is meant to survive that swap.
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const startsWith = (bytes: Uint8Array, magic: number[]) => bytes.length > magic.length && magic.every((b, i) => bytes[i] === b);
const isText = (bytes: Uint8Array) => {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

// Each allowed type is checked structurally so a declared type cannot hide another format.
const DOCUMENT_TYPES: Record<string, (bytes: Uint8Array) => boolean> = {
  "application/pdf": (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]),
  "image/png": (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47]),
  "image/jpeg": (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  "text/plain": isText,
  "text/csv": isText,
  "text/markdown": isText,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (b) => startsWith(b, ZIP),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": (b) => startsWith(b, ZIP),
};

const FileSchema = z.object({
  filename: z.string().trim().min(1).max(200).regex(/^[^/\\\0]+$/, "No path separators"),
  mime: z.enum(Object.keys(DOCUMENT_TYPES) as [string, ...string[]]),
  base64: z.string().min(1).openapi({ description: `File content, base64; at most ${DOCUMENT_MAX_BYTES} bytes decoded` }),
});

const VersionSchema = z
  .object({
    n: z.number().int(),
    filename: z.string(),
    mime: z.string(),
    bytes: z.number().int(),
    sha256: z.string(),
    uploadedBy: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi("DocumentVersion");

const DocumentSchema = z
  .object({
    id: z.uuid(),
    productId: z.string().nullable().openapi({ description: "null: organisation-wide document" }),
    title: z.string(),
    category: z.enum(DOCUMENT_CATEGORIES),
    status: z.enum(DOCUMENT_STATUSES).nullable().openapi({ description: "null: never stated (documents created before this field)" }),
    reference: z.string().nullable().openapi({ description: "Reference chosen by the organisation, unique in the library" }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    latest: VersionSchema,
  })
  .openapi("Document");

const DocumentDetailSchema = DocumentSchema.extend({ versions: z.array(VersionSchema) }).openapi("DocumentDetail");

type DocRow = typeof document.$inferSelect;
type VersionRow = typeof documentVersion.$inferSelect;

const serialiseVersion = (v: VersionRow) => ({
  n: v.n,
  filename: v.filename,
  mime: v.mime,
  bytes: v.bytes,
  sha256: v.sha256,
  uploadedBy: v.uploadedBy,
  createdAt: v.createdAt.toISOString(),
});

const serialise = (d: DocRow, latest: VersionRow) => ({
  id: d.id,
  productId: d.productId,
  title: d.title,
  category: d.category,
  status: d.status,
  reference: d.reference,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
  latest: serialiseVersion(latest),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function documentOr404(db: Db, id: string): Promise<DocRow> {
  const [row] = UUID.test(id) ? await db.select().from(document).where(eq(document.id, id)) : [];
  if (!row) throw new ProblemError(404, "Unknown document");
  return row;
}

const documentResource = async (c: Context<AppEnv>) => {
  const row = await documentOr404(c.var.db, c.req.param("id") ?? "");
  return { type: "document" as const, id: row.id, productId: row.productId };
};

async function decodeFile(file: z.infer<typeof FileSchema>) {
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(file.base64);
  } catch {
    throw new ProblemError(422, "File is not valid base64");
  }
  if (bytes.length > DOCUMENT_MAX_BYTES) throw new ProblemError(413, "File too large", { detail: `${bytes.length} bytes, maximum ${DOCUMENT_MAX_BYTES}` });
  if (bytes.length === 0 || !DOCUMENT_TYPES[file.mime]!(bytes)) throw new ProblemError(422, "File does not match its declared type", { detail: file.mime });
  const sha256 = await sha256Bytes(bytes);
  return { bytes, sha256, storageKey: `documents/${sha256}` };
}

const idParams = z.object({ id: z.uuid() });

const referenceInput = z.string().trim().min(1).max(60);

const UpdateDocumentSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    category: z.enum(DOCUMENT_CATEGORIES).optional(),
    status: z.enum(DOCUMENT_STATUSES).nullable().optional(),
    reference: referenceInput.nullable().optional().openapi({ description: "null removes the reference" }),
  })
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change")
  .openapi("UpdateDocument");

// The unique index is the guarantee; its violation becomes a 409 naming the reference.
async function uniqueReference<T>(reference: string | null | undefined, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    for (let e: unknown = error; e instanceof Error; e = e.cause) {
      if (e.message.includes("document_reference_idx") || (e as { constraint?: string }).constraint === "document_reference_idx") {
        throw new ProblemError(409, "Reference already used", { detail: `"${reference}" names another document` });
      }
    }
    throw error;
  }
}

const listRoute = createRoute({
  method: "get",
  path: "/documents",
  tags: ["documents"],
  summary: "Search the document library (organisation documents plus readable products)",
  security,
  middleware: [authorize("document.read", () => ({ type: "document" }))] as const,
  request: {
    query: z.object({
      productId: z.string().min(1).optional().openapi({ description: "Restrict to one product" }),
      organisation: z.enum(["true"]).optional().openapi({ description: "Only organisation-wide documents" }),
      category: z.enum(DOCUMENT_CATEGORIES).optional(),
      status: z.enum(DOCUMENT_STATUSES).optional(),
      q: z.string().trim().min(2).max(100).optional().openapi({ description: "Matches title, reference or any file name" }),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  },
  responses: {
    200: { description: "Most recently updated first", content: { "application/json": { schema: z.array(DocumentSchema) } } },
    401: problemResponse("No valid session"),
    403: problemResponse("No role"),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/documents",
  tags: ["documents"],
  summary: "Create a document with its first version",
  security,
  middleware: [authorize("document.read", () => ({ type: "document" }))] as const,
  request: {
    headers: idempotencyHeader,
    body: jsonBody(
      z.object({
        productId: z.string().min(1).nullable().openapi({ description: "null: organisation-wide (global admin only)" }),
        title: z.string().trim().min(1).max(200),
        category: z.enum(DOCUMENT_CATEGORIES).default("other"),
        status: z.enum(DOCUMENT_STATUSES).optional(),
        reference: referenceInput.optional(),
        file: FileSchema,
      }),
    ),
  },
  responses: {
    201: { description: "Created", content: { "application/json": { schema: DocumentDetailSchema } } },
    403: problemResponse("Not allowed to write here"),
    404: problemResponse("Unknown product"),
    409: problemResponse("Reference already used"),
    413: problemResponse("File too large"),
    422: problemResponse("Invalid file"),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/documents/{id}",
  tags: ["documents"],
  summary: "One document with its version history",
  security,
  middleware: [authorize("document.read", documentResource)] as const,
  request: { params: idParams },
  responses: {
    200: { description: "Document", content: { "application/json": { schema: DocumentDetailSchema } } },
    401: problemResponse("No valid session"),
    403: problemResponse("Forbidden"),
    404: problemResponse("Unknown document"),
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/documents/{id}",
  tags: ["documents"],
  summary: "Change the title, category, status or reference (unchanged values write nothing)",
  security,
  middleware: [authorize("document.write", documentResource)] as const,
  request: { params: idParams, body: jsonBody(UpdateDocumentSchema) },
  responses: {
    200: { description: "Document", content: { "application/json": { schema: DocumentDetailSchema } } },
    400: problemResponse("Invalid request"),
    401: problemResponse("No valid session"),
    403: problemResponse("Not allowed to write here"),
    404: problemResponse("Unknown document"),
    409: problemResponse("Reference already used"),
  },
});

const addVersionRoute = createRoute({
  method: "post",
  path: "/documents/{id}/versions",
  tags: ["documents"],
  summary: "Upload a new version; uploading the current content again is a no-op",
  security,
  middleware: [authorize("document.write", documentResource)] as const,
  request: { params: idParams, headers: idempotencyHeader, body: jsonBody(z.object({ file: FileSchema })) },
  responses: {
    200: { description: "Content identical to the latest version", content: { "application/json": { schema: DocumentDetailSchema } } },
    201: { description: "New version", content: { "application/json": { schema: DocumentDetailSchema } } },
    403: problemResponse("Forbidden"),
    404: problemResponse("Unknown document"),
    413: problemResponse("File too large"),
    422: problemResponse("Invalid file"),
  },
});

const contentRoute = createRoute({
  method: "get",
  path: "/documents/{id}/versions/{n}/content",
  tags: ["documents"],
  summary: "Download one version",
  security,
  middleware: [authorize("document.read", documentResource)] as const,
  request: { params: z.object({ id: z.uuid(), n: z.coerce.number().int().min(1) }) },
  responses: {
    200: { description: "File bytes", content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } } },
    404: problemResponse("Unknown document or version"),
  },
});

async function detailOf(db: Db, doc: DocRow) {
  const versions = await db.select().from(documentVersion).where(eq(documentVersion.documentId, doc.id)).orderBy(desc(documentVersion.n));
  return { ...serialise(doc, versions[0]!), versions: versions.map(serialiseVersion) };
}

export const documentRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const db = c.var.db;
    const q = c.req.valid("query");
    const scope = readableProducts(c.var.principal!);
    const where: (SQL | undefined)[] = [];
    if (q.organisation) where.push(isNull(document.productId));
    else if (q.productId) {
      if (scope !== null && !scope.includes(q.productId)) return c.json([], 200);
      where.push(eq(document.productId, q.productId));
    } else if (scope !== null) {
      where.push(or(isNull(document.productId), scope.length ? inArray(document.productId, scope) : sql`false`));
    }
    if (q.category) where.push(eq(document.category, q.category));
    if (q.status) where.push(eq(document.status, q.status));
    if (q.q) {
      const pattern = `%${q.q.replace(/[\\%_]/g, "\\$&")}%`;
      where.push(
        or(
          ilike(document.title, pattern),
          ilike(document.reference, pattern),
          sql`exists (select 1 from ${documentVersion} v where v.document_id = ${document.id} and v.filename ilike ${pattern})`,
        ),
      );
    }
    const docs = await db
      .select()
      .from(document)
      .where(and(...where))
      .orderBy(desc(document.updatedAt), desc(document.id))
      .limit(q.limit);
    if (!docs.length) return c.json([], 200);
    const versions = await db
      .select()
      .from(documentVersion)
      .where(inArray(documentVersion.documentId, docs.map((d) => d.id)))
      .orderBy(desc(documentVersion.n));
    const latest = new Map<string, VersionRow>();
    for (const v of versions) if (!latest.has(v.documentId)) latest.set(v.documentId, v);
    return c.json(docs.map((d) => serialise(d, latest.get(d.id)!)), 200);
  })

  .openapi(createRouteDef, async (c) => {
    const body = c.req.valid("json");
    const principal = c.var.principal!;
    const decision = decide("document.write", principal, { type: "document", productId: body.productId });
    if (!decision.allowed) throw new ProblemError(403, "Forbidden", { detail: decision.reason });
    const result = await idempotent(c, body, async () => {
      if (body.productId) {
        const [p] = await c.var.db.select({ id: product.id }).from(product).where(eq(product.id, body.productId));
        if (!p) throw new ProblemError(404, "Unknown product");
      }
      const file = await decodeFile(body.file);
      // Content-addressed, so a stored object without a row is harmless.
      await c.var.integrations.media.put(file.storageKey, file.bytes, body.file.mime);
      const created = await uniqueReference(body.reference, () => audited(
        c.var.db,
        {
          actor: principal,
          action: "document.create",
          resource: { type: "document", productId: body.productId },
          requestId: c.var.requestId,
          details: { title: body.title, category: body.category, status: body.status ?? null, reference: body.reference ?? null, filename: body.file.filename, sha256: file.sha256 },
        },
        async (tx) => {
          const [doc] = await tx
            .insert(document)
            .values({ productId: body.productId, title: body.title, category: body.category, status: body.status ?? null, reference: body.reference ?? null, createdBy: principal.userId })
            .returning();
          await tx.insert(documentVersion).values({
            documentId: doc!.id,
            n: 1,
            filename: body.file.filename,
            mime: body.file.mime,
            bytes: file.bytes.length,
            sha256: file.sha256,
            storageKey: file.storageKey,
            uploadedBy: principal.userId,
          });
          return doc!;
        },
      ));
      return { status: 201 as const, body: await detailOf(c.var.db, created) };
    });
    return c.json(result.body, result.status);
  })

  .openapi(getRoute, async (c) => c.json(await detailOf(c.var.db, await documentOr404(c.var.db, c.req.valid("param").id)), 200))

  .openapi(updateRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const current = await documentOr404(c.var.db, id);
    const changes = (["title", "category", "status", "reference"] as const)
      .filter((k) => body[k] !== undefined && body[k] !== current[k])
      .map((k) => ({ field: k, from: current[k], to: body[k] ?? null }));
    if (changes.length === 0) return c.json(await detailOf(c.var.db, current), 200);
    const updated = await uniqueReference(body.reference, () => audited(
      c.var.db,
      {
        actor: c.var.principal,
        action: "document.update",
        resource: { type: "document", id, productId: current.productId },
        requestId: c.var.requestId,
        details: { changes },
      },
      async (tx) => (await tx.update(document).set({ ...body, updatedAt: new Date() }).where(eq(document.id, id)).returning())[0]!,
    ));
    return c.json(await detailOf(c.var.db, updated), 200);
  })

  .openapi(addVersionRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const principal = c.var.principal!;
    const result = await idempotent(c, { id, ...body }, async () => {
      const doc = await documentOr404(c.var.db, id);
      const file = await decodeFile(body.file);
      await c.var.integrations.media.put(file.storageKey, file.bytes, body.file.mime);
      const outcome = await audited(
        c.var.db,
        {
          actor: principal,
          action: "document.version",
          resource: { type: "document", id, productId: doc.productId },
          requestId: c.var.requestId,
          details: { filename: body.file.filename, sha256: file.sha256 },
        },
        async (tx) => {
          await tx.select({ id: document.id }).from(document).where(eq(document.id, id)).for("update");
          const [last] = await tx.select().from(documentVersion).where(eq(documentVersion.documentId, id)).orderBy(desc(documentVersion.n)).limit(1);
          if (last?.sha256 === file.sha256) return { created: false as const, doc };
          await tx.insert(documentVersion).values({
            documentId: id,
            n: (last?.n ?? 0) + 1,
            filename: body.file.filename,
            mime: body.file.mime,
            bytes: file.bytes.length,
            sha256: file.sha256,
            storageKey: file.storageKey,
            uploadedBy: principal.userId,
          });
          const [touched] = await tx.update(document).set({ updatedAt: new Date() }).where(eq(document.id, id)).returning();
          return { created: true as const, doc: touched! };
        },
      );
      return { status: outcome.created ? (201 as const) : (200 as const), body: await detailOf(c.var.db, outcome.doc) };
    });
    return c.json(result.body, result.status);
  })

  .openapi(contentRoute, async (c) => {
    const { id, n } = c.req.valid("param");
    const [version] = await c.var.db
      .select()
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.n, n)));
    if (!version) throw new ProblemError(404, "Unknown version");
    const object = await c.var.integrations.media.get(version.storageKey);
    if (!object) throw new ProblemError(404, "File missing from the media store");
    const ascii = version.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return c.body(object.bytes as unknown as ArrayBuffer, 200, {
      "content-type": version.mime,
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(version.filename)}`,
      "cache-control": "private, max-age=31536000, immutable",
      etag: `"${version.sha256}"`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
  });
