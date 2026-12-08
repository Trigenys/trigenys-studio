import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockSearch } from "./search-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const field = (page: Page) => page.getByRole("combobox", { name: "Rechercher une commande ou un espace" });
const listbox = (page: Page) => page.getByRole("listbox", { name: "Commandes et résultats" });
const group = (page: Page, name: string) => listbox(page).getByRole("group", { name, exact: true });
const status = (page: Page) => page.getByRole("dialog", { name: "Palette de commandes" }).getByRole("status");
const scopes = (page: Page) => page.getByRole("group", { name: "Chercher dans" });

async function openPalette(page: Page) {
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();
}

test.describe("Palette Ctrl K · recherche globale", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("commands come first, then Studio hits grouped by type with the term marked", async ({ page }) => {
    await mockApi(page);
    await mockSearch(page);
    await openPalette(page);
    await field(page).fill("édito");

    await expect(status(page)).toHaveText("3 résultats dans Studio");
    const groups = listbox(page).getByRole("group");
    // Local commands (« éditorial ») stay on top; Studio's data follows.
    await expect(groups.first()).not.toHaveAttribute("data-remote", "");
    await expect(group(page, "Tâches").getByRole("option")).toHaveCount(2);
    await expect(group(page, "Commentaires").getByRole("option")).toHaveCount(1);
    await expect(group(page, "Veille")).toHaveCount(0);
    await expect(page.getByText("Dans Studio", { exact: true })).toBeVisible();

    const launch = group(page, "Tâches").getByRole("option").nth(1);
    await expect(launch).toContainText("Lancement Insight sur LinkedIn");
    await expect(launch.locator("mark")).toHaveText(["édito"]);
    // Case and accents fold: « Édito » is marked for « édito ».
    await expect(group(page, "Commentaires").locator("mark")).toHaveText(["édito"]);
    await expect(group(page, "Tâches").getByRole("option").first().locator("mark")).toHaveText(["Édito"]);
  });

  test("arrows reach a hit, aria-activedescendant follows, Enter opens its task", async ({ page }) => {
    await mockApi(page);
    await mockSearch(page);
    await openPalette(page);
    await field(page).fill("édito");
    await expect(group(page, "Commentaires").getByRole("option")).toHaveCount(1);

    await field(page).press("End");
    const comment = group(page, "Commentaires").getByRole("option");
    await expect(comment).toHaveAttribute("aria-selected", "true");
    await expect(field(page)).toHaveAttribute("aria-activedescendant", (await comment.getAttribute("id"))!);
    await field(page).press("ArrowUp");
    await expect(group(page, "Tâches").getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await field(page).press("ArrowDown");
    await field(page).press("Enter");
    await expect(page).toHaveURL(/\/tasks\/22222222-2222-4222-8222-222222222222$/);
    await expect(page.getByRole("dialog", { name: "Palette de commandes" })).toHaveCount(0);
  });

  test("one character searches nothing yet; the Worker is only asked from two", async ({ page }) => {
    await mockApi(page);
    const search = await mockSearch(page);
    await openPalette(page);
    await field(page).fill("é");
    await expect(status(page)).toHaveText("Encore un caractère pour chercher aussi dans Studio.");
    await expect(scopes(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(search.requests).toHaveLength(0);

    await field(page).fill("éd");
    await expect(status(page)).toHaveText(/résultats? dans Studio/);
    const last = new URL(search.requests.at(-1)!.url()).searchParams;
    expect(last.get("q")).toBe("éd");
    expect(last.get("limit")).toBe("5");
    expect(last.get("types")).toBeNull();
    // A typed accent is meant: « éd » marks « édito », not the « ed » of « vendredi ».
    await expect(group(page, "Commentaires").locator("mark")).toHaveText(["éd"]);
  });

  test("a scope asks the Worker for one type only and sets the commands aside", async ({ page }) => {
    await mockApi(page);
    const search = await mockSearch(page);
    await openPalette(page);
    await field(page).fill("édito");
    await expect(status(page)).toHaveText("3 résultats dans Studio");
    await expect(scopes(page).getByRole("button", { name: "Veille" })).toHaveCount(0);

    await scopes(page).getByRole("button", { name: "Commentaires" }).click();
    await expect(scopes(page).getByRole("button", { name: "Commentaires" })).toHaveAttribute("aria-pressed", "true");
    await expect(field(page)).toBeFocused();
    await expect(status(page)).toHaveText("1 résultat dans Studio");
    expect(new URL(search.requests.at(-1)!.url()).searchParams.get("types")).toBe("comment");
    await expect(listbox(page).getByRole("option")).toHaveCount(1);

    await scopes(page).getByRole("button", { name: "Tout" }).click();
    await expect(status(page)).toHaveText("3 résultats dans Studio");
    await expect(group(page, "Tâches")).toBeVisible();
  });

  test("a product already offered as a command is not repeated as a hit", async ({ page }) => {
    await mockApi(page);
    await mockSearch(page);
    await openPalette(page);
    await field(page).fill("insight");
    await expect(group(page, "Tâches").getByRole("option")).toHaveCount(1);
    await expect(listbox(page).getByRole("option", { name: /Filtrer sur Trigenys Insight/ })).toHaveCount(1);
    await expect(group(page, "Produits")).toHaveCount(0);

    await field(page).fill("éditions");
    const product = group(page, "Produits").getByRole("option");
    await expect(product).toHaveCount(1);
    await expect(product.locator("mark")).toHaveText(["Éditions"]);
    await field(page).press("Enter");
    await expect(page).toHaveURL(/\/today\?product=edition$/);
  });

  test("an admin also searches the watch; a watch hit opens the watch", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockSearch(page, { admin: true });
    await openPalette(page);
    await field(page).fill("neon");
    await expect(scopes(page).getByRole("button", { name: "Veille" })).toBeVisible();
    const hit = group(page, "Veille").getByRole("option");
    await expect(hit).toContainText("Répondre à l'édito de Neon");
    await hit.click();
    await expect(page).toHaveURL(/\/watch$/);
  });

  test("when search fails the commands still work, and Réessayer recovers", async ({ page }) => {
    await mockApi(page);
    const search = await mockSearch(page, { status: 503 });
    await openPalette(page);
    await field(page).fill("édito");
    await expect(status(page)).toContainText("Recherche Studio indisponible : seules les commandes s'affichent.");
    await expect(listbox(page).getByRole("option").first()).toBeVisible();
    await expect(page.getByText("Dans Studio", { exact: true })).toHaveCount(0);

    search.setStatus(200);
    await status(page).getByRole("button", { name: "Réessayer" }).click();
    await expect(status(page)).toHaveText("3 résultats dans Studio");
  });

  test("nothing anywhere says so, and the default mock keeps searching the store", async ({ page }) => {
    await mockApi(page);
    await openPalette(page);
    await field(page).fill("rétrospective");
    await expect(group(page, "Tâches").getByRole("option")).toContainText("Atelier Maître — rétrospective");
    await field(page).fill("zzzz introuvable");
    await expect(status(page)).toHaveText("Aucun résultat dans Studio pour « zzzz introuvable ».");
    await expect(page.getByText("Aucune commande autorisée ne correspond à « zzzz introuvable ».")).toBeVisible();
  });

  test("no serious accessibility violation with grouped hits and a scope", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockSearch(page, { admin: true });
    await openPalette(page);
    expect(await seriousViolations(page)).toEqual([]);
    await field(page).fill("édito");
    await expect(group(page, "Veille")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
