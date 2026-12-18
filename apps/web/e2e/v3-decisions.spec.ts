import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { mockInbox } from "./inbox-fixtures";

const event = (action: string, name: string) => ({
  id: crypto.randomUUID(),
  at: new Date().toISOString(),
  actor: { id: "u1", name, email: null },
  action,
  resourceType: "task",
  resourceId: "22222222-2222-4222-8222-222222222222",
  outcome: "allowed",
  details: { title: "Édito de novembre" },
  requestId: null,
});

test.describe("Décisions & approbations (écran 21)", () => {
  test("lists pending approvals with a link to decide, then the decisions taken", async ({ page }) => {
    await mockApi(page, { admin: true });
    await mockInbox(page);
    await page.route(/\/audit-events(\?|$)/, (route) =>
      route.fulfill({ json: { items: [event("task.approve", "Nadia"), event("task.reject", "Tiffany"), event("role.grant", "Nadia")], nextCursor: null } }),
    );
    await page.goto("/decisions");
    await expect(page.getByRole("heading", { level: 1, name: "Décisions & approbations" })).toBeVisible();
    const pending = page.getByRole("list", { name: "Décisions en attente" }).getByRole("listitem");
    await expect(pending).toHaveCount(1);
    await expect(pending.first().getByRole("link", { name: "Décider" })).toHaveAttribute("href", /\/tasks\/22222222/);

    await page.getByRole("tab", { name: "Décisions actées" }).click();
    await expect(page).toHaveURL(/tab=done/);
    const done = page.getByRole("list", { name: "Décisions actées" }).getByRole("listitem");
    await expect(done).toHaveCount(2);
    await expect(done.nth(0)).toContainText("Approuvé");
    await expect(done.nth(1)).toContainText("Refusé");

    const serious = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious.map((v) => v.id)).toEqual([]);
  });
});
