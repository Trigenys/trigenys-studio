import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";

// Screen 23, personal profile: the member reads and changes their own display
// zone and currency through /me/preferences. `null` restores the organisation
// default; the server refuses unknown values; nothing here touches anyone else.

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const patches = (page: Page) => {
  const sent: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().endsWith("/me/preferences")) sent.push(r.postDataJSON());
  });
  return sent;
};

test("reads the organisation defaults and shows a live preview", async ({ page }) => {
  await mockApi(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Paramètres" })).toBeVisible();
  const access = page.getByRole("list", { name: "Vos accès" });
  await expect(access.getByText("Production · Trigenys Insight")).toBeVisible();
  await expect(access.getByText("Relecture · toute l’organisation")).toBeVisible();
  const zone = page.getByLabel("Fuseau horaire");
  await expect(zone).toHaveValue("Africa/Douala");
  await expect(page.getByLabel("Devise")).toHaveValue("XAF");
  await expect(page.getByText("Africa/Douala · UTC+01:00")).toBeVisible();
  await expect(page.getByText(/1\s250\s000\s+FCFA/)).toBeVisible();
  // Already on the defaults: nothing to save, nothing to reset.
  await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Revenir au fuseau/ })).toHaveCount(0);
});

test("saves only what changed, then restores the organisation zone with null", async ({ page }) => {
  await mockApi(page);
  const sent = patches(page);
  await page.goto("/settings");
  await page.getByLabel("Fuseau horaire").fill("europe/paris");
  await expect(page.getByText(/^Europe\/Paris · UTC/)).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Préférences enregistrées." })).toBeVisible();
  await expect(page.getByLabel("Fuseau horaire")).toHaveValue("Europe/Paris");
  expect(sent).toEqual([{ timeZone: "Europe/Paris" }]);

  await page.getByRole("button", { name: "Revenir au fuseau de l’organisation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Fuseau de l’organisation rétabli." })).toBeVisible();
  await expect(page.getByLabel("Fuseau horaire")).toHaveValue("Africa/Douala");
  expect(sent).toEqual([{ timeZone: "Europe/Paris" }, { timeZone: null }]);

  await page.getByLabel("Devise").selectOption("EUR");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("button", { name: "Revenir à la devise de l’organisation" })).toBeVisible();
  expect(sent.at(-1)).toEqual({ currency: "EUR" });
});

test("an unknown zone is caught before the round trip", async ({ page }) => {
  await mockApi(page);
  const sent = patches(page);
  await page.goto("/settings");
  const zone = page.getByLabel("Fuseau horaire");
  await zone.fill("+01:00");
  await expect(zone).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(/Fuseau inconnu/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  expect(sent).toEqual([]);
});

test("server refusals and expired sessions are explained", async ({ page }) => {
  await mockApi(page, { preferencesStatus: 400 });
  await page.goto("/settings");
  await page.getByLabel("Devise").selectOption("EUR");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("alert")).toHaveText(/refusé ce fuseau ou cette devise/);
  // The form keeps the member's choice so they can correct it.
  await expect(page.getByLabel("Devise")).toHaveValue("EUR");
});

test("a 401 on save asks the member to sign in again", async ({ page }) => {
  await mockApi(page, { preferencesStatus: 401 });
  await page.goto("/settings");
  await page.getByLabel("Devise").selectOption("EUR");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("alert")).toHaveText(/session a expiré/);
});

test("weekly labels follow the organisation zone, not the member's own", async ({ page }) => {
  await mockApi(page, { displayZone: "Europe/Paris" });
  await page.goto("/reports");
  await expect(page.getByText(/heure de l’organisation \(Africa\/Douala\)/)).toBeVisible();
});

test("reachable from the account menu, without accessibility violation", async ({ page, isMobile }) => {
  await mockApi(page);
  await page.goto("/today");
  if (isMobile) await page.getByText("Compte", { exact: true }).click();
  await page.getByRole("link", { name: "Paramètres" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByLabel("Fuseau horaire")).toHaveValue("Africa/Douala");
  expect(await seriousViolations(page)).toEqual([]);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  expect(await seriousViolations(page)).toEqual([]);
});
