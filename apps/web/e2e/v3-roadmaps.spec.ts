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

  test("the masthead states sync status and shows progress per phase", async ({ page }) => {
    await page.goto("/roadmaps");
    const masthead = page.getByRole("region", { name: "SchoolOS" });
    await expect(masthead.getByRole("status")).toContainText("Synchronisé avec GitHub");
    await expect(masthead.getByRole("link", { name: "Roadmap officielle GitHub" })).toHaveAttribute("href", schoolRoadmap.sourceUrl);
    const track = masthead.getByRole("list", { name: "Progression des phases" });
    await expect(track.getByRole("listitem")).toHaveCount(3);
    await expect(track.getByRole("listitem").nth(0)).toContainText("2/2 préparés");
    await expect(track.getByRole("listitem").nth(1)).toContainText("Phase actuelle");
    await expect(track.getByRole("listitem").nth(1)).toContainText("1/3 préparés · 1 partiel");
    await expect(track.getByRole("listitem").nth(2)).toContainText("Prochaine étape");
  });

  test("a stale snapshot is announced as the last known state", async ({ page }) => {
    await mockRoadmaps(page, [{ ...schoolRoadmap, syncStatus: "stale" }]);
    await page.goto("/roadmaps");
    await expect(page.getByRole("region", { name: "SchoolOS" }).getByRole("status")).toContainText("Dernier état connu");
  });

  test("phases tab opens current and next phases, filters tasks and lists forecast windows", async ({ page }) => {
    await page.goto("/roadmaps");
    await expect(page.getByRole("tab", { name: /Phases & jalons/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Cahier de liaison")).toBeVisible();
    await expect(page.getByText("Authentification SSO")).toBeHidden();
    await expect(page.getByRole("complementary", { name: "Fenêtres prévisionnelles" })).toContainText("Pilote parents sur deux écoles");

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

  test("backlog defaults to open issues and filters by state and text", async ({ page }) => {
    await page.goto("/roadmaps?tab=backlog");
    const table = page.getByRole("table", { name: "Backlog GitHub" });
    await expect(table.getByRole("link")).toHaveCount(3);
    await page.getByRole("button", { name: "Fermées (1)" }).click();
    await expect(table.getByRole("link", { name: /#35/ })).toHaveAttribute("href", /issues\/35$/);
    await page.getByRole("button", { name: "Toutes (4)" }).click();
    await page.getByLabel("Rechercher une issue").fill("csv");
    await expect(table.getByRole("link")).toHaveCount(1);
    await expect(table).toContainText("Grilles : import CSV");
  });

  test("portfolio ranks products by health, riskiest first", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    const table = page.getByRole("table", { name: "Santé des produits" });
    const rows = table.getByRole("row").filter({ hasText: "Trigenys" });
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Trigenys Studio");
    await expect(rows.nth(0)).toContainText("À risque");
    await expect(rows.nth(0)).toContainText("2 dont 1 P1");
    await expect(rows.nth(1)).toContainText("À surveiller");
    await expect(rows.nth(2)).toContainText("Sain");
  });

  test("portfolio health reports a failed load with a retry", async ({ page }) => {
    await page.route(/\/portfolio(\?.*)?$/, (route) =>
      route.request().resourceType() === "document"
        ? route.continue()
        : route.fulfill({ status: 500, contentType: "application/problem+json", body: JSON.stringify({ title: "Erreur", status: 500 }) }),
    );
    await page.goto("/roadmaps?tab=portfolio");
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Santé des produits" })).toHaveCount(0);
  });

  test("several projects get a switcher that keeps the choice in the URL", async ({ page }) => {
    await mockRoadmaps(page, [schoolRoadmap, { ...schoolRoadmap, id: "insight", title: "Insight", phases: [], backlog: [] }]);
    await page.goto("/roadmaps");
    const projects = page.getByRole("navigation", { name: "Projets" });
    await projects.getByRole("button", { name: "Insight" }).click();
    await expect(page).toHaveURL(/project=insight/);
    await expect(page.getByRole("heading", { level: 2, name: "Insight" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Progression des phases" })).toHaveCount(0);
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
