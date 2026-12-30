import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const table = (page: Page) => page.getByRole("table", { name: "Produits" });
const strata = (page: Page) => page.getByRole("list", { name: "Strates du portefeuille" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Nouveau produit" });

test.describe("Administration · Produits (screen 23)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a global admin reaches the catalogue from Réglages; a reviewer is sent back to today", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/brand-kits");
    await page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Produits" }).click();
    await expect(page).toHaveURL(/\/organisation$/);
    await expect(page.getByRole("heading", { level: 1, name: "Produits du portefeuille" })).toBeVisible();
    await expect(table(page).getByRole("row").filter({ hasText: "Précis Translator" })).toHaveCount(1);
    await expect(table(page)).toContainText("precis");
  });

  test("a non-admin is redirected and never sees the entry", async ({ page }) => {
    await mockApi(page);
    await page.goto("/organisation");
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("link", { name: "Produits", exact: true })).toHaveCount(0);
  });

  test("strata show every type, and products waiting for a type are flagged", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    const items = strata(page).getByRole("listitem");
    await expect(items).toHaveCount(6);
    await expect(items.last()).toContainText("3");
    await expect(items.last()).toContainText("Non classés");
    await expect(items.first()).toContainText("Aucun produit");

    const patch = page.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith("/products/atelier"));
    await page.getByLabel("Typologie de Atelier Maître").selectOption("R_AND_D");
    expect((await patch).postDataJSON()).toEqual({ type: "R_AND_D" });
    await expect(strata(page).getByRole("listitem").filter({ hasText: "R&D" })).toContainText("Atelier Maître");
  });

  test("creating a product derives the id from the name and reports a 201", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await page.getByRole("button", { name: "Nouveau produit" }).click();
    await expect(dialog(page)).toBeVisible();
    const submit = dialog(page).getByRole("button", { name: "Créer le produit" });
    await expect(submit).toBeDisabled();

    await dialog(page).getByLabel("Nom").fill("Trigenys Récette V3");
    await expect(dialog(page).getByLabel("Identifiant")).toHaveValue("trigenys-recette-v3");
    await dialog(page).getByLabel("Typologie").selectOption("INTERNAL_PLATFORM");
    const post = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/products"));
    await submit.click();
    expect((await post).postDataJSON()).toEqual({ id: "trigenys-recette-v3", name: "Trigenys Récette V3", type: "INTERNAL_PLATFORM" });

    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Produit « Trigenys Récette V3 » créé." })).toBeVisible();
    await expect(table(page)).toContainText("trigenys-recette-v3");
    await expect(strata(page).getByRole("listitem").filter({ hasText: "Plateformes opérationnelles" })).toContainText("Trigenys Récette V3");
  });

  test("replaying the same id and name is a no-op the page names as such", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await page.getByRole("button", { name: "Nouveau produit" }).click();
    await dialog(page).getByLabel("Nom").fill("Précis Translator");
    await dialog(page).getByLabel("Identifiant").fill("precis");
    const post = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/products"));
    await dialog(page).getByRole("button", { name: "Créer le produit" }).click();
    expect((await post).postDataJSON()).toEqual({ id: "precis", name: "Précis Translator" });
    await expect(page.getByRole("status").filter({ hasText: "existait déjà sous cet identifiant : rien n'a changé." })).toBeVisible();
    await expect(table(page).getByRole("row").filter({ hasText: "Précis Translator" })).toHaveCount(1);
  });

  test("an id taken by another product keeps the dialog open with an actionable message", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await page.getByRole("button", { name: "Nouveau produit" }).click();
    await dialog(page).getByLabel("Nom").fill("Autre produit");
    const slug = dialog(page).getByLabel("Identifiant");
    await slug.fill("-x");
    await expect(slug).toHaveAttribute("aria-invalid", "true");
    await expect(dialog(page).getByRole("button", { name: "Créer le produit" })).toBeDisabled();

    await slug.fill("insight");
    await dialog(page).getByRole("button", { name: "Créer le produit" }).click();
    await expect(dialog(page).getByRole("alert")).toHaveText("Cet identifiant est déjà pris par un autre produit. Choisissez-en un autre.");
    await expect(dialog(page)).toBeVisible();
  });

  test("the page and the dialog have no serious accessibility violation", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await expect(table(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Nouveau produit" }).click();
    await expect(dialog(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe("Administration · Identité légale", () => {
  const card = (page: Page) => page.getByRole("region", { name: "Identité légale" });
  const form = (page: Page) => page.getByRole("dialog", { name: "Identité légale" });
  const patch = (page: Page) => page.waitForRequest((r) => r.method() === "PATCH" && /\/organisation$/.test(r.url()));

  test("an identity never filled in says so, then keeps what was entered", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await expect(card(page)).toContainText("Jamais renseignée");
    await expect(card(page)).toContainText("Non renseigné");

    await card(page).getByRole("button", { name: "Modifier" }).click();
    const save = form(page).getByRole("button", { name: "Enregistrer" });
    await expect(save).toBeDisabled();
    await form(page).getByLabel("Raison sociale").fill("Trigenys SARL");
    await form(page).getByLabel("Pays (code à deux lettres)").fill("c");
    await expect(form(page)).toContainText("Deux lettres attendues");
    await expect(save).toBeDisabled();
    await form(page).getByLabel("Pays (code à deux lettres)").fill("cm");
    const sent = patch(page);
    await save.click();
    expect((await sent).postDataJSON()).toEqual({ legalName: "Trigenys SARL", country: "CM", version: 0 });
    await expect(card(page).getByRole("status")).toHaveText("Fiche enregistrée.");
    await expect(card(page)).toContainText("Trigenys SARL");
    await expect(card(page)).toContainText("Cameroun");
    await expect(card(page)).toContainText("Mise à jour le");

    // A cleared field is sent as null, and nothing else travels with it.
    await card(page).getByRole("button", { name: "Modifier" }).click();
    await form(page).getByLabel("Raison sociale").fill("");
    const cleared = patch(page);
    await save.click();
    expect((await cleared).postDataJSON()).toEqual({ legalName: null, version: 1 });
  });

  test("a version conflict keeps the input until the card is reloaded", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await card(page).getByRole("button", { name: "Modifier" }).click();
    await form(page).getByLabel("Ville").fill("Douala");

    // Someone else saves while this dialog is open.
    const current = { legalName: "Trigenys SA", tradeName: null, legalForm: null, registrationNumber: null, taxId: null, address: null, city: null, country: null, contactEmail: null, contactPhone: null, version: 1, updatedAt: "2026-12-29T10:00:00.000Z" };
    await page.route(/\/organisation$/, (route) => {
      if (route.request().resourceType() === "document") return route.continue();
      if (route.request().method() === "GET") return route.fulfill({ json: current });
      const { version } = route.request().postDataJSON() as { version: number };
      return version === 1
        ? route.fulfill({ json: { ...current, city: "Douala", version: 2 } })
        : route.fulfill({ status: 409, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Version conflict", status: 409 }) });
    });
    await form(page).getByRole("button", { name: "Enregistrer" }).click();
    await expect(form(page).getByRole("alert")).toContainText("a changé entre-temps");
    await expect(form(page).getByLabel("Ville")).toHaveValue("Douala");
    await form(page).getByRole("button", { name: "Recharger la fiche" }).click();
    await expect(form(page).getByLabel("Raison sociale")).toHaveValue("Trigenys SA");
    await expect(form(page).getByLabel("Ville")).toHaveValue("Douala");
    const sent = patch(page);
    await form(page).getByRole("button", { name: "Enregistrer" }).click();
    expect((await sent).postDataJSON()).toEqual({ city: "Douala", version: 1 });
    await expect(form(page)).toBeHidden();
  });

  test("the card and its form have no serious accessibility violation", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/organisation");
    await card(page).getByRole("button", { name: "Modifier" }).click();
    await expect(form(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
