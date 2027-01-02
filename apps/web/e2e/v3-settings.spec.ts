import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { me, mockApi } from "./api-mock";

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

const guide = (page: Page) => page.getByRole("region", { name: "Bien démarrer selon vos rôles" });

test("role guide combines production and review without global administration", async ({ page }) => {
  await mockApi(page);
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByRole("heading", { name: "Production · Trigenys Insight" })).toBeVisible();
  await expect(section.getByRole("heading", { name: "Relecture · toute l’organisation" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Mes tâches de production" })).toHaveAttribute("href", "/mine?product=insight");
  await expect(section.getByRole("link", { name: "File de validation" })).toHaveAttribute("href", "/review");
  await expect(section.getByText(/Ne validez jamais un contenu dont vous êtes l’auteur/)).toBeVisible();
  await expect(section.getByRole("link", { name: "Gérer l’équipe et les rôles" })).toHaveCount(0);
  await section.getByRole("link", { name: "Mes tâches de production" }).click();
  await expect(page).toHaveURL(/\/mine\?product=insight$/);
});

test("operator-only guide does not offer approval or administration", async ({ page }) => {
  await mockApi(page);
  await page.route("**/me", (route) => route.fulfill({ json: { ...me, grants: [{ role: "operator", productId: "insight" }] } }));
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByRole("link", { name: "Mes tâches de production" })).toBeVisible();
  await expect(section.getByRole("link", { name: "File de validation" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Gérer les produits" })).toHaveCount(0);
});

test("reviewer guide offers only review journeys", async ({ page }) => {
  await mockApi(page, { reviewerOnly: true });
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByRole("link", { name: "File de validation" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Mes tâches de production" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Gérer l’équipe et les rôles" })).toHaveCount(0);
});

test("global admin guide includes organisation administration", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByRole("link", { name: "Gérer l’équipe et les rôles" })).toHaveAttribute("href", "/team");
  await expect(section.getByRole("link", { name: "Gérer les produits" })).toHaveAttribute("href", "/organisation");
  await expect(section.getByRole("link", { name: "Mes tâches de production" })).toHaveAttribute("href", "/mine");
  await expect(section.getByRole("link", { name: "File de validation" })).toHaveAttribute("href", "/review");
});

test("product admin guide stays within the assigned product", async ({ page }) => {
  await mockApi(page);
  await page.route("**/me", (route) => route.fulfill({ json: { ...me, grants: [{ role: "admin", productId: "insight" }] } }));
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByRole("heading", { name: "Administration · Trigenys Insight" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Mes tâches de production" })).toHaveAttribute("href", "/mine?product=insight");
  await expect(section.getByRole("link", { name: "File de validation" })).toHaveAttribute("href", "/review?product=insight");
  await expect(section.getByRole("link", { name: "Gérer les produits" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Gérer l’équipe et les rôles" })).toHaveCount(0);
});

test("member without grants receives guidance without links to restricted actions", async ({ page }) => {
  await mockApi(page);
  await page.route("**/me", (route) => route.fulfill({ json: { ...me, grants: [] } }));
  await page.goto("/settings");
  const section = guide(page);
  await expect(section.getByText(/Aucun rôle attribué/)).toBeVisible();
  await expect(section.getByRole("link")).toHaveCount(0);
});

const favoritesCard = (page: Page) => page.getByRole("region", { name: "Produits favoris" });

function favoriteWrites(page: Page) {
  const sent: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/me/favorites")) sent.push(r.postDataJSON());
  });
  return sent;
}

test("favourite products are saved in order and lead the scope selector", async ({ page }) => {
  await mockApi(page);
  const sent = favoriteWrites(page);
  await page.goto("/settings");
  const card = favoritesCard(page);
  const saved = card.getByRole("status");

  // The box follows the saved list, a moment after the click: check() would read it too early.
  await card.getByRole("checkbox", { name: "Précis Translator" }).click();
  await expect(card.getByRole("checkbox", { name: "Précis Translator" })).toBeChecked();
  await expect(saved).toHaveText("Favoris enregistrés.");
  await card.getByRole("checkbox", { name: "Atelier Maître" }).click();
  await expect(card.getByRole("checkbox", { name: "Atelier Maître" })).toBeChecked();
  await expect(card.getByRole("button", { name: "Monter Atelier Maître" })).toBeEnabled();
  await card.getByRole("button", { name: "Monter Atelier Maître" }).click();
  await expect(card.getByRole("listitem").first()).toContainText("Atelier Maître");
  await expect.poll(() => sent).toEqual([
    { productIds: ["precis"] },
    { productIds: ["precis", "atelier"] },
    { productIds: ["atelier", "precis"] },
  ]);
  expect(await seriousViolations(page)).toEqual([]);

  // The selector is in the page on narrow screens and in the top bar otherwise.
  await page.goto("/today");
  const scope = page.getByRole("combobox", { name: "Périmètre actif" });
  await expect(scope.locator('optgroup[label="Favoris"] option')).toHaveText(["Atelier Maître", "Précis Translator"]);
  await expect(scope.locator('optgroup[label="Autres produits"] option')).toHaveText(["Trigenys Insight"]);
  expect(await seriousViolations(page)).toEqual([]);

  await page.goto("/settings");
  await expect(card.getByRole("checkbox", { name: "Atelier Maître" })).toBeChecked();
  await card.getByRole("checkbox", { name: "Atelier Maître" }).click();
  await expect(card.getByRole("checkbox", { name: "Atelier Maître" })).not.toBeChecked();
  await expect(saved).toHaveText("Favoris enregistrés.");
  expect(sent.at(-1)).toEqual({ productIds: ["precis"] });
  await expect(card.getByRole("listitem").first()).toContainText("Précis Translator");
});

test("a refused favourite is explained and the server list comes back", async ({ page }) => {
  await mockApi(page);
  await page.route("**/me/favorites", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 422, contentType: "application/problem+json", json: { type: "about:blank", title: "Unknown product", status: 422 } })
      : route.fallback(),
  );
  await page.goto("/settings");
  const card = favoritesCard(page);
  await card.getByRole("checkbox", { name: "Trigenys Insight" }).click();
  await expect(card.getByRole("alert")).toContainText("vos accès ont peut-être changé");
  await expect(card.getByRole("checkbox", { name: "Trigenys Insight" })).not.toBeChecked();
});

test("only products covered by a grant can be favourites", async ({ page }) => {
  await mockApi(page);
  await page.route("**/me", (route) => route.fulfill({ json: { ...me, grants: [{ role: "operator", productId: "insight" }] } }));
  await page.goto("/settings");
  await expect(favoritesCard(page).getByRole("checkbox")).toHaveCount(1);
  await expect(favoritesCard(page).getByRole("checkbox", { name: "Trigenys Insight" })).toBeVisible();
});
