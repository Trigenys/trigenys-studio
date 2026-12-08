import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const json = (body: unknown, status = 200) => ({
  status,
  contentType: status >= 400 ? "application/problem+json" : "application/json",
  body: JSON.stringify(body),
});

test.describe("FE-03 — Editorial Workspace", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("calendar opens on the week board and offers the monthly grid and the list, without overflow", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await mockApi(page);
    await page.goto("/calendar");
    await expect(page.getByRole("heading", { level: 1, name: /Calendrier éditorial — Semaine \d+/ })).toBeVisible();

    const views = page.getByRole("group", { name: "Affichage du calendrier" });
    const week = views.getByRole("button", { name: "Semaine" });
    const month = views.getByRole("button", { name: "Mois" });
    await expect(week).toHaveAttribute("aria-pressed", "true");

    // Week board: today is always shown, with its time-sorted programme.
    const today = page.getByRole("list", { name: "Jours" }).locator(':scope > li[aria-current="date"]');
    await expect(today).toHaveCount(1);
    const programme = today.getByRole("list", { name: /^Programme du / }).locator(":scope > li");
    await expect(programme.first()).toContainText("15:00 · Échéance");
    await expect(programme.first().getByRole("link", { name: "Lancement Insight sur LinkedIn" })).toHaveAttribute("href", /\/tasks\//);
    expect(await seriousViolations(page)).toEqual([]);

    await month.click();
    await expect(month).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Calendrier éditorial — [A-ZÉ]/);
    const region = page.getByRole("region", { name: "Grille mensuelle 7 jours" });
    await expect(region).toBeVisible();
    for (const dow of ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]) {
      await expect(region.getByText(dow, { exact: true })).toBeVisible();
    }
    expect(await seriousViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await views.getByRole("button", { name: "Liste" }).click();
    await expect(region).toBeHidden();
    await expect(page.getByRole("list", { name: "Jours" })).toBeVisible();
  });

  test("calendar week navigation moves by seven days and comes back to today", async ({ page }) => {
    await mockApi(page);
    await page.goto("/calendar");
    const h1 = page.getByRole("heading", { level: 1 });
    const current = await h1.textContent();
    await page.getByRole("button", { name: "Semaine suivante" }).click();
    await expect(h1).not.toHaveText(current ?? "");
    await page.getByRole("button", { name: "Aujourd'hui" }).click();
    await expect(h1).toHaveText(current ?? "");
  });

  test("calendar keeps the selected product in the URL", async ({ page }) => {
    await mockApi(page);
    await page.goto("/calendar");
    await page.getByRole("combobox", { name: "Périmètre actif" }).selectOption("insight");
    await expect(page).toHaveURL(/product=insight/);
  });


  test("approvals history lists the decision and flags a superseded version", async ({ page }) => {
    await mockApi(page);
    const task = tasks[0]!;
    await page.route(new RegExp(`/tasks/${task.id}/approvals$`), (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill(
        json([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            taskId: task.id,
            contentVersionId: "00000000-0000-4000-8000-000000000000",
            decision: "approved",
            comment: "Validé après relecture.",
            actorId: "u-reviewer",
            createdAt: "2026-12-01T09:00:00.000Z",
          },
        ]),
      );
    });
    await page.goto(`/tasks/${task.id}`);
    await page.getByRole("tab", { name: /^Versions/ }).click();
    await expect(page.getByRole("heading", { name: "Historique des approbations (4 yeux)" })).toBeVisible();
    await expect(page.getByText("Validé après relecture.")).toBeVisible();
    await expect(page.getByText("Approuvée", { exact: true })).toBeVisible();
    await expect(page.getByText("Version antérieure")).toBeVisible();
  });

  test("a stale save offers to reload the current version instead of overwriting it", async ({ page }) => {
    await mockApi(page);
    const task = tasks[0]!;
    await page.route(new RegExp(`/tasks/${task.id}/versions$`), (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      return route.fulfill(json({ type: "about:blank", title: "Conflict", status: 409, detail: "baseVersionId is no longer the latest version" }, 409));
    });
    await page.goto(`/tasks/${task.id}`);
    await page.getByLabel("Texte").fill("Brouillon concurrent.");
    await page.getByRole("button", { name: "Enregistrer la version" }).click();
    await expect(page.getByRole("button", { name: "Recharger la version actuelle" })).toBeVisible();
  });

  test("the review queue explains the four-eyes rule", async ({ page }) => {
    await mockApi(page);
    await page.goto("/review");
    await expect(page.getByRole("region", { name: "Gouvernance des approbations" })).toContainText("règle des 4 yeux");
  });

  test("reporting and series expose their key figures with WCAG AA in dark mode", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await mockApi(page, { admin: true });
    await page.goto("/reports");
    await expect(page.getByText("Tâches échues")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
