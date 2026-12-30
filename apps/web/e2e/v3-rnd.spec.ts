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
    await page.getByRole("button", { name: "Modifier le dossier" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier le dossier" });
    const save = dialog.getByRole("button", { name: "Enregistrer" });
    await expect(save).toBeDisabled();
    // Only global administrators can be in charge.
    await expect(dialog.getByLabel("Responsable").locator("option")).toHaveText(["Non attribué", "Admin"]);
    await dialog.getByLabel("Responsable").selectOption({ label: "Admin" });
    await dialog.getByLabel("Critère de réussite").fill("  Deux voix jugées claires.  ");
    expect(await serious(page)).toEqual([]);
    await save.click();
    await expect(page.getByText("Dossier enregistré.")).toBeVisible();
    await expect(page.getByText("Deux voix jugées claires.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Fiche" }).getByText("Admin", { exact: true })).toBeVisible();
    expect(sent).toEqual([{ version: 1, ownerId: "u-admin", successCriterion: "Deux voix jugées claires." }]);
  });

  test("checks the decision link, then clears a decision", async ({ page }) => {
    await open(page, RECEIPTS.id);
    const sent = patches(page);
    await page.getByRole("button", { name: "Modifier le dossier" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier le dossier" });
    const save = dialog.getByRole("button", { name: "Enregistrer" });
    // Nothing changed yet, whatever the order of the stored keys.
    await expect(save).toBeDisabled();
    await dialog.getByLabel("Lien de la décision (https)").fill("http://example.com/adr");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Le lien doit commencer par https://");
    await dialog.getByLabel("Décision d'architecture (référence)").fill("");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Saisissez la référence de la décision.");
    expect(sent).toEqual([]);
    await dialog.getByLabel("Lien de la décision (https)").fill("");
    await save.click();
    await expect(page.getByText("Dossier enregistré.")).toBeVisible();
    await expect(page.getByRole("link", { name: "ADR 0021" })).toHaveCount(0);
    expect(sent).toEqual([{ version: 1, architectureDecision: null }]);
  });

  test("a dossier changed in between is not overwritten", async ({ page }) => {
    await open(page, RECEIPTS.id);
    await page.route(/\/rnd\/dossiers\/[^/?]+$/, (route) =>
      route.request().method() === "PATCH" ? route.fulfill({ status: 409, json: { type: "about:blank", title: "Version conflict", status: 409 } }) : route.fallback(),
    );
    await page.getByRole("button", { name: "Modifier le dossier" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier le dossier" });
    await dialog.getByLabel("Critère de réussite").fill("Autre critère.");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(dialog.getByRole("alert")).toContainText("a changé entre-temps");
    await expect(dialog.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  });
});

test.describe("Création et édition complète d'un dossier R&D", () => {
  async function board(page: Page) {
    await mockApi(page, { admin: true });
    await mockDirectory(page);
    await mockRndDossiers(page);
    await page.goto("/rnd");
    await page.getByRole("button", { name: "Nouveau dossier" }).click();
    return page.getByRole("dialog", { name: "Nouveau dossier" });
  }

  test("opens a dossier and shows it", async ({ page }) => {
    const dialog = await board(page);
    const create = dialog.getByRole("button", { name: "Créer le dossier" });
    const alert = dialog.getByRole("alert");
    await create.click();
    await expect(alert).toHaveText("Saisissez le titre.");
    await dialog.getByLabel("Titre").fill("  Transcription des réunions  ");
    await create.click();
    await expect(alert).toHaveText("Saisissez la synthèse.");
    await dialog.getByLabel("Synthèse").fill("Produire un compte rendu à partir d'un enregistrement.");
    await create.click();
    await expect(alert).toHaveText("Choisissez au moins un produit.");
    await dialog.getByRole("checkbox", { name: "Précis Translator" }).check();
    await dialog.getByLabel("Budget R&D (FCFA)").fill("deux millions");
    await create.click();
    await expect(alert).toHaveText("Le budget est un nombre entier de FCFA.");
    await dialog.getByLabel("Budget R&D (FCFA)").fill("2 000 000");
    await dialog.getByRole("button", { name: "Ajouter une mesure" }).click();
    await dialog.getByLabel("Résultat 1").fill("80 %");
    await create.click();
    await expect(alert).toHaveText("Chaque mesure qui a un résultat a besoin d'un intitulé.");
    await dialog.getByLabel("Mesure 1", { exact: true }).fill("Mots reconnus");
    // A line left empty is not sent.
    await dialog.getByRole("button", { name: "Ajouter une mesure" }).click();
    expect(await serious(page)).toEqual([]);
    const [request] = await Promise.all([page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/rnd/dossiers")), create.click()]);
    expect(request.postDataJSON()).toEqual({
      title: "Transcription des réunions",
      summary: "Produire un compte rendu à partir d'un enregistrement.",
      stage: "exploration",
      scope: ["precis"],
      budgetXaf: 2_000_000,
      benchmarks: [{ label: "Mots reconnus", result: "80 %" }],
      ownerId: null,
      successCriterion: null,
      architectureDecision: null,
    });
    await expect(page.getByRole("heading", { level: 1, name: "Transcription des réunions" })).toBeVisible();
    await expect(page.getByText("Dossier créé.")).toBeVisible();
  });

  test("a retried creation keeps its key, a changed one does not", async ({ page }) => {
    const keys: string[] = [];
    const dialog = await board(page);
    await page.route(/\/rnd\/dossiers$/, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      keys.push(route.request().headers()["idempotency-key"]!);
      return keys.length < 3 ? route.fulfill({ status: 503, json: { type: "about:blank", title: "Unavailable", status: 503 } }) : route.fallback();
    });
    await dialog.getByLabel("Titre").fill("Essai");
    await dialog.getByLabel("Synthèse").fill("Synthèse.");
    await dialog.getByRole("checkbox", { name: "Trigenys Insight" }).check();
    const create = dialog.getByRole("button", { name: "Créer le dossier" });
    await create.click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await create.click();
    await expect.poll(() => keys.length).toBe(2);
    await dialog.getByLabel("Titre").fill("Essai corrigé");
    await create.click();
    await expect(page.getByText("Dossier créé.")).toBeVisible();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test("changes every part of a dossier, and only those", async ({ page }) => {
    await open(page, RECEIPTS.id);
    const sent = patches(page);
    await page.getByRole("button", { name: "Modifier le dossier" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifier le dossier" });
    await dialog.getByLabel("Titre").fill("Lecture des reçus");
    await dialog.getByLabel("Étape").selectOption({ label: "Transfert produit" });
    await dialog.getByRole("checkbox", { name: "Trigenys Insight" }).check();
    // Unchecked and checked again: the same products, so the scope still counts as one change only.
    await dialog.getByRole("checkbox", { name: "Précis Translator" }).uncheck();
    await dialog.getByRole("checkbox", { name: "Précis Translator" }).check();
    await dialog.getByLabel("Budget R&D (FCFA)").fill("");
    await dialog.getByRole("button", { name: "Retirer la mesure 2" }).click();
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Lecture des reçus" })).toBeVisible();
    await expect(page.getByText("Temps par reçu")).toHaveCount(0);
    expect(sent).toEqual([
      {
        version: 1,
        title: "Lecture des reçus",
        stage: "transfer",
        scope: ["insight", "precis"],
        budgetXaf: null,
        benchmarks: [{ label: "Exactitude sur 200 reçus", result: "91 %" }],
      },
    ]);
  });
});
