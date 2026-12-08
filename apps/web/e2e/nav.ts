import type { Page } from "@playwright/test";

// Phones keep the admin pages in the header account menu; larger screens show
// one domain at a time in the sidebar, chosen from the domain rail.
export async function openSettings(page: Page, domain = "Espace Réglages & Gouvernance") {
  await page.getByRole("navigation", { name: "Navigation principale" }).waitFor();
  const menu = page.locator(".account-menu > summary");
  if (await menu.isVisible()) await menu.click();
  else await page.getByRole("complementary", { name: "Domaines" }).getByRole("button", { name: domain }).click();
}
