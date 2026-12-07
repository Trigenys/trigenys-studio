import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";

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
    const kpis = page.getByRole("region", { name: "Indicateurs clés" });
    await expect(kpis.getByText("Tâches ouvertes")).toBeVisible();
    await expect(kpis.getByRole("link", { name: /En retard/ })).toHaveAttribute("href", "/late");
    await expect(page.getByRole("region", { name: "Prochaines échéances" }).getByRole("link", { name: tasks[0]!.title })).toBeVisible();
    await expect(page.getByRole("list", { name: "Derniers changements d'état" })).toContainText("Cadrage validé");
    await expect(page.getByRole("region", { name: "Domaines non connectés" })).toContainText("Rien n'est affiché");
    expect(await seriousViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
