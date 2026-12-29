import type { Page } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type RndDossier = components["schemas"]["RndDossier"];

export const dossier = (n: number, over: Partial<RndDossier> = {}): RndDossier => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  title: `Dossier ${n}`,
  summary: "Synthèse du dossier.",
  stage: "exploration",
  scope: ["insight"],
  budgetXaf: null,
  benchmarks: [],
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
  }),
  dossier(2, { title: "Synthèse vocale en langues locales", summary: "Évaluer des voix utilisables sur les annonces." }),
];

// Same order and cursor as the API: newest first, `before` and `beforeId` exclude what was read.
export async function mockRndDossiers(page: Page, dossiers: RndDossier[] = rndDossiers) {
  await page.route(/\/rnd\/dossiers(\?.*)?$/, (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    const query = new URL(route.request().url()).searchParams;
    const before = query.get("before");
    const beforeId = query.get("beforeId") ?? "";
    const older = dossiers
      .filter((d) => !before || d.createdAt < before || (d.createdAt === before && d.id < beforeId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return route.fulfill({ json: older.slice(0, Number(query.get("limit") ?? 50)) });
  });
}
