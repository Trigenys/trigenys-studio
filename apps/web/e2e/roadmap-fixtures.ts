import type { Page } from "@playwright/test";
import type { RoadmapSnapshot, components } from "@trigenys/studio-contracts";

type PortfolioEntry = components["schemas"]["PortfolioEntry"];

const task = (id: string, title: string, status: "planned" | "prepared" | "partial") => ({ id, title, status });

export const schoolRoadmap: RoadmapSnapshot = {
  id: "schoolos",
  title: "SchoolOS",
  asOf: "2026-12-02",
  sourceCommit: "a1b2c3d4".repeat(5),
  sourceUrl: "https://github.com/example/schoolos/blob/main/docs/roadmap.md",
  currentPhase: "02",
  nextPhase: "03",
  note: "Pilote ouvert à deux établissements ; la facturation reste hors périmètre.",
  phases: [
    { id: "01", title: "Socle et identité", tasks: [task("01-A", "Authentification SSO", "prepared"), task("01-B", "Annuaire des classes", "prepared")] },
    {
      id: "02",
      title: "Portail parents",
      tasks: [task("02-A", "Messagerie école–famille", "partial"), task("02-B", "Cahier de liaison", "planned"), task("02-C", "Notifications", "prepared")],
    },
    { id: "03", title: "Évaluations", tasks: [task("03-A", "Grilles de compétences", "planned"), task("03-B", "Bulletins", "planned")] },
  ],
  milestones: [
    { window: "Janvier 2027", goal: "Pilote parents sur deux écoles" },
    { window: "Mars 2027", goal: "Bulletins du deuxième trimestre" },
  ],
  repository: "example/schoolos",
  projectName: "SchoolOS — Delivery",
  syncedAt: "2026-12-02T10:00:00.000Z",
  syncStatus: "synced",
  backlog: [
    { number: 41, title: "Messagerie : pièces jointes", state: "open", priority: "P1", phase: "02", kind: "story", url: "https://github.com/example/schoolos/issues/41" },
    { number: 38, title: "Portail parents", state: "open", priority: "P1", phase: "02", kind: "epic", url: "https://github.com/example/schoolos/issues/38" },
    { number: 35, title: "SSO : déconnexion globale", state: "closed", priority: "P2", phase: "01", kind: "issue", url: "https://github.com/example/schoolos/issues/35" },
    { number: 44, title: "Grilles : import CSV", state: "open", priority: null, phase: "03", kind: "story", url: "https://github.com/example/schoolos/issues/44" },
  ],
  epics: [{ id: "38", title: "Portail parents", url: "https://github.com/example/schoolos/issues/38" }],
  planningState: "missing",
  empiricalPlanningState: "missing",
} as RoadmapSnapshot;

export const portfolio: PortfolioEntry[] = [
  {
    id: "insight",
    name: "Trigenys Insight",
    type: "MEDIA",
    seoMonitorUrl: null,
    tasks: { open: 12, late: 0, awaitingApproval: 2, publishedLast30Days: 9 },
    alerts: { active: 0, p1: 0 },
    publishing: { scheduled: 4, failed: 0 },
    activeObjectives: 2,
    lastActivityAt: "2026-12-07T16:00:00.000Z",
    health: "ok",
  },
  {
    id: "academy",
    name: "Trigenys Academy",
    type: "PRODUCT",
    seoMonitorUrl: null,
    tasks: { open: 7, late: 3, awaitingApproval: 1, publishedLast30Days: 2 },
    alerts: { active: 1, p1: 0 },
    publishing: { scheduled: 1, failed: 0 },
    activeObjectives: 1,
    lastActivityAt: "2026-12-05T09:30:00.000Z",
    health: "watch",
  },
  {
    id: "studio",
    name: "Trigenys Studio",
    type: null,
    seoMonitorUrl: null,
    tasks: { open: 5, late: 1, awaitingApproval: 0, publishedLast30Days: 0 },
    alerts: { active: 2, p1: 1 },
    publishing: { scheduled: 0, failed: 1 },
    activeObjectives: 0,
    lastActivityAt: null,
    health: "at_risk",
  },
];

export async function mockRoadmaps(page: Page, roadmaps: RoadmapSnapshot[] = [schoolRoadmap], entries: PortfolioEntry[] = portfolio) {
  await page.route("**/roadmaps", (route) =>
    route.request().resourceType() === "document" ? route.continue() : route.fulfill({ json: roadmaps }),
  );
  // Stateful copy: a PATCH /products/:id {type} reclassifies the entry the next read returns.
  const state = entries.map((e) => ({ ...e }));
  await page.route(/\/portfolio(\?.*)?$/, (route) =>
    route.request().resourceType() === "document" ? route.continue() : route.fulfill({ json: state }),
  );
  await page.route(/\/products\/[^/?]+$/, (route) => {
    const entry = state.find((e) => route.request().url().endsWith("/products/" + e.id));
    if (route.request().method() !== "PATCH" || !entry) return route.fallback();
    const body = route.request().postDataJSON() as { type?: PortfolioEntry["type"] };
    if (body.type !== undefined) entry.type = body.type;
    return route.fulfill({ json: { id: entry.id, name: entry.name, type: entry.type, seoMonitorUrl: entry.seoMonitorUrl } });
  });
}
