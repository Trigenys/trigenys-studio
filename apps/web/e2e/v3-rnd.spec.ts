import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockDirectory } from "./directory-fixtures";
import { mockRndDossiers, rndDossiers } from "./rnd-fixtures";

const RECEIPTS = rndDossiers[0]!;
const VOICES = rndDossiers[1]!;

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes[0]?.target}`);

async function open(page: Page, id: string) {
  await mockApi(page, { admin: true });
  await mockDirectory(page);
  await mockRndDossiers(page);
  await page.goto(`/rnd/${id}`);
}

const patches = (page: Page) => {
  const bodies: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().includes("/rnd/dossiers/")) bodies.push(r.postDataJSON());
  });
  return bodies;
};

test.describe("Fiche d'un dossier R&D (maquette 20)", () => {
  test("shows the person in charge, the success criterion and the decision", async ({ page }) => {
    await open(page, RECEIPTS.id);
    const file = page.getByRole("region", { name: "Fiche" });
    await expect(file.getByText("Admin", { exact: true })).toBeVisible();
    await expect(file.getByRole("link", { name: "ADR 0021" })).toHaveAttribute("href", "https://example.com/adr/0021");
    await expect(page.getByText(RECEIPTS.successCriterion!)).toBeVisible();
  });

  test("names what is not stated", async ({ page }) => {
    await open(page, VOICES.id);
    await expect(page.getByText("Aucun critère saisi.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Fiche" }).getByText("Non renseigné").first()).toBeVisible();
  });

  test("sends only what changed, with the version that was read", async ({ page }) => {
    await open(page, VOICES.id);
    const sent = patches(page);
    await page.getByRole("button", { name: "Modifier la fiche" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier la fiche" });
    const save = dialog.getByRole("button", { name: "Enregistrer" });
    await expect(save).toBeDisabled();
    // Only global administrators can be in charge.
    await expect(dialog.getByLabel("Responsable").locator("option")).toHaveText(["Non attribué", "Admin"]);
    await dialog.getByLabel("Responsable").selectOption({ label: "Admin" });
    await dialog.getByLabel("Critère de réussite").fill("  Deux voix jugées claires.  ");
    expect(await serious(page)).toEqual([]);
    await save.click();
    await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
    await expect(page.getByText("Deux voix jugées claires.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Fiche" }).getByText("Admin", { exact: true })).toBeVisible();
    expect(sent).toEqual([{ version: 1, ownerId: "u-admin", successCriterion: "Deux voix jugées claires." }]);
  });

  test("checks the decision link, then clears a decision", async ({ page }) => {
    await open(page, RECEIPTS.id);
    const sent = patches(page);
    await page.getByRole("button", { name: "Modifier la fiche" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier la fiche" });
    const save = dialog.getByRole("button", { name: "Enregistrer" });
    await dialog.getByLabel("Lien de la décision (https)").fill("http://example.com/adr");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Le lien doit commencer par https://");
    await dialog.getByLabel("Décision d'architecture (référence)").fill("");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Saisissez la référence de la décision.");
    expect(sent).toEqual([]);
    await dialog.getByLabel("Lien de la décision (https)").fill("");
    await save.click();
    await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
    await expect(page.getByRole("link", { name: "ADR 0021" })).toHaveCount(0);
    expect(sent).toEqual([{ version: 1, architectureDecision: null }]);
  });

  test("a dossier changed in between is not overwritten", async ({ page }) => {
    await open(page, RECEIPTS.id);
    await page.route(/\/rnd\/dossiers\/[^/?]+$/, (route) =>
      route.request().method() === "PATCH" ? route.fulfill({ status: 409, json: { type: "about:blank", title: "Version conflict", status: 409 } }) : route.fallback(),
    );
    await page.getByRole("button", { name: "Modifier la fiche" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier la fiche" });
    await dialog.getByLabel("Critère de réussite").fill("Autre critère.");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(dialog.getByRole("alert")).toContainText("a changé entre-temps");
    await expect(dialog.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  });
});
