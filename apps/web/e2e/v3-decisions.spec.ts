import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";
import { approvalQueue, mockApprovals } from "./inbox-fixtures";

// Page size of useDecidedApprovals.
const PAGE_SIZE = 50;

test.describe("Décisions & approbations (écran 21)", () => {
  test("lists pending approvals with a link to decide, then the decisions taken", async ({ page }) => {
    await mockApi(page, { admin: true });
    const requests = await mockApprovals(page);
    await page.goto("/decisions");
    await expect(page.getByRole("heading", { level: 1, name: "Décisions & approbations" })).toBeVisible();
    const pending = page.getByRole("list", { name: "Décisions en attente" }).getByRole("listitem");
    await expect(pending).toHaveCount(1);
    await expect(pending.first().getByRole("link", { name: "Décider" })).toHaveAttribute("href", /\/tasks\/22222222/);
    await expect(pending.first()).toContainText("Avant le");
    // The decided queue is only asked for once its tab opens.
    expect(requests.map((r) => r.searchParams.get("state"))).not.toContain("decided");

    await page.getByRole("tab", { name: "Décisions actées" }).click();
    await expect(page).toHaveURL(/tab=done/);
    const done = page.getByRole("list", { name: "Décisions actées" }).getByRole("listitem");
    await expect(done).toHaveCount(2);
    await expect(done.nth(0)).toContainText("Approuvé");
    await expect(done.nth(1)).toContainText("Refusé");
    // The status keeps the width of its label, on a phone too.
    expect((await done.nth(1).getByText("Refusé", { exact: true }).boundingBox())!.width).toBeLessThan(120);
    await expect(done.nth(1)).toContainText("Tiffany");
    await expect(done.nth(1)).toContainText("Chiffres à sourcer avant publication.");

    const serious = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious.map((v) => v.id)).toEqual([]);
  });

  test("older decisions load page by page, from the oldest one shown", async ({ page }) => {
    await mockApi(page);
    const template = approvalQueue().decided[0]!;
    const now = Date.now();
    const all = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({
      ...template,
      id: `d1d1d1d1-d1d1-4d1d-8d1d-${String(999 - i).padStart(12, "0")}`,
      // The last row of page one and the first of page two share a timestamp.
      at: new Date(now - (i === PAGE_SIZE ? i : i + 1) * 3_600_000).toISOString(),
    }));
    const requests = await mockApprovals(page, { pending: [], decided: all });
    await page.goto("/decisions?tab=done");
    const done = page.getByRole("list", { name: "Décisions actées" }).getByRole("listitem");
    await expect(done).toHaveCount(PAGE_SIZE);
    const more = page.getByRole("button", { name: "Afficher les décisions plus anciennes" });
    await more.click();
    await expect(done).toHaveCount(PAGE_SIZE + 3);
    await expect(more).toHaveCount(0);
    expect(requests.at(-1)!.searchParams.get("before")).toBe(all[PAGE_SIZE - 1]!.at);
    expect(requests.at(-1)!.searchParams.get("beforeId")).toBe(all[PAGE_SIZE - 1]!.id);
  });

  test("says so when nothing waits and nothing was decided", async ({ page }) => {
    await mockApi(page);
    await page.goto("/decisions");
    await expect(page.getByText("Aucune décision en attente")).toBeVisible();
    await page.getByRole("tab", { name: "Décisions actées" }).click();
    await expect(page.getByText("Aucune décision actée")).toBeVisible();
  });
});
