import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";

const DRAFT = tasks[0]!;
const openEdit = async (page: Page) => {
  await page.goto(`/tasks/${DRAFT.id}`);
  await page.getByText("Modifier la tâche").click();
};

test.describe("Task series, language and reviewer", () => {
  test("a new task sends the three fields", async ({ page }) => {
    await mockApi(page);
    await page.goto("/tasks/new?product=insight");
    await page.getByLabel("Titre").fill("Épisode 2");
    await page.getByLabel("Série").selectOption({ label: "Stratégies industrielles" });
    await page.getByLabel("Langue").fill("fr-CM");
    await page.getByLabel("Relecteur").selectOption({ label: "Admin" });
    const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/tasks"));
    await page.getByRole("button", { name: "Créer la tâche" }).click();
    expect((await sent).postDataJSON()).toMatchObject({ seriesKey: "industry", language: "fr-CM", reviewerId: "u-admin" });
    await expect(page.getByRole("definition").filter({ hasText: "fr-CM" })).toBeVisible();
  });

  test("an edit sends only what changed, and an empty value clears it", async ({ page }) => {
    await mockApi(page);
    await openEdit(page);
    await page.getByLabel("Relecteur").selectOption({ label: "Admin" });
    let sent = page.waitForRequest((r) => r.method() === "PATCH");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    const first = (await sent).postDataJSON();
    expect(first).toMatchObject({ reviewerId: "u-admin" });
    expect(first).not.toHaveProperty("seriesKey");
    expect(first).not.toHaveProperty("language");
    await expect(page.getByRole("term").filter({ hasText: "Relecteur désigné" })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: "Admin" })).toBeVisible();

    await page.getByLabel("Relecteur").selectOption({ label: "Non désigné" });
    sent = page.waitForRequest((r) => r.method() === "PATCH");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    expect((await sent).postDataJSON()).toMatchObject({ reviewerId: null });
  });

  for (const [status, title, message] of [
    [422, "Reviewer cannot review this product", "Cette personne n'a pas le rôle pour relire ce produit."],
    [422, "Unknown editorial series", "Cette série n'existe pas sur ce produit."],
    [409, "Task belongs to an episode of another series", "Cette tâche appartient à un épisode d'une autre série"],
  ] as const) {
    test(`refusal "${title}" is explained and keeps the input`, async ({ page }) => {
      await mockApi(page);
      await page.route(/\/tasks\/[0-9a-f-]{36}$/, (route) =>
        route.request().method() === "PATCH" ? route.fulfill({ status, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title, status }) }) : route.fallback(),
      );
      await openEdit(page);
      await page.getByLabel("Langue").fill("en");
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText(message);
      await expect(page.getByRole("alert").getByRole("button", { name: "Recharger" })).toHaveCount(0);
      await expect(page.getByLabel("Langue")).toHaveValue("en");
    });
  }

  test("the library filters by series and the review queue by designated reviewer", async ({ page }) => {
    await mockApi(page);
    const listed = tasks.map((t, i) => ({ ...t, seriesKey: i === 0 ? "industry" : null, reviewerId: t.state === "awaiting_approval" && i % 2 === 0 ? "u-operator" : null }));
    await page.route("**/tasks", (route) => (route.request().resourceType() === "document" ? route.continue() : route.fulfill({ json: listed })));
    await page.goto("/library");
    await page.getByLabel("Série").selectOption("industry");
    await expect(page).toHaveURL(/series=industry/);
    await expect(page.locator(".task-list > li")).toHaveCount(1);

    await page.goto("/review");
    const mine = listed.filter((t) => t.state === "awaiting_approval" && t.reviewerId === "u-operator").length;
    await page.getByLabel("Seulement celles qui me sont désignées").check();
    await expect(page).toHaveURL(/reviewer=me/);
    await expect(page.locator(".task-list > li")).toHaveCount(mine);
  });
});
