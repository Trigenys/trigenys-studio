import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockAutomations } from "./ai-ops-fixtures";
import { mockDirectory } from "./directory-fixtures";
import { mockRoadmaps } from "./roadmap-fixtures";

const SCREENS: { path: string; heading: string }[] = [
  { path: "/engineering", heading: "Console d'ingénierie" },
  { path: "/deliverables/LIV-031", heading: "" },
  { path: "/evidence", heading: "Explorateur de preuves" },
  { path: "/rnd", heading: "Dossiers R&D" },
  { path: "/infrastructure", heading: "Infrastructure & santé des services" },
  { path: "/crm", heading: "Pipeline commercial" },
  { path: "/crm/opp-audit-pme", heading: "Audit & Conformité PME" },
  { path: "/finance", heading: "Finance & Trigenys Flux" },
];

test.describe("Écrans sur données de démonstration (maquettes 04, 13, 16, 17, 20, 22, 25, 27)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    for (const screen of SCREENS) {
      test(`${screen.path} renders, flags its data as demonstration and is accessible (${colorScheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await mockApi(page, { admin: true });
        await page.goto(screen.path);
        const h1 = page.getByRole("heading", { level: 1 });
        await expect(h1).toBeVisible();
        if (screen.heading) await expect(h1).toHaveText(screen.heading);
        await expect(page.getByText("Données de démonstration").first()).toBeVisible();
        const serious = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical",
        );
        expect(serious.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
      });
    }
  }

  test("CRM pipeline opens an opportunity and unknown records show an empty state", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/crm");
    await page.getByRole("link", { name: /Audit & Conformité PME/ }).click();
    await expect(page).toHaveURL(/\/crm\/opp-audit-pme$/);
    await page.goto("/crm/inconnu");
    await expect(page.getByText("Opportunité introuvable")).toBeVisible();
  });

  test("a deliverable cannot be validated while proofs are missing", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/deliverables/LIV-031");
    await expect(page.getByRole("button", { name: "Valider le livrable" })).toBeDisabled();
  });

  test("engineering console shows the selected issue", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/engineering");
    await page.getByRole("button", { name: /Connecteur export comptable/ }).click();
    await expect(page).toHaveURL(/issue=PRC-088/);
  });

  test("AI operations exposes supervised agents and guardrails as demonstration tabs", async ({ page }) => {
    await mockApi(page, { admin: true });
    await page.goto("/ai-ops");
    await page.getByRole("tab", { name: "Agents & règles" }).click();
    await expect(page).toHaveURL(/tab=agents/);
    await expect(page.getByRole("list", { name: "Agents supervisés" }).getByRole("listitem")).toHaveCount(4);
    await page.getByRole("tab", { name: "Playbooks & garde-fous" }).click();
    await expect(page.getByRole("table", { name: "Playbooks" })).toBeVisible();
    await expect(page.getByText("Données de démonstration").filter({ visible: true })).toHaveCount(1);
    const serious = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious.map((v) => v.id)).toEqual([]);
  });

  test("roadmaps offer a Kanban view of the phase tasks", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockRoadmaps(page);
    await page.goto("/roadmaps?tab=kanban");
    await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "À traiter" })).toBeVisible();
  });

  test("team lists the supervised agents in their own tab", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockDirectory(page);
    await page.goto("/team?tab=agents");
    await expect(page.getByRole("tab", { name: /Agents IA/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("list", { name: "Agents supervisés" }).getByRole("listitem")).toHaveCount(4);
    await expect(page.getByText("Données de démonstration").locator("visible=true")).toHaveCount(1);
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("automations offer a structured view and the last effect of each job", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockAutomations(page);
    await page.goto("/automations?tab=table");
    await expect(page.getByRole("table", { name: "Automatisations, vue structurée" })).toBeVisible();
    await page.getByRole("tab", { name: "Exécutions & journaux" }).click();
    await expect(page).toHaveURL(/tab=runs/);
    await expect(page.getByRole("table", { name: "Dernier effet de chaque tâche" })).toBeVisible();
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
});
