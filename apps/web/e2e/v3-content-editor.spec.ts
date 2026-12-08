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

test.describe("Éditeur de contenu", () => {
  test("pairs the writing space with a steering rail", async ({ page }) => {
    await mockApi(page);
    await page.goto(`/tasks/${tasks[0]!.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Lancement Insight sur LinkedIn" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Fil d'Ariane" }).getByRole("link", { name: /Contenus/ })).toHaveAttribute("href", "/library");

    const rail = page.getByRole("complementary", { name: "Pilotage de la tâche" });
    // The forward move is the primary action of the rail.
    await expect(rail.getByRole("group", { name: "Transitions" }).getByRole("button", { name: /En relecture/ })).toHaveClass(/btn-primary/);
    await expect(rail.getByRole("list", { name: "Progression éditoriale" }).getByRole("listitem").filter({ hasText: "Production" })).toHaveAttribute("aria-current", "step");
    await expect(rail).toContainText("Prochaine étape : Rédiger le contenu");

    const tabs = page.getByRole("tablist", { name: "Espace de rédaction" });
    await expect(tabs.getByRole("tab", { name: /^Rédaction/ })).toHaveAttribute("aria-selected", "true");
    await expect(tabs.getByRole("tab", { name: /^Versions\s*1/ })).toBeVisible();
  });

  test("keeps the active tab in the URL and the draft across tabs", async ({ page }) => {
    await mockApi(page);
    await page.goto(`/tasks/${tasks[0]!.id}`);
    await page.getByLabel("Texte", { exact: true }).fill("Premier jet de l'annonce");
    await expect(page.getByText("4 mots · 1 min de lecture")).toBeVisible();

    await page.getByRole("tab", { name: /^Sources/ }).click();
    await expect(page).toHaveURL(/tab=sources/);
    await expect(page.getByRole("heading", { name: "Dossier" })).toBeVisible();

    await page.getByRole("tab", { name: /^Rédaction/ }).click();
    await expect(page).not.toHaveURL(/tab=/);
    await expect(page.getByLabel("Texte", { exact: true })).toHaveValue("Premier jet de l'annonce");

    await page.goto(`/tasks/${tasks[0]!.id}?tab=versions`);
    await expect(page.getByRole("tab", { name: /^Versions/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Historique des transitions" })).toBeVisible();
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`is accessible and fits the viewport (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockApi(page);
      await page.goto(`/tasks/${tasks[0]!.id}`);
      await expect(page.getByRole("group", { name: "Barre d'édition" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      expect(await noOverflow(page)).toBe(true);
    });
  }
});
