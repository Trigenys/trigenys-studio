import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";

// Reporting: the monthly report separates what Studio counted from what a
// verified provider measured. Without a provider the page says so and shows
// no figure; an admin manages the contract objectives and the SEO Monitor
// link; a reviewer only reads.

test("report shows operational counts and says when no verified source is connected", async ({ page }) => {
  await mockApi(page);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Rapport éditorial" })).toBeVisible();
  await expect(page.getByText("calculé depuis Studio")).toBeVisible();
  const counts = page.getByRole("table", { name: "Tâches par produit et type" });
  await expect(counts.getByRole("row").filter({ hasText: "Trigenys Insight" }).filter({ hasText: "Posts" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Mesures vérifiées" }).getByText("non connecté", { exact: true })).toHaveCount(3);
  await expect(page.getByText(/Aucune source vérifiée n'est connectée/).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /^Tâches par produit/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Diffusions par réseau/ })).toBeVisible();
  await expect(page.getByText("Impressions")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Visibilité Google — SEO Monitor" }).getByText("Source SEO non connectée ou relevé indisponible.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Inventaire des diffusions Insight" }).getByText("Inventaire social indisponible.")).toBeVisible();
  // Not an admin: no objective form, no refresh, no address editing.
  await expect(page.getByRole("button", { name: "Rafraîchir les mesures" })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Nouvel objectif" })).toHaveCount(0);
});

test("month and product filters change the report query", async ({ page }) => {
  await mockApi(page);
  await page.goto("/reports");
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/reports/editorial")) requests.push(r.url());
  });
  await page.getByRole("button", { name: "Trigenys Insight" }).click();
  await expect.poll(() => requests.some((u) => u.includes("productId=insight"))).toBe(true);
  await expect(page.getByRole("table", { name: "Tâches par produit et type" }).getByRole("row").filter({ hasText: "Atelier" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mois précédent" }).click();
  const previous = new Date();
  previous.setUTCDate(1);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const key = `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
  await expect.poll(() => requests.some((u) => u.includes(`month=${key}`))).toBe(true);
});

test("admin adds a contract objective, sees its progress, then deactivates it", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/reports");
  await expect(page.getByText("Choisissez un produit pour ajouter un objectif.")).toBeVisible();
  await page.getByRole("button", { name: "Trigenys Insight" }).click();
  const form = page.getByRole("form", { name: "Nouvel objectif" });
  await form.getByLabel("Mesure").selectOption("tasks_completed");
  await form.getByLabel("Type (optionnel)").selectOption("post");
  await form.getByLabel("Cible mensuelle").fill("4");
  await form.getByRole("button", { name: "Ajouter l'objectif" }).click();
  const list = page.getByRole("list", { name: "Objectifs" });
  await expect(list.getByText("Tâches terminées")).toBeVisible();
  await expect(list.getByTestId("objective-progress")).toHaveText("0 / 4");
  // Same scope twice: the API refuses, the page shows the problem.
  await form.getByRole("button", { name: "Ajouter l'objectif" }).click();
  await expect(form.getByText(/Objective already defined/)).toBeVisible();
  await list.getByRole("button", { name: "Désactiver" }).click();
  await expect(page.getByText("Aucun objectif actif pour ce périmètre.")).toBeVisible();
});

test("admin sets the SEO Monitor address and refuses to refresh without a verified source", async ({ page }) => {
  await mockApi(page, { admin: true });
  await page.goto("/reports");
  const insight = page.getByTestId("verified-insight");
  await expect(insight.getByText("Pas d'adresse SEO Monitor pour ce produit.")).toBeVisible();
  await insight.getByRole("button", { name: "Définir l'adresse" }).click();
  await insight.getByLabel("Adresse SEO Monitor (https)").fill("https://seo.trigenys.com/products/insight");
  await insight.getByRole("button", { name: "Enregistrer" }).click();
  await expect(insight.getByRole("link", { name: "Ouvrir SEO Monitor" })).toHaveAttribute("href", "https://seo.trigenys.com/products/insight");
  await page.getByRole("button", { name: "Rafraîchir les mesures" }).click();
  await expect(page.getByText(/Metrics provider not connected/)).toBeVisible();
});

test("connected provider: snapshots carry their source and date, refresh reports what it wrote", async ({ page }) => {
  await mockApi(page, { admin: true, metricsConnected: true });
  await page.goto("/reports");
  const insight = page.getByTestId("verified-insight");
  await expect(insight.getByText("source http-json-metrics").first()).toBeVisible();
  await expect(insight.getByText("Impressions : 1240").first()).toBeVisible();
  await expect(insight.getByText(/mesuré le/)).toBeVisible();
  await expect(page.getByTestId("verified-precis").getByText(/Aucune mesure pour ce mois/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Mesures vérifiées" }).getByText("non connecté", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Rafraîchir les mesures" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 cible(s) examinée(s), 2 relevé(s) écrit(s), 0 inchangé(s)." })).toBeVisible();
});

test("dashboard links to the report", async ({ page }) => {
  await mockApi(page);
  await page.goto("/today");
  await page.getByRole("link", { name: "Rapports" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { name: "Rapport éditorial" })).toBeVisible();
});

test("historical exports do not imply a live or mapped social account", async ({ page }) => {
  await mockApi(page, { admin: true, socialInventory: {
    observedAt: "2026-12-02T14:00:00Z", complete: true, total: 3,
    accounts: [
      { accountRef: "ch-insight-linkedin", name: "Historical LinkedIn", channel: "linkedin", states: { scheduled: 2 } },
      { accountRef: null, name: "Unknown account", channel: "unknown", states: { failed: 1 } },
    ],
  } });
  await page.goto("/reports");
  const inventory = page.getByRole("region", { name: "Inventaire des diffusions Insight" });
  await expect(inventory.getByText("Non relié dans Studio", { exact: true })).toBeVisible();
  await expect(inventory.getByText("Référence absente", { exact: true })).toBeVisible();
  // A mock mapping with the same provider reference cannot be mistaken for Buffer.
  await expect(inventory.getByText("Relié dans Studio", { exact: true })).toHaveCount(0);
  await expect(inventory.getByText(/Référence Buffer historique : ch-insight-linkedin/)).toBeVisible();
  await expect(inventory.getByRole("link", { name: "Gérer les comptes sociaux" })).toBeVisible();
});

test("operator sees observed sent failure without retry authority", async ({ page }) => {
  await mockApi(page, { socialInventory: {
    observedAt:"2026-12-08T08:00:00Z",complete:true,total:3,
    accounts:[{accountRef:"channel1",name:"Insight",channel:"linkedin",states:{failed:3}}],
    reconciliation:{sourceMatched:3,mappingMatched:2,linkedExports:0,observedSent:1,
      failedObservedSent:1,existingRemote:1,unconfirmedRemote:1,identityConflicts:0},
  } });
  await page.goto("/reports");
  const section=page.getByRole("region",{name:"Rapprochement des exports"});
  await expect(section.getByText("Articles sources concordants", {exact:false})).toBeVisible();
  await expect(section.getByText("Ne pas relancer.",{exact:false})).toBeVisible();
  await expect(section.getByText("Aucun droit de relance ou de publication",{exact:false})).toBeVisible();
  await expect(section.getByRole("button")).toHaveCount(0);
});

test("rolling periods show the counts of the last days and keep the period in the address", async ({ page }) => {
  await mockApi(page);
  const urls: string[] = [];
  await page.route("**/reports/editorial/rolling**", (route) => {
    const url = new URL(route.request().url());
    urls.push(url.search);
    const days = Number(url.searchParams.get("days"));
    return route.fulfill({
      json: {
        window: { from: "2026-12-01T00:00:00.000Z", to: "2026-12-30T00:00:00.000Z", days },
        totals: { due: 9, done: 6, late: 2, articlesPublished: 1, sent: 4, failed: 3 },
        operational: {
          tasks: [{ productId: "insight", type: "post", due: 9, done: 6, late: 2 }],
          publishedArticles: [],
          campaigns: [{ productId: "insight", channel: "linkedin", scheduled: 0, handedOff: 0, sent: 4, failed: 3, cancelled: 0 }],
        },
        products: [{ id: "insight", name: "Trigenys Insight", seoMonitorUrl: null }],
      },
    });
  });
  await page.goto("/reports");
  const period = page.getByRole("group", { name: "Période" });
  await expect(period.getByRole("button", { name: "Par mois" })).toHaveAttribute("aria-pressed", "true");
  await period.getByRole("button", { name: "30 jours" }).click();
  await expect(page).toHaveURL(/\?days=30$/);
  await expect(page.getByText("Les objectifs contractuels restent mensuels.")).toBeVisible();
  for (const [key, value] of Object.entries({ due: "9", done: "6", late: "2", articlesPublished: "1", sent: "4", failed: "3" })) {
    await expect(page.getByTestId(`rolling-${key}`).locator("strong")).toHaveText(value);
  }
  await expect(page.getByRole("table", { name: "Synthèse opérationnelle par produit" }).getByRole("row").filter({ hasText: "Trigenys Insight" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mois précédent" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Objectifs" })).toHaveCount(0);
  expect(urls).toContain("?days=30");
  await page.getByRole("button", { name: "Trigenys Insight" }).click();
  await expect.poll(() => urls).toContain("?days=30&productId=insight");
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(period.getByRole("button", { name: "30 jours" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Voir le rapport mensuel" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByText("calculé depuis Studio")).toBeVisible();
});

test("an unsupported period falls back to the monthly report", async ({ page }) => {
  await mockApi(page);
  await page.goto("/reports?days=12");
  await expect(page.getByText("calculé depuis Studio")).toBeVisible();
  await expect(page.getByRole("button", { name: "Par mois" })).toHaveAttribute("aria-pressed", "true");
});
