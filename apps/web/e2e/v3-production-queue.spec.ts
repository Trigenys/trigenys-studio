import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("File de production", () => {
  test("breaks the view down by stage and filters on a stage", async ({ page }) => {
    await mockApi(page);
    await page.goto("/library");
    await expect(page.getByRole("heading", { level: 1, name: "Bibliothèque de contenus" })).toBeVisible();
    await expect(page.getByText("5 contenus · 1 en retard · 1 en approbation")).toBeVisible();

    const stages = page.getByRole("group", { name: "Étapes de production" });
    await expect(stages.getByRole("button")).toHaveText([/^Brief\s*1/, /^Rédaction\s*1/, /^Relecture\s*1/, /^Approbation\s*1/, /^Programmation\s*1/, /^Publié\s*0/]);

    const approval = stages.getByRole("button", { name: /Approbation/ });
    await approval.click();
    await expect(approval).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/stage=approval/);
    const items = page.locator(".task-list > li");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("Édito de novembre");

    // Pressing the stage again clears the filter.
    await approval.click();
    await expect(page).not.toHaveURL(/stage=/);
    await expect(items).toHaveCount(5);
  });

  test("an empty stage says so within the view", async ({ page }) => {
    await mockApi(page);
    await page.goto("/scheduled?stage=approval");
    await expect(page.getByRole("status")).toContainText("Aucun contenu à l'étape « Approbation » dans cette vue.");
  });

  test("cards show the reference, the next action and who holds the task", async ({ page }) => {
    await mockApi(page);
    await page.goto("/library");
    const first = page.locator(".task-list > li").first();
    await expect(first).toContainText("#1111 · Post · Trigenys Insight");
    await expect(first).toContainText("Rédiger le contenu");
    await expect(first).toContainText("Vous");
    await expect(page.locator(".task-list > li").nth(1)).toContainText("Non assignée");
  });

  test("named assignees come from the product directory", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/library");
    await expect(page.locator(".task-list > li").first()).toContainText("Opératrice");
  });

  test("the active brief follows the previewed card", async ({ page, isMobile }) => {
    test.skip(isMobile, "the brief panel is a wide-screen complement");
    await mockApi(page);
    await page.goto("/library");
    const brief = page.getByRole("complementary", { name: /Brief actif/ });
    await expect(brief).toContainText("Lancement Insight sur LinkedIn");
    await expect(brief).toContainText("Annoncer la sortie d'Insight");
    await expect(brief.getByRole("listitem").filter({ hasText: "Production" })).toHaveAttribute("aria-current", "step");

    await page.getByRole("button", { name: "Aperçu du brief : Édito de novembre" }).click();
    await expect(page.getByRole("button", { name: "Aperçu du brief : Édito de novembre" })).toHaveAttribute("aria-pressed", "true");
    await expect(brief).toContainText("Édito de novembre");
    await expect(brief).toContainText("Brief non renseigné");
    await expect(brief).toContainText("Attendre la validation");
    await expect(brief.getByRole("link", { name: /^Ouvrir dans l'éditeur/ })).toHaveAttribute("href", `/tasks/${tasks[1]!.id}`);
    await expect(brief.getByRole("link", { name: "Voir le calendrier" })).toHaveAttribute("href", "/calendar?product=insight");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`is accessible and fits the viewport (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockApi(page);
      await page.goto("/library");
      await expect(page.getByRole("group", { name: "Étapes de production" })).toBeVisible();
      await expect(page.locator(".task-list > li")).toHaveCount(5);
      expect(await seriousViolations(page)).toEqual([]);
      expect(await noOverflow(page)).toBe(true);
    });
  }
});
