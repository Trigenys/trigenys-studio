import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockDeliverables } from "./deliverables-fixtures";
import { dossier, mockRndDossiers, rndDossiers } from "./rnd-fixtures";
import { mockRoadmaps, schoolRoadmap } from "./roadmap-fixtures";

const RECEIPTS = rndDossiers[0]!;

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes[0]?.target}`);

test.describe("Tickets d'ingénierie et dossiers R&D sur l'API (maquettes 04 et 20)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    for (const path of ["/engineering", "/rnd", "/rnd?tab=benchmarks", `/rnd/${RECEIPTS.id}`]) {
      test(`${path} shows API data and is accessible (${colorScheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await mockApi(page, { admin: true });
        await mockRoadmaps(page);
        await mockRndDossiers(page);
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByText(/Messagerie : pièces jointes|Reconnaissance des reçus|Exactitude sur 200 reçus/).filter({ visible: true }).first()).toBeVisible();
        await expect(page.getByText("Données de démonstration")).toHaveCount(0);
        expect(await serious(page)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }

  test("tickets come from the roadmap backlog, grouped by state, with a shareable selection", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockRoadmaps(page);
    await page.goto("/engineering");
    await expect(page.getByRole("tab", { name: /Tickets & qualification/ })).toContainText("4");
    await expect(page.getByRole("region", { name: "Ouverts" }).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("region", { name: "Fermés" }).getByRole("listitem")).toHaveCount(1);
    await expect(page.getByText("Avancement : 1/4 tickets fermés")).toBeVisible();
    await page.getByRole("button", { name: /Grilles : import CSV/ }).click();
    await expect(page).toHaveURL(/issue=schoolos-44/);
    const panel = page.locator(".demo-two > :last-child");
    await expect(panel.getByRole("link", { name: "Ouvrir sur GitHub" })).toHaveAttribute("href", schoolRoadmap.backlog.find((i) => i.number === 44)!.url);
    await expect(panel.getByText("example/schoolos")).toBeVisible();
  });

  test("tickets can be filtered by priority and project from the URL", async ({ page }) => {
    const other = {
      ...schoolRoadmap,
      id: "flux",
      title: "Flux",
      syncStatus: "stale" as const,
      backlog: [{ number: 7, title: "Clôture mensuelle", state: "open" as const, priority: "P0", phase: null, kind: "issue" as const, url: "https://github.com/example/flux/issues/7" }],
    };
    await mockApi(page, { admin: true });
    await mockRoadmaps(page, [schoolRoadmap, other]);
    await page.goto("/engineering?filter=p0");
    await expect(page.locator(".eng-issue")).toHaveCount(1);
    await expect(page.locator(".eng-issue")).toContainText("Clôture mensuelle");
    await expect(page.getByRole("status").filter({ hasText: "Flux : données en retard" })).toBeVisible();
    await page.getByRole("combobox", { name: /^Projet/ }).selectOption("schoolos");
    await expect(page).toHaveURL(/project=schoolos/);
    await expect(page.getByText("Aucun ticket pour ce filtre")).toBeVisible();
    await page.getByRole("group", { name: "Filtrer les tickets" }).getByRole("button", { name: /^P1/ }).click();
    await expect(page.locator(".eng-issue")).toHaveCount(2);
  });

  test("a long backlog is shown 50 tickets at a time", async ({ page }) => {
    const backlog = Array.from({ length: 60 }, (_, i) => ({ ...schoolRoadmap.backlog[0]!, number: i + 1, title: `Ticket ${i + 1}`, state: "open" as const }));
    await mockApi(page, { admin: true });
    await mockRoadmaps(page, [{ ...schoolRoadmap, backlog }]);
    await page.goto("/engineering");
    await expect(page.locator(".eng-issue")).toHaveCount(50);
    await page.getByRole("button", { name: "Afficher les 10 tickets restants" }).click();
    await expect(page.locator(".eng-issue")).toHaveCount(60);
  });

  test("selecting a ticket brings its panel into view, also below a long list", async ({ page }) => {
    const backlog = Array.from({ length: 40 }, (_, i) => ({ ...schoolRoadmap.backlog[0]!, number: i + 1, title: `Ticket ${i + 1}`, state: "open" as const }));
    await mockApi(page, { admin: true });
    await mockRoadmaps(page, [{ ...schoolRoadmap, backlog }]);
    await page.goto("/engineering");
    await page.locator(".eng-issue").first().click();
    await expect(page.locator(".demo-two > :last-child").getByRole("link", { name: "Ouvrir sur GitHub" })).toBeInViewport();
  });

  test("a failed roadmap read can be retried", async ({ page }) => {
    let fail = true;
    await mockApi(page, { admin: true });
    await mockRoadmaps(page);
    await page.route("**/roadmaps", (route) =>
      route.request().resourceType() !== "document" && fail
        ? route.fulfill({ status: 500, contentType: "application/problem+json", json: { type: "about:blank", title: "Lecture impossible", status: 500 } })
        : route.fallback(),
    );
    await page.goto("/engineering");
    await expect(page.getByRole("alert")).toContainText("Lecture impossible");
    fail = false;
    await page.getByRole("button", { name: /Réessayer/ }).click();
    await expect(page.locator(".eng-issue").first()).toBeVisible();
  });

  test("a member keeps the deliverables tab and never reads the roadmaps or the dossiers", async ({ page }) => {
    const reads: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() !== "document" && /\/(roadmaps|rnd\/dossiers)([/?]|$)/.test(r.url())) reads.push(r.url());
    });
    await mockApi(page);
    await mockDeliverables(page);
    await page.goto("/engineering");
    await expect(page.getByText("Tickets réservés aux administrateurs globaux")).toBeVisible();
    await page.getByRole("link", { name: "Voir les livrables" }).click();
    await expect(page.getByRole("table", { name: "Livrables" })).toBeVisible();
    await page.goto("/rnd");
    await expect(page).toHaveURL(/\/today$/);
    await page.goto(`/rnd/${RECEIPTS.id}`);
    await expect(page).toHaveURL(/\/today$/);
    expect(reads).toEqual([]);
  });

  test("an R&D card opens its file; an unknown file shows an empty state", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockRndDossiers(page);
    await page.goto("/rnd");
    await page.getByRole("link", { name: /Reconnaissance des reçus/ }).click();
    await expect(page).toHaveURL(new RegExp(`/rnd/${RECEIPTS.id}$`));
    await expect(page.getByRole("list", { name: "Avancement du dossier" }).locator('[aria-current="step"]')).toContainText("Prototype");
    await expect(page.getByText("91 %")).toBeVisible();
    await expect(page.getByText(/1.500.000 FCFA/)).toBeVisible();
    await page.goto("/rnd/inconnu");
    await expect(page.getByText("Dossier introuvable")).toBeVisible();
  });

  test("older dossiers are paged, and a direct link reaches a dossier of a later page", async ({ page }) => {
    const many = Array.from({ length: 120 }, (_, i) => dossier(i + 1));
    await mockApi(page, { admin: true });
    await mockRndDossiers(page, many);
    await page.goto("/rnd");
    await expect(page.locator(".rnd-card")).toHaveCount(50);
    await page.getByRole("button", { name: "Afficher les dossiers plus anciens" }).click();
    await expect(page.locator(".rnd-card")).toHaveCount(100);
    await page.goto(`/rnd/${many[0]!.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Dossier 1", exact: true })).toBeVisible();
  });
});
