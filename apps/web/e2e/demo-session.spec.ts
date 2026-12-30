import { expect, test } from "@playwright/test";

// The local demo session serves the e2e mocks from the browser (src/demo/install.ts).
// A screen wired to the API whose mock is not registered there is broken in that session only.
test("the screens wired to the API render in the local demo session", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("studio:demo", "1"));
  await page.goto("/engineering");
  await expect(page.locator(".eng-issue").first()).toBeVisible();
  await page.goto("/engineering?tab=deliverables");
  await expect(page.getByRole("table", { name: "Livrables" })).toBeVisible();
  await page.goto("/rnd");
  await expect(page.locator(".rnd-card").first()).toBeVisible();
  // One dossier, then a change sent through the browser shim.
  await page.locator(".rnd-card h2 a").first().click();
  await page.getByRole("button", { name: "Modifier le dossier" }).click();
  await page.getByRole("dialog").getByLabel("Critère de réussite").fill("Lecture sans correction.");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Dossier enregistré.")).toBeVisible();
  await page.goto("/rnd");
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  const creation = page.getByRole("dialog", { name: "Nouveau dossier" });
  await creation.getByLabel("Titre").fill("Dossier de démonstration");
  await creation.getByLabel("Synthèse").fill("Ouvert depuis la session de démonstration.");
  await creation.getByRole("checkbox").first().check();
  await creation.getByRole("button", { name: "Créer le dossier" }).click();
  await expect(page.getByText("Dossier créé.")).toBeVisible();
  // Pausing sends a body through the browser shim and the fixture answers it.
  await page.goto("/automations?job=publishing.dispatch");
  const job = page.getByRole("dialog", { name: "File de publication" });
  await job.getByRole("button", { name: "Mettre en pause" }).click();
  await page.getByRole("dialog", { name: "Mettre la tâche en pause" }).getByRole("button", { name: "Mettre en pause" }).click();
  await expect(job.getByRole("button", { name: "Reprendre" })).toBeVisible();
  await page.goto("/team");
  await expect(page.getByRole("list", { name: "Membres" })).toBeVisible();
  await page.goto("/governance?tab=roles");
  await expect(page.getByRole("table").first()).toBeVisible();
  await page.goto("/documents");
  await expect(page.getByRole("table", { name: "Documents" })).toBeVisible();
  await page.goto("/organisation");
  await expect(page.getByText("Raison sociale")).toBeVisible();
  await page.goto("/reports?days=30");
  await expect(page.getByTestId("rolling-articlesPublished")).toBeVisible();
  await page.goto("/calendar");
  await expect(page.getByLabel("Responsable")).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("region", { name: "Produits favoris" }).getByRole("checkbox").first()).toBeVisible();
});
