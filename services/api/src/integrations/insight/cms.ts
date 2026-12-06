import type { Cms, CmsArticle, CmsListQuery } from "../types.ts";
import { UpstreamError, upstreamJson, defaultFetch } from "../upstream.ts";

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
