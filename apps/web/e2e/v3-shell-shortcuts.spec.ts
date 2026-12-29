import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";
import { mockRoadmaps } from "./roadmap-fixtures";

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("recently opened pages of other domains are offered in the sidebar and survive a reload", async ({ page, isMobile }) => {
  test.skip(isMobile, "the sidebar menu is replaced by the tab bar on phones");
  await mockApi(page, { admin: true });
  await page.goto("/documents");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/today");
  const recent = page.getByRole("navigation", { name: "Récemment consultés" });
  await expect(recent.getByRole("link")).toHaveText(["Documents"]);
  await page.reload();
  await recent.getByRole("link", { name: "Documents" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  expect(await serious(page)).toEqual([]);
});

test("a stored page the member may not open is never offered", async ({ page, isMobile }) => {
  test.skip(isMobile, "the sidebar menu is replaced by the tab bar on phones");
  await mockApi(page);
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("studio:recent:") ? '["/team","/inconnu","/documents"]' : read.call(this, key);
    };
  });
  await page.goto("/today");
  await expect(page.getByRole("navigation", { name: "Récemment consultés" }).getByRole("link")).toHaveText(["Documents"]);
});

test("G then a letter opens the page, but not while typing and not with a letter alone", async ({ page }) => {
  await mockApi(page, { admin: true });
  await mockRoadmaps(page);
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("r");
  await expect(page).toHaveURL(/\/today$/);
  await page.keyboard.press("g");
  await page.keyboard.press("r");
  await expect(page).toHaveURL(/\/roadmaps/);
  await page.keyboard.press("g");
  await page.keyboard.press("a");
  await expect(page).toHaveURL(/\/briefing$/);
  await page.goto("/tasks/new");
  const field = page.getByRole("main").getByRole("textbox").first();
  await field.focus();
  await page.keyboard.type("gr");
  await expect(field).toHaveValue("gr");
  await expect(page).toHaveURL(/\/tasks\/new$/);
});

test("the content page previews the latest version as text only", async ({ page }) => {
  await mockApi(page);
  const task = tasks[0]!;
  await page.goto(`/tasks/${task.id}`);
  await page.getByRole("tab", { name: "Visuels et diffusion" }).click();
  const previews = page.getByRole("region", { name: "Prévisualisations" });
  await expect(previews.getByRole("article")).toHaveCount(2);
  await expect(previews.getByRole("article", { name: "Blog" })).toContainText(task.title);
  await expect(previews.getByText(/Aperçu textuel uniquement/)).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  expect(await serious(page)).toEqual([]);
  await page.getByRole("tab", { name: /Versions/ }).click();
  await expect(page.getByText(/^Version \d+ · .* \d+ mots?$/).first()).toBeVisible();
});

test("the report sums each product up and names its sources", async ({ page }) => {
  await mockApi(page);
  await page.goto("/reports");
  const table = page.getByRole("table", { name: "Synthèse opérationnelle par produit" });
  await expect(table.getByRole("rowheader", { name: /Trigenys Insight/ })).toHaveCount(1);
  await expect(page.getByText(/Aucune mesure d'audience n'entre dans ce tableau/)).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  expect(await serious(page)).toEqual([]);
});

test("the organisation summary is counted from the products", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/organisation");
  const rows = page.getByRole("table", { name: "Produits" }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  await expect(page.getByLabel("Synthèse de l'organisation")).toContainText(`Produits${await rows.count()}`);
  expect(await noOverflow(page)).toBe(true);
  expect(await serious(page)).toEqual([]);
});

test("recently opened pages stay out of the phone header", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout only");
  await mockApi(page, { admin: true });
  await page.goto("/documents");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const recent = page.locator(".recent-nav");
  await expect(recent).toHaveCount(1);
  await expect(recent).toBeHidden();
});
