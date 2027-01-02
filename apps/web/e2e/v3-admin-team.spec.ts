import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockDirectory } from "./directory-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const grid = (page: Page) => page.getByRole("list", { name: "Membres" });
const card = (page: Page, name: string) => grid(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name }) });
const filters = (page: Page) => page.getByRole("group", { name: "Filtrer par rôle" });
const notice = (page: Page) => page.locator(".org-notice");

test.describe("Administration · Équipe & rôles (screen 12)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }, info) => {
    if (info.title.startsWith("a non-admin")) return;
    await mockApi(page, { admin: true });
    await mockDirectory(page, { syncStatus: info.title.includes("not configured") ? 503 : 200 });
  });

  test("members show their roles; IdP grants are read-only and members without a role are flagged", async ({ page }) => {
    await page.goto("/brand-kits");
    await page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Équipe & rôles" }).click();
    await expect(page).toHaveURL(/\/team$/);
    await expect(grid(page).getByRole("listitem").filter({ has: page.getByRole("heading") })).toHaveCount(4);

    const tiffany = card(page, "Tiffany Ngo").getByRole("list", { name: "Rôles de Tiffany Ngo" });
    await expect(tiffany.getByRole("listitem")).toHaveCount(2);
    await expect(tiffany.getByRole("listitem").first()).toContainText("Opérateur");
    await expect(tiffany.getByRole("listitem").first()).toContainText("Trigenys Insight");
    await expect(tiffany.getByRole("button", { name: "Retirer Opérateur · Trigenys Insight à Tiffany Ngo" })).toBeVisible();
    await expect(tiffany.getByRole("listitem").last()).toContainText("Tous les produits");
    await expect(tiffany.getByRole("listitem").last()).toContainText("Trigenys Auth");
    await expect(tiffany.getByRole("button", { name: /Relecteur/ })).toHaveCount(0);

    await expect(card(page, "Nadia Eto")).toContainText("Aucun rôle : n'accède à aucun produit.");
  });

  test("role chips count members, filter the grid, and search narrows by name or e-mail", async ({ page }) => {
    await page.goto("/team");
    await expect(filters(page).getByRole("button")).toHaveText(["Tous (4)", "Administrateurs (1)", "Opérateurs (2)", "Relecteurs (1)", "Sans rôle (1)"]);
    await filters(page).getByRole("button", { name: "Sans rôle (1)" }).click();
    await expect(grid(page).getByRole("heading")).toHaveText(["Nadia Eto"]);
    await filters(page).getByRole("button", { name: "Tous (4)" }).click();
    await page.getByLabel("Rechercher un membre").fill("ibrahim@");
    await expect(grid(page).getByRole("heading")).toHaveText(["Ibrahim Sow"]);
    await page.getByLabel("Rechercher un membre").fill("zzz");
    await expect(page.getByText("Aucun membre ne correspond à ce filtre.")).toBeVisible();
  });

  test("granting a role from a card posts it and a replay is reported as unchanged", async ({ page }) => {
    await page.goto("/team");
    await card(page, "Nadia Eto").getByRole("button", { name: "Attribuer un rôle à Nadia Eto" }).click();
    const dialog = page.getByRole("dialog", { name: "Attribuer un rôle" });
    await expect(dialog.getByLabel("Membre")).toHaveValue("u-nadia");
    await dialog.getByRole("radio", { name: /Relecteur/ }).check();
    await dialog.getByLabel("Portée").selectOption("atelier");
    const post = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/roles"));
    await dialog.getByRole("button", { name: "Attribuer", exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ userId: "u-nadia", role: "reviewer", productId: "atelier" });
    await expect(notice(page)).toHaveText("Nadia Eto est désormais relecteur sur Atelier Maître.");
    await expect(card(page, "Nadia Eto").getByRole("list", { name: "Rôles de Nadia Eto" })).toContainText("Atelier Maître");
    await expect(filters(page).getByRole("button", { name: /Sans rôle/ })).toHaveCount(0);

    await card(page, "Nadia Eto").getByRole("button", { name: "Attribuer un rôle à Nadia Eto" }).click();
    await dialog.getByRole("radio", { name: /Relecteur/ }).check();
    await dialog.getByLabel("Portée").selectOption("atelier");
    await expect(dialog.getByText("Nadia Eto détient déjà ce rôle sur cette portée.")).toBeVisible();
    await dialog.getByRole("button", { name: "Attribuer", exact: true }).click();
    await expect(notice(page)).toHaveText("Nadia Eto avait déjà ce rôle : rien n'a changé.");
  });

  test("a global scope is explicit, and an administrator role on it is called out", async ({ page }) => {
    await page.goto("/team");
    await page.getByRole("button", { name: "Attribuer un rôle", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Attribuer un rôle" });
    await expect(dialog.getByRole("button", { name: "Attribuer", exact: true })).toBeDisabled();
    await dialog.getByLabel("Membre").selectOption("u-ibrahim");
    await dialog.getByRole("radio", { name: /Administrateur/ }).check();
    await dialog.getByLabel("Portée").selectOption("");
    await expect(dialog.getByText("Administrateur global : gère tous les produits, les rôles et l'annuaire.")).toBeVisible();
    const post = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/roles"));
    await dialog.getByRole("button", { name: "Attribuer", exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ userId: "u-ibrahim", role: "admin", productId: null });
    await expect(notice(page)).toHaveText("Ibrahim Sow est désormais administrateur sur tous les produits.");
  });

  test("withdrawing a local grant asks first, then removes it", async ({ page }) => {
    await page.goto("/team");
    await card(page, "Tiffany Ngo").getByRole("button", { name: "Retirer Opérateur · Trigenys Insight à Tiffany Ngo" }).click();
    const dialog = page.getByRole("dialog", { name: "Retirer le rôle ?" });
    await expect(dialog).toContainText("Tiffany Ngo perdra le rôle Opérateur · Trigenys Insight.");
    const del = page.waitForRequest((r) => r.method() === "DELETE" && r.url().endsWith("/roles/00000000-0000-4000-8000-000000000002"));
    await dialog.getByRole("button", { name: "Retirer", exact: true }).click();
    await del;
    await expect(notice(page)).toHaveText("Tiffany Ngo n'est plus opérateur sur Trigenys Insight.");
    await expect(card(page, "Tiffany Ngo").getByRole("list", { name: "Rôles de Tiffany Ngo" }).getByRole("listitem")).toHaveCount(1);
  });

  test("withdrawing one's own global administration warns before it happens", async ({ page }) => {
    await page.goto("/team");
    await card(page, "Admin").getByRole("button", { name: "Retirer Administrateur · Tous les produits à Admin" }).click();
    await expect(page.getByRole("dialog", { name: "Retirer le rôle ?" })).toContainText("Vous retirez votre propre administration globale");
  });

  test("a refusal from Trigenys Auth keeps the dialog with the reason; an already-withdrawn grant just refreshes", async ({ page }) => {
    await page.route(/\/roles\/00000000-0000-4000-8000-000000000002$/, (route) =>
      route.fulfill({ status: 409, contentType: "application/problem+json", body: JSON.stringify({ title: "Assignment managed by Trigenys Auth", status: 409 }) }),
    );
    await page.goto("/team");
    await card(page, "Tiffany Ngo").getByRole("button", { name: /Retirer Opérateur/ }).click();
    const dialog = page.getByRole("dialog", { name: "Retirer le rôle ?" });
    await dialog.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Ce rôle est géré par Trigenys Auth : modifiez-le dans l'annuaire de l'organisation.");
    await dialog.getByRole("button", { name: "Annuler" }).click();

    await page.unroute(/\/roles\/00000000-0000-4000-8000-000000000002$/);
    await page.route(/\/roles\/00000000-0000-4000-8000-000000000002$/, (route) =>
      route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ title: "Unknown assignment", status: 404 }) }),
    );
    await card(page, "Tiffany Ngo").getByRole("button", { name: /Retirer Opérateur/ }).click();
    await dialog.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(notice(page)).toHaveText("Ce rôle de Tiffany Ngo avait déjà été retiré.");
  });

  test("syncing the directory shows what changed and which identities were skipped", async ({ page }) => {
    await page.goto("/team");
    const sync = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/directory/sync"));
    await page.getByRole("button", { name: "Synchroniser l'annuaire" }).click();
    await sync;
    const report = page.getByRole("region", { name: "Annuaire synchronisé · 4 membres" });
    await expect(report).toContainText("Studio est aligné sur Trigenys Auth.");
    await expect(report.getByRole("definition")).toHaveText(["1", "0", "0", "2", "0"]);
    await report.getByText("1 identité ignorée").click();
    await expect(report).toContainText("Compte de service sans e-mail");
  });

  test("a sync not configured on this environment says so", async ({ page }) => {
    await page.goto("/team");
    await page.getByRole("button", { name: "Synchroniser l'annuaire" }).click();
    await expect(page.getByRole("alert")).toHaveText("La synchronisation de l'annuaire n'est pas configurée sur cet environnement.");
  });

  test("a non-admin is redirected and never sees the entry", async ({ page }) => {
    await mockApi(page);
    await page.goto("/team");
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("link", { name: "Équipe & rôles" })).toHaveCount(0);
  });

  test("the page and the grant dialog have no serious accessibility violation", async ({ page }) => {
    await page.goto("/team");
    await expect(grid(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Attribuer un rôle", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Attribuer un rôle" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("a member's post, city and presence are shown, searchable and editable field by field", async ({ page }) => {
    await page.goto("/team");
    await expect(card(page, "Tiffany Ngo")).toContainText("Responsable éditoriale · Douala");
    await expect(card(page, "Tiffany Ngo")).toContainText("Disponible");
    await page.getByLabel("Rechercher un membre").fill("douala");
    await expect(grid(page).getByRole("heading")).toHaveText(["Tiffany Ngo"]);
    await page.getByLabel("Rechercher un membre").fill("");

    await card(page, "Tiffany Ngo").getByRole("button", { name: "Modifier le profil de Tiffany Ngo" }).click();
    const dialog = page.getByRole("dialog", { name: "Profil de Tiffany Ngo" });
    const save = dialog.getByRole("button", { name: "Enregistrer" });
    await expect(save).toBeDisabled();
    await dialog.getByLabel("Ville").fill("");
    await dialog.getByLabel("Présence").selectOption("busy");
    const sent = page.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith("/directory/members/u-tiffany"));
    await save.click();
    expect((await sent).postDataJSON()).toEqual({ city: null, presence: "busy" });
    await expect(page.getByRole("status")).toHaveText("Profil de Tiffany Ngo enregistré.");
    await expect(card(page, "Tiffany Ngo")).toContainText("Occupé");
    await expect(card(page, "Tiffany Ngo")).not.toContainText("Douala");
  });

  test("a refused profile change keeps what was typed and says why", async ({ page }) => {
    await page.route("**/directory/members/u-nadia", (route) =>
      route.fulfill({ status: 403, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Forbidden", status: 403 }) }),
    );
    await page.goto("/team");
    await card(page, "Nadia Eto").getByRole("button", { name: "Modifier le profil de Nadia Eto" }).click();
    const dialog = page.getByRole("dialog", { name: "Profil de Nadia Eto" });
    await dialog.getByLabel("Poste").fill("Stagiaire");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Seule l'administration globale peut modifier ce profil.");
    await expect(dialog.getByLabel("Poste")).toHaveValue("Stagiaire");
  });
});
