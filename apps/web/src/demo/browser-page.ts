import type { Page } from "@playwright/test";

// Adapt: lets e2e/api-mock.ts (written against Playwright's page.route) run inside the
// browser by intercepting window.fetch. Same handlers, same fixtures as the e2e suite.
type Outcome = { type: "fulfill"; init: FulfillInit } | { type: "continue" } | { type: "fallback" } | { type: "abort" };
type FulfillInit = { status?: number; contentType?: string; headers?: Record<string, string>; body?: string | Uint8Array; json?: unknown };
type Handler = (route: FakeRoute) => unknown;
type Matcher = string | RegExp;

interface FakeRequest {
  method(): string;
  url(): string;
  postDataJSON(): unknown;
  headers(): Record<string, string>;
  resourceType(): string;
}
interface FakeRoute {
  request(): FakeRequest;
  fulfill(init: FulfillInit): Promise<void>;
  continue(): Promise<void>;
  fallback(): Promise<void>;
  abort(): Promise<void>;
}

// Playwright glob: "**" any characters, "*" anything but "/", "?" one character.
const globToRegExp = (glob: string) =>
  new RegExp(
    "^" +
      glob
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*\*/g, "\u0000")
        .replace(/\*/g, "[^/]*")
        .replace(/\u0000/g, ".*")
        .replace(/\?/g, ".") +
      "$",
  );

const NULL_BODY = new Set([101, 204, 205, 304]);

export function createBrowserPage() {
  const routes: { test: (url: string) => boolean; handler: Handler }[] = [];

  const page = {
    async route(matcher: Matcher, handler: Handler) {
      const re = typeof matcher === "string" ? globToRegExp(matcher) : matcher;
      routes.push({ test: (url) => re.test(url), handler });
    },
  };

  const run = (url: string, request: FakeRequest): Promise<Outcome> => {
    const candidates = routes.filter((r) => r.test(url)).reverse(); // last registered wins, as in Playwright
    const next = async (i: number): Promise<Outcome> => {
      const entry = candidates[i];
      if (!entry) return { type: "continue" };
      const outcome = await new Promise<Outcome>((resolve, reject) => {
        const route: FakeRoute = {
          request: () => request,
          fulfill: async (init) => resolve({ type: "fulfill", init }),
          continue: async () => resolve({ type: "continue" }),
          fallback: async () => resolve({ type: "fallback" }),
          abort: async () => resolve({ type: "abort" }),
        };
        Promise.resolve(entry.handler(route)).catch(reject);
      });
      return outcome.type === "fallback" ? next(i + 1) : outcome;
    };
    return next(0);
  };

  /** Patches window.fetch; unmatched requests and route.continue() go to the real network. */
  const install = () => {
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url, window.location.href).href;
      const text = req.method === "GET" || req.method === "HEAD" ? "" : await req.clone().text();
      const request: FakeRequest = {
        method: () => req.method,
        url: () => url,
        postDataJSON: () => (text ? JSON.parse(text) : null),
        headers: () => Object.fromEntries([...req.headers.entries()].map(([k, v]) => [k.toLowerCase(), v])),
        resourceType: () => "fetch",
      };
      const outcome = await run(url, request);
      if (outcome.type === "continue") return realFetch(input, init);
      if (outcome.type === "abort") throw new TypeError("Failed to fetch");
      if (outcome.type === "fallback") return realFetch(input, init);
      const { status = 200, headers = {}, json } = outcome.init;
      // Playwright's `json` shorthand: the body and its content type in one field.
      const body = json === undefined ? (outcome.init.body ?? "") : JSON.stringify(json);
      const contentType = outcome.init.contentType ?? (json === undefined ? undefined : "application/json");
      const h = new Headers(headers);
      if (contentType) h.set("content-type", contentType);
      return new Response(NULL_BODY.has(status) ? null : (body as BodyInit), { status, headers: h });
    };
  };

  return { page: page as unknown as Page, install };
}
