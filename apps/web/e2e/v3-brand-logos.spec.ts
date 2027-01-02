import { expect, test, type Page } from "@playwright/test";
import { mockAutomations } from "./ai-ops-fixtures";
import { mockApi, tasks } from "./api-mock";
import { mockDirectory } from "./directory-fixtures";
import { mockGovernance } from "./governance-fixtures";
import { mockRoadmaps } from "./roadmap-fixtures";

// A network or service named on screen carries its own mark, hidden from
// assistive technology because the visible name already says it.
const PLACES: { name: string; url: string; brand: string; near: RegExp; mock?: (page: Page) => Promise<unknown> }[] = [
  { name: "governance connectors", url: "/governance?tab=integrations", brand: "whatsapp", near: /WhatsApp/, mock: async (page) => { await mockDirectory(page); await mockGovernance(page, {}); } },
  { name: "scheduled jobs", url: "/automations", brand: "github", near: /GitHub/, mock: (page) => mockAutomations(page) },
  { name: "roadmaps", url: "/roadmaps", brand: "github", near: /GitHub/, mock: (page) => mockRoadmaps(page) },
  { name: "reports", url: "/reports", brand: "google", near: /Google/ },
  { name: "social accounts", url: "/social-accounts", brand: "linkedin", near: /linkedin/ },
];

for (const p of PLACES) {
  test(`${p.name}: the ${p.brand} logo sits beside its name`, async ({ page }) => {
    await mockApi(page, { admin: true });
    await p.mock?.(page);
    await page.goto(p.url);
    const logo = page.getByRole("main").locator(`[data-brand="${p.brand}"]:visible`).and(page.locator(":has(path)")).first();
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("main").locator(`:has(> [data-brand="${p.brand}"])`).filter({ hasText: p.near }).first()).toBeVisible();
  });
}

test("a planned publication carries the logo of its network in the calendar", async ({ page }) => {
  await mockApi(page);
  await page.goto("/calendar");
  // The seeded delivery sits a week from now.
  await page.getByRole("button", { name: /suivante?$/i }).first().click();
  await expect(page.getByRole("main").locator('[data-brand="linkedin"]:visible').first()).toBeVisible();
});

test("the content page shows the logo of the channel and of each preview", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/tasks/${tasks[0]!.id}`);
  const main = page.getByRole("main");
  await expect(main.locator('[data-brand="linkedin"]:visible').first()).toBeVisible();
  await page.getByRole("tab", { name: "Visuels et diffusion" }).click();
  const previews = page.getByRole("region", { name: "Prévisualisations" });
  await expect(previews.getByRole("heading", { name: "LinkedIn" }).locator('[data-brand="linkedin"]')).toBeVisible();
  await expect(previews.getByRole("heading", { name: "Blog" }).locator('[data-brand="blog"]')).toBeVisible();
});
