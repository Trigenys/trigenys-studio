import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";
import { LOCKED, mockDeliverables } from "./deliverables-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const overview = (t = tasks[0]!) => ({
  generatedAt: "2026-12-08T08:00:00.000Z",
  products: 2,
  tasks: { open: 7, late: 2, assignedToMe: 3, awaitingApproval: 1, byState: { preparing: 4 } },
  alerts: { active: 3, byPriority: { p1: 1, p2: 1, p3: 1 } },
  publishing: { scheduledNext7Days: 4, failed: 0 },
  upcoming: [{ id: t.id, productId: t.productId, title: t.title, state: t.state, dueAt: t.dueAt, assigneeId: null }],
  activity: [
    {
      at: "2026-12-08T07:00:00.000Z",
      taskId: t.id,
      taskTitle: t.title,
      productId: t.productId,
      fromState: "qualifying",
      toState: "preparing",
      actor: { id: "u1", name: "Awa" },
      reason: "Cadrage validé",
    },
  ],
});

async function mockOverview(page: Page, status = 200, body: unknown = overview()) {
  await page.route(/\/command-center(\?.*)?$/, (route) =>
    route.fulfill({
      status,
      contentType: status >= 400 ? "application/problem+json" : "application/json",
      body: JSON.stringify(body),
    }),
  );
}

test.describe("FE-04 — Executive Command Center", () => {
  test("shows API-backed figures, deadlines and activity, and states what is not connected", async ({ page }) => {
    await mockApi(page);
    await mockOverview(page);
    await page.goto("/briefing");
    await expect(page.getByRole("heading", { level: 1, name: "Synthèse exécutive" })).toBeVisible();
    const kpis = page.getByRole("complementary", { name: "Indicateurs clés" });
    await expect(kpis.getByText("Tâches ouvertes")).toBeVisible();
    await expect(kpis.getByRole("link", { name: "En retard", exact: true })).toHaveAttribute("href", "/late");
    const attention = page.getByRole("region", { name: "Attention requise" });
    await expect(attention).toContainText("2 points bloquants");
    await expect(attention.getByRole("link", { name: /2 tâches en retard/ })).toHaveAttribute("href", "/late");
    await expect(attention.getByRole("link", { name: /1 alerte critique/ })).toHaveAttribute("href", "/alerts");
    await expect(page.getByRole("link", { name: "Traiter 1 validation" })).toHaveAttribute("href", "/review");
    await expect(page.getByRole("region", { name: "Prochaines échéances" }).getByRole("link", { name: tasks[0]!.title })).toBeVisible();
    await expect(page.getByRole("list", { name: "Derniers changements d'état" })).toContainText("Cadrage validé");
    const unconnected = page.getByRole("region", { name: "Domaines non connectés" });
    await expect(unconnected.getByText("Non renseigné")).toHaveCount(5);
    await expect(unconnected).toContainText("ne couvre que les opérations éditoriales");
    expect(await seriousViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("administrators also see the deliverables to review, and commerce marked as demonstration data", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockOverview(page);
    await mockDeliverables(page);
    await page.goto("/briefing");
    const commerce = page.getByRole("region", { name: "Commerce & trésorerie" });
    await expect(commerce.getByText("Données de démonstration")).toBeVisible();
    await expect(commerce.getByText("Non renseigné")).toHaveCount(2);
    const toReview = page.getByRole("region", { name: "Livrables à valider" });
    // Only those still in review, straight from the API: nothing marked as demonstration.
    await expect(toReview.locator("dt").getByRole("link")).toHaveCount(2);
    await expect(toReview.getByText("Données de démonstration")).toHaveCount(0);
    await toReview.getByRole("link", { name: /Export chiffré des dossiers/ }).click();
    await expect(page).toHaveURL(new RegExp(`/deliverables/${LOCKED}$`));
  });

  test("a quiet day says nothing is blocking instead of showing empty alarms", async ({ page }) => {
    await mockApi(page);
    const quiet = overview();
    quiet.tasks = { ...quiet.tasks, late: 0, awaitingApproval: 0 };
    quiet.alerts = { active: 0, byPriority: {} as typeof quiet.alerts.byPriority };
    await mockOverview(page, 200, quiet);
    await page.goto("/briefing");
    const attention = page.getByRole("region", { name: "Attention requise" });
    await expect(attention).toContainText("Rien de bloquant");
    await expect(attention.getByRole("link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Traiter/ })).toHaveCount(0);
  });

  test("a failing overview shows an actionable error, not fake zeros", async ({ page }) => {
    await mockApi(page);
    await mockOverview(page, 500, { type: "about:blank", title: "Internal", status: 500 });
    await page.goto("/briefing");
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
    await expect(page.getByText("Tâches ouvertes")).toHaveCount(0);
  });

  test("is reachable from the operations navigation", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop rail only");
    await mockApi(page);
    await mockOverview(page);
    await page.goto("/today");
    await page.getByRole("link", { name: "Synthèse" }).first().click();
    await expect(page).toHaveURL(/\/briefing$/);
  });
});
