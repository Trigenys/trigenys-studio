import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";

// Screen 19, document library: read scope, category tabs, search, version
// history, download, new version (identical content = no-op) and creation
// with an Idempotency-Key. Organisation documents are for global admins.

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const posts = (page: Page, suffix: RegExp) => {
  const sent: { key: string | undefined; body: unknown }[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && suffix.test(new URL(r.url()).pathname)) sent.push({ key: r.headers()["idempotency-key"], body: r.postDataJSON() });
  });
  return sent;
};

const file = (name: string, text: string, mimeType = "text/plain") => ({ name, mimeType, buffer: Buffer.from(text) });

test("lists readable documents with category tabs, search and scope", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents");
  await expect(page.getByRole("heading", { level: 1, name: "Bibliothèque documentaire" })).toBeVisible();
  const table = page.getByRole("table", { name: "Documents" });
  await expect(table.getByRole("link")).toHaveCount(4);
  await expect(table.getByRole("link").first()).toHaveText("Fiche produit Trigenys Insight");
  await expect(page.getByRole("tab", { name: /Tous/ })).toContainText("4");

  await page.getByRole("tab", { name: /Finance/ }).click();
  await expect(page).toHaveURL(/category=financial/);
  await expect(page.getByRole("table", { name: "Documents" }).getByRole("link")).toHaveText(["Grille tarifaire Précis 2027"]);

  await page.getByRole("tab", { name: /Tous/ }).click();
  await page.getByLabel("Rechercher").fill("seo");
  await expect(page.getByRole("table", { name: "Documents" }).getByRole("link")).toHaveText(["Spécification connecteur SEO Monitor"]);

  await page.getByLabel("Rechercher").fill("");
  await page.getByLabel("Périmètre", { exact: true }).selectOption("organisation");
  await expect(page.getByRole("table", { name: "Documents" }).getByRole("link")).toHaveText(["Charte de gouvernance des données"]);
});

test("opens a document, shows its history and downloads a version", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents");
  await page.getByRole("link", { name: "Fiche produit Trigenys Insight" }).click();
  const panel = page.getByRole("dialog", { name: "Document" });
  await expect(panel.getByRole("heading", { name: "Fiche produit Trigenys Insight" })).toBeVisible();
  await expect(panel.getByText("Version en cours · v3")).toBeVisible();
  await expect(panel.getByText("Historique · 3 versions")).toBeVisible();
  // The member's own uploads read "Vous"; others stay anonymous without directory access.
  await expect(panel.getByText(/Déposée par Vous/)).toBeVisible();
  await expect(panel.getByText(/Un membre de l’équipe/)).toBeVisible();

  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Télécharger v1" }).click();
  expect((await download).suggestedFilename()).toBe("fiche-insight.md");

  // Deep link survives a reload.
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Document" }).getByText("Version en cours · v3")).toBeVisible();
});

test("uploads a new version; identical content is a no-op", async ({ page }) => {
  await mockApi(page);
  const sent = posts(page, /\/versions$/);
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000003");
  const panel = page.getByRole("dialog", { name: "Document" });
  const input = panel.getByLabel("Fichier (5 Mo maximum)");
  const outcome = panel.getByRole("region", { name: "Déposer une nouvelle version" }).getByRole("status");

  await input.setInputFiles(file("spec-seo-monitor.txt", "Contrat SEO Monitor"));
  await panel.getByRole("button", { name: "Déposer la version" }).click();
  await expect(outcome).toHaveText(/Contenu identique à la version 1/);
  await expect(panel.getByText("Historique · 1 version")).toBeVisible();

  await input.setInputFiles(file("spec-seo-monitor.txt", "Contrat SEO Monitor, révisé"));
  await panel.getByRole("button", { name: "Déposer la version" }).click();
  await expect(outcome).toHaveText("Version 2 ajoutée.");
  await expect(panel.getByText("Version en cours · v2")).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[0]!.key).toBeTruthy();
  expect(sent[0]!.key).not.toBe(sent[1]!.key);
});

test("refuses unsupported or oversized files before any upload", async ({ page }) => {
  await mockApi(page);
  const sent = posts(page, /\/versions$/);
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000003");
  const panel = page.getByRole("dialog", { name: "Document" });
  const input = panel.getByLabel("Fichier (5 Mo maximum)");
  await input.setInputFiles(file("script.exe", "MZ"));
  await expect(panel.getByText(/Format non accepté/)).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(panel.getByRole("button", { name: "Déposer la version" })).toBeDisabled();
  await input.setInputFiles({ name: "big.csv", mimeType: "text/csv", buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 65) });
  await expect(panel.getByText(/la limite est de 5 Mo/)).toBeVisible();
  expect(sent).toEqual([]);
});

test("an operator creates a product document; organisation scope is not offered", async ({ page }) => {
  await mockApi(page, { documents: false });
  const sent = posts(page, /\/documents$/);
  await page.goto("/documents");
  await expect(page.getByText("La bibliothèque est vide")).toBeVisible();
  await page.getByRole("button", { name: "Ajouter un document" }).click();
  const dialog = page.getByRole("dialog", { name: "Ajouter un document" });
  const scope = dialog.getByLabel("Périmètre");
  await expect(scope.locator("option")).toHaveText(["Trigenys Insight"]);
  await dialog.getByLabel("Fichier").setInputFiles(file("brief_lancement-insight.md", "# Brief", "text/markdown"));
  await expect(dialog.getByLabel("Titre")).toHaveValue("brief lancement insight");
  await dialog.getByLabel("Titre").fill("Brief de lancement Insight");
  await dialog.getByLabel("Catégorie").selectOption("specification");
  await dialog.getByRole("button", { name: "Ajouter" }).click();

  await expect(page.getByRole("status").filter({ hasText: "« Brief de lancement Insight » ajouté" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Document" }).getByText("Version en cours · v1")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.key).toBeTruthy();
  // Nothing was stated, so nothing is sent: the API rejects null here.
  expect(sent[0]!.body).not.toHaveProperty("status");
  expect(sent[0]!.body).not.toHaveProperty("reference");
  expect(sent[0]!.body).toMatchObject({ productId: "insight", title: "Brief de lancement Insight", category: "specification", file: { filename: "brief_lancement-insight.md", mime: "text/markdown" } });
});

test("a global admin may file organisation documents and sees uploader names", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000002");
  await expect(page.getByRole("dialog", { name: "Document" }).getByText(/Rédactrice Insight/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/doc=/);
  await page.getByRole("button", { name: "Ajouter un document" }).click();
  await expect(page.getByRole("dialog", { name: "Ajouter un document" }).getByLabel("Périmètre").locator("option").first()).toHaveText("Organisation (tous les produits)");
});

test("a reviewer reads without any upload control", async ({ page }) => {
  await mockApi(page, { reviewerOnly: true });
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000001");
  await expect(page.getByRole("dialog", { name: "Document" }).getByText("Version en cours · v2")).toBeVisible();
  await expect(page.getByText("Déposer une nouvelle version")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Ajouter un document" })).toHaveCount(0);
});

test("reachable from the navigation, without accessibility violation", async ({ page, isMobile }) => {
  await mockApi(page);
  await page.goto("/today");
  if (isMobile) await page.getByText("Compte", { exact: true }).click();
  else await page.getByRole("complementary", { name: "Domaines" }).getByRole("button", { name: "Espace Savoirs & Documents" }).click();
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.getByRole("table", { name: "Documents" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await seriousViolations(page)).toEqual([]);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole("link", { name: "Charte de gouvernance des données" }).click();
  await expect(page.getByRole("dialog", { name: "Document" }).getByText("Version en cours · v2")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test("shows status and reference, filters by status and searches the reference", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents");
  const table = page.getByRole("table", { name: "Documents" });
  const charter = table.getByRole("row").filter({ hasText: "Charte de gouvernance des données" });
  await expect(charter).toContainText("TRG-JUR-001");
  await expect(charter).toContainText("Approuvé");
  await expect(table.getByRole("row").filter({ hasText: "Fiche produit Trigenys Insight" })).toContainText("Non précisé");

  const filtered = page.waitForRequest((r) => new URL(r.url()).searchParams.get("status") === "draft");
  await page.getByLabel("Statut", { exact: true }).selectOption("draft");
  await filtered;
  await expect(page).toHaveURL(/status=draft/);
  await expect(table.getByRole("link")).toHaveText(["Spécification connecteur SEO Monitor"]);

  await page.getByLabel("Statut", { exact: true }).selectOption("");
  await page.getByLabel("Rechercher").fill("trg-jur");
  await expect(table.getByRole("link")).toHaveText(["Charte de gouvernance des données"]);
});

test("edits the record, sending only what changed, and clears a reference with null", async ({ page }) => {
  await mockApi(page, { admin: true });
  const sent: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH") sent.push(r.postDataJSON());
  });
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000002");
  const panel = page.getByRole("dialog", { name: "Document" });
  await panel.getByRole("button", { name: "Modifier la fiche" }).click();
  const save = panel.getByRole("button", { name: "Enregistrer" });
  await expect(save).toBeDisabled();

  // A reference naming another document is refused and the input is kept.
  await panel.getByLabel("Statut", { exact: true }).selectOption("in_review");
  await panel.getByLabel("Référence").fill("TRG-JUR-001");
  await save.click();
  await expect(panel.getByRole("alert")).toHaveText(/désigne déjà un autre document/);
  await expect(panel.getByLabel("Référence")).toHaveAttribute("aria-invalid", "true");
  await expect(panel.getByLabel("Référence")).toHaveValue("TRG-JUR-001");

  await panel.getByLabel("Référence").fill("TRG-INS-002");
  await save.click();
  await expect(panel.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(panel.getByText("TRG-INS-002")).toBeVisible();
  await expect(panel.getByText("En revue")).toBeVisible();

  await panel.getByRole("button", { name: "Modifier la fiche" }).click();
  await panel.getByLabel("Référence").fill("");
  await save.click();
  await expect(panel.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(panel.getByText("TRG-INS-002")).toHaveCount(0);

  expect(sent).toEqual([{ status: "in_review", reference: "TRG-JUR-001" }, { status: "in_review", reference: "TRG-INS-002" }, { reference: null }]);
});

test("creates with a status and a reference; a taken reference is reported", async ({ page }) => {
  await mockApi(page);
  const sent = posts(page, /\/documents$/);
  await page.goto("/documents");
  await page.getByRole("button", { name: "Ajouter un document" }).click();
  const dialog = page.getByRole("dialog", { name: "Ajouter un document" });
  await dialog.getByLabel("Fichier").setInputFiles(file("note.md", "# Note", "text/markdown"));
  await dialog.getByLabel("Statut (facultatif)").selectOption("draft");
  await dialog.getByLabel("Référence (facultative)").fill("TRG-JUR-001");
  await dialog.getByRole("button", { name: "Ajouter" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/désigne déjà un autre document/);

  await dialog.getByLabel("Référence (facultative)").fill("TRG-INS-010");
  await dialog.getByRole("button", { name: "Ajouter" }).click();
  await expect(page.getByRole("dialog", { name: "Document" }).getByText("TRG-INS-010")).toBeVisible();
  expect(sent.at(-1)!.body).toMatchObject({ status: "draft", reference: "TRG-INS-010" });
});

test("a member who cannot write the document gets no edit control", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents?doc=d0c00000-0000-4000-8000-000000000001");
  const panel = page.getByRole("dialog", { name: "Document" });
  await expect(panel.getByText("TRG-JUR-001")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Modifier la fiche" })).toHaveCount(0);
});
