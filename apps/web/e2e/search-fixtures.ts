import type { Page, Request, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type SearchHit = components["schemas"]["SearchHit"];

const EDITO = "22222222-2222-4222-8222-222222222222";
const LAUNCH = "11111111-1111-4111-8111-111111111111";

/** A rich corpus: accents, long snippets, a comment, a watch action and a product. */
export const searchCorpus: SearchHit[] = [
  { type: "product", id: "edition", title: "Éditions Trigenys", snippet: "edition", productId: "edition", taskId: null },
  { type: "product", id: "insight", title: "Insight", snippet: "insight", productId: "insight", taskId: null },
  {
    type: "task",
    id: EDITO,
    title: "Édito de novembre",
    snippet: "Édito de novembre : trois chiffres du trimestre, la sortie de Précis et un mot sur l'équipe.",
    productId: "insight",
    taskId: EDITO,
  },
  {
    type: "task",
    id: LAUNCH,
    title: "Lancement Insight sur LinkedIn",
    snippet: "…le post de lancement reprend l'édito du mois en version courte, avec un visuel carré.",
    productId: "insight",
    taskId: LAUNCH,
  },
  {
    type: "comment",
    id: "c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0",
    title: "Édito de novembre",
    snippet: "Peut-on citer le client dans l'édito ? Il faut son accord écrit avant vendredi.",
    productId: "insight",
    taskId: EDITO,
  },
  {
    type: "watch_action",
    id: "w-1",
    title: "Répondre à l'édito de Neon",
    snippet: "Leur édito compare les bases serverless : une réponse chiffrée est attendue.",
    productId: null,
    taskId: null,
  },
];

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * GET /search over searchCorpus, filtered like the Worker (types, per-type limit,
 * watch actions for admins only). Returns the requests it served for assertions.
 */
export async function mockSearch(
  page: Page,
  { status = 200, admin = false, hits = searchCorpus }: { status?: 200 | 503; admin?: boolean; hits?: SearchHit[] } = {},
) {
  const requests: Request[] = [];
  const state = { status };
  const json = (route: Route, code: number, body: unknown) =>
    route.fulfill({ status: code, contentType: code >= 400 ? "application/problem+json" : "application/json", body: JSON.stringify(body) });
  await page.route(/\/search\?/, (route) => {
    requests.push(route.request());
    if (state.status !== 200) return json(route, state.status, { type: "about:blank", title: "Search unavailable", status: state.status });
    const params = new URL(route.request().url()).searchParams;
    const q = params.get("q") ?? "";
    const types = params.get("types")?.split(",") ?? ["product", "task", "comment", "watch_action"];
    const limit = Number(params.get("limit") ?? 20);
    const order = ["product", "task", "comment", "watch_action"] as const;
    const matched = order.flatMap((type) =>
      types.includes(type) && (type !== "watch_action" || admin)
        ? hits.filter((h) => h.type === type && fold(`${h.title} ${h.snippet}`).includes(fold(q))).slice(0, limit)
        : [],
    );
    return json(route, 200, { query: q, hits: matched });
  });
  return {
    requests,
    /** Switch the next responses, e.g. to recover after an outage. */
    setStatus: (next: 200 | 503) => {
      state.status = next;
    },
  };
}
