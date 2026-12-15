import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";

// Alerts inbox: derived by the server, only acknowledged here. Every alert
// links to the task that fixes it; filters live in the URL; each user tunes
// their own e-mails; an admin can trigger a reconciliation.

test("inbox lists active alerts with priority and links each one to its task", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Alertes" })).toBeVisible();
  const list = page.getByRole("list", { name: "Alertes" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByText("Contenu à corriger : Lancement Insight sur LinkedIn")).toHaveCount(0);
  const pane = page.getByRole("complementary", { name: "Détail de l'alerte" });
  const late = list.getByRole("listitem").filter({ hasText: "Tâche en retard" });
  await expect(late.getByText("P1", { exact: true })).toBeVisible();
  await late.getByRole("button").click();
  await expect(pane.getByText("Tâche bloquée")).toBeVisible();
  const failed = list.getByRole("listitem").filter({ hasText: "Publication refusée" });
  await failed.getByRole("button").click();
  await expect(pane.getByText("E-mail non remis")).toBeVisible();
  await expect(pane.getByRole("link", { name: /Ouvrir la tâche/ })).toHaveAttribute("href", "/tasks/33333333-3333-4333-8333-333333333333#publication");
  await late.getByRole("button").click();
  await pane.getByRole("link", { name: /Ouvrir la tâche/ }).click();
  await expect(page).toHaveURL(/\/tasks\/44444444-4444-4444-8444-444444444444$/);
});

test("filters by state, priority and product follow the URL", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts?state=resolved");
  const list = page.getByRole("list", { name: "Alertes" });
  await expect(page.getByRole("group", { name: "État" }).getByRole("button", { name: "Résolues" })).toHaveAttribute("aria-pressed", "true");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("complementary", { name: "Détail de l'alerte" }).getByText("Résolue", { exact: true })).toBeVisible();

  await page.getByRole("group", { name: "État" }).getByRole("button", { name: "En cours" }).click();
  await page.getByRole("group", { name: "Priorité" }).getByRole("button", { name: "P2" }).click();
  await expect(page).toHaveURL(/priority=p2/);
  await expect(page).not.toHaveURL(/state=/);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByText("Approbation requise : Édito de novembre")).toBeVisible();

  await page.getByRole("group", { name: "Priorité" }).getByRole("button", { name: "Toutes" }).click();
  await page.getByRole("group", { name: "Produit" }).getByRole("button", { name: "Précis Translator" }).click();
  await expect(page).toHaveURL(/product=precis/);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("button", { name: /Publication refusée/ })).toBeVisible();
});

test("acknowledging an alert marks it seen and removes its button", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts");
  const pane = page.getByRole("complementary", { name: "Détail de l'alerte" });
  await page.getByRole("list", { name: "Alertes" }).getByRole("listitem").filter({ hasText: "Tâche en retard" }).getByRole("button").click();
  await expect(pane.getByText("À traiter")).toBeVisible();
  await pane.getByRole("button", { name: "Acquitter" }).click();
  await expect(pane.getByText("Vue", { exact: true })).toBeVisible();
  await expect(pane.getByRole("button", { name: "Acquitter" })).toHaveCount(0);
  await expect(pane.getByText(/vue le/)).toBeVisible();
});

test("empty inbox says there is nothing to report", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts?state=open&priority=p3");
  await expect(page.getByText("Rien à signaler.")).toBeVisible();
});

test("dashboard counts the open alerts in its Alertes link", async ({ page }) => {
  await mockApi(page);
  await page.goto("/today");
  const link = page.getByRole("link", { name: "Alertes 2 à traiter" });
  await expect(link).toContainText("2");
  await link.click();
  await expect(page).toHaveURL(/\/alerts$/);
});

test("each user sets their e-mail preference per kind, from the defaults", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts");
  await page.getByText("Mes notifications par e-mail").click();
  const prefs = page.getByRole("list", { name: "Préférences" });
  await expect(prefs.getByRole("listitem")).toHaveCount(4);
  const on = (name: string) => page.getByRole("group", { name }).getByRole("button", { name: "E-mail immédiat" });
  await expect(on("Approbation requise")).toHaveAttribute("aria-pressed", "true");
  await expect(on("Tâche bloquée")).toHaveAttribute("aria-pressed", "false");
  const row = prefs.getByRole("listitem").filter({ hasText: "Tâche bloquée" });
  await expect(row.getByText("par défaut")).toBeVisible();
  await on("Tâche bloquée").click();
  await expect(on("Tâche bloquée")).toHaveAttribute("aria-pressed", "true");
  await expect(row.getByText("réglé par vous")).toBeVisible();
  await expect(on("Approbation requise")).toHaveAttribute("aria-pressed", "true");
});

test("only an admin can trigger a reconciliation and reads its report", async ({ page }) => {
  await mockApi(page);
  await page.goto("/alerts");
  await expect(page.getByRole("button", { name: "Vérifier maintenant" })).toHaveCount(0);

  await mockApi(page, { admin: true });
  await page.goto("/alerts");
  await page.getByRole("button", { name: "Vérifier maintenant" }).click();
  await expect(page.getByRole("status")).toContainText("Vérification faite : 0 ouverte(s)");
});
