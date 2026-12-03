import { z } from "zod";
import type { ListQuery, Radar, RadarTopic } from "../types.ts";
import { UpstreamError, defaultFetch } from "../upstream.ts";

const Run = z.object({
  id: z.uuid(),
  vertical_key: z.string(),
  status: z.literal("CANDIDATE"),
  topic_title: z.string().trim().min(1).max(2000),
  topic_decision: z.literal("PROPOSE"),
  topic_proposed_angle: z.string().nullish(),
  topic_proposed_format: z.string().nullish(),
  topic_composite_score: z.number().nullish(),
  topic_source_urls: z.array(z.string()).max(1000),
  pending_gate: z.literal("A"),
  created_at: z.string().refine(v => Number.isFinite(Date.parse(v))),
  updated_at: z.string().refine(v => Number.isFinite(Date.parse(v))),
});
const MAX_BYTES = 1024 * 1024;
export type EditorialOsRadarOptions = {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  vertical: string;
  fetch?: typeof fetch;
};

export class EditorialOsRadar implements Radar {
  readonly name = "editorial-os-radar";
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly vertical: string;

  constructor(options: EditorialOsRadarOptions) {
    const url = new URL(options.baseUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new UpstreamError(this.name, "Expected an HTTPS service origin");
    if (!options.clientId.trim() || !options.clientSecret.trim() || !options.vertical.trim()) throw new UpstreamError(this.name, "Missing dedicated Access configuration");
    this.base = url.origin;
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.vertical = options.vertical;
    this.fetchImpl = options.fetch ?? defaultFetch;
  }

  async listProposals(query: ListQuery): Promise<RadarTopic[]> {
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const params = new URLSearchParams({vertical: this.vertical, limit: String(limit)});
    if (query.since) params.set("updated_after", query.since);
    let payload: unknown;
    try {
      const res = await this.fetchImpl(`${this.base}/api/operator/radar/proposals?${params}`, {
        method: "GET",
        headers: {accept:"application/json", "CF-Access-Client-Id":this.clientId, "CF-Access-Client-Secret":this.clientSecret},
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new UpstreamError(this.name, `HTTP ${res.status}`, res.status);
      if (!res.headers.get("content-type")?.toLowerCase().includes("application/json") || !res.body) throw new UpstreamError(this.name, "Expected JSON proposal inventory");
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8", {fatal:true, ignoreBOM:false});
      let bytes = 0;
      let raw = "";
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.length;
          if (bytes > MAX_BYTES) throw new UpstreamError(this.name, "Proposal response exceeds size limit");
          raw += decoder.decode(part.value, {stream:true});
        }
        payload = JSON.parse(raw + decoder.decode());
      } finally {
        await reader.cancel().catch(()=>undefined);
        reader.releaseLock();
      }
    } catch (e) {
      if (e instanceof UpstreamError) throw e;
      throw new UpstreamError(this.name, "Proposal read failed");
    }
    const parsed = z.array(Run).max(limit).safeParse(payload);
    if (!parsed.success) throw new UpstreamError(this.name, "Unexpected proposal response");
    const since = query.since ? Date.parse(query.since) : -Infinity;
    if (parsed.data.some(r => r.vertical_key !== this.vertical || Date.parse(r.updated_at) < since)) throw new UpstreamError(this.name, "Proposal outside requested scope");
    return [...new Map(parsed.data.map(r => [r.id, {
      externalRef:r.id,
      title:r.topic_title,
      angle:r.topic_proposed_angle ?? null,
      format:r.topic_proposed_format ?? null,
      vertical:r.vertical_key,
      score:r.topic_composite_score ?? null,
      sources:[...new Set(r.topic_source_urls.filter(s => {
        try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password; }
        catch { return false; }
      }))],
      observedAt:r.created_at,
      updatedAt:r.updated_at,
    }])).values()];
  }
}
