import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { me, mockApi } from "./api-mock";
import { ACCEPTED, deliverables, LOCKED, mockDeliverables, READY } from "./deliverables-fixtures";

// Page size of useDeliverables.
const PAGE_SIZE = 50;
const CONSOLE = "/engineering?tab=deliverables";

async function expectAccessible(page: Page) {
  const serious = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(serious.map((v) => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe("Livrables (écrans 04 et 25)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`the list and a deliverable are accessible and no longer demonstration data (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await mockApi(page, { admin: true });
      await mockDeliverables(page);
      await page.goto(CONSOLE);
      const table = page.getByRole("table", { name: "Livrables" });
      await expect(table.getByRole("link")).toHaveCount(3);
      await expect(page.getByText("Données de démonstration").filter({ visible: true })).toHaveCount(0);
      await expectAccessible(page);

      await table.getByRole("link", { name: "Export chiffré des dossiers" }).click();
      await expect(page).toHaveURL(new RegExp(`/deliverables/${LOCKED}$`));
      await expect(page.getByRole("heading", { level: 1, name: "Export chiffré des dossiers" })).toBeVisible();
      await expect(page.getByText("Données de démonstration").filter({ visible: true })).toHaveCount(0);
      await expectAccessible(page);
    });
  }

  test("older deliverables load page by page, even when two share a timestamp", async ({ page }) => {
    await mockApi(page, { admin: true });
    const template = deliverables()[0]!;
    const start = Date.UTC(2026, 9, 6);
    const items = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({
      ...template,
      id: `de000000-0000-4000-8000-${String(999 - i).padStart(12, "0")}`,
      title: `Livrable ${i + 1}`,
      // The last row of page one and the first of page two share a timestamp.
      createdAt: new Date(start - (i === PAGE_SIZE ? i : i + 1) * 3_600_000).toISOString(),
    }));
    const { lists } = await mockDeliverables(page, { items });
    await page.goto(CONSOLE);
    const links = page.getByRole("table", { name: "Livrables" }).getByRole("link");
    await expect(links).toHaveCount(PAGE_SIZE);
    const more = page.getByRole("button", { name: "Afficher les livrables plus anciens" });
    await more.click();
    await expect(links).toHaveCount(PAGE_SIZE + 3);
    await expect(more).toHaveCount(0);
    expect(lists.at(-1)!.searchParams.get("before")).toBe(items[PAGE_SIZE - 1]!.createdAt);
    expect(lists.at(-1)!.searchParams.get("beforeId")).toBe(items[PAGE_SIZE - 1]!.id);
  });

  test("missing evidence locks the approval and nothing missing is invented", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page);
    await page.goto(`/deliverables/${LOCKED}`);
    await expect(page.getByRole("status").filter({ hasText: "Validation verrouillée : 1/2 critères remplis, 1 PR sans CI verte." })).toBeVisible();
    await expect(page.getByText("Aucune preuve rattachée")).toBeVisible();
    await expect(page.getByText("CI non vérifiée")).toBeVisible();
    await expect(page.getByRole("link", { name: "Trigenys/precis#87" })).toHaveAttribute("href", "https://github.com/Trigenys/precis/pull/87");
    await expect(page.getByRole("region", { name: "Métadonnées" })).toContainText("Non renseigné");
    await expect(page.getByRole("button", { name: "Valider l'étape" })).toBeDisabled();
    // Asking for corrections stays possible, with a comment.
    const corrections = page.getByRole("button", { name: "Demander des corrections" });
    await expect(corrections).toBeDisabled();
    await page.getByLabel(/Commentaire/).fill("Restauration non testée.");
    await expect(corrections).toBeEnabled();
  });

  // Every criterion met: only the CI keeps the approval locked.
  const waitingForCi = () => deliverables().map((d) => (d.id === LOCKED ? { ...d, criteria: d.criteria.map((c) => ({ ...c, met: true })) } : d));

  for (const colorScheme of ["light", "dark"] as const) {
    test(`reading the CI again unlocks the approval once it is green (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await mockApi(page, { admin: true });
      const { readings } = await mockDeliverables(page, { items: waitingForCi(), ci: "success" });
      await page.goto(`/deliverables/${LOCKED}`);
      const approve = page.getByRole("button", { name: "Valider l'étape" });
      await expect(approve).toBeDisabled();
      await page.getByRole("button", { name: "Relire la CI" }).click();
      await expect(page.getByText("CI verte", { exact: true })).toBeVisible();
      await expect(page.getByText("CI relue : l'état affiché est à jour.")).toBeVisible();
      await expect(approve).toBeEnabled();
      expect(readings).toEqual([LOCKED]);
      await expectAccessible(page);
    });
  }

  test("a CI that is still not green keeps the approval locked", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page, { items: waitingForCi() });
    await page.goto(`/deliverables/${LOCKED}`);
    await page.getByRole("button", { name: "Relire la CI" }).click();
    await expect(page.getByText("CI relue : 1 PR encore en cours ou impossible à vérifier.")).toBeVisible();
    await expect(page.getByText("CI non vérifiée")).toBeVisible();
    await expect(page.getByRole("button", { name: "Valider l'étape" })).toBeDisabled();
  });

  test("a failed reading says so and keeps the last known state", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page, { items: waitingForCi(), ci: 500 });
    await page.goto(`/deliverables/${LOCKED}`);
    const read = page.getByRole("button", { name: "Relire la CI" });
    await read.click();
    await expect(page.getByRole("alert")).toContainText("La CI n'a pas pu être relue");
    await expect(page.getByText("CI non vérifiée")).toBeVisible();
    await expect(read).toBeEnabled();
  });

  test("there is nothing to read again without a pull request or once accepted", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page);
    for (const id of [READY, ACCEPTED]) {
      await page.goto(`/deliverables/${id}`);
      await expect(page.getByRole("region", { name: "Pull requests & preuves CI" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Relire la CI" })).toHaveCount(0);
    }
  });

  test("approves step by step until the deliverable is accepted", async ({ page }) => {
    await mockApi(page, { admin: true });
    const { decisions } = await mockDeliverables(page);
    await page.goto(`/deliverables/${READY}`);
    await expect(page.getByRole("status").filter({ hasText: "sans pull request rattachée : le livrable peut être validé." })).toBeVisible();
    await page.getByLabel("Étape").selectOption("Recette produit");
    await page.getByRole("button", { name: "Valider l'étape" }).click();
    const log = page.getByRole("region", { name: "Journal de validation" });
    await expect(log).toContainText("Approuvé");
    await expect(page.getByLabel("Étape")).toHaveValue("Revue technique");
    await page.getByRole("button", { name: "Valider l'étape" }).click();
    await expect(page.getByText("Livrable accepté : ses preuves sont en lecture seule.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Décision" })).toHaveCount(0);
    expect(decisions.map((d) => d.body)).toEqual([
      { version: 4, decision: "approved", step: "Recette produit" },
      { version: 4, decision: "approved", step: "Revue technique" },
    ]);
    expect(decisions.every((d) => !!d.key)).toBe(true);
    expect(decisions[0]!.key).not.toBe(decisions[1]!.key);
  });

  test("asked corrections carry their comment into the validation log", async ({ page }) => {
    await mockApi(page, { admin: true });
    const { decisions } = await mockDeliverables(page);
    await page.goto(`/deliverables/${LOCKED}`);
    await page.getByLabel(/Commentaire/).fill("  Restauration non testée. ");
    await page.getByRole("button", { name: "Demander des corrections" }).click();
    await expect(page.getByText(/Corrections demandées : le livrable repassera en revue/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Journal de validation" })).toContainText("« Restauration non testée. »");
    expect(decisions.map((d) => [d.path, d.body])).toEqual([["request-changes", { version: 2, step: "Revue technique", comment: "Restauration non testée." }]]);
    expect(decisions[0]!.key).toBeTruthy();
  });

  for (const [refuse, message] of [
    [{ status: 403, title: "Self-approval is not allowed" }, "Vous avez modifié les preuves en dernier"],
    [{ status: 409, title: "Version conflict" }, "Les preuves ont changé entre-temps"],
  ] as const) {
    test(`the refusal « ${refuse.title} » is explained`, async ({ page }) => {
      await mockApi(page, { admin: true });
      await mockDeliverables(page, { refuse });
      await page.goto(`/deliverables/${READY}`);
      await page.getByRole("button", { name: "Valider l'étape" }).click();
      await expect(page.getByRole("alert")).toContainText(message);
      await expect(page.getByRole("region", { name: "Journal de validation" })).not.toContainText("Approuvé");
    });
  }

  test("a refused request for corrections keeps the comment", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page, { refuse: { status: 409, title: "Step already decided" } });
    await page.goto(`/deliverables/${LOCKED}`);
    await page.getByLabel(/Commentaire/).fill("Restauration non testée.");
    await page.getByRole("button", { name: "Demander des corrections" }).click();
    await expect(page.getByRole("alert")).toHaveText("Cette étape a déjà été décidée.");
    await expect(page.getByLabel(/Commentaire/)).toHaveValue("Restauration non testée.");
  });

  test("someone who cannot review reads the deliverable without a decision form", async ({ page }) => {
    await mockApi(page);
    await page.route("**/me", (route) => route.fulfill({ json: { ...me, grants: [{ role: "operator", productId: "insight" }] } }));
    await mockDeliverables(page);
    await page.goto(`/deliverables/${READY}`);
    await expect(page.getByText("La décision revient à un relecteur ou à un administrateur du produit.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Valider l'étape" })).toHaveCount(0);
    // Reading the CI again only needs access to the product.
    await page.goto(`/deliverables/${LOCKED}`);
    await expect(page.getByRole("button", { name: "Relire la CI" })).toBeVisible();
  });

  test("an accepted deliverable shows who decided", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page);
    await page.goto(`/deliverables/${ACCEPTED}`);
    await expect(page.getByRole("region", { name: "Journal de validation" })).toContainText("Tiffany");
    await expect(page.getByRole("region", { name: "Journal de validation" })).toContainText("« Conforme. »");
    await expect(page.getByRole("button", { name: "Demander des corrections" })).toHaveCount(0);
  });

  test("unknown and malformed references say the deliverable was not found", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDeliverables(page);
    for (const id of ["de000000-0000-4000-8000-000000000099", "LIV-031"]) {
      await page.goto(`/deliverables/${id}`);
      await expect(page.getByText("Livrable introuvable")).toBeVisible();
    }
  });

  test("empty and failing lists say so", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto(CONSOLE);
    await expect(page.getByText("Aucun livrable", { exact: true })).toBeVisible();
    await mockDeliverables(page, { status: 500 });
    await page.reload();
    await expect(page.getByRole("button", { name: /Réessayer/ })).toBeVisible();
    await expect(page.getByText("Aucun livrable", { exact: true })).toHaveCount(0);
  });
});
