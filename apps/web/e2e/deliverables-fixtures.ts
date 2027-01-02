import type { Page, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type Deliverable = components["schemas"]["Deliverable"];
type ValidateDeliverable = components["schemas"]["ValidateDeliverable"];
type RequestChanges = components["schemas"]["RequestDeliverableChanges"];

const at = (day: number) => new Date(Date.UTC(2026, 9, day, 9)).toISOString();
const uuid = (n: number) => `de000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const READY = uuid(3);
export const LOCKED = uuid(2);
export const ACCEPTED = uuid(1);

/** Newest first: one ready to approve, one with missing evidence, one already accepted. */
export const deliverables = (): Deliverable[] => [
  {
    id: READY,
    productId: "insight",
    title: "Guide d'accueil des relecteurs",
    status: "in_review",
    criteria: [{ label: "Relu par le support", met: true, proof: "Compte rendu du 3 octobre" }],
    pullRequests: [],
    metadata: { version: "1.2.0", commit: null, e2eScenarios: null, p95LatencyMs: null },
    validations: [
      { step: "Revue technique", outcome: "pending", by: null, at: null, comment: null },
      { step: "Recette produit", outcome: "pending", by: null, at: null, comment: null },
    ],
    ready: true,
    version: 4,
    createdAt: at(6),
    updatedAt: at(8),
  },
  {
    id: LOCKED,
    productId: "precis",
    title: "Export chiffré des dossiers",
    status: "in_review",
    criteria: [
      { label: "Scénarios E2E verts", met: true, proof: "12 scénarios" },
      { label: "Restauration vérifiée", met: false, proof: null },
    ],
    pullRequests: [{ repository: "Trigenys/precis", number: 87, title: "Export chiffré", ci: "pending" }],
    metadata: { version: null, commit: "0123456789abcdef0123456789abcdef01234567", e2eScenarios: 12, p95LatencyMs: 180 },
    validations: [{ step: "Revue technique", outcome: "pending", by: null, at: null, comment: null }],
    ready: false,
    version: 2,
    createdAt: at(5),
    updatedAt: at(5),
  },
  {
    id: ACCEPTED,
    productId: "atelier",
    title: "Parcours d'inscription",
    status: "accepted",
    criteria: [{ label: "Recette signée", met: true, proof: "Procès-verbal" }],
    pullRequests: [{ repository: "Trigenys/atelier", number: 12, title: "Inscription", ci: "success" }],
    metadata: { version: "2.0.0", commit: null, e2eScenarios: 0, p95LatencyMs: null },
    validations: [{ step: "Revue technique", outcome: "approved", by: { id: "u2", name: "Tiffany" }, at: at(4), comment: "Conforme." }],
    ready: true,
    version: 1,
    createdAt: at(1),
    updatedAt: at(4),
  },
];

/**
 * Overrides the empty GET /deliverables of api-mock (register after mockApi) and keeps
 * decisions across refetches, like the Worker. `refuse` answers every decision with that problem;
 * `ci` is what reading the CI again finds, or the status of a failed reading.
 */
export async function mockDeliverables(
  page: Page,
  { items = deliverables(), status = 200, refuse, ci = "pending" }: { items?: Deliverable[]; status?: number; refuse?: { status: number; title: string }; ci?: Deliverable["pullRequests"][number]["ci"] | number } = {},
) {
  const state = structuredClone(items);
  const lists: URL[] = [];
  const decisions: { path: string; body: ValidateDeliverable | RequestChanges; key: string | undefined }[] = [];
  const readings: string[] = [];
  const problem = (route: Route, code: number, title: string) =>
    route.fulfill({ status: code, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title, status: code }) });

  await page.route(/\/deliverables(\?.*)?$/, (route) => {
    const url = new URL(route.request().url());
    lists.push(url);
    if (status >= 400) return problem(route, status, "Deliverables unavailable");
    const q = url.searchParams;
    const before = q.get("before");
    const beforeId = q.get("beforeId");
    const rows = state.filter(
      (d) => (!q.get("status") || d.status === q.get("status")) && (!before || d.createdAt < before || (!!beforeId && d.createdAt === before && d.id < beforeId)),
    );
    return route.fulfill({ json: rows.slice(0, Number(q.get("limit") ?? 50)) });
  });
  await page.route(/\/deliverables\/[^/?]+$/, (route) => {
    // The page itself lives at the same path as its API resource.
    if (route.request().resourceType() === "document") return route.continue();
    const id = route.request().url().split("/").at(-1)!;
    if (!/^[0-9a-f-]{36}$/.test(id)) return problem(route, 400, "Invalid request");
    const d = state.find((x) => x.id === id);
    return d ? route.fulfill({ json: d }) : problem(route, 404, "Not found");
  });
  await page.route(/\/deliverables\/[^/?]+\/(validate|request-changes)$/, (route) => {
    const [id, path] = route.request().url().split("/").slice(-2) as [string, string];
    const sent = route.request().postDataJSON() as ValidateDeliverable | RequestChanges;
    decisions.push({ path, body: sent, key: route.request().headers()["idempotency-key"] });
    if (refuse) return problem(route, refuse.status, refuse.title);
    // Asking for corrections records the same decision as a rejection, and needs its comment.
    if (path === "request-changes" && !sent.comment) return problem(route, 400, "Invalid request");
    const body = { decision: "rejected" as const, ...sent };
    const d = state.find((x) => x.id === id);
    const step = d?.validations.find((v) => v.step === body.step);
    if (!d || !step) return problem(route, 404, "Not found");
    if (body.decision === "approved" && !d.ready) return problem(route, 409, "Evidence incomplete");
    Object.assign(step, { outcome: body.decision, by: { id: "u-admin", name: "Admin" }, at: at(9), comment: body.comment ?? null });
    if (body.decision === "rejected") d.status = "rejected";
    else if (d.validations.every((v) => v.outcome === "approved")) d.status = "accepted";
    return route.fulfill({ json: d });
  });
  await page.route(/\/deliverables\/[^/?]+\/ci$/, (route) => {
    const id = route.request().url().split("/").at(-2)!;
    readings.push(id);
    if (typeof ci === "number") return problem(route, ci, "Unavailable");
    const d = state.find((x) => x.id === id);
    if (!d) return problem(route, 404, "Not found");
    for (const p of d.pullRequests) p.ci = ci;
    d.ready = d.criteria.every((c) => c.met) && d.pullRequests.every((p) => p.ci === "success");
    return route.fulfill({ json: d });
  });
  return { lists, decisions, readings };
}
