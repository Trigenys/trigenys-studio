import { describe, expect, it } from "vitest";
import { EditorialOsRadar } from "../src/integrations/editorial-os/radar.ts";
import { HttpJsonMetrics } from "../src/integrations/http-json/metrics.ts";
import { createIntegrations, IntegrationNotAvailableError } from "../src/integrations/registry.ts";
import { InsightCms } from "../src/integrations/insight/cms.ts";
import { UpstreamError } from "../src/integrations/upstream.ts";

type Call = { url: string; init: RequestInit };
const fetchStub = (status: number, body: unknown, calls: Call[] = [], extraHeaders: Record<string, string> = {}) =>
  Object.assign(
    async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extraHeaders } });
    },
    { calls },
  ) as unknown as typeof fetch & { calls: Call[] };

describe("InsightCms", () => {
  const docs = [
    { id: 12, slug: "neon-vs-supabase", title: "Neon vs Supabase", excerpt: "Comparatif", status: "PUBLISHED", updatedAt: "2026-03-02T10:00:00Z", publishedAt: "2026-03-01T08:00:00Z" },
    { id: 13, slug: "brouillon", title: "Brouillon", excerpt: null, status: "DRAFT", updatedAt: "2026-02-20T10:00:00Z", publishedAt: null },
    { id: 14, slug: "sans-traduction", title: "Sans traduction", status: "PUBLISHED", updatedAt: "2026-02-10T10:00:00Z", translationPresent: false },
  ];

  it("asks list-posts with the service token and maps articles", async () => {
    const f = fetchStub(200, { ok: true, docs });
    const cms = new InsightCms({ baseUrl: "https://insight.example/", token: "secret", fetch: f });
    const out = await cms.listArticles({ limit: 20 });
    expect(f.calls[0]!.url).toBe("https://insight.example/api/editorial-os");
    expect(f.calls[0]!.init.redirect).toBe("manual");
    expect(f.calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect((f.calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer secret");
    expect(JSON.parse(f.calls[0]!.init.body as string)).toMatchObject({ operation: "list-posts", locale: "fr", status: "ANY", sort: "-updatedAt", limit: 20 });
    expect(out).toEqual([
      { externalRef: "12:fr", locale: "fr", title: "Neon vs Supabase", excerpt: "Comparatif", status: "published", url: "https://insight.example/fr/posts/neon-vs-supabase", publishedAt: "2026-03-01T08:00:00Z", updatedAt: "2026-03-02T10:00:00Z" },
      { externalRef: "13:fr", locale: "fr", title: "Brouillon", excerpt: "", status: "draft", url: null, publishedAt: null, updatedAt: "2026-02-20T10:00:00Z" },
    ]);
  });


  it("rejects a redirect response without issuing another request or leaking the token", async () => {
    const f = fetchStub(307, { ok: false });
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "test-only", fetch: f });
    await expect(cms.listArticles({ limit: 1 })).rejects.toThrow("HTTP 307");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.init.redirect).toBe("manual");
  });

  it("rejects non-HTTPS, embedded credentials, path, query and fragment before fetching", () => {
    for (const baseUrl of ["http://insight.example", "https://user:pass@insight.example", "https://insight.example/path", "https://insight.example/?x=1", "https://insight.example/#fragment"]) {
      expect(() => new InsightCms({ baseUrl, token: "test-only" })).toThrow(/credential-free HTTPS origin/);
    }
  });

  it("selects English explicitly and keeps per-language article identities", async () => {
    const f = fetchStub(200, { ok: true, docs });
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: f });
    const fr = await cms.listArticles({ limit: 20, locale: "fr" });
    const en = await cms.listArticles({ limit: 20, locale: "en" });
    expect(fr[0]!.externalRef).toBe("12:fr");
    expect(en[0]!.externalRef).toBe("12:en");
    expect(en[0]!.url).toBe("https://insight.example/en/posts/neon-vs-supabase");
    expect(JSON.parse(f.calls[1]!.init.body as string)).toMatchObject({ locale: "en" });
  });

  it("fills the requested inventory from following pages without duplicate or untranslated rows", async () => {
    const pages: number[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const { page } = JSON.parse(init!.body as string);
      pages.push(page);
      const rows = page === 1
        ? [{ ...docs[0]!, translationPresent: false }, { ...docs[1]!, title: null }]
        : [{ ...docs[0]!, isPublic: false }, docs[1]!];
      return Response.json({ ok: true, docs: rows, hasNextPage: page === 1 });
    }) as typeof fetch;
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: fetchImpl });
    const articles = await cms.listArticles({ limit: 2 });
    expect(pages).toEqual([1, 2]);
    expect(articles.map((a) => a.externalRef)).toEqual(["12:fr", "13:fr"]);
    expect(articles[0]!.url).toBeNull();
  });

  it("backfills more than 100 items using the upstream page-size ceiling", async () => {
    const requests: { page: number; limit: number }[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const { page, limit } = JSON.parse(init!.body as string);
      requests.push({ page, limit });
      const count = page === 1 ? 100 : 32;
      const rows = Array.from({ length: count }, (_, i) => ({
        ...docs[0]!, id: (page - 1) * 100 + i + 1,
      }));
      return Response.json({ ok: true, docs: rows, hasNextPage: page === 1 });
    }) as typeof fetch;
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: fetchImpl });
    const articles = await cms.listArticles({ limit: 200 });
    expect(articles).toHaveLength(132);
    expect(new Set(articles.map((a) => a.externalRef)).size).toBe(132);
    expect(requests).toEqual([{ page: 1, limit: 100 }, { page: 2, limit: 100 }]);
  });

  it("does not treat a saved draft with an older public version as a new publication", async () => {
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: fetchStub(200, {
      ok: true, docs: [{ ...docs[0]!, status: "DRAFT", isPublic: true }],
    }) });
    expect(await cms.listArticles({ limit: 1 })).toMatchObject([{ status: "draft", url: null }]);
  });

  it("drops articles older than `since` and turns HTTP errors into UpstreamError without the token", async () => {
    const cms = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: fetchStub(200, { ok: true, docs }) });
    expect((await cms.listArticles({ limit: 20, since: "2026-03-01T00:00:00Z" })).map((a) => a.externalRef)).toEqual(["12:fr"]);
    const broken = new InsightCms({ baseUrl: "https://insight.example", token: "secret", fetch: fetchStub(401, { ok: false }) });
    const err = await broken.listArticles({ limit: 5 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).message).toContain("HTTP 401");
    expect((err as UpstreamError).message).not.toContain("secret");
  });
});

describe("EditorialOsRadar", () => {
  const proposal = {
    id: "13624834-42e5-46e7-bda9-f1a5da72cd44", vertical_key: "trigenys-insight", status: "CANDIDATE",
    topic_title: "Les LLM en PME", topic_decision: "PROPOSE", topic_proposed_angle: "Coût réel",
    topic_proposed_format: "analysis", topic_composite_score: 81,
    topic_sources: ["Publisher name", "https://wrong.example"], topic_source_urls: ["https://a.example/article"],
    pending_gate: "A", created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T01:00:00Z",
  };
  const radarStub = (status: number, body: unknown, more = "false") => fetchStub(status, body, [], { "x-radar-has-more": more });
  const opts = { baseUrl: "https://os.example", clientId: "studio.access", clientSecret: "dedicated-secret", vertical: "trigenys-insight" };

  it("reads only the dedicated proposal route with Access credentials", async () => {
    const f = radarStub(200, [proposal]);
    const out = await new EditorialOsRadar({ ...opts, fetch: f }).listProposals({ limit: 10, since: "2026-01-31T00:00:00Z" });
    const url = new URL(f.calls[0]!.url);
    expect(url.pathname).toBe("/api/operator/radar/proposals");
    expect(url.searchParams.get("vertical")).toBe("trigenys-insight");
    expect(url.searchParams.get("updated_after")).toBe("2026-01-31T00:00:00Z");
    expect(url.searchParams.get("limit")).toBe("10");
    const headers = new Headers(f.calls[0]!.init.headers);
    expect(headers.get("CF-Access-Client-Id")).toBe("studio.access");
    expect(headers.get("CF-Access-Client-Secret")).toBe("dedicated-secret");
    expect(headers.has("authorization")).toBe(false);
    expect(f.calls[0]!.init.redirect).toBe("manual");
    expect(out).toEqual([{ externalRef: proposal.id, title: proposal.topic_title, angle: "Coût réel", format: "analysis", vertical: "trigenys-insight", score: 81, sources: ["https://a.example/article"], observedAt: proposal.created_at, updatedAt: proposal.updated_at }]);
  });

  it("refuses cross-vertical data and malformed responses", async () => {
    for (const body of [{items: []}, [{ ...proposal, vertical_key: "other" }], [{ ...proposal, topic_source_urls: undefined }], [{ ...proposal, pending_gate: "B" }]]) {
      await expect(new EditorialOsRadar({ ...opts, fetch: radarStub(200, body) }).listProposals({limit: 10})).rejects.toBeInstanceOf(UpstreamError);
    }
  });

  it("uses canonical links only, removes duplicates and rejects credential-bearing or unsafe URLs", async () => {
    const out = await new EditorialOsRadar({ ...opts, fetch: radarStub(200, [{ ...proposal, topic_source_urls: ["https://a.example/article", "https://a.example/article", "javascript:alert(1)", "https://user:secret@a.example", "not a URL"] }]) }).listProposals({limit: 10});
    expect(out[0]!.sources).toEqual(["https://a.example/article"]);
  });

  it("fails closed on redirect and never includes the credential or body in errors", async () => {
    const radar = new EditorialOsRadar({ ...opts, fetch: radarStub(302, {error: "dedicated-secret"}) });
    await expect(radar.listProposals({limit: 10})).rejects.toThrow(/HTTP 302/);
    const err = await new EditorialOsRadar({ ...opts, fetch: radarStub(403, {error: "dedicated-secret"}) }).listProposals({limit: 10}).catch((e: unknown) => e);
    expect((err as Error).message).not.toContain("dedicated-secret");
    expect(() => new EditorialOsRadar({ ...opts, baseUrl: "http://os.example" })).toThrow();
  });

  it("reads beyond 100 with exact microsecond cursor and a single bounded inventory", async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({
      ...proposal, id: `13624834-42e5-46e7-bda9-${String(200 - i).padStart(12, "0")}`,
      updated_at: "2026-02-01T01:00:00.123456Z",
    }));
    const last = { ...proposal, id: "13624834-42e5-46e7-bda9-000000000100", updated_at: first[99]!.updated_at };
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async input => {
      calls.push(String(input));
      return Response.json(calls.length === 1 ? first : [last], {
        headers: { "x-radar-has-more": calls.length === 1 ? "true" : "false" },
      });
    };
    const result = await new EditorialOsRadar({ ...opts, fetch: fetchImpl }).listProposals({ limit: 200 });
    expect(result).toHaveLength(101);
    expect(new URL(calls[1]!).searchParams.get("before_updated_at")).toBe(first[99]!.updated_at);
    expect(new URL(calls[1]!).searchParams.get("before_id")).toBe(first[99]!.id);
    expect(calls).toHaveLength(2);
  });

  it("refuses missing continuation, truncation and duplicate rows", async () => {
    for (const fetchImpl of [
      fetchStub(200, [proposal]),
      radarStub(200, [proposal], "true"),
      radarStub(200, [proposal, proposal]),
      radarStub(200, [], "true"),
    ]) {
      await expect(new EditorialOsRadar({ ...opts, fetch: fetchImpl }).listProposals({ limit: 1 })).rejects.toBeInstanceOf(UpstreamError);
    }
    await expect(new EditorialOsRadar({ ...opts, fetch: radarStub(200, [proposal, proposal]) }).listProposals({ limit: 2 })).rejects.toThrow("identity changed");
  });

  it("keeps mock default and refuses partial live configuration", () => {
    expect(createIntegrations({}).radar.name).toBe("mock-radar");
    expect(() => createIntegrations({INTEGRATION_RADAR_MODE: "live", EDITORIAL_OS_BASE_URL: opts.baseUrl})).toThrow(IntegrationNotAvailableError);
    expect(createIntegrations({INTEGRATION_RADAR_MODE: "live", EDITORIAL_OS_BASE_URL: opts.baseUrl, EDITORIAL_OS_RADAR_VERTICAL: opts.vertical, EDITORIAL_OS_RADAR_ACCESS_CLIENT_ID: opts.clientId, EDITORIAL_OS_RADAR_ACCESS_CLIENT_SECRET: opts.clientSecret}).radar).toBeInstanceOf(EditorialOsRadar);
  });
});

describe("HttpJsonMetrics (SEO Monitor contract v1)", () => {
  it("asks /v1/metrics with the bearer token and returns a verified snapshot", async () => {
    const f = fetchStub(200, { measuredAt: "2026-11-10T06:00:00Z", metrics: { impressions: 120, clicks: 9 } });
    const m = new HttpJsonMetrics({ baseUrl: "https://seo.example/", token: "secret", fetch: f });
    expect(m.verified).toBe(true);
    const out = await m.fetch({ kind: "url", ref: "https://insight.example/fr/posts/a?b=1" });
    expect(f.calls[0]!.url).toBe("https://seo.example/v1/metrics?kind=url&ref=https%3A%2F%2Finsight.example%2Ffr%2Fposts%2Fa%3Fb%3D1");
    expect((f.calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer secret");
    expect(out).toEqual({ target: { kind: "url", ref: "https://insight.example/fr/posts/a?b=1" }, measuredAt: "2026-11-10T06:00:00Z", metrics: { impressions: 120, clicks: 9 } });
  });

  it("maps 404 to null, rejects a malformed payload and surfaces upstream errors without the token", async () => {
    expect(await new HttpJsonMetrics({ baseUrl: "https://seo.example", token: "secret", fetch: fetchStub(404, { error: "unknown" }) }).fetch({ kind: "url", ref: "x" })).toBeNull();
    await expect(new HttpJsonMetrics({ baseUrl: "https://seo.example", token: "secret", fetch: fetchStub(200, { metrics: { a: "NaN" } }) }).fetch({ kind: "url", ref: "x" })).rejects.toThrow(/Unexpected metrics payload/);
    const err = await new HttpJsonMetrics({ baseUrl: "https://seo.example", token: "secret", fetch: fetchStub(503, {}) }).fetch({ kind: "deliverable", ref: "x" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).message).toContain("HTTP 503");
    expect((err as UpstreamError).message).not.toContain("secret");
  });

  it("is wired by the registry only with a base URL and a token; the default stays the unverified mock", () => {
    expect(() => createIntegrations({ INTEGRATION_METRICS_MODE: "live" })).toThrow(IntegrationNotAvailableError);
    expect(() => createIntegrations({ INTEGRATION_METRICS_MODE: "live", METRICS_BASE_URL: "https://seo.example" })).toThrow(/METRICS_TOKEN/);
    const live = createIntegrations({ INTEGRATION_METRICS_MODE: "live", METRICS_BASE_URL: "https://seo.example", METRICS_TOKEN: "t" });
    expect(live.metrics).toBeInstanceOf(HttpJsonMetrics);
    expect(createIntegrations({}).metrics).toMatchObject({ name: "mock-metrics", verified: false });
  });
});

describe("Insight published revision contract", () => {
  it("requests only published and rejects latest, draft, incorrect hash and wrong post without fallback", async () => {
    const { stableStringify, sha256Text } = await import("../src/visuals/canonical.ts");
    const algorithm = "insight-post-document-v1-sha256";
    const localeHashes = { fr: "a".repeat(64), en: "b".repeat(64) };
    const postId = 42;
    const documentHash = await sha256Text(stableStringify({ algorithm, postId, localeHashes }));
    const response = { ok: true, postId, algorithm, localeHashes, documentHash,
      version: "published", status: "published", publicationAuthorization: false };
    const make = (body: unknown, status = 200) => {
      const f = fetchStub(status, body);
      return { f, cms: new InsightCms({ baseUrl: "https://insight.example", token: "fixture", fetch: f }) };
    };
    const good = make(response);
    expect(await good.cms.getPublishedRevisionManifest(postId)).toMatchObject({ postId, documentHash, status: "published" });
    expect(JSON.parse(String(good.f.calls[0]!.init.body))).toEqual({operation:"get-revision-manifest",postId,version:"published"});
    expect(good.f.calls[0]!.init.redirect).toBe("manual");
    for (const body of [{...response,version:"latest"}, {...response,status:"draft"},
      {...response,documentHash:"c".repeat(64)}, {...response,postId:43},
      {...response,publicationAuthorization:true}]) {
      const {cms,f}=make(body);
      await expect(cms.getPublishedRevisionManifest(postId)).rejects.toBeInstanceOf(UpstreamError);
      expect(f.calls).toHaveLength(1);
    }
    const absent=make({ok:false},404);
    await expect(absent.cms.getPublishedRevisionManifest(postId)).rejects.toBeInstanceOf(UpstreamError);
    expect(absent.f.calls).toHaveLength(1);
  });
});

describe("Insight blocked reservation transport",()=>{
  const taskId="22222222-2222-4222-8222-222222222222",approvalId="33333333-3333-4333-8333-333333333333";
  const envelope={reviewBody:JSON.stringify({postId:42,locale:"fr",channelId:"fixture-channel"}),
    taskId,approvalId,contentVersionId:"44444444-4444-4444-8444-444444444444",contentHash:"a".repeat(64),
    assetSetHash:"b".repeat(64),providerPayloadSha256:"c".repeat(64),payloadSha256:"d".repeat(64)};
  const handoff=()=>({envelope,permit:"fixture."+"e".repeat(64),expiresAt:Date.now()+120000,
    publicationAuthorized:false as const,providerCallAuthorized:false as const});
  const receipt={ok:true,claimId:"55555555-5555-4555-8555-555555555555",exportId:"66666666-6666-4666-8666-666666666666",
    postId:42,locale:"fr",channelId:"fixture-channel",occurrenceKey:"campaign:initial",taskId,approvalId,
    payloadSha256:envelope.payloadSha256,createdAt:"2026-12-08T10:00:00Z",state:"reserved",exportState:"blocked",
    approvalAuthenticated:true,mediaBytesObserved:true,publicRevisionObserved:true,publicationAuthorized:false,providerCallAuthorized:false};
  it("uses only the proof scheme, exact operation and blocked receipt",async()=>{
    const f=fetchStub(200,receipt);
    const cms=new InsightCms({baseUrl:"https://insight.example",token:"inventory-fixture",fetch:f});
    const approved=handoff();
    expect(await cms.reserveBlockedSocialIntent(approved)).toEqual(receipt);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe("https://insight.example/api/editorial-os");
    expect(f.calls[0]!.init.redirect).toBe("manual");
    expect((f.calls[0]!.init.headers as Record<string,string>).authorization).toBe("StudioReservation "+approved.permit);
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({operation:"reserve-blocked-social-intent",envelope});
  });
  it("refuses expired proof, unexpected authority and identity mismatch without retry",async()=>{
    for(const [status,body] of [[307,{}],[503,{}],[200,{...receipt,providerCallAuthorized:true}],[200,{...receipt,postId:43}],[200,{...receipt,exportState:"pending-draft"}]] as const){
      const f=fetchStub(status,body);
      const cms=new InsightCms({baseUrl:"https://insight.example",token:"inventory-fixture",fetch:f});
      await expect(cms.reserveBlockedSocialIntent(handoff())).rejects.toBeInstanceOf(UpstreamError);
      expect(f.calls).toHaveLength(1);
    }
    const f=fetchStub(200,receipt);
    const cms=new InsightCms({baseUrl:"https://insight.example",token:"inventory-fixture",fetch:f});
    await expect(cms.reserveBlockedSocialIntent({...handoff(),expiresAt:Date.now()-1})).rejects.toBeInstanceOf(UpstreamError);
    expect(f.calls).toHaveLength(0);
  });
});
