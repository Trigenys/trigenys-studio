import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { openSettings } from "./nav";

// Watch (veille) reports are an admin screen: the report sent by the agent is
// shown as structured sections, and its priority actions are tracked as tasks.

test("an admin opens the watch report from the navigation and sees its structure", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/today");
  await openSettings(page, "Espace Veille & Intelligence");
  await page.getByRole("link", { name: "Veille" }).first().click();
  await expect(page).toHaveURL(/\/watch$/);
  await expect(page.getByRole("heading", { level: 1, name: "Veille" })).toBeVisible();

  // One report for the day, selected by default.
  const reports = page.getByRole("navigation", { name: "Rapports" }).getByRole("button");
  await expect(reports).toHaveCount(1);
  await expect(reports.first()).toHaveAttribute("aria-pressed", "true");
  await expect(reports.first()).toContainText("(3 à faire)");

  await expect(page.getByText("Période du 27 nov. 2026 au 28 nov. 2026")).toBeVisible();
  await expect(page.getByText("Pistes business à qualifier")).toBeVisible();
  const missions = page.getByRole("region", { name: "Missions et prospects Trigenys" });
  await expect(missions).toContainText("EMUC");
  await expect(missions).toContainText("contact envoyé");
  await expect(missions).toContainText("échéance 18 déc. 2026");
  await expect(page.getByRole("region", { name: "Marchés publics" })).toContainText("Rien à signaler.");
  const mail = page.getByRole("link", { name: "Alerte Gmail" });
  await expect(mail).toHaveAttribute("target", "_blank");
  await expect(mail).toHaveAttribute("rel", "noreferrer");

  const actions = page.getByRole("list", { name: "Actions prioritaires" }).locator(":scope > li");
  await expect(actions).toHaveCount(3);
  await expect(actions.first()).toContainText("Relancer EMUC avant le 18/12");

  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});

test("a priority action is marked done then reopened", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/watch");
  const madica = page.getByRole("list", { name: "Actions prioritaires" }).locator(":scope > li").filter({ hasText: "Madica" });
  await madica.getByRole("button", { name: /Marquer comme fait/ }).click();
  await expect(madica).toContainText("fait");
  await expect(page.getByRole("navigation", { name: "Rapports" }).getByRole("button").first()).toContainText("(2 à faire)");
  await madica.getByRole("button", { name: /Rouvrir/ }).click();
  await expect(madica).toContainText("à faire");
});

test("the watch screen is admin only", async ({ page }) => {
  await mockApi(page);
  await page.goto("/today");
  await expect(page.getByRole("link", { name: "Veille" })).toHaveCount(0);
  await page.goto("/watch");
  await expect(page).toHaveURL(/\/today$/);
});
