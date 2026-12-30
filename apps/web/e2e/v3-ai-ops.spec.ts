import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { automationRuns, mockAiOps, mockAutomationRuns, mockAutomations } from "./ai-ops-fixtures";
import { mockApi } from "./api-mock";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const kpiCard = (page: Page, name: string) => page.locator(".aiops-kpi", { has: page.locator("dt", { hasText: name }) });
const kpi = (page: Page, name: string) => kpiCard(page, name).locator(".aiops-kpi-value");
const windows = (page: Page) => page.getByRole("group", { name: "Période analysée" });
const recent = (page: Page) => page.getByRole("table", { name: "Dernières interventions de l'assistant" });

test.describe("Centre d'opérations IA (écran 10)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("puts the pending decisions first and tells the AI author apart from the requester", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page);
    await page.goto("/ai-ops");

    await expect(page.getByRole("heading", { level: 1, name: "Centre d'opérations IA" })).toBeVisible();
    await expect(windows(page).getByRole("button", { name: "30 jours" })).toHaveAttribute("aria-pressed", "true");
    await expect(kpiCard(page, "En attente de décision")).toHaveAttribute("data-tone", "warn");
    await expect(kpi(page, "En attente de décision")).toHaveText("2");
    await expect(kpi(page, "Taux d'acceptation")).toHaveText(/^\d+\s%$/);

    // « Rédigée par » is the model, « Demandée par » the human who asked.
    const first = recent(page).getByRole("row").nth(1);
    await expect(first).toContainText("claude-sonnet-5-5");
    await expect(first).toContainText("Opératrice");
    await expect(first).toContainText("À décider");
    await expect(recent(page)).toContainText("Compte retiré");
    await expect(page.getByRole("region", { name: "Par modèle" }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByRole("region", { name: "Par intervention" })).toContainText("Décliner sur un canal");
  });

  test("the window switch reloads the figures and keeps the choice in the URL", async ({ page }) => {
    await mockApi(page);
    const ops = await mockAiOps(page);
    await page.goto("/ai-ops");
    await expect(page.locator(".aiops-bars .aiops-col")).toHaveCount(30);

    await windows(page).getByRole("button", { name: "7 jours" }).click();
    await expect(page).toHaveURL(/\?days=7$/);
    await expect(page.locator(".aiops-bars .aiops-col")).toHaveCount(7);
    await expect(page.locator(".aiops-kpi-sub").first()).toHaveText("sur 7 jours");
    const asked = ops.requests.map((r) => new URL(r.url()).searchParams.get("days"));
    expect(asked[0]).toBe("30");
    expect(asked.at(-1)).toBe("7");

    await windows(page).getByRole("button", { name: "30 jours" }).click();
    await expect(page).toHaveURL(/\/ai-ops$/);
  });

  test("an unknown ?days= falls back to the default window", async ({ page }) => {
    await mockApi(page);
    const ops = await mockAiOps(page);
    await page.goto("/ai-ops?days=12");
    await expect(windows(page).getByRole("button", { name: "30 jours" })).toHaveAttribute("aria-pressed", "true");
    expect(new URL(ops.requests[0]!.url()).searchParams.get("days")).toBe("30");
  });

  test("the chart has one series, a tooltip, a metric switch and a table view", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page);
    await page.goto("/ai-ops?days=7");
    const chart = page.getByRole("figure");
    await expect(chart).toContainText(/Interventions par jour, du .+ au .+ : \d+ interventions au total/);

    await page.locator(".aiops-bars .aiops-col").last().hover();
    await expect(page.locator(".aiops-tip")).toBeVisible();
    await expect(page.locator(".aiops-tip")).toContainText(/\d+ tokens?/);

    await page.getByRole("group", { name: "Mesure affichée" }).getByRole("button", { name: "Tokens" }).click();
    await expect(chart).toContainText(/^Tokens par jour/);

    await page.getByText("Voir les données jour par jour").click();
    await expect(page.getByRole("table", { name: "Activité de l'assistant par jour" }).getByRole("row")).toHaveCount(8);
  });

  test("filters recent interventions by decision and opens the task", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page);
    await page.goto("/ai-ops");
    const filters = page.getByRole("group", { name: "Filtrer par décision" });
    await expect(recent(page).getByRole("row")).toHaveCount(6);

    await filters.getByRole("button", { name: /À décider/ }).click();
    await expect(recent(page).getByRole("row")).toHaveCount(3);
    await filters.getByRole("button", { name: /Écartées/ }).click();
    await expect(recent(page).getByRole("row")).toHaveCount(2);

    await recent(page).getByRole("link", { name: "Édito de novembre" }).click();
    await expect(page).toHaveURL(/\/tasks\/22222222-2222-4222-8222-222222222222$/);
  });

  test("a quiet window offers the widest one", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page, { empty: true });
    await page.goto("/ai-ops");
    await expect(page.getByText("Aucune intervention de l'assistant sur les 30 derniers jours")).toBeVisible();
    await page.getByRole("button", { name: "Voir les 90 derniers jours" }).click();
    await expect(page).toHaveURL(/\?days=90$/);
    await expect(page.getByText("Aucune intervention de l'assistant sur les 90 derniers jours")).toBeVisible();
    await expect(page.getByRole("button", { name: "Voir les 90 derniers jours" })).toHaveCount(0);
  });

  test("an outage shows an error that recovers on retry", async ({ page }) => {
    await mockApi(page);
    const ops = await mockAiOps(page, { status: 503 });
    await page.goto("/ai-ops");
    await expect(page.getByRole("alert")).toBeVisible();
    ops.setStatus(200);
    await page.getByRole("button", { name: /Réessayer/ }).click();
    await expect(recent(page)).toBeVisible();
  });

  test("has no serious accessibility violation, in light and dark", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page);
    await page.goto("/ai-ops");
    await expect(recent(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe("Automatisations (écran 11)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("lists the jobs needing a look first, with an honest summary", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.goto("/automations");

    await expect(page.getByRole("heading", { level: 1, name: "Automatisations" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "tâches planifiées" })).toHaveText(
      "7 tâches planifiées · 5 actives · 1 en sonde · 1 désactivée · 1 sur connecteur simulé",
    );
    const titles = page.getByRole("list", { name: "Tâches planifiées" }).locator(".auto-card-title");
    await expect(titles).toHaveText([
      "Annuaire Trigenys Auth",
      "Pré-vol des workflows",
      "File de publication",
      "Mesures d'audience vérifiées",
      "Rapprochement des alertes",
      "Rapprochement GitHub",
      "Roadmaps AppFactory",
    ]);
    const card = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name }) });
    await expect(card("Mesures d'audience vérifiées")).toContainText("Toutes les 5 minutes, par lots");
    await expect(card("Annuaire Trigenys Auth")).toContainText("Non traçable");
    // The commands live in the drawer: no switch on the cards.
    await expect(page.getByRole("switch")).toHaveCount(0);
  });

  test("a job opens as a four-step flow, deep-linked by ?job=", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.goto("/automations");

    await page.getByRole("button", { name: "File de publication" }).click();
    await expect(page).toHaveURL(/\?job=publishing\.dispatch$/);
    const drawer = page.getByRole("dialog", { name: "File de publication" });
    const steps = drawer.getByRole("list", { name: "Déroulé de la tâche" }).getByRole("listitem");
    await expect(steps).toHaveCount(4);
    await expect(steps.nth(2)).toContainText("Connecteur simulé");
    await expect(steps.nth(2)).toContainText("rien ne sort de Studio");
    await expect(drawer.getByRole("link", { name: "Vérifier le connecteur" })).toHaveAttribute("href", "/governance?tab=integrations");
    expect(await seriousViolations(page)).toEqual([]);

    await drawer.getByRole("button", { name: "Fermer l'inspecteur" }).click();
    await expect(page).toHaveURL(/\/automations$/);

    await page.goto("/automations?job=workflows.probe");
    await expect(page.getByRole("dialog", { name: "Pré-vol des workflows" })).toContainText("aucune écriture");
  });

  test("a job is paused with a reason, then resumed", async ({ page }) => {
    await mockApi(page, { admin: true });
    const calls = await mockAutomations(page);
    await page.goto("/automations?job=publishing.dispatch");
    const drawer = page.getByRole("dialog", { name: "File de publication" });

    await drawer.getByRole("button", { name: "Mettre en pause" }).click();
    const confirm = page.getByRole("dialog", { name: "Mettre la tâche en pause" });
    await confirm.getByLabel("Motif (facultatif)").fill("  Compte LinkedIn à vérifier  ");
    expect(await seriousViolations(page)).toEqual([]);
    await confirm.getByRole("button", { name: "Mettre en pause" }).click();

    await expect(drawer.getByText("Tâche mise en pause.")).toBeVisible();
    await expect(drawer).toContainText("Mise en pause par Awa Ndiaye");
    await expect(drawer).toContainText("Motif : Compte LinkedIn à vérifier");
    await expect(drawer.getByRole("button", { name: "Lancer maintenant" })).toHaveCount(0);
    expect(calls).toEqual([{ key: "publishing.dispatch", action: "pause", body: { reason: "Compte LinkedIn à vérifier" }, idempotencyKey: undefined }]);
    await drawer.getByRole("button", { name: "Fermer l'inspecteur" }).click();
    const summary = page.getByRole("status").filter({ hasText: "tâches planifiées" });
    await expect(summary).toHaveText("7 tâches planifiées · 1 en pause · 4 actives · 1 en sonde · 1 désactivée · 1 sur connecteur simulé");
    const first = page.getByRole("list", { name: "Tâches planifiées" }).getByRole("listitem").first();
    await expect(first).toContainText("File de publication");
    await expect(first).toContainText("En pause");

    await page.getByRole("button", { name: "File de publication" }).click();
    await drawer.getByRole("button", { name: "Reprendre" }).click();
    await expect(drawer.getByText("Tâche reprise : elle s'exécutera à sa prochaine échéance.")).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Lancer maintenant" })).toBeVisible();
    expect(calls.at(-1)).toMatchObject({ action: "resume", body: null });
  });

  test("the reason for a pause is optional", async ({ page }) => {
    await mockApi(page, { admin: true });
    const calls = await mockAutomations(page);
    await page.goto("/automations?job=alerts.reconcile");
    await page.getByRole("button", { name: "Mettre en pause" }).click();
    await page.getByRole("dialog", { name: "Mettre la tâche en pause" }).getByRole("button", { name: "Mettre en pause" }).click();
    await expect(page.getByText("Aucun motif indiqué.")).toBeVisible();
    expect(calls.map((c) => c.body)).toEqual([{}]);
  });

  test("a run is confirmed, sent once with a key, and leads to the history", async ({ page }) => {
    await mockApi(page, { admin: true });
    const calls = await mockAutomations(page);
    await page.goto("/automations?job=publishing.dispatch");
    const drawer = page.getByRole("dialog", { name: "File de publication" });
    await drawer.getByRole("button", { name: "Lancer maintenant" }).click();
    expect(calls).toEqual([]);
    await page.getByRole("dialog", { name: "Lancer la tâche maintenant" }).getByRole("button", { name: "Lancer", exact: true }).click();
    await expect(drawer.getByText("Exécution terminée.")).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ key: "publishing.dispatch", action: "run" });
    expect(calls[0]!.idempotencyKey).toBeTruthy();
    await expect(drawer.getByRole("link", { name: "Voir l'historique" })).toHaveAttribute("href", "/automations?tab=runs&runKey=publishing.dispatch");
  });

  test("a job that calls an outside service cannot be run by hand", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.goto("/automations?job=metrics.refresh");
    const drawer = page.getByRole("dialog");
    await expect(drawer).toContainText("Cette tâche ne se lance pas à la demande");
    await expect(drawer.getByRole("button", { name: "Mettre en pause" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Lancer maintenant" })).toHaveCount(0);
  });

  test("a run refused because someone paused the job says so and stays open", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.route(/\/automations\/[^/]+\/run$/, (route) =>
      route.fulfill({ status: 409, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Automation paused", status: 409 }) }),
    );
    await page.goto("/automations?job=publishing.dispatch");
    await page.getByRole("button", { name: "Lancer maintenant" }).click();
    const confirm = page.getByRole("dialog", { name: "Lancer la tâche maintenant" });
    await confirm.getByRole("button", { name: "Lancer", exact: true }).click();
    await expect(confirm.getByRole("alert")).toHaveText("La tâche est en pause : reprenez-la avant de la lancer.");
  });

  test("the run history lists finished runs and filters them in the URL", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    const requests = await mockAutomationRuns(page);
    await page.goto("/automations?tab=runs");
    const rows = page.getByRole("table", { name: "Exécutions terminées" }).getByRole("row");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(1)).toContainText("Rapprochement des alertes");
    await expect(rows.nth(1)).toContainText("340 ms");
    await expect(rows.nth(2)).toContainText("1,8 s");
    expect(await seriousViolations(page)).toEqual([]);

    const history = page.getByRole("region", { name: "Historique des exécutions" });
    await history.getByLabel("Résultat").selectOption("failure");
    await expect(page).toHaveURL(/outcome=failure/);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("Provider timed out after 60 s");
    expect(requests.at(-1)!.searchParams.get("outcome")).toBe("failure");

    await history.getByLabel("Tâche").selectOption("alerts.reconcile");
    await expect(page).toHaveURL(/runKey=alerts\.reconcile/);
    await expect(page.getByText("Aucune exécution ne correspond à ces filtres.")).toBeVisible();
    await history.getByLabel("Résultat").selectOption("");
    await expect(rows).toHaveCount(3);
  });

  test("older runs load page by page, from the oldest one shown", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    const template = automationRuns()[0]!;
    const now = Date.now();
    const all = Array.from({ length: 52 }, (_, i) => ({
      ...template,
      id: `a0000002-0000-4000-8000-${String(999 - i).padStart(12, "0")}`,
      // The last row of page one and the first of page two share a timestamp.
      startedAt: new Date(now - (i === 50 ? i : i + 1) * 300_000).toISOString(),
    }));
    const requests = await mockAutomationRuns(page, all);
    await page.goto("/automations?tab=runs");
    const rows = page.getByRole("table", { name: "Exécutions terminées" }).getByRole("row");
    await expect(rows).toHaveCount(51);
    await page.getByRole("button", { name: "Afficher les exécutions plus anciennes" }).click();
    await expect(rows).toHaveCount(53);
    expect(requests.at(-1)!.searchParams.get("before")).toBe(all[49]!.startedAt);
    expect(requests.at(-1)!.searchParams.get("beforeId")).toBe(all[49]!.id);
  });

  test("has no serious accessibility violation, in light and dark", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.goto("/automations");
    await expect(page.getByRole("list", { name: "Tâches planifiées" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe("Espace Agents IA · droits", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a non-admin reporter sees the AI ops centre but not the automations", async ({ page }) => {
    await mockApi(page);
    await mockAiOps(page);
    await page.goto("/ai-ops");
    const sidebar = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(sidebar.getByRole("link", { name: "Centre d'opérations IA" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Automatisations" })).toHaveCount(0);

    await page.goto("/automations");
    await expect(page).toHaveURL(/\/today$/);
  });

  test("an admin reaches both screens from the rail", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAiOps(page);
    await mockAutomations(page);
    await page.goto("/today");
    await page.getByRole("complementary", { name: "Domaines" }).getByRole("button", { name: "Espace Agents IA & automatisations" }).click();
    await expect(page).toHaveURL(/\/ai-ops$/);
    await page.getByRole("link", { name: "Automatisations" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Automatisations" })).toBeVisible();
  });
});
