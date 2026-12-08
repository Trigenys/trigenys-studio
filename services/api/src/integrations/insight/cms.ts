import { sendBlockedReservation, type BlockedHandoff } from "./blocked-reservation.ts";
import { sha256Text, stableStringify } from "../../visuals/canonical.ts";
import type { Cms, CmsArticle, CmsListQuery, CmsRevisionManifest, CmsSocialInventory } from "../types.ts";
import { UpstreamError, upstreamJson, defaultFetch } from "../upstream.ts";
import { readInsightSocialInventory } from "./social-inventory.ts";

// Trigenys Insight CMS, read through its automation endpoint
// (`POST {base}/api/editorial-os`, operation "list-posts", service bearer).
// The endpoint has no "updated after" filter: the sync asks for the most
// recently updated posts and follows pagination when filtering removes rows.

type PostSummary = {
  id: number;
  slug: string;
  title: string | null;
  excerpt?: string | null;
  status: "DRAFT" | "PUBLISHED";
  isPublic?: boolean;
  updatedAt: string;
  publishedAt?: string | null;
  translationPresent?: boolean;
};

type ListPostsResponse = { ok: boolean; docs: PostSummary[]; hasNextPage?: boolean };

export type InsightCmsOptions = {
  baseUrl: string;
  token: string;
  locale?: string;
  fetch?: typeof fetch;
};

export class InsightCms implements Cms {
  readonly name = "insight-cms";
  private readonly base: string;
  private readonly locale: string;
  private readonly fetchImpl: typeof fetch;

  private readonly token: string;

  constructor(options: InsightCmsOptions) {
    this.token = options.token;
    const base = new URL(options.baseUrl);
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash || base.pathname !== "/") {
      throw new Error("Insight CMS requires a credential-free HTTPS origin");
    }
    this.base = base.origin;
    this.locale = options.locale ?? "fr";
    this.fetchImpl = options.fetch ?? defaultFetch;
  }

  async reserveBlockedSocialIntent(handoff: BlockedHandoff) {
    return sendBlockedReservation(this.base,this.fetchImpl,handoff);
  }

  async listSocialExports(): Promise<CmsSocialInventory> {
    return readInsightSocialInventory(this.base, this.token, this.fetchImpl);
  }

  async getRevisionManifest(postId: number): Promise<CmsRevisionManifest> {
    return this.readRevisionManifest(postId, "latest");
  }

  async getPublishedRevisionManifest(postId: number): Promise<CmsRevisionManifest> {
    return this.readRevisionManifest(postId, "published");
  }

  private async readRevisionManifest(postId: number, version: "latest" | "published"): Promise<CmsRevisionManifest> {
    if (!Number.isSafeInteger(postId) || postId < 1) throw new UpstreamError(this.name, "Invalid post identity");
    const result = await upstreamJson<unknown>(this.name, this.fetchImpl, `${this.base}/api/editorial-os`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ operation: "get-revision-manifest", postId, version }),
    });
    const row = result as Partial<CmsRevisionManifest> & { ok?: boolean; version?: string; publicationAuthorization?: boolean };
    const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
    if (!row || row.ok !== true || row.postId !== postId || row.version !== version ||
        row.algorithm !== "insight-post-document-v1-sha256" || row.publicationAuthorization !== false ||
        !digest(row.documentHash) || !digest(row.localeHashes?.fr) || !digest(row.localeHashes?.en) ||
        (row.status !== "draft" && row.status !== "published"))
      throw new UpstreamError(this.name, "Invalid revision manifest");
    if (version === "published" && (row.status !== "published" ||
        row.documentHash !== await sha256Text(stableStringify({algorithm:row.algorithm,postId,localeHashes:row.localeHashes}))))
      throw new UpstreamError(this.name, "Invalid published revision manifest");
    return { postId, algorithm: row.algorithm, documentHash: row.documentHash, localeHashes: row.localeHashes,
      status: row.status, reviewUrl: `${this.base}/admin/collections/posts/${postId}` };
  }

  async listArticles(query: CmsListQuery): Promise<CmsArticle[]> {
    const locale = query.locale ?? this.locale;
    const limit = Math.min(Math.max(query.limit, 1), 200);
    const pageSize = Math.min(limit, 100);
    const since = query.since ? Date.parse(query.since) : Number.NEGATIVE_INFINITY;
    const result: CmsArticle[] = [];
    const seen = new Set<string>();
    const signal = AbortSignal.timeout(15_000);
    // Fixed page size: changing it mid-scan would skip or repeat upstream rows.
    // Bound the scan to protect the Worker and fail explicitly if it cannot finish.
    for (let page = 1; page <= 10; page += 1) {
      const body = await upstreamJson<ListPostsResponse>(this.name, this.fetchImpl, `${this.base}/api/editorial-os`, {
        method: "POST",
        // Workers supports manual redirects across compatibility dates. The shared
        // upstreamJson rejects every non-2xx response, including redirects.
        redirect: "manual",
        signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ operation: "list-posts", locale, status: "ANY", sort: "-updatedAt", page, limit: pageSize }),
      });
      if (!body.ok || !Array.isArray(body.docs)) throw new UpstreamError(this.name, "Unexpected list-posts response");
      for (const d of body.docs) {
        if (d.translationPresent === false || !d.title?.trim() || !Number.isFinite(Date.parse(d.updatedAt)) || Date.parse(d.updatedAt) < since) continue;
        const externalRef = `${d.id}:${locale}`;
        if (seen.has(externalRef)) continue;
        seen.add(externalRef);
        result.push({
          externalRef,
          locale,
          title: d.title,
          excerpt: d.excerpt ?? "",
          status: d.status === "PUBLISHED" ? "published" : "draft",
          ...(typeof d.isPublic === "boolean" ? { isPublic: d.isPublic } : {}),
          // Latest saved status and public visibility are separate upstream facts.
          url: d.status === "PUBLISHED" && d.isPublic !== false ? `${this.base}/${locale}/posts/${encodeURIComponent(d.slug)}` : null,
          publishedAt: d.publishedAt ?? null,
          updatedAt: d.updatedAt,
        });
        if (result.length === limit) return result;
      }
      if (!body.hasNextPage || body.docs.some((d) => Date.parse(d.updatedAt) < since)) return result;
      if (!body.docs.length) throw new UpstreamError(this.name, "Empty page with continuation");
    }
    throw new UpstreamError(this.name, "CMS scan exceeded the safe page limit");
  }
}
