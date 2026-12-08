import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockRoadmaps, schoolRoadmap } from "./roadmap-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("FE-05 — Roadmaps", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockRoadmaps(page);
  });

  test("the header states the source, sync status and progress per phase", async ({ page }) => {
    await page.goto("/roadmaps");
    await expect(page.getByRole("heading", { level: 1, name: "Roadmap d'exécution — SchoolOS" })).toBeVisible();
    await expect(page.getByText("example/schoolos → SchoolOS — Delivery")).toBeVisible();
    await expect(page.getByRole("status")).toContainText("Synchronisé avec GitHub");
    await expect(page.getByText("3 / 7", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Roadmap officielle GitHub/ })).toHaveAttribute("href", schoolRoadmap.sourceUrl);
    const phases = page.getByRole("list", { name: "Phases de la roadmap" }).getByRole("listitem").filter({ has: page.locator("summary") });
    await expect(phases).toHaveCount(3);
    await expect(phases.nth(0).locator("summary")).toContainText("PH-01");
    await expect(phases.nth(0).locator("summary")).toContainText("2 / 2");
    await expect(phases.nth(0).locator("summary")).toContainText("Préparée");
    await expect(phases.nth(1).locator("summary")).toContainText("1 / 3");
    await expect(phases.nth(1).locator("summary")).toContainText("Phase actuelle");
    await expect(phases.nth(2).locator("summary")).toContainText("Prochaine étape");
  });

  test("a stale snapshot is announced as the last known state", async ({ page }) => {
    await mockRoadmaps(page, [{ ...schoolRoadmap, syncStatus: "stale" }]);
    await page.goto("/roadmaps");
    await expect(page.getByRole("status")).toContainText("Dernier état connu");
  });

  test("phases tab opens current and next phases, filters tasks and lists forecast windows", async ({ page }) => {
    await page.goto("/roadmaps");
    await expect(page.getByRole("tab", { name: /Phases & jalons/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Cahier de liaison")).toBeVisible();
    await expect(page.getByText("Authentification SSO")).toBeHidden();
    const context = page.getByRole("complementary", { name: "Contexte de la roadmap" });
    await expect(context.getByRole("region", { name: "Fenêtres prévisionnelles" })).toContainText("Pilote parents sur deux écoles");
    await expect(context.getByRole("region", { name: "Avancement" })).toContainText("PH-02 · Portail parents");

    await page.getByLabel("Rechercher une phase ou une tâche").fill("bulletins");
    await expect(page.getByText("Bulletins", { exact: true })).toBeVisible();
    await expect(page.getByText("Cahier de liaison")).toHaveCount(0);
    await page.getByLabel("Rechercher une phase ou une tâche").fill("zzz");
    await expect(page.getByText("Aucun résultat")).toBeVisible();
  });

  test("the active tab is kept in the URL", async ({ page }) => {
    await page.goto("/roadmaps");
    await page.getByRole("tab", { name: /Backlog GitHub/ }).click();
    await expect(page).toHaveURL(/tab=backlog/);
    await page.reload();
    await expect(page.getByRole("tab", { name: /Backlog GitHub/ })).toHaveAttribute("aria-selected", "true");
  });

  test("backlog groups open issues by phase, priority first, and filters by state and text", async ({ page }) => {
    await page.goto("/roadmaps?tab=backlog");
    const backlog = page.getByRole("region", { name: "Backlog GitHub" });
    await expect(backlog.getByRole("link")).toHaveCount(3);
    const current = backlog.getByRole("region", { name: "PH-02 · Portail parents" });
    await expect(current.getByRole("listitem")).toHaveCount(2);
    await expect(current.getByRole("listitem").nth(0)).toContainText("#38");
    await expect(current.getByRole("listitem").nth(0)).toContainText("P1");
    await expect(current.getByRole("listitem").nth(0)).toContainText("Epic");
    await page.getByRole("button", { name: "Fermées (1)" }).click();
    await expect(backlog.getByRole("link", { name: "SSO : déconnexion globale" })).toHaveAttribute("href", /issues\/35$/);
    await page.getByRole("button", { name: "Toutes (4)" }).click();
    await page.getByLabel("Rechercher une issue").fill("csv");
    await expect(backlog.getByRole("link")).toHaveCount(1);
    await expect(backlog.getByRole("region", { name: "PH-03 · Évaluations" })).toContainText("Grilles : import CSV");
    await page.getByLabel("Rechercher une issue").fill("zzz");
    await expect(backlog).toContainText("Aucune issue ne correspond aux filtres.");
    await expect(page.getByRole("complementary", { name: "Synthèse du backlog" })).toContainText("Epics ouverts");
  });

  test("portfolio ranks products by health, riskiest first", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    const cards = page.getByRole("list", { name: "Produits, du plus à risque au plus sain" }).getByRole("listitem");
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toContainText("Trigenys Studio");
    await expect(cards.nth(0)).toContainText("À risque");
    await expect(cards.nth(0)).toContainText("2 alertes dont 1 P1 · 1 publication en échec");
    await expect(cards.nth(0).getByRole("link", { name: "Ouvrir Trigenys Studio" })).toHaveAttribute("href", "/today?product=studio");
    await expect(cards.nth(1)).toContainText("À surveiller");
    await expect(cards.nth(2)).toContainText("Sain");
    await expect(page.getByText("1 à risque", { exact: true })).toBeVisible();
  });

  test("portfolio health reports a failed load with a retry", async ({ page }) => {
    await page.route(/\/portfolio(\?.*)?$/, (route) =>
      route.request().resourceType() === "document"
        ? route.continue()
        : route.fulfill({ status: 500, contentType: "application/problem+json", body: JSON.stringify({ title: "Erreur", status: 500 }) }),
    );
    await page.goto("/roadmaps?tab=portfolio");
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Produits, du plus à risque au plus sain" })).toHaveCount(0);
  });

  test("several projects get a switcher that keeps the choice in the URL", async ({ page }) => {
    await mockRoadmaps(page, [schoolRoadmap, { ...schoolRoadmap, id: "insight", title: "Insight", phases: [], backlog: [] }]);
    await page.goto("/roadmaps");
    const projects = page.getByRole("navigation", { name: "Projets" });
    await projects.getByRole("button", { name: "Insight" }).click();
    await expect(page).toHaveURL(/project=insight/);
    await expect(page.getByRole("heading", { level: 1, name: "Roadmap d'exécution — Insight" })).toBeVisible();
    await expect(page.getByText("Aucune phase publiée")).toBeVisible();
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every tab meets WCAG AA without horizontal overflow (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      for (const tab of ["phases", "backlog", "portfolio"]) {
        await page.goto(`/roadmaps?tab=${tab}`);
        await expect(page.getByRole("tab", { selected: true })).toBeVisible();
        expect(await seriousViolations(page), tab).toEqual([]);
        expect(await noOverflow(page), tab).toBe(true);
      }
    });
  }
});
