import type { Page } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";
import { members } from "./directory-fixtures";

type RndDossier = components["schemas"]["RndDossier"];

export const dossier = (n: number, over: Partial<RndDossier> = {}): RndDossier => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  title: `Dossier ${n}`,
  summary: "Synthèse du dossier.",
  stage: "exploration",
  scope: ["insight"],
  budgetXaf: null,
  benchmarks: [],
  ownerId: null,
  ownerName: null,
  successCriterion: null,
  architectureDecision: null,
  version: 1,
  createdAt: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString(),
  updatedAt: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(),
  ...over,
});

export const rndDossiers: RndDossier[] = [
  dossier(3, {
    title: "Reconnaissance des reçus manuscrits",
    summary: "Lire les montants d'un reçu photographié pour préremplir la saisie.",
    stage: "prototype",
    scope: ["precis"],
    budgetXaf: 1_500_000,
    benchmarks: [
      { label: "Exactitude sur 200 reçus", result: "91 %" },
      { label: "Temps par reçu", result: null },
    ],
    ownerId: "u-admin",
    ownerName: "Admin",
    successCriterion: "95 % des montants lus sans correction sur 200 reçus.",
    // Stored as jsonb: the keys do not come back in the order they were written.
    architectureDecision: { url: "https://example.com/adr/0021", reference: "ADR 0021" },
  }),
  dossier(2, { title: "Synthèse vocale en langues locales", summary: "Évaluer des voix utilisables sur les annonces." }),
];

// Same order and cursor as the API: newest first, `before` and `beforeId` exclude what was read.
export async function mockRndDossiers(page: Page, dossiers: RndDossier[] = rndDossiers) {
  const state = dossiers.map((d) => ({ ...d }));
  const problem = (status: number, title: string) => ({ status, json: { type: "about:blank", title, status } });
  await page.route(/\/rnd\/dossiers(\?.*)?$/, (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as components["schemas"]["CreateRndDossier"];
      const now = new Date().toISOString();
      const created = dossier(state.length + 10, { ...body, createdAt: now, updatedAt: now });
      created.ownerName = members.find((m) => m.userId === created.ownerId)?.name ?? null;
      state.push(created);
      return route.fulfill({ status: 201, json: created });
    }
    const query = new URL(route.request().url()).searchParams;
    const before = query.get("before");
    const beforeId = query.get("beforeId") ?? "";
    const older = state
      .filter((d) => !before || d.createdAt < before || (d.createdAt === before && d.id < beforeId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return route.fulfill({ json: older.slice(0, Number(query.get("limit") ?? 50)) });
  });
  await page.route(/\/rnd\/dossiers\/[^/?]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (!/^[0-9a-f-]{36}$/.test(id)) return route.fulfill(problem(400, "Validation failed"));
    const found = state.find((d) => d.id === id);
    if (!found) return route.fulfill(problem(404, "Unknown dossier"));
    if (route.request().method() !== "PATCH") return route.fulfill({ json: found });
    const { version, ...changes } = route.request().postDataJSON() as components["schemas"]["UpdateRndDossier"];
    if (version !== found.version) return route.fulfill(problem(409, "Version conflict"));
    Object.assign(found, changes, { version: version + 1, updatedAt: new Date().toISOString() });
    if (changes.ownerId !== undefined) found.ownerName = members.find((m) => m.userId === changes.ownerId)?.name ?? null;
    return route.fulfill({ json: found });
  });
}
