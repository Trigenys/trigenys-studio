import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { me, mockApi } from "./api-mock";

// GET /calendar has no assignee parameter: the page filters what it received.
async function threeOwners(page: Page) {
  const at = new Date();
  at.setHours(10, 0, 0, 0);
  const due = (n: number, title: string, assigneeId: string | null, assigneeName: string | null) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`, title, productId: "insight", state: "preparing", dueAt: at.toISOString(), assigneeId, assigneeName,
  });
  await page.route(/\/calendar\?.*$/, (route) => {
    // App and API share the test origin: leave page navigations alone.
    if (route.request().resourceType() === "document") return route.continue();
    const q = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: {
      from: q.get("from"), to: q.get("to"), deliveries: [],
      dueTasks: [due(1, "Ma tâche", me.userId, me.name), due(2, "Tâche d’Admin", "u-admin", "Admin"), due(3, "Tâche libre", null, null)],
    } });
  });
}

test("filters the calendar by the person responsible and keeps the choice in the URL", async ({ page }) => {
  await mockApi(page);
  await threeOwners(page);
  await page.goto("/calendar");
  const main = page.getByRole("main");
  const filter = page.getByRole("combobox", { name: "Responsable" });
  const link = (name: string) => main.getByRole("link", { name });
  await expect(main.getByText("0 publication · 3 échéances")).toBeVisible();
  await expect(main.locator(".cal-card-who")).toHaveText([me.name, "Admin", "Non assignée"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await filter.selectOption({ label: "Moi" });
  await expect(main.getByText("0 publication · 1 échéance")).toBeVisible();
  await expect(link("Ma tâche")).toBeVisible();
  await expect(link("Tâche d’Admin")).toHaveCount(0);
  await expect(page).toHaveURL(/assignee=me/);

  await filter.selectOption({ label: "Non assignée" });
  await expect(link("Tâche libre")).toBeVisible();
  await expect(link("Ma tâche")).toHaveCount(0);

  await filter.selectOption({ label: "Admin" });
  await page.reload();
  await expect(filter).toHaveValue("u-admin");
  await expect(link("Tâche d’Admin")).toBeVisible();
  await expect(link("Tâche libre")).toHaveCount(0);

  await page.getByRole("button", { name: "Liste" }).click();
  await expect(main.getByText("· Admin", { exact: false })).toBeVisible();
  const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(a11y.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);

  await filter.selectOption({ label: "Tous les responsables" });
  await expect(link("Ma tâche")).toBeVisible();
  await expect(page).not.toHaveURL(/assignee=/);
});

test("says so when the chosen person holds nothing in the period", async ({ page }) => {
  await mockApi(page);
  await threeOwners(page);
  await page.goto("/calendar?assignee=u-parti");
  const filter = page.getByRole("combobox", { name: "Responsable" });
  await expect(filter).toHaveValue("u-parti");
  await expect(filter.locator("option:checked")).toHaveText("Responsable choisi (rien sur la période)");
  await expect(page.getByRole("main").getByText("0 publication · 0 échéance")).toBeVisible();
});
