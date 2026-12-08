import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockRoadmaps } from "./roadmap-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const strata = (page: Page) => page.getByRole("group", { name: "Typologie" });
const table = (page: Page) => page.getByRole("table", { name: "Santé des produits" });

test.describe("Product type — portfolio strata (screen 03)", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockRoadmaps(page);
  });

  test("each product shows its type and unclassified products read « Non classé »", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    await expect(page.getByLabel("Typologie de Trigenys Insight")).toHaveValue("MEDIA");
    await expect(page.getByLabel("Typologie de Trigenys Academy")).toHaveValue("PRODUCT");
    const studio = page.getByLabel("Typologie de Trigenys Studio");
    await expect(studio).toHaveValue("");
    await expect(studio.locator("option:checked")).toHaveText("Non classé");
  });

  test("strata chips count products, filter the table and keep the choice in the URL", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    await expect(strata(page).getByRole("button")).toHaveText(["Tous (3)", "Produits commerciaux (1)", "Média & intelligence (1)", "Non classés (1)"]);
    await strata(page).getByRole("button", { name: "Non classés (1)" }).click();
    await expect(page).toHaveURL(/type=none/);
    await expect(table(page).getByRole("row").filter({ hasText: "Trigenys" })).toHaveCount(1);
    await expect(table(page)).toContainText("Trigenys Studio");

    await page.reload();
    await expect(strata(page).getByRole("button", { name: "Non classés (1)" })).toHaveAttribute("aria-pressed", "true");
    await strata(page).getByRole("button", { name: "Tous (3)" }).click();
    await expect(page).not.toHaveURL(/type=/);
    await expect(table(page).getByRole("row").filter({ hasText: "Trigenys" })).toHaveCount(3);
  });

  test("an admin classifies a product: PATCH carries the type and the strata recount", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    const patch = page.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith("/products/studio"));
    await page.getByLabel("Typologie de Trigenys Studio").selectOption("INTERNAL_PLATFORM");
    expect((await patch).postDataJSON()).toEqual({ type: "INTERNAL_PLATFORM" });
    await expect(strata(page).getByRole("button", { name: "Plateformes opérationnelles (1)" })).toBeVisible();
    await expect(strata(page).getByRole("button", { name: /Non classés/ })).toHaveCount(0);

    const clear = page.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith("/products/insight"));
    await page.getByLabel("Typologie de Trigenys Insight").selectOption("");
    expect((await clear).postDataJSON()).toEqual({ type: null });
    await expect(strata(page).getByRole("button", { name: "Non classés (1)" })).toBeVisible();
  });

  test("a refused classification says so and keeps the stored type", async ({ page }) => {
    await page.route(/\/products\/academy$/, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 403, contentType: "application/problem+json", body: JSON.stringify({ title: "Admins only", status: 403, detail: "Admins only" }) })
        : route.fallback(),
    );
    await page.goto("/roadmaps?tab=portfolio");
    const select = page.getByLabel("Typologie de Trigenys Academy");
    await select.selectOption("R_AND_D");
    await expect(page.getByRole("alert").filter({ hasText: "Non enregistré" })).toBeVisible();
    await expect(select).toHaveValue("PRODUCT");
  });

  test("the strata view has no serious accessibility violation", async ({ page }) => {
    await page.goto("/roadmaps?tab=portfolio");
    await expect(table(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
