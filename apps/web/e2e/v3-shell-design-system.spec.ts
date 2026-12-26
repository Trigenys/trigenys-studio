import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

test.describe("FE-01 & FE-02 — V3 Design System & Application Shell", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("theme toggle switches light/dark cleanly, passes WCAG 2.1 AA in both schemes, and reverts to system", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await mockApi(page, { admin: true });
    await page.goto("/today");
    await expect(page.getByRole("heading", { level: 1, name: "Ma journée" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    // Switch to dark theme via topbar toggle.
    await page.getByRole("button", { name: "Activer le thème sombre" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => localStorage.getItem("studio:color-scheme"))).toBe("dark");
    expect(await seriousViolations(page)).toEqual([]);

    // Toggling back to match OS light preference removes the stored override.
    await page.getByRole("button", { name: "Activer le thème clair" }).click();
    expect(await page.evaluate(() => localStorage.getItem("studio:color-scheme"))).toBeNull();
  });

  test("login page passes WCAG 2.1 AA in dark mode and keeps zero horizontal overflow", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await mockApi(page, { signedIn: false });
    await page.goto("/login");
    await page.getByRole("button", { name: "Activer le thème sombre" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await seriousViolations(page)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("domain rail enforces RBAC grants between operator and admin", async ({ page }) => {
    await mockApi(page, { admin: false });
    await page.goto("/today");
    const rail = page.getByRole("complementary", { name: "Domaines" });
    await expect(rail.getByRole("button")).toHaveCount(3);
    await expect(rail.getByRole("button", { name: "Espace Opérations éditoriales" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await mockApi(page, { admin: true });
    await page.goto("/today");
    await expect(rail.getByRole("button")).toHaveCount(7);
    await rail.getByRole("button", { name: "Espace Veille & Intelligence" }).click();
    await expect(page).toHaveURL(/\/watch$/);
    await expect(page.getByRole("navigation", { name: "Fil d'Ariane" })).toContainText("Intelligence");
    await expect(page.getByRole("navigation", { name: "Fil d'Ariane" })).toContainText("Veille");
  });

  test("topbar product scope, density toggle, sidebar collapse, command palette and inspector work end-to-end", async ({
    page,
  }) => {
    await mockApi(page, { admin: true });
    await page.goto("/today");
    await expect(page.getByRole("heading", { level: 1, name: "Ma journée" })).toBeVisible();

    // Product scope selector syncs with URL ?product=
    await page.getByRole("combobox", { name: "Périmètre actif" }).selectOption("insight");
    await expect(page).toHaveURL(/product=insight/);

    // Compact density toggle updates data-density
    await page.getByRole("button", { name: "Densité compacte" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");

    // Sidebar collapse & expand
    await page.getByRole("button", { name: "Replier la navigation secondaire" }).click();
    await expect(page.locator(".shell")).toHaveAttribute("data-sidebar-collapsed", "true");
    await page.getByRole("button", { name: "Afficher la navigation secondaire" }).click();
    await expect(page.locator(".shell")).toHaveAttribute("data-sidebar-collapsed", "false");

    // Lateral contextual inspector opens, passes axe-core, and closes
    await page.getByRole("button", { name: "Inspecteur contextuel" }).click();
    const inspector = page.getByRole("complementary", { name: "Inspecteur contextuel" });
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText("insight");
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Fermer l'inspecteur" }).click();
    await expect(inspector).toHaveCount(0);

    // Command palette opens via Ctrl+K, filters routes, and navigates on Enter
    await page.keyboard.press("Control+k");
    const cmdInput = page.getByRole("combobox", { name: "Rechercher une commande ou un espace" });
    await expect(cmdInput).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await cmdInput.fill("Calendrier");
    await cmdInput.press("Enter");
    await expect(page).toHaveURL(/\/calendar$/);
  });

  test("tablet 820x1180 preserves 56px domain rail + single topbar with zero horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await mockApi(page, { admin: true });
    await page.goto("/today");
    await expect(page.getByRole("heading", { level: 1, name: "Ma journée" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Domaines" })).toBeVisible();
    await expect(page.locator(".topbar")).toBeVisible();
    await expect(page.locator(".tab-bar")).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("contextual sidebar", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the sidebar lists only the domain chosen in the rail", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/today");
    const nav = page.getByRole("navigation", { name: "Navigation principale" });
    const rail = page.getByRole("complementary", { name: "Domaines" });
    await expect(nav.getByRole("link", { name: "Ma journée" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Roadmaps" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Kits de marque" })).toHaveCount(0);

    await rail.getByRole("button", { name: "Espace Réglages & Gouvernance" }).click();
    await expect(page).toHaveURL(/\/brand-kits$/);
    await expect(nav.getByRole("link")).toHaveText(["Kits de marque", "Comptes sociaux", "Produits", "Équipe & rôles", "Audit & intégrations"]);

    await rail.getByRole("button", { name: "Espace Ingénierie & Roadmaps" }).click();
    await expect(page).toHaveURL(/\/roadmaps$/);
    await expect(nav.getByRole("link")).toHaveText(["Roadmaps", "Console d'ingénierie", "Explorateur de preuves", "Dossiers R&D", "Infrastructure"]);
    await expect(rail.getByRole("button", { name: "Espace Ingénierie & Roadmaps" })).toHaveAttribute("aria-pressed", "true");
  });

  test("deep links resolve their domain from the navigation config", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/late");
    await expect(page.getByRole("complementary", { name: "Domaines" }).getByRole("button", { name: "Espace Opérations éditoriales" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Ma journée" })).toBeVisible();
  });
});
