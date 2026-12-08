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

test.describe("Ma journée — board", () => {
  test("greets the user with today's priorities and validations", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText("Ma journée");
    await expect(h1).toContainText("Bonjour Opératrice");
    // Two actionable tasks assigned to me; one approval I may decide (someone else's content).
    await expect(h1).toContainText("2 priorités, 1 validation");
    await expect(page.getByRole("link", { name: /^Reprendre Lancement Insight sur LinkedIn/ })).toHaveAttribute("href", `/tasks/${tasks[0]!.id}`);
  });

  test("lays out agenda, priorities, approvals and notifications", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");

    const agenda = page.getByRole("list", { name: "Agenda du jour" }).locator(":scope > li");
    await expect(agenda.first()).toContainText("Lancement Insight sur LinkedIn");
    await expect(agenda.first()).toContainText("15:00");
    await expect(agenda.first()).toContainText("Échéance · Trigenys Insight");

    const priorities = page.getByRole("list", { name: "Mes tâches prioritaires" }).locator(":scope > li");
    await expect(priorities).toHaveCount(2);
    await expect(priorities.first()).toContainText("Lancement Insight sur LinkedIn");
    await expect(priorities.first()).toContainText("Rédiger le contenu");
    await expect(page.getByRole("region", { name: "Mes tâches prioritaires" })).toContainText("2 actives");

    const approvals = page.getByRole("list", { name: "Validations en attente" }).locator(":scope > li");
    await expect(approvals).toHaveCount(1);
    await expect(approvals.getByRole("link", { name: "Relire Édito de novembre" })).toHaveAttribute("href", `/tasks/${tasks[1]!.id}`);

    const notes = page.getByRole("list", { name: "Notifications" }).locator(":scope > li");
    await expect(notes.first()).toContainText("Tâche en retard : Atelier Maître — rétrospective");
    await expect(page.getByRole("region", { name: "Notifications" }).getByRole("link", { name: "Tout voir" })).toHaveAttribute("href", "/alerts");

    // The full work queue stays below the board.
    await expect(page.getByRole("heading", { level: 2, name: "File de travail" })).toBeVisible();
    await expect(page.locator(".task-list > li")).toHaveCount(3);
  });

  test("own content waiting for approval is shown but not offered for review", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/today");
    // Admin authored the newsletter (createdBy u-admin): four-eyes rule.
    const approvals = page.getByRole("list", { name: "Validations en attente" });
    await expect(approvals.getByRole("link", { name: "Voir Édito de novembre" })).toBeVisible();
    await expect(approvals).toContainText("votre contenu");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("0 validation");
  });

  test("the product scope narrows every block", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today?product=atelier");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("0 priorité, 0 validation");
    await expect(page.getByRole("region", { name: "Mes tâches prioritaires" })).toContainText("Aucune action personnelle immédiate.");
    await expect(page.getByRole("region", { name: "Validations en attente" })).toContainText("Aucun contenu n'attend une validation.");
    await expect(page.getByRole("link", { name: /^Reprendre/ })).toHaveCount(0);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`is accessible and fits the viewport (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockApi(page);
      await page.goto("/today");
      await expect(page.getByRole("list", { name: "Mes tâches prioritaires" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Notifications" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      expect(await noOverflow(page)).toBe(true);
    });
  }
});
